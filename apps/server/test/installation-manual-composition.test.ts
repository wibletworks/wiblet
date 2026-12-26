import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { cp, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ManualCatalogue, manualGuideRevision, type ManualContext, type ManualPackageSlot, type ManualPin, type ManualStage,
  type PackageGuideReview, type ReviewedGuide } from '../../../internal/plugin/installation-manual.mts';
import { installOff, lookPlugin } from '../../../internal/plugin/store.mts';
import { installationManual, type Audience, type ManualHost } from '../src/installation-manual-reader.ts';

// Compose the actual verified package catalogue with the actual native HTTP reader. Only the
// identity/registry binding is a synthetic session fixture; no plugin runtime, mail, DB or remote call.
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const ID = { forms: 'wiblet-works/forms/use/en', build: 'wiblet-works/forms/build/en', provider: 'wiblet-works/resend/use/en',
  core: 'core/wiblet/recovery/en', runbook: 'site/workshop/runbook/en' };
const capability = 'email.transactional@1';
const oldRelease = hash('test-first'), newRelease = hash('test-second'), productionRelease = hash('production-first');
const body = (label: string) => '# Quote email\n\n' + label + ' quote help. [External words](https://example.invalid/never)\n\n```html\n<script>never()</script>\n```';
const audiences: Audience[] = ['editor', 'developer', 'agent', 'maintainer'];
const guide = (id: string, title: string, text: string, audience: Audience[]): ReviewedGuide => ({
  topic: id, title, locale: 'en', audience, digest: hash(text), bytes: Buffer.from(text), contracts: [], related: [], assets: [],
});

async function installGuide(root: string, store: string, template: 'forms' | 'resend', version: string, label: string): Promise<ManualPackageSlot> {
  const path = join(root, template + '-' + version);
  await cp(fileURLToPath(new URL('../../../plugins/' + template + '/', import.meta.url)), path, { recursive: true });
  await chmod(path, 0o700);
  const file = join(path, 'plugin.json'), manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.version = version;
  if (template === 'forms') {
    manifest.settings = { office: { type: 'email', required: true } };
    manifest.uses = [{ service: 'email.transactional', major: 1, purpose: 'submission.notice', recipient: 'office', template: 'submission.notice.v1' }];
  }
  await writeFile(file, JSON.stringify(manifest));
  const [use, build] = manifest.guides;
  const userText = body(label), developerText = label + ' synthetic developer contract. PRIVATE_DEVELOPER_TEXT_' + version;
  await writeFile(join(path, use), userText); await writeFile(join(path, build), developerText);
  const assetText = 'Exact synthetic attachment ' + version;
  if (template === 'forms') await writeFile(join(path, 'steps.txt'), assetText);
  const topics: PackageGuideReview['topics'] = [
    { topic: 'use', path: use, locale: 'en', title: label + ' guide', audience: ['editor', 'maintainer'], digest: hash(userText),
      contracts: template === 'forms' ? ['forms.read', capability] : [capability],
      related: template === 'forms' ? [{ capability, target: 'use', optional: true }, { topic: ID.runbook, optional: true }] : [],
      assets: template === 'forms' ? [{ id: 'steps', path: 'steps.txt', digest: hash(assetText) }] : [] },
    { topic: 'build', path: build, locale: 'en', title: label + ' developer guide', audience: ['developer', 'agent'], digest: hash(developerText),
      contracts: template === 'forms' ? ['forms.send'] : [capability], related: [], assets: [] },
  ];
  const metadata = JSON.stringify({ contract: 1, topics });
  await writeFile(join(path, 'manual.json'), metadata);
  const pin = await lookPlugin(path); await installOff(store, path, pin.digest);
  return { pin, state: 'active', review: { pin, contract: 1, topics, manifestDigest: hash(metadata) } };
}
type Actor = { active: boolean; audiences: Audience[]; grants: ManualPin[]; siteGrants: { id: string; digest: string }[]; canReadReceipt: boolean };
async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'wiblet-manual-http-composition-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = join(dir, 'store'); await mkdir(store, { mode: 0o700 });
  const form1 = await installGuide(dir, store, 'forms', '9.0.1', 'First Forms');
  const form2 = await installGuide(dir, store, 'forms', '9.0.2', 'Second Forms');
  const provider1 = await installGuide(dir, store, 'resend', '9.0.1', 'First provider');
  const provider2 = await installGuide(dir, store, 'resend', '9.0.2', 'Replacement provider');
  const core = guide('recovery', 'Trusted recovery guide', '# Recovery\nAsk the operator to restore the verified stage. No action from this page.', ['editor']);
  const site1 = guide('runbook', 'Private workshop runbook', 'Private local quote procedure.', ['editor', 'maintainer']);
  const site2 = { ...site1, title: 'Updated private runbook' }; // Same bytes, newly reviewed metadata.
  const siteGrant = (g: ReviewedGuide) => ({ id: ID.runbook, digest: manualGuideRevision('site/workshop', 'v1', g) });
  let index = true;
  const catalogue = new ManualCatalogue(store, { version: 'development', guides: [core], contracts: [] }, () => index);
  const stage = (where: string, release: string, forms: ManualPackageSlot, provider: ManualPackageSlot, local: ReviewedGuide): ManualStage => ({
    site: 'workshop', stage: where, release, packages: [forms, provider], siteVersion: 'v1', siteGuides: [local], siteContracts: [],
  });
  const apply = async (stage: ManualStage) => catalogue.commit(await catalogue.prepare(stage));
  await apply(stage('test', oldRelease, form1, provider1, site1));
  await apply(stage('production', productionRelease, form1, provider1, site1));
  let selectedTest: ManualPin | undefined; // Installed is not configured.
  const all = [form1.pin, form2.pin, provider1.pin, provider2.pin];
  const actors: Record<string, Actor> = {
    editor: { active: true, audiences: ['editor'], grants: [...all], siteGrants: [siteGrant(site1)], canReadReceipt: true },
    full: { active: true, audiences: [...audiences], grants: [...all], siteGrants: [siteGrant(site1)], canReadReceipt: true },
    agent: { active: true, audiences: ['agent'], grants: [form1.pin, form2.pin], siteGrants: [], canReadReceipt: false },
  };
  let origin = '';
  // This fixture's selection is supplied by a trusted registry and current synthetic session, not the caller's query.
  const host: ManualHost<ManualContext> = {
    async withManual(request, selection, read) {
      const principal = /^manual-session=([a-z]+)$/.exec(request.headers.cookie ?? '')?.[1];
      const actor = principal && Object.hasOwn(actors, principal) ? actors[principal] : undefined;
      if (!actor?.active) return { status: 'signed-out' };
      const stage = selection.stage ?? 'test', locale = selection.locale ?? 'en';
      if (!['test', 'production'].includes(stage) || selection.audience && !actor.audiences.includes(selection.audience) || selection.pending ||
        selection.receipt && (!actor.canReadReceipt || selection.receipt !== 'old-test-receipt' || stage !== 'test')) return { status: 'denied' };
      const provider = selection.receipt ? provider1.pin : stage === 'production' ? provider1.pin : selectedTest;
      const context: ManualContext = {
        site: 'workshop', stage, locale, audiences: selection.audience ? [selection.audience] : [...actor.audiences],
        grants: [...actor.grants], siteGrants: [...actor.siteGrants], providers: provider ? [{ capability, pin: provider }] : [],
        ...(selection.receipt && { receiptRelease: oldRelease }),
      };
      return { status: 'allowed', value: read({ catalogue, context, scope: { stage, locale, ...(selection.audience ? { audience: selection.audience } : {}), ...(selection.receipt ? { receipt: selection.receipt } : {}) } }) };
    },
  };
  const server = createServer((req, res) => void installationManual(req, res, origin, host).then(handled => {
    if (!handled) res.writeHead(404).end();
  }));
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const get = async (path: string, actor = 'editor') => {
    const response = await fetch(origin + path, { headers: { cookie: 'manual-session=' + actor }, redirect: 'manual' });
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    return { status: response.status, text: await response.text() };
  };
  const prepare = () => catalogue.prepare(stage('test', newRelease, form2, provider2, site2));
  return { catalogue, get, actors, form1, form2, provider1, provider2,
    useFirstProvider: () => { selectedTest = provider1.pin; }, useReplacementProvider: () => { selectedTest = provider2.pin; }, prepare,
    commit: (token: object) => { catalogue.commit(token); selectedTest = provider2.pin; },
    grantNewSite: () => { actors.editor!.siteGrants = [siteGrant(site2)]; }, index: (ready: boolean) => { index = ready; } };
}
const path = (route: string, args: Record<string, string>) => route + '?' + new URLSearchParams(args);
const read = (id: string, extra: Record<string, string> = {}) => path('/docs/api/read', { id, ...extra });
const page = (id: string, extra: Record<string, string> = {}) => path('/docs/topic', { id, ...extra });
const search = (q: string, extra: Record<string, string> = {}) => path('/docs/api/search', { q, ...extra });
const related = (id = ID.forms, extra: Record<string, string> = {}) => path('/docs/api/related', { id, ...extra });
const asset = (extra: Record<string, string> = {}) => path('/docs/asset', { id: ID.forms, asset: 'steps', ...extra });

test('verified package catalogue and native reader agree on current stage, provider, receipt, local revision and access', async t => {
  const f = await fixture(t);
  const first = JSON.parse((await f.get(read(ID.forms))).text);
  assert.equal(first.version, f.form1.pin.version); assert.equal(first.state, 'active');
  assert.equal(first.related.some((r: { id: string }) => r.id === ID.provider), false, 'installing a provider is not binding it');
  assert.equal((await f.get(read(ID.runbook))).status, 200);
  const form = await f.get(page(ID.forms)); assert.equal(form.status, 200);
  assert.match(form.text, /<pre><code>&#60;script&#62;never\(\)/); assert.doesNotMatch(form.text, /<script|https:\/\/example\.invalid/);
  assert.equal((await f.get(asset())).text, 'Exact synthetic attachment ' + f.form1.pin.version);
  assert.equal((await f.get(read(ID.build))).status, 404);
  assert.equal((await f.get(read(ID.forms), 'agent')).status, 404);
  assert.equal((await f.get(read(ID.build), 'agent')).status, 200);
  assert.equal((await f.get(read(ID.provider), 'agent')).status, 404);
  assert.equal((await f.get(read(ID.runbook), 'agent')).status, 404);
  assert.doesNotMatch((await f.get(search(''), 'agent')).text, /Private workshop runbook|First provider guide|First Forms guide/);
  assert.equal((await f.get(read(ID.build, { audience: 'developer' }))).status, 404);
  assert.equal((await f.get(read(ID.build, { audience: 'developer' }), 'full')).status, 200);
  const fallback = JSON.parse((await f.get(search('quote', { locale: 'en-AU' }))).text);
  assert.ok(fallback.hits.some((h: { id: string; locale: string }) => h.id === ID.forms && h.locale === 'en'));

  f.useFirstProvider();
  assert.match((await f.get(related())).text, /First provider guide/);
  const prepared = await f.prepare();
  assert.equal(JSON.parse((await f.get(read(ID.forms))).text).version, f.form1.pin.version, 'prepared is not installed');
  f.commit(prepared); // Same server and stable URL, new verified pointer and approved provider selection.
  assert.equal(JSON.parse((await f.get(read(ID.forms))).text).version, f.form2.pin.version);
  assert.match((await f.get(related())).text, /Replacement provider guide/);
  assert.doesNotMatch((await f.get(related())).text, /First provider guide/);
  assert.equal(JSON.parse((await f.get(read(ID.forms, { stage: 'production' }))).text).version, f.form1.pin.version);
  assert.match((await f.get(related(ID.forms, { stage: 'production' }))).text, /First provider guide/);
  assert.equal((await f.get(read(ID.runbook))).status, 404, 'a new reviewed title requires its exact current grant');
  f.grantNewSite();
  assert.match((await f.get(read(ID.runbook))).text, /Updated private runbook/);
  const retained = { receipt: 'old-test-receipt' };
  const old = JSON.parse((await f.get(read(ID.forms, retained))).text);
  assert.equal(old.state, 'retained'); assert.equal(old.release, oldRelease); assert.equal(old.version, f.form1.pin.version);
  assert.match((await f.get(related(ID.forms, retained))).text, /First provider guide/);
  assert.match((await f.get(page(ID.forms, retained))).text, /Retained version for this receipt or release/);
  assert.equal((await f.get(asset(retained))).text, 'Exact synthetic attachment ' + f.form1.pin.version);
  assert.equal((await f.get(read(ID.forms, { receiptRelease: oldRelease }))).status, 400);

  // Revoke the exact retained pin while allowing the active version to remain readable.
  f.actors.editor!.grants = f.actors.editor!.grants.filter(p => p.digest !== f.form1.pin.digest);
  for (const endpoint of [read(ID.forms, retained), related(ID.forms, retained), asset(retained), page(ID.forms, retained)]) {
    const inaccessible = await f.get(endpoint); assert.equal(inaccessible.status, 404); assert.doesNotMatch(inaccessible.text, /First Forms guide|Exact synthetic attachment/);
  }
  assert.equal((await f.get(read(ID.forms))).status, 200);
  assert.doesNotMatch((await f.get(search('First Forms', retained))).text, /First Forms guide/);

  await f.catalogue.rollback('workshop', 'test', oldRelease, newRelease); f.useFirstProvider();
  const rolled = JSON.parse((await f.get(read(ID.forms), 'full')).text);
  assert.equal(rolled.version, f.form1.pin.version); assert.ok(rolled.contracts.includes('forms.read'));
  assert.match((await f.get(related(), 'full')).text, /First provider guide/);
  assert.equal((await f.get(read(ID.forms))).status, 404, 'rollback does not restore a revoked grant');
  await f.catalogue.rollback('workshop', 'test', newRelease, oldRelease); f.useReplacementProvider();
  assert.equal(JSON.parse((await f.get(read(ID.forms))).text).version, f.form2.pin.version);

  f.index(false);
  assert.deepEqual(JSON.parse((await f.get(search('quote'))).text), { available: false, count: 0, hits: [] });
  assert.equal((await f.get(page(ID.forms))).status, 200);
  f.catalogue.close('workshop', 'test', f.form2.pin, 'off', newRelease);
  assert.equal((await f.get(page(ID.forms))).status, 404); assert.equal((await f.get(asset())).status, 404);
  assert.match((await f.get(page(ID.core))).text, /Trusted recovery guide/);
  f.catalogue.close('workshop', 'test', f.form2.pin, 'quarantine', newRelease);
  assert.equal((await f.get(read(ID.forms))).status, 404); assert.equal((await f.get(related())).status, 404);
  assert.match((await f.get(page(ID.core))).text, /Trusted recovery guide/);
  assert.equal((await f.get(read(ID.forms, { stage: 'production' }), 'full')).status, 200);
});
