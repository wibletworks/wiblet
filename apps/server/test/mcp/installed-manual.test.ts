import assert from 'node:assert/strict';
import test from 'node:test';
import { chmod, cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import { installOff, lookPlugin } from '../../../../internal/plugin/store.mts';
import { formsGuideReviews } from '../../src/forms-manual-index.ts';
import { coreCatalogue, coreGuideDigest } from '../../src/manual-core.ts';
import { guideSeal, installedManual, type GuideBinding } from '../../src/installed-manual.ts';
import { localManual } from '../../src/local-manual.ts';
import { composeOperations } from '../../src/mcp/dispatch.ts';
import type { GuideRegistry } from '../../src/installed-manual.ts';
import type { ResourceScope } from '../../../../internal/operations/registration.mts';
import { manualTools } from '../../src/mcp/manual-tools.ts';

test('one held release drives Help and MCP through OFF, preparation, replacement and closure', async t => {
  const root = await mkdtemp(join(tmpdir(), 'guide-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = join(root, 'packages'), site = 'workshop';
  await mkdir(store, { mode: 0o700 });
  async function install(source: string, generation: number): Promise<GuideBinding> {
    const folder = join(root, String(generation));
    await cp(source, folder, { recursive: true });
    await chmod(folder, 0o700);
    const pin = await lookPlugin(folder);
    assert.deepEqual(pin, formsGuideReviews[generation - 1]!.pin);
    assert.equal((await installOff(store, folder, pin.digest)).state, 'off');
    return { state: 'active', guideSeal: guideSeal(formsGuideReviews[generation - 1]!), site, stage: 'test', generation, release: String(generation).repeat(64), pin };
  }
  const first = await install('plugins/forms', 1);
  const prod = { ...first, stage: 'production', release: '9'.repeat(64) };
  let current: GuideBinding | undefined, approval: GuideBinding | undefined;
  let session = true, owner = true, inventory = false, lost = false, revoke = false;
  const registry: GuideRegistry = {
    async withCurrent(_value, place, stage, use) {
      assert.equal(place, site);
      const binding = stage === 'production' ? prod : current;
      if (!binding) return;
      const result = await use(binding);
      if (!lost) return result;
    },
  };
  const installed = installedManual(store, formsGuideReviews, registry);
  assert.throws(() => installedManual(store, [...formsGuideReviews, formsGuideReviews[0]!], {
    async withCurrent() { return undefined; },
  }), /Ambiguous/);
  const drafts = { async connect() { return {
    on() {}, off() {}, release() {},
    async query(q: string | { text: string; values: string[] }) {
      if (typeof q === 'string') return { command: q };
      const row = (v: string) => ({ rows: [[v]] });
      if (q.text.includes('identity.hold_session')) return row(session ? 't' : 'f');
      if (q.text.includes('installation.site()')) return row(site);
      if (q.text.includes('destinations')) return row(q.values[1]!);
      if (q.text.includes('releases.may')) return row('t');
      if (q.text.includes('releases.owns')) return row(owner ? 't' : 'f');
      if (q.text.includes('installation.inventory')) return row(String(inventory));
      throw Error('Unexpected transaction');
    },
  }; } } as unknown as Pool;
  const principal = { site, stage: 'test' as const, agent: 'reader', sponsor: 'person',
    installation: 'one', workspace: 'studio', grant: 'review', client: 'local' };
  const scope: ResourceScope = { ...principal, resource: 'core/docs', destination: 'test',
    source: { kind: 'core', revision: coreGuideDigest() }, restrictions: 'a'.repeat(64) };
  let denyBody = false, discoveryOnly = false, noReadPin = false, expireAfter = false;
  const server = localManual({ origin: 'http://localhost', drafts, store, registry, reviews: formsGuideReviews,
    identity: { async current() { return { id: 'fixture', actor: 'person', name: 'Example' }; } },
    operations: { async hold(_principal, _descriptor, target, run) {
      const access = discoveryOnly ? 'discover' : 'read';
      const pins = server.modules.map(m => m.descriptor).filter(d => !noReadPin || d.name !== 'core_docs_read_v1');
      const saved = server.pins.review(scope, 'granular', pins, 25);
      let until = 10;
      return run({ scope, ...principal, saved, now: () => until,
        allowed: async descriptor => {
          if (denyBody && descriptor.name === 'core_docs_read_v1') return false;
          if (expireAfter && target.action === 'call') until = 20;
          return !revoke;
        },
        transaction: { value: async () => undefined,
          review: { ...principal, access, authenticated: true, current: true, expires: 20 },
          ...(approval ? { approval: { agent: principal.agent, access, binding: approval } } : {}) } });
    } },
  });
  const dispatch = composeOperations(server.modules, [])(principal);
  const registered = (action: string, args: object) => dispatch.call('core_docs_' + action + '_v1', args);
  async function native(path: string, expected = 200) {
    let status = 0, body = '';
    const req = { method: 'GET', url: path, headers: { host: 'localhost' } } as IncomingMessage;
    const res = { writeHead(code: number) { status = code; return this; }, end(text: string) { body = text; } } as unknown as ServerResponse;
    assert.ok(await server.route(req, res));
    assert.equal(status, expected);
    assert.doesNotMatch(body, /Building Forms|wiblet-works\/forms\/build/);
    return body;
  }
  function key(stage: 'test' | 'production', agent: string) {
    const scope = { site, stage, agent };
    return manualTools(scope, installed.agents({ async hold(use) {
      const binding = stage === 'production' ? prod : approval;
      const access = agent === 'discovery' ? 'discover' : 'read';
      const answer = await use({ ...scope, authenticated: true, current: true, expires: 20, access }, 10,
        async () => undefined, binding && { agent: agent === 'sibling' ? 'reader' : agent, access, binding });
      if (!revoke) return answer;
    } }));
  }
  const reader = key('test', 'reader'), discovery = key('test', 'discovery'), sibling = key('test', 'sibling');
  const control = key('production', 'control');
  const use = 'wiblet-works/forms/use/en', build = 'wiblet-works/forms/build/en';
  const direct = '/docs/api/read?stage=test&id=' + encodeURIComponent(use);
  const search = (stage: string) => '/docs/api/search?stage=' + stage + '&q=Using+Forms';
  async function call(client: typeof reader, action: string, args: object) {
    const reply = await client.call('core_docs_' + action + '_v1', args);
    assert.doesNotMatch(JSON.stringify(reply), /Using Forms|wiblet-works\/forms\/use/);
    return reply.structuredContent;
  }
  const lookup = (client: typeof reader) => call(client, 'search', { query: 'Building Forms' });
  async function projection(binding: GuideBinding, client: typeof reader) {
    const { stage, release, pin: { version } } = binding;
    const html = await native('/docs?stage=' + stage + '&q=Using+Forms');
    assert.ok(html.includes('Installed version · ' + version));
    const human = JSON.parse(await native(direct.replace('stage=test', 'stage=' + stage)));
    const browser = JSON.parse(await native(search(stage)));
    const mcp = await lookup(client);
    const item = (await call(client, 'describe', { topic: build })).topic as { digest: string };
    const body = await call(client, 'read', { topic: build, digest: item.digest });
    for (const [hits, id, digest] of [[browser.hits, use, human.digest], [mcp.hits, build, item.digest]] as const) {
      const selected = hits.filter((h: { id: string }) => h.id.startsWith('wiblet-works/forms/'));
      assert.equal(selected.length, 1);
      const [hit] = selected;
      assert.deepEqual([hit.id, hit.version, hit.release, hit.digest, hit.state], [id, version, release, digest, 'active']);
    }
    assert.equal(body.status, 'ok');
    assert.notEqual(human.digest, item.digest);
    return { html, browser, human, mcp, item, body };
  }
  const baseline = await native(search('test')), empty = await lookup(reader);
  const production = await projection(prod, control);
  const unchanged = async () => assert.deepEqual(await projection(prod, control), production);
  current = approval = first;
  const before = await projection(first, reader);
  assert.equal((await dispatch.list()).length, 4);
  assert.deepEqual(await registered('search', { query: 'Building Forms' }), { status: 'ok', output: before.mcp });
  await unchanged();
  const second = await install('apps/server/test/fixtures/manual-forms-111', 2);
  assert.deepEqual(await projection(first, reader), before);
  await unchanged();
  const candidate = coreCatalogue(store);
  await candidate.prepare({ site, stage: 'test', release: second.release, siteVersion: '1', siteContracts: [], siteGuides: [],
    packages: [{ pin: second.pin, state: 'active', review: formsGuideReviews[1]! }] });
  assert.deepEqual(await projection(first, reader), before);
  await unchanged();
  current = second;
  assert.equal(JSON.parse(await native(direct)).version, '1.1.1');
  assert.deepEqual(await lookup(reader), empty);
  for (const drift of [{ guideSeal: first.guideSeal }, { generation: 1 }, { stage: 'production' }, { site: 'unrelated' },
    { release: first.release }, { pin: first.pin }]) {
    approval = { ...second, ...drift };
    assert.deepEqual(await lookup(reader), empty);
  }
  for (const drift of [{ guideSeal: first.guideSeal }, { stage: 'production' }, { site: 'unrelated' },
    { pin: { ...second.pin, digest: first.pin.digest } }]) {
    current = approval = { ...second, ...drift };
    assert.deepEqual(await lookup(reader), empty);
    await native(direct, 404);
  }
  current = second;
  approval = second;
  const after = await projection(second, reader);
  const oldDigest = '&digest=' + before.human.digest;
  assert.deepEqual(JSON.parse(await native(direct + oldDigest, 409)), { error: 'stale' });
  await native(direct.replace('/read?', '/related?') + oldDigest, 409);
  const description = JSON.parse(await native(direct.replace('/read?', '/describe?')));
  assert.equal(description.digest, after.human.digest);
  assert.ok(!('blocks' in description));
  assert.deepEqual(JSON.parse(await native(direct + '&digest=' + description.digest)), after.human);
  assert.match(after.html, /Installed guides/);
  assert.match(await native('/docs?stage=test&q=forms.read'), /Using Forms<\/a>/);
  assert.match(await native('/docs?stage=test&q=unmatchedxyz'), /Clear search/);
  assert.deepEqual(await registered('search', { query: 'Building Forms' }), { status: 'ok', output: after.mcp });
  assert.deepEqual(await registered('read', { topic: build, digest: after.item.digest }), { status: 'ok', output: after.body });
  assert.equal((await registered('search', { query: '', stage: 'production' })).status, 'invalid');
  denyBody = true;
  assert.equal((await registered('search', { query: 'Building Forms' })).status, 'denied');
  denyBody = false;
  noReadPin = true;
  assert.equal((await registered('search', { query: 'Building Forms' })).status, 'denied');
  discoveryOnly = true;
  assert.equal((await dispatch.list()).length, 2);
  assert.deepEqual(await registered('search', { query: 'Building Forms' }), { status: 'ok', output: await lookup(discovery) });
  discoveryOnly = noReadPin = false;
  expireAfter = true;
  assert.equal((await registered('search', { query: '' })).status, 'denied');
  expireAfter = false;
  assert.equal((await call(reader, 'read', { topic: build, digest: before.item.digest })).status, 'stale');
  assert.equal((await lookup(discovery)).status, 'ok');
  const titles = (await lookup(discovery)).hits as { id: string; title: string; snippet: string }[];
  assert.ok(titles.some(h => h.id === build) && titles.every(h => h.snippet === h.title));
  assert.equal((await call(discovery, 'describe', { topic: build })).status, 'ok');
  assert.equal((await call(discovery, 'read', { topic: build, digest: after.item.digest })).status, 'denied');
  assert.deepEqual(await lookup(sibling), empty);
  await unchanged();
  session = false;
  await native(direct, 401);
  session = true;
  owner = false;
  await native(direct, 404);
  owner = true;
  revoke = true;
  assert.deepEqual(await dispatch.list(), []);
  assert.equal((await registered('search', { query: '' })).status, 'denied');
  assert.equal((await lookup(reader)).status, 'denied');
  revoke = false;
  lost = true;
  assert.deepEqual(await lookup(reader), empty);
  await native(direct, 404);
  lost = false;
  current = undefined;
  assert.deepEqual(await registered('search', { query: 'Building Forms' }), { status: 'ok', output: empty });
  await native(direct + oldDigest, 404);
  assert.equal(await native(search('test')), baseline);
  await native(direct, 404);
  assert.deepEqual(await lookup(reader), empty);
  assert.equal((await call(reader, 'read', { topic: build, digest: after.item.digest })).status, 'denied');
  const recovery = 'core/wiblet/off-custody/en', path = '/docs/topic?id=' + encodeURIComponent(recovery);
  await native(path, 404);
  inventory = true;
  assert.match(await native(path), /wiblet-works\/forms 1\.1\.1 — stored OFF/);
  await native(path + '&stage=test', 404);
  assert.doesNotMatch(await native('/docs/api/search?q=Forms'), /stored OFF/);
  assert.equal((await call(reader, 'describe', { topic: recovery })).status, 'denied');
  inventory = false;
  await native(path, 404);
  await unchanged();
  // A later exact grant cannot restore a guide when its stored bytes are missing.
  current = approval = { ...second, generation: 4 };
  await rm(join(store, 'off-' + second.pin.digest), { recursive: true });
  assert.deepEqual(await lookup(reader), empty);
  await native(direct, 404);
  await unchanged();
});
