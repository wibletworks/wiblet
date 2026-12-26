// In-process only. Real sessionHost transaction, scripted SQL and identity, no listener.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import { installationManual } from '../../src/installation-manual-reader.ts';
import { coreManualHost } from '../../src/manual-core.ts';
import { manualTools, type ManualAgentReview } from '../../src/mcp/manual-tools.ts';

const scope = { site: 'workshop', stage: 'test' as const, agent: 'helper' };
const topic = 'core/wiblet/recovery/en';
const url = '/docs/api/read?stage=test&id=' + encodeURIComponent(topic);
function fixture() {
  const state = { signedIn: true, held: true, site: true, stage: true, commit: true, transactions: 0 };
  const drafts = { async connect() {
    state.transactions++;
    return {
      on() {}, off() {}, release() {},
      async query(q: string | { text: string; values: string[] }) {
        if (typeof q === 'string') {
          if (q === 'BEGIN ISOLATION LEVEL READ COMMITTED') return {};
          assert.equal(q, 'COMMIT');
          return { command: state.commit ? 'COMMIT' : 'ROLLBACK' };
        }
        const row = (v?: string) => ({ rows: [[v]] });
        if (q.text.includes('identity.hold_session')) {
          assert.deepEqual(q.values, ['session', 'person']);
          return row(state.held ? 't' : 'f');
        }
        if (q.text === 'SELECT installation.site()') return row(state.site ? scope.site : undefined);
        if (q.text.includes('FOR SHARE')) return row(q.values[1]);
        assert.match(q.text, /releases.may/);
        assert.deepEqual(q.values, [scope.site, scope.stage, 'person']);
        return row(state.stage ? 't' : 'f');
      },
    };
  } } as unknown as Pool;
  const host = coreManualHost({ async current(headers) {
    assert.equal(headers.get('cookie'), 'fixture=only');
    assert.equal(headers.has('authorization'), false);
    return state.signedIn ? { id: 'session', actor: 'person', name: 'Example' } : null;
  } }, drafts);
  async function get(path: string, status = 200, origin = 'http://localhost') {
    let body = '', code = 0, cache = '';
    const req = { method: 'GET', url: path, headers: { host: 'localhost', origin, cookie: 'fixture=only',
      authorization: 'Bearer synthetic' } } as IncomingMessage;
    const res = { writeHead(n: number, headers: Record<string, string>) {
      code = n; cache = headers['cache-control']!; return this;
    }, end(text: string) { body = text; } } as unknown as ServerResponse;
    assert.ok(await installationManual(req, res, 'http://localhost', host));
    assert.equal(code, status);
    assert.equal(cache, 'private, no-store');
    assert.doesNotMatch(body, /fixture=only|Bearer synthetic|identity\.hold_session/);
    return body;
  }
  const grant: ManualAgentReview = { ...scope, access: 'read', authenticated: true, current: true, expires: 20 };
  const gate = { now: 10, approved: true };
  const tools = manualTools(scope, { async withManual(use) {
    return gate.approved ? use(grant, gate.now) : undefined;
  } });
  async function call(action: string, args: object) {
    const result = await tools.call('core_docs_' + action + '_v1', args);
    if (result.structuredContent.status === 'ok')
      assert.ok(result.content[0]!.text.endsWith(JSON.stringify(result.structuredContent)));
    return result.structuredContent;
  }
  return { get, call, state, gate, grant, tools };
}

test('native reader and MCP return identical core hits, revisions, safe blocks and related topics', async () => {
  const { get, call, tools } = fixture();
  assert.equal((await tools.list()).length, 4);
  const { hits, count } = JSON.parse(await get('/docs/api/search?stage=test&q='));
  assert.equal(count, 6);
  const result = await call('search', { query: '' });
  assert.deepEqual(result.hits, hits);
  assert.equal(result.count, count);
  for (const { id, digest, state } of hits) {
    assert.equal(state, 'core');
    const args = { topic: id, digest };
    const read = JSON.parse(await get('/docs/api/read?stage=test&id=' + encodeURIComponent(id)));
    const { blocks, assets, related, ...metadata } = read;
    assert.equal(metadata.digest, digest);
    assert.deepEqual((await call('describe', { topic: id })).topic, metadata);
    assert.deepEqual((await call('read', args)).topic, read);
    assert.deepEqual((await call('related', args)).related, related);
    assert.ok(blocks.length && !assets.length);
  }
  assert.match(await get('/docs?stage=test&q=recovery'), /Installation manual and recovery<\/a>/);
  assert.equal((await call('read', { topic, digest: '0'.repeat(64) })).status, 'stale');
  assert.equal((await call('describe', { topic: 'wiblet-works/forms/use/en' })).status, 'denied');
});

test('HTTP requires identity and a held session, rejects stage substitution and discards failed commits', async () => {
  const { get, state } = fixture();
  await get(url, 403, 'http://example.invalid');
  await get(url + '&stage=production', 400);
  state.signedIn = false;
  await get(url, 401);
  assert.equal(state.transactions, 0);
  state.signedIn = true;
  state.held = false;
  await get(url, 401);
  state.held = true;
  state.site = false;
  await get('/docs');
  await get(url, 404);
  state.site = true;
  state.stage = false;
  await get(url, 404);
  state.stage = true;
  await get(url + '&pending=1', 404);
  state.commit = false;
  assert.doesNotMatch(await get(url, 503), /Installation manual and recovery|wrong file/);
});

test('discovery cannot probe body terms or read and each list or call rechecks the current scope', async () => {
  const { grant, gate, tools, call } = fixture();
  const query = 'vendor';
  assert.ok(Number((await call('search', { query })).count) > 0);
  grant.access = 'discover';
  assert.deepEqual((await tools.list()).map(t => t.name), ['core_docs_search_v1', 'core_docs_describe_v1']);
  assert.equal((await call('search', { query })).count, 0);
  const found = await call('search', { query: topic });
  assert.equal(found.count, 1);
  assert.doesNotMatch(JSON.stringify(found), /vendor/);
  const item = (await call('describe', { topic })).topic as { digest: string };
  for (const action of ['read', 'related'])
    assert.equal((await call(action, { topic, digest: item.digest })).status, 'denied');
  assert.equal((await call('search', { query, stage: 'production' })).status, 'invalid-arguments');
  grant.stage = 'production';
  assert.deepEqual(await tools.list(), []);
  grant.stage = 'test';
  gate.now = grant.expires;
  assert.equal((await call('describe', { topic })).status, 'denied');
  gate.now = 10;
  gate.approved = false;
  assert.deepEqual(await tools.list(), []);
  assert.equal((await call('search', { query: '' })).status, 'denied');
});

test('a late refusal or failed authority returns no prepared content or tools', async () => {
  const review: ManualAgentReview = { ...scope, authenticated: true, current: true, access: 'read', expires: 20 };
  for (const failure of ['withdraw', 'error']) {
    const tools = manualTools(scope, { async withManual(use) {
      use(review, 10);
      if (failure === 'error') throw Error('synthetic authority detail');
      return undefined;
    } });
    assert.deepEqual(await tools.list(), []);
    const reply = await tools.call('core_docs_search_v1', { query: 'recovery' });
    assert.equal(reply.structuredContent.status, failure === 'error' ? 'unavailable' : 'denied');
    assert.doesNotMatch(JSON.stringify(reply), /synthetic authority detail|core\/wiblet|Installation manual and recovery/);
  }
});
