import assert from 'node:assert/strict';
import test from 'node:test';
import { chmod, cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import { installOff, lookPlugin } from '../../../../internal/plugin/store.mts';
import { formsGuideReviews } from '../../src/forms-manual-index.ts';
import { coreCatalogue, coreManualHost } from '../../src/manual-core.ts';
import { installedManual, type GuideBinding } from '../../src/installed-manual.ts';
import { installationManual } from '../../src/installation-manual-reader.ts';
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
    return { state: 'active', site, stage: 'test', generation, release: String(generation).repeat(64), pin };
  }
  const first = await install('plugins/forms', 1);
  const prod = { ...first, stage: 'production', release: '9'.repeat(64) };
  let current: GuideBinding | undefined, approval: GuideBinding | undefined;
  let session = true, owner = true, inventory = false, lost = false, revoke = false;
  const installed = installedManual(store, formsGuideReviews, {
    async withCurrent(_value, place, stage, use) {
      assert.equal(place, site);
      const binding = stage === 'production' ? prod : current;
      if (!binding) return;
      const result = await use(binding);
      if (!lost) return result;
    },
  });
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
  const host = coreManualHost({ async current() { return { id: 'fixture', actor: 'person', name: 'Example' }; } }, drafts, installed);
  async function native(path: string, expected = 200) {
    let status = 0, body = '';
    const req = { method: 'GET', url: path, headers: { host: 'localhost' } } as IncomingMessage;
    const res = { writeHead(code: number) { status = code; return this; }, end(text: string) { body = text; } } as unknown as ServerResponse;
    await installationManual(req, res, 'http://localhost', host);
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
  for (const drift of [{ generation: 1 }, { stage: 'production' }, { site: 'unrelated' },
    { release: first.release }, { pin: first.pin }]) {
    approval = { ...second, ...drift };
    assert.deepEqual(await lookup(reader), empty);
  }
  for (const drift of [{ stage: 'production' }, { site: 'unrelated' },
    { pin: { ...second.pin, digest: first.pin.digest } }]) {
    current = approval = { ...second, ...drift };
    assert.deepEqual(await lookup(reader), empty);
    await native(direct, 404);
  }
  current = second;
  approval = second;
  const after = await projection(second, reader);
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
  assert.equal((await lookup(reader)).status, 'denied');
  revoke = false;
  lost = true;
  assert.deepEqual(await lookup(reader), empty);
  await native(direct, 404);
  lost = false;
  current = undefined;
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
