// In-process only. Real sessionHost transaction, scripted SQL and identity, no listener.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import { manualReader } from '../../src/local-manual.ts';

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
  const route = manualReader('http://localhost',{ async current(headers) {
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
    assert.ok(await route(req,res));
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
  assert.equal(count, 10);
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

test('Build a plugin opens from the manual and leads to the same next guide through MCP', async () => {
  const { get, call, grant } = fixture();
  const id = 'core/wiblet/build-plugin/en';
  const link = (html: string, title: string) => {
    const match = [...html.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].find(m => m[2] === title);
    assert.ok(match);
    return match[1]!.replaceAll('&#38;', '&');
  };
  const page = await get(link(await get('/docs'), 'Build a plugin'));
  assert.match(page, /node --test tools\/plugin-sdk\/author.test.mjs/);
  const next = link(page, 'Agent access and permissions');
  assert.match(decodeURIComponent(next), /id=core\/wiblet\/agents\/en/);
  assert.match(await get(next), /core\/wiblet\/agents\/en/);
  const fromStart = await get('/docs/topic?id=core%2Fwiblet%2Fstart%2Fen');
  assert.equal(await get(link(fromStart, 'Build a plugin')), page);

  const result = await call('search', { query: 'Guestbook' });
  const native = JSON.parse(await get('/docs/api/search?stage=test&q=Guestbook'));
  assert.deepEqual(result.hits, native.hits);
  const hit = native.hits.find((item: {id: string}) => item.id === id);
  assert.ok(hit);
  const args = { topic: id, digest: hit.digest };
  const read = JSON.parse(await get('/docs/api/read?stage=test&id=' + encodeURIComponent(id)));
  assert.deepEqual((await call('read', args)).topic, read);
  assert.ok(read.related.some((item: {id: string}) => item.id === 'core/wiblet/agents/en'));
  assert.deepEqual((await call('related', args)).related, read.related);
  grant.access = 'discover';
  assert.equal((await call('search', { query: 'Guestbook' })).count, 0);
  const visible = await call('search', { query: 'Build a plugin' });
  assert.ok(Array.isArray(visible.hits) && visible.hits.some(hit => hit.id === id));
  assert.equal((await call('describe', { topic: id })).status, 'ok');
  assert.equal((await call('read', args)).status, 'denied');
});

test('sign-in, Test tools and authoring are public guidance within the scoped manual', async () => {
  const { get, call, grant } = fixture();
  const queries = [
    ['authenticator', 'Sign in with an authenticator'],
    ['author-tool', 'Make a plugin offline'],
    ['test-tools', 'Find tools on Test'],
  ] as const;
  for (const [slug, title] of queries) {
    const id = 'core/wiblet/' + slug + '/en';
    const result = await call('search', { query: id });
    assert.equal(result.count, 1);
    for (const audience of ['editor', 'developer', 'maintainer', 'agent']) {
      const native = JSON.parse(await get('/docs/api/search?stage=test&audience=' + audience + '&q=' + encodeURIComponent(id)));
      assert.deepEqual(native.hits, result.hits);
      assert.equal(native.hits[0].title, title);
      assert.equal(native.hits[0].state, 'core');
    }
  }
  const body = 'six-digit';
  assert.ok(Number((await call('search', { query: body })).count) > 0);
  grant.access = 'discover';
  assert.equal((await call('search', { query: body })).count, 0);
  for (const [slug, title] of queries) {
    const topic = 'core/wiblet/' + slug + '/en';
    const metadata = (await call('describe', { topic })).topic as { digest: string; title: string };
    assert.equal(metadata.title, title);
    for (const action of ['read', 'related'])
      assert.equal((await call(action, { topic, digest: metadata.digest })).status, 'denied');
  }
});
