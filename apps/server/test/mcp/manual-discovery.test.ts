import assert from 'node:assert/strict';
import test from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import { manualReader } from '../../src/local-manual.ts';
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256 } from '../../../../internal/publishing/delivery.ts';
import { installOff, lookPlugin } from '../../../../internal/plugin/store.mts';
import { ManualCatalogue, manualGuideRevision, type PackageGuideReview, type ReviewedGuide } from '../../../../internal/plugin/installation-manual.mts';
import { guideSeal, installedManual, type GuideBinding, type GuideRegistration } from '../../src/installed-manual.ts';
import { manualTools } from '../../src/mcp/manual-tools.ts';

test('the held package supplies reviewed topics only for its current release and grant', async t => {
  const root = await mkdtemp(join(tmpdir(), 'manual-package-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = join(root, 'store');
  await mkdir(store, { mode: 0o700 });
  const site = 'workshop', stage = 'test', agent = 'reader';
  async function fixture(generation: number) {
    const source = join(root, String(generation));
    await cp('plugins/resend', source, { recursive: true });
    await chmod(source, 0o700);
    const file = join(source, 'plugin.json');
    const manifest = JSON.parse(await readFile(file, 'utf8'));
    manifest.version = '9.0.' + generation;
    await writeFile(file, JSON.stringify(manifest));
    const topics: PackageGuideReview['topics'] = [];
    for (const topic of ['use', 'build']) {
      const path = 'guides/' + topic + '.md';
      const body = 'Privatephrase ' + generation;
      await writeFile(join(source, path), body);
      topics.push({ topic, path, title: 'Sandbox ' + topic + ' edition ' + generation, locale: 'en',
        audience: topic === 'use' ? ['editor', 'maintainer'] : ['developer', 'agent'],
        contracts: ['email.transactional@1'], assets: [], related: [], digest: sha256(body) });
    }
    const data = JSON.stringify({ contract: 1, topics }), manifestDigest = sha256(data);
    await writeFile(join(source, 'manual.json'), data);
    const pin = await lookPlugin(source);
    const seal = guideSeal({ pin, contract: 1, topics, manifestDigest });
    await installOff(store, source, pin.digest);
    const binding: GuideBinding = { site, stage, generation, pin, guideSeal: seal,
      state: 'active', release: String(generation).repeat(64) };
    return { binding, registration: { pin, guideSeal: seal, manifestDigest } };
  }
  const one = await fixture(1), two = await fixture(2);
  let current: GuideBinding | undefined, approved = one.binding, owner = true, lost = false;
  const open = (registrations: GuideRegistration[]) => installedManual(store, registrations, {
    async withCurrent(_value, _site, _stage, use) {
      if (!current) return;
      const result = await use(current);
      if (!lost) return result;
    },
  });
  const host = open([one.registration, two.registration]);
  const drafts = { async connect() { return {
    on() {}, off() {}, release() {},
    async query(q: string | { text: string; values: string[] }) {
      if (typeof q === 'string') return { command: q };
      const row = (v: string) => ({ rows: [[v]] });
      if (q.text.includes('identity.hold_session')) return row('t');
      if (q.text.includes('installation.site()')) return row(site);
      if (q.text.includes('FOR SHARE')) return row(q.values[1]!);
      if (q.text.includes('releases.may')) return row('t');
      if (q.text.includes('releases.owns')) return row(owner ? 't' : 'f');
      throw Error('Unexpected query');
    },
  }; } } as unknown as Pool;
  async function human(manual = host) {
    const route = manualReader('http://localhost', { async current() {
      return { id: 'session', actor: 'owner', name: 'Example' };
    } }, drafts, manual);
    let status = 0, body = '';
    const req = { method: 'GET', url: '/docs/api/search?stage=test&q=Sandbox',
      headers: { host: 'localhost' } } as IncomingMessage;
    const res = { writeHead(n: number) { status = n; return this; },
      end(text: string) { body = text; } } as unknown as ServerResponse;
    assert.ok(await route(req, res));
    assert.equal(status, 200);
    assert.doesNotMatch(body, /Sandbox build/);
    const { count, hits } = JSON.parse(body);
    assert.equal(count, hits.length);
    return hits as { title: string; version: string }[];
  }
  const key = (access: 'discover' | 'read', subject = agent) => manualTools({ site, stage, agent },
    host.agents({ hold: use => use({ site, stage, agent, authenticated: true, current: true, access, expires: 20 },
      10, async () => undefined, { agent: subject, access, binding: approved }) }));
  async function search(client = key('read'), query = 'Sandbox') {
    const reply = await client.call('core_docs_search_v1', { query });
    assert.equal(reply.structuredContent.status, 'ok');
    assert.doesNotMatch(JSON.stringify(reply), /Sandbox use/);
    return reply.structuredContent.hits as { title: string; version: string; digest: string }[];
  }
  assert.deepEqual(await search(), []);
  assert.deepEqual(await human(), []);
  current = one.binding;
  assert.deepEqual((await human()).map(h => h.title), ['Sandbox use edition 1']);
  const original = await search();
  assert.deepEqual(original.map(h => h.title), ['Sandbox build edition 1']);
  assert.deepEqual(await search(key('discover'), 'Privatephrase'), []);
  assert.equal((await search(key('read'), 'Privatephrase')).length, 1);
  assert.deepEqual(await search(key('read', 'sibling')), []);
  current = two.binding;
  assert.deepEqual((await human()).map(h => h.version), ['9.0.2']);
  assert.deepEqual(await search(), []);
  approved = current;
  assert.deepEqual((await search()).map(h => h.title), ['Sandbox build edition 2']);
  const read = await key('read').call('core_docs_read_v1', {
    topic: 'wiblet-works/resend/build/en', digest: original[0]!.digest,
  });
  assert.equal(read.structuredContent.status, 'stale');
  owner = false;
  assert.deepEqual(await human(), []);
  owner = true;
  assert.deepEqual(await human(open([])), []);
  assert.deepEqual(await human(open([{ ...two.registration, manifestDigest: '0'.repeat(64) }])), []);
  lost = true;
  assert.deepEqual(await search(), []);
  lost = false;
  for (const mismatch of [{ stage: 'production' }, { site: 'other' }, { guideSeal: 'a'.repeat(64) }]) {
    current = approved = { ...two.binding, ...mismatch };
    assert.deepEqual(await human(), []);
    assert.deepEqual(await search(), []);
  }
  approved = two.binding;
  current = undefined;
  assert.deepEqual(await human(), []);
  assert.deepEqual(await search(), []);
});

test('discovery filters permitted titles and IDs before the result cap', async () => {
  const guides = (prefix: string): ReviewedGuide[] => Array.from({ length: 30 }, (_, n) => ({
    topic: prefix + n, title: prefix + n, bytes: Buffer.from('bodyprobe'), digest: sha256('bodyprobe'),
    audience: ['agent'], locale: 'en', contracts: [], related: [], assets: [],
  }));
  const catalogue = new ManualCatalogue('', { version: '1', guides: guides('start'), contracts: [] });
  const ctx = { site: 'workshop', stage: 'test', locale: 'en', audiences: ['agent'] as const, grants: [] };
  const token = await catalogue.prepare({ site: ctx.site, stage: ctx.stage, release: 'a'.repeat(64), siteVersion: '1',
    siteGuides: guides('last'), siteContracts: [], packages: [] });
  catalogue.commit(token);
  const context = { ...ctx, siteGrants: guides('last').map(g => ({ id: 'site/workshop/' + g.topic + '/en', digest: manualGuideRevision('site/workshop', '1', g) })) };
  const all = catalogue.search(context, '', 'discover');
  assert.equal(all.count, 60);
  assert.equal(all.hits.length, 50);
  assert.equal(catalogue.search(context, 'last29', 'discover').count, 1);
  assert.equal(catalogue.search(context, 'bodyprobe', 'discover').count, 0);
  assert.equal(catalogue.search(ctx, 'last29', 'discover').count, 0);
});
