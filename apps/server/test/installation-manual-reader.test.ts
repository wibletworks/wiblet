import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { installationManual, type Audience, type ManualAsset, type ManualHost, type ManualSelection, type ManualSummary, type ManualTopic, type ReaderCatalogue, type ReaderContext } from '../src/installation-manual-reader.ts';

// All content, sessions, pins, releases and grants below are invented. This is the HTTP/reader seam,
// not a replacement for the catalogue's activation policy or Wiblet's identity database.
const hash = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex');
const ID = { core: 'core/wiblet/recover/en', form: 'example/forms/use/en', developer: 'example/forms/contracts/en',
  oldProvider: 'example/mail-one/queue/en', newProvider: 'example/mail-two/queue/en', local: 'site/demo/runbook/en' } as const;
const RELEASE = { one: hash('synthetic-test-release-1'), two: hash('synthetic-test-release-2') };
const audiences: Audience[] = ['editor', 'developer', 'agent', 'maintainer'];
type Pin = { publisher: string; id: string; version: string; digest: string };
type Context = ReaderContext & { site: string; grants: readonly Pin[]; siteGrants: readonly { id: string; digest: string }[] };
type Person = { active: boolean; audiences: Audience[]; grants: Pin[]; siteGrants: { id: string; digest: string }[]; receipt: boolean };
const pin = (topic: ManualSummary): Pin => {
  const [publisher, id] = topic.id.split('/');
  return { publisher: publisher!, id: id!, version: topic.version, digest: topic.digest };
};
function topic(id: string, title: string, version: string, body: string, state: ManualSummary['state'], audience = audiences): ManualTopic {
  const [publisher, pkg] = id.split('/');
  return {
    id, title, version, digest: hash(publisher + '/' + pkg + '/' + version), state, locale: 'en', audience: [...audience],
    contracts: id === ID.developer ? ['forms.add.v1'] : [], related: [], assets: [],
    blocks: [{ kind: 'paragraph', text: body }],
  };
}
const core = topic(ID.core, 'Recover installation help', '1.0.0', 'Use this trusted recovery guide if a plugin is disabled or quarantined. No action runs from here.', 'core');
const local = topic(ID.local, 'Local quote runbook', '1', 'Where the team receives a quote. PRIVATE_LOCAL_PROCEDURE', 'site', ['editor', 'maintainer']);
const makeRelease = (version: '1.0.0' | '2.0.0' | '3.0.0') => {
  const form = topic(ID.form, 'Forms quote help', version, 'Why the quote email did not arrive, revision ' + version, 'active');
  form.blocks = [...form.blocks, { kind: 'heading', text: 'Read the notice first', level: 2 },
    { kind: 'code', text: '<script>alert("never run")</script>\n<img src="https://example.invalid/never">\n{runExample()}' }];
  form.assets = ['notice-example'];
  const developer = topic(ID.developer, 'PRIVATE_DEVELOPER_TITLE', version, 'PRIVATE_DEVELOPER_SNIPPET and quote contract', 'active', ['developer', 'maintainer']);
  const provider = topic(version === '1.0.0' ? ID.oldProvider : ID.newProvider, version === '1.0.0' ? 'Earlier notice provider' : 'Replacement notice provider',
    version, 'The quote notice may be captured in Test or queued. The provider is named from the selected stage.', 'active');
  return { form, developer, provider };
};
const one = makeRelease('1.0.0'), two = makeRelease('2.0.0'), pending = makeRelease('3.0.0');
type Revision = ReturnType<typeof makeRelease>;
type Snapshot = { test: Revision; production: Revision; status: 'active' | 'off' | 'quarantined'; verified: boolean; searchAvailable: boolean; corruptedAsset?: boolean };
const pins = (r: Revision) => [pin(r.form), pin(r.provider)];
const same = (a: Pin, b: Pin) => a.publisher === b.publisher && a.id === b.id && a.version === b.version && a.digest === b.digest;

/** A deliberately small transport fixture in the shape of the versioned catalogue. The real
 * catalogue tests own the pin/activation/retention checks; this demonstrates current per-request
 * authorization, view projection and HTTP behaviour using its public read-only contract.
 */
class CatalogueFixture implements ReaderCatalogue<Context> {
  constructor(snapshot: Snapshot) { this.snapshot = snapshot; }
  readonly snapshot: Snapshot;
  private visible(context: Context): ManualTopic[] {
    if (this.snapshot.status !== 'active') return [core]; // Trusted host recovery only.
    const chosen = context.receiptRelease === RELEASE.one ? one : context.pending ? pending :
      context.stage === 'production' ? this.snapshot.production : this.snapshot.test;
    const state = context.receiptRelease ? 'retained' : context.pending ? 'pending' : 'active';
    const selected = [chosen.form, chosen.developer, chosen.provider].filter(t => context.grants.some(p => same(p, pin(t))) &&
      t.audience.some(a => context.audiences.includes(a))).map(t => ({ ...t, state, ...(context.receiptRelease ? { release: context.receiptRelease } : {}) } as ManualTopic));
    return [core, ...selected, ...(context.siteGrants.some(g => g.id === local.id && g.digest === local.digest) &&
      local.audience.some(a => context.audiences.includes(a)) ? [local] : [])];
  }
  read(context: Context, id: string): ManualTopic | undefined {
    const found = this.visible(context).find(t => t.id === id);
    // The transport must whitelist fields, not serialize a host object wholesale.
    return found && { ...found, related: [], privateHostValue: 'PRIVATE_HOST_VALUE_DO_NOT_SERIALIZE' } as ManualTopic;
  }
  search(context: Context, query: string) {
    if (!this.snapshot.searchAvailable) {
      // Even a misbehaving disposable index cannot hand stale results through the unavailable branch.
      return { available: false, count: 77, hits: [{ ...one.developer, snippet: 'STALE_PRIVATE_INDEX_FRAGMENT' }] };
    }
    const hits = this.visible(context).filter(t => (t.title + ' ' + t.blocks.map(b => b.text).join(' ')).toLowerCase().includes(query.toLowerCase()))
      .map(t => ({ ...t, snippet: t.blocks[0]!.text.slice(0, 240), privateHostValue: 'PRIVATE_HOST_VALUE_DO_NOT_SERIALIZE' }));
    return { available: true, count: hits.length, hits };
  }
  related(context: Context, id: string): ManualSummary[] | undefined {
    const visible = this.visible(context);
    if (!visible.some(t => t.id === id)) return;
    if (id !== ID.form) return [];
    const links = new Set<string>([ID.oldProvider, ID.newProvider, ID.local, ID.developer]);
    return visible.filter(t => t.id !== id && links.has(t.id));
  }
  asset(context: Context, id: string, asset: string): ManualAsset | undefined {
    const visible = this.visible(context).find(t => t.id === id && t.assets.includes(asset));
    if (!visible) return;
    const good = Buffer.from('Synthetic attachment, exact version ' + visible.version);
    return { bytes: this.snapshot.corruptedAsset ? Buffer.from('unverified replacement') : good, digest: hash(good), contentType: 'text/plain; charset=utf-8' };
  }
}

type HTTPResult = { status: number; headers: Headers; text: string };
async function fixture(t: TestContext) {
  let snapshot: Snapshot = { test: one, production: one, status: 'active', verified: true, searchAvailable: true };
  const people: Record<string, Person> = {
    editor: { active: true, audiences: ['editor'], grants: [...pins(one), ...pins(two)], siteGrants: [{ id: local.id, digest: local.digest }], receipt: true },
    dev: { active: true, audiences: ['developer'], grants: [...pins(one), ...pins(two)], siteGrants: [], receipt: false },
    agent: { active: true, audiences: ['agent'], grants: [], siteGrants: [], receipt: false },
    owner: { active: true, audiences: ['editor', 'developer', 'maintainer'], grants: [...pins(one), ...pins(two), ...pins(pending)],
      siteGrants: [{ id: local.id, digest: local.digest }], receipt: true },
  };
  let opens = 0, origin = '';
  const host: ManualHost<Context> = {
    async withManual(request, selection: ManualSelection, read) {
      opens++;
      // This test double represents an existing session check: preferences never create a role or grant.
      const name = /^manual-test=([a-z]+)$/.exec(request.headers.cookie ?? '')?.[1], person = name && Object.hasOwn(people, name) ? people[name] : undefined;
      if (!person?.active) return { status: 'signed-out' };
      const stage = selection.stage ?? 'test', locale = selection.locale ?? 'en';
      if (!['test', 'production'].includes(stage) || selection.audience && !person.audiences.includes(selection.audience) ||
          selection.receipt && (!person.receipt || selection.receipt !== 'receipt-one' || stage !== 'test') ||
          selection.pending && (!person.audiences.includes('maintainer') || stage !== 'test')) return { status: 'denied' };
      if (!snapshot.verified) throw new Error('PRIVATE_UNVERIFIED_HOST_EXCEPTION');
      const scope = { stage, locale, ...(selection.audience ? { audience: selection.audience } : {}), ...(selection.receipt ? { receipt: selection.receipt } : {}),
        ...(selection.pending ? { pending: true as const } : {}) };
      const context: Context = { site: 'demo', stage, locale, audiences: selection.audience ? [selection.audience] : [...person.audiences],
        grants: [...person.grants], siteGrants: [...person.siteGrants], ...(selection.receipt ? { receiptRelease: RELEASE.one } : {}),
        ...(selection.pending ? { pending: true } : {}) };
      return { status: 'allowed', value: read({ catalogue: new CatalogueFixture(snapshot), context, scope }) };
    },
  };
  const server = createServer((req, res) => void installationManual(req, res, origin, host).then(owned => {
    if (!owned) res.writeHead(404).end('not a manual route');
  }, () => res.writeHead(500).end()));
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const get = async (path: string, who: string | null = 'editor', options: { method?: string; headers?: Record<string, string> } = {}): Promise<HTTPResult> => {
    const response = await fetch(origin + path, { redirect: 'manual', method: options.method ?? 'GET',
      headers: { ...(who ? { cookie: 'manual-test=' + who } : {}), ...options.headers } });
    return { status: response.status, headers: response.headers, text: await response.text() };
  };
  return { origin, people, opens: () => opens, get, change: (next: Partial<Snapshot>) => { snapshot = { ...snapshot, ...next }; } };
}
const at = (route: string, parameters: Record<string, string>) => route + '?' + new URLSearchParams(parameters);
const read = (id: string, extra: Record<string, string> = {}) => at('/docs/api/read', { id, ...extra });
const page = (id: string, extra: Record<string, string> = {}) => at('/docs/topic', { id, ...extra });
const asset = (extra: Record<string, string> = {}) => at('/docs/asset', { id: ID.form, asset: 'notice-example', ...extra });
const search = (q: string, extra: Record<string, string> = {}) => at('/docs/api/search', { q, ...extra });
const related = (id = ID.form, extra: Record<string, string> = {}) => at('/docs/api/related', { id, ...extra });
function privateResponse(result: HTTPResult) {
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(result.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.match(result.headers.get('content-security-policy')!, /default-src 'none';.*form-action 'self';.*frame-ancestors 'none'/);
  assert.equal(result.headers.get('etag'), null);
}

test('the same-origin native manual has no public shell or private index and uses escaped, scoped results', async t => {
  const f = await fixture(t);
  for (const path of ['/docs', page(ID.form), search('quote'), read(ID.form), related(), asset()]) {
    const result = await f.get(path, null); assert.equal(result.status, 401); privateResponse(result);
    assert.doesNotMatch(result.text, /Forms quote help|PRIVATE_|notice-example|Earlier notice provider/);
  }
  const home = await f.get('/docs?q=quote'); assert.equal(home.status, 200); privateResponse(home);
  assert.match(home.text, /<h1>Installation manual<\/h1>/); assert.match(home.text, /<label for="query">Search this manual/);
  assert.match(home.text, /Forms quote help|Earlier notice provider/);
  assert.match(home.text, /Local quote runbook/); assert.doesNotMatch(home.text, /PRIVATE_DEVELOPER|PRIVATE_HOST_VALUE|<script|https?:\/\//);
  const found = await f.get(search('quote')); assert.equal(found.status, 200); privateResponse(found);
  const hits = JSON.parse(found.text); assert.equal(hits.count, 3); assert.deepEqual(hits.hits.map((h: ManualSummary) => h.id), [ID.form, ID.oldProvider, ID.local]);
  assert.doesNotMatch(found.text, /PRIVATE_DEVELOPER|PRIVATE_HOST_VALUE|grants/);
  const dev = await f.get(search('quote'), 'dev'); assert.equal(dev.status, 200); assert.match(dev.text, /PRIVATE_DEVELOPER_TITLE/); assert.doesNotMatch(dev.text, /PRIVATE_LOCAL/);
  const agent = await f.get(search('quote'), 'agent'); assert.deepEqual(JSON.parse(agent.text), { available: true, count: 0, hits: [] });
  assert.equal((await f.get(read(ID.developer))).status, 404);
  assert.equal((await f.get(read(ID.developer, { audience: 'developer' }))).status, 404, 'a requested audience is not a new grant');
  const article = await f.get(page(ID.form)); assert.equal(article.status, 200); privateResponse(article);
  assert.match(article.text, /Installed version · 1.0.0 · en/);
  assert.match(article.text, /<h2>Read the notice first<\/h2>/);
  assert.match(article.text, /<pre><code>&#60;script&#62;/); assert.doesNotMatch(article.text, /<script|<img|href="https?:\/\//);
  assert.match(article.text, /Related guides/); assert.match(article.text, /Download notice-example/);
  const rel = await f.get(related()); assert.deepEqual(JSON.parse(rel.text).related.map((r: ManualSummary) => r.id), [ID.oldProvider, ID.local]);
  const direct = JSON.parse((await f.get(read(ID.form))).text); assert.equal(direct.id, ID.form);
  assert.ok(direct.blocks.some((b: { kind: string }) => b.kind === 'code')); assert.ok(!Object.hasOwn(direct, 'privateHostValue'));
  const attachment = await f.get(asset()); assert.equal(attachment.status, 200); privateResponse(attachment);
  assert.equal(attachment.headers.get('content-type'), 'application/octet-stream'); assert.match(attachment.headers.get('content-disposition')!, /^attachment;/);
  assert.equal(attachment.text, 'Synthetic attachment, exact version 1.0.0'); assert.match(attachment.headers.get('content-security-policy')!, /sandbox/);
  const head = await f.get(page(ID.form), 'editor', { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(head.text, ''); privateResponse(head);
  const before = f.opens();
  for (const path of ['/docs?site=demo', '/docs?grants=everything', '/docs?receiptRelease=' + RELEASE.one, '/docs?pending=2',
    '/docs/api/read?id=' + encodeURIComponent(ID.form) + '&id=' + encodeURIComponent(ID.form), '/docs?q=' + 'a'.repeat(161), '/docs/api/read?id=../x']) {
    const bad = await f.get(path); assert.equal(bad.status, 400, path); privateResponse(bad);
  }
  assert.equal((await f.get('/docs', 'editor', { method: 'POST' })).status, 405);
  assert.equal((await f.get('/docs', 'editor', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await f.get('/docs', 'editor', { headers: { origin: 'https://example.invalid' } })).status, 403);
  assert.equal(f.opens(), before, 'unusable routes did not access the catalogue');
  assert.equal((await f.get('/docs-not-a-route')).text, 'not a manual route');
});

test('verified stage changes appear without restarting the reader, retained receipts stay exact and revoked links stop', async t => {
  const f = await fixture(t);
  assert.equal(JSON.parse((await f.get(read(ID.form))).text).version, '1.0.0');
  f.change({ test: two }); // New verified stage binding, same process and URL.
  assert.equal(JSON.parse((await f.get(read(ID.form), 'editor', { headers: { 'if-none-match': 'old' } })).text).version, '2.0.0');
  assert.equal(JSON.parse((await f.get(read(ID.form, { stage: 'production' }))).text).version, '1.0.0');
  assert.match((await f.get(related())).text, /Replacement notice provider/);
  assert.doesNotMatch((await f.get(related())).text, /Earlier notice provider/);
  const receipt = { receipt: 'receipt-one', stage: 'test' };
  const old = await f.get(page(ID.form, receipt)); assert.equal(old.status, 200); privateResponse(old);
  assert.match(old.text, /Retained version for this receipt or release · 1.0.0/); assert.match(old.text, /Receipt context/);
  assert.match(old.text, /Earlier notice provider/); assert.doesNotMatch(old.text, /Replacement notice provider/);
  assert.match(old.text, /receipt=receipt-one/);
  assert.equal(JSON.parse((await f.get(read(ID.form, receipt))).text).release, RELEASE.one);
  assert.equal((await f.get(asset(receipt))).text, 'Synthetic attachment, exact version 1.0.0');
  assert.equal((await f.get(read(ID.form, { receipt: 'forged' }))).status, 404);
  assert.equal((await f.get(read(ID.form, receipt), 'agent')).status, 404);
  assert.equal((await f.get(read(ID.form, { pending: '1' }))).status, 404);
  const preview = await f.get(read(ID.form, { pending: '1', audience: 'maintainer' }), 'owner');
  assert.equal(preview.status, 200); assert.equal(JSON.parse(preview.text).state, 'pending'); assert.equal(JSON.parse(preview.text).version, '3.0.0');
  assert.equal(JSON.parse((await f.get(read(ID.form))).text).version, '2.0.0', 'preview did not activate a version');
  f.people.editor!.grants = []; f.people.editor!.siteGrants = [];
  const unknown = await f.get(page('example/forms/missing/en'));
  for (const path of [page(ID.form), page(ID.form, receipt), page(ID.local)]) {
    const result = await f.get(path, 'editor', { headers: { 'if-modified-since': 'Wed, 01 Jan 2025 00:00:00 GMT', 'if-none-match': 'old' } });
    assert.equal(result.status, 404); privateResponse(result); assert.equal(result.text, unknown.text, 'missing and revoked topics look the same');
  }
  for (const path of [read(ID.form), related(), asset(), asset(receipt)]) {
    const result = await f.get(path); assert.equal(result.status, 404); privateResponse(result);
    assert.doesNotMatch(result.text, /Synthetic attachment|notice-example|Forms quote help/);
  }
  const empty = await f.get(search('quote')); assert.deepEqual(JSON.parse(empty.text), { available: true, count: 0, hits: [] });
  f.people.editor!.active = false;
  assert.equal((await f.get(page(ID.core))).status, 401, 'new request rechecks the session too');
});

test('search failure leaves direct guides readable, and disable/quarantine use only trusted recovery', async t => {
  const f = await fixture(t);
  f.change({ searchAvailable: false });
  const unavailable = await f.get(search('quote')); assert.equal(unavailable.status, 503); privateResponse(unavailable);
  assert.deepEqual(JSON.parse(unavailable.text), { available: false, count: 0, hits: [] });
  assert.doesNotMatch((await f.get('/docs?q=quote')).text, /STALE_PRIVATE_INDEX_FRAGMENT|PRIVATE_DEVELOPER/);
  assert.equal((await f.get(page(ID.form))).status, 200); assert.equal((await f.get(page(ID.core))).status, 200);
  f.change({ corruptedAsset: true });
  assert.equal((await f.get(asset())).status, 404, 'unverified bytes are not served even from an otherwise permitted topic');
  f.change({ corruptedAsset: false, searchAvailable: true });
  for (const status of ['off', 'quarantined'] as const) {
    f.change({ status });
    assert.equal((await f.get(page(ID.form))).status, 404);
    assert.equal((await f.get(read(ID.form, { receipt: 'receipt-one' }))).status, 404);
    assert.equal((await f.get(asset())).status, 404);
    assert.equal((await f.get(related())).status, 404);
    const recovery = await f.get(page(ID.core)); assert.equal(recovery.status, 200); privateResponse(recovery);
    assert.match(recovery.text, /trusted recovery guide/);
    assert.doesNotMatch(recovery.text, /Earlier notice provider|PRIVATE_|notice-example|<script|form-action=.*send/);
    assert.deepEqual(JSON.parse((await f.get(search('quote'))).text), { available: true, count: 0, hits: [] });
  }
  f.change({ status: 'active', test: one });
  assert.equal((await f.get(page(ID.form))).status, 200);
  f.change({ verified: false });
  const failed = await f.get(page(ID.form)); assert.equal(failed.status, 503); privateResponse(failed);
  assert.match(failed.text, /restore a verified catalogue/); assert.doesNotMatch(failed.text, /PRIVATE_UNVERIFIED_HOST_EXCEPTION|Forms quote help/);
});
