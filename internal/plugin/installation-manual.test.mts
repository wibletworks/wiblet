import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, cp, rm, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ManualCatalogue, manualBlocks, manualGuideRevision, type ManualContext, type ManualPin, type ManualPackageSlot,
  type ManualStage, type ReviewedGuide, type PackageGuideReview } from './installation-manual.mts';
import { installOff, lookPlugin, captureStoredPackage } from './store.mts';
const dir = await mkdtemp(join(tmpdir(), 'wiblet-manual-')); after(() => rm(dir, { recursive: true, force: true }));
const store = join(dir, 'store'); await mkdir(store, { mode: 0o700 });
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const text = (value: string) => Buffer.from(value);
const guide = (topic: string, title: string, body: string, audience: ReviewedGuide['audience'] = ['editor']): ReviewedGuide => ({
  topic, title, locale: 'en', audience, digest: hash(body), bytes: text(body), contracts: [], related: [], assets: []
});
async function copyPackage(name: string, source: string) {
  const path = join(dir, name); await cp(source, path, { recursive: true }); await chmod(path, 0o700);
  return path;
}
const forms = await copyPackage('forms', 'plugins/forms');
const resend = await copyPackage('resend', 'plugins/resend');
async function capture(path: string, label: string, useContracts: string[], buildContracts: string[], related: PackageGuideReview['topics'][number]['related'] = []) {
  const pin = await lookPlugin(path); await installOff(store, path, pin.digest);
  const files = (await captureStoredPackage(store, pin.digest)).files;
  const manifest = JSON.parse(files.get('plugin.json')!.toString());
  const [use, build] = manifest.guides;
  const review: PackageGuideReview = { pin, contract: 1, topics: [
    { path: use, topic: 'use', title: label + ' user manual', digest: hash(files.get(use)!), audience: ['editor', 'maintainer'], locale: 'en', contracts: useContracts, related, assets: [] },
    { path: build, topic: 'build', title: label + ' developer manual', digest: hash(files.get(build)!), audience: ['developer', 'agent'], locale: 'en', contracts: buildContracts, related: [], assets: [] }
  ] };
  return { pin, review, state: 'active' as const };
}
const F = await capture(forms, 'Forms', ['forms.read'], ['forms.send']);
assert.equal(F.pin.digest, 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd');
const R = await capture(resend, 'Resend', ['email.transactional@1'], ['email.transactional@1']);
assert.equal(R.pin.digest, 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8');
const core = { version: 'development', guides: [guide('recovery', 'Trusted recovery', '# Recovery\nAsk the operator to check the stage.')], contracts: [] };
const local = guide('runbook', 'Private site procedure', 'Private invented stage procedure');
local.assets.push({ id: 'steps', digest: hash('invented attachment'), bytes: text('invented attachment') });
const localGrant = { id: 'site/workshop/runbook/en', digest: manualGuideRevision('site/workshop', 'v1', local) };
const model = (release: string, packages: ManualPackageSlot[], stage = 'test'): ManualStage => ({
  site: 'workshop', stage, release: hash(release), packages, siteVersion: 'v1', siteGuides: [local], siteContracts: []
});
const ctx = (grants: ManualPin[] = [F.pin, R.pin], audience: ManualContext['audiences'] = ['editor'], stage = 'test'): ManualContext => ({
  site: 'workshop', stage, locale: 'en', audiences: audience, grants, siteGrants: [localGrant]
});
const formId = 'wiblet-works/forms/use/en', providerId = 'wiblet-works/resend/use/en';
async function apply(c: ManualCatalogue, m: ManualStage) { c.commit(await c.prepare(m)); }

test('real reviewed package bytes, stage-specific install and dynamic reader; no public/private index', async () => {
  const c = new ManualCatalogue(store, core);
  assert.equal(c.read(ctx(), formId), undefined);
  // Retaining off is not activation. No catalogue content before a trusted pointer swap.
  await apply(c, model('empty', [{ ...F, state: 'off' }]));
  assert.equal(c.search(ctx(), 'Forms').count, 0);
  const next = await c.prepare(model('forms', [F]));
  assert.equal(c.read(ctx(), formId), undefined);
  c.commit(next);
  const form = c.read(ctx(), formId)!;
  assert.equal(form.title, 'Forms user manual'); assert.equal(form.state, 'active'); assert.deepEqual(form.related, []);
  assert.ok(form.blocks.some(b => b.text.includes('receipt')));
  assert.ok(c.search(ctx(), 'receipt').hits.some(h => h.id === formId));
  assert.equal(c.read(ctx([], ['editor']), formId), undefined);
  assert.equal(c.search(ctx([], ['editor']), 'Forms').hits.some(h => h.id === formId), false);
  assert.equal(c.read(ctx([F.pin], ['developer']), formId), undefined);
  assert.equal(c.read(ctx([F.pin], ['agent']), 'wiblet-works/forms/build/en')?.state, 'active');
  assert.equal(c.read(ctx([F.pin], ['editor'], 'production'), formId), undefined);
  await apply(c, model('with-provider', [F, R]));
  assert.deepEqual(c.related(ctx(), formId), []);
  assert.deepEqual(c.related(ctx([F.pin]), formId), []);
  assert.equal(c.read(ctx([F.pin]), providerId), undefined);
  const a = c.asset(ctx(), localGrant.id, 'steps')!;
  assert.equal(Buffer.from(a.bytes).toString(), 'invented attachment'); a.bytes[0] = 0;
  assert.equal(Buffer.from(c.asset(ctx(), localGrant.id, 'steps')!.bytes).toString(), 'invented attachment');
  assert.equal(c.asset({ ...ctx(), siteGrants: [] }, localGrant.id, 'steps'), undefined);
  assert.equal(c.read({ ...ctx(), siteGrants: [] }, localGrant.id), undefined);
  assert.doesNotMatch(JSON.stringify(c.search({ ...ctx(), siteGrants: [] }, 'private site')), /Private site procedure|invented attachment/);
  assert.equal(c.read(ctx(), 'core/wiblet/recovery/en')?.state, 'core');
  assert.equal(c.read(ctx([], []), 'core/wiblet/recovery/en')?.state, 'core');
  assert.equal(c.read({ ...ctx(), site: 'elsewhere' }, localGrant.id), undefined);
  assert.equal(c.read({ ...ctx(), receiptRelease: hash('unknown') }, formId), undefined);
});

test('pending version, receipt retention, rollback, disable and quarantine do not expose ungranted guides', async () => {
  const p = await copyPackage('update', 'plugins/forms');
  const manifest = JSON.parse(await readFile(join(p, 'plugin.json'), 'utf8'));
  manifest.version = '9.0.0';
  await writeFile(join(p, 'plugin.json'), JSON.stringify(manifest));
  const use = manifest.guides[0]; await writeFile(join(p, use), '# Updated fictional guide\nNew synthetic words.');
  const U = await capture(p, 'Updated', ['forms.read'], ['forms.send']);
  const c = new ManualCatalogue(store, core);
  await apply(c, model('first', [F]));
  await apply(c, model('production-first', [F], 'production'));
  await apply(c, model('pending', [F, { ...U, state: 'pending' }]));
  assert.equal(c.read(ctx([F.pin, U.pin]), formId)?.version, F.pin.version);
  assert.throws(() => c.read({ ...ctx([U.pin]), pending: true }, formId), /manual.context/);
  const pending = { ...ctx([U.pin], ['maintainer']), pending: true };
  assert.equal(c.read(pending, formId)?.state, 'pending');
  await apply(c, model('updated', [U]));
  assert.equal(c.read(ctx([U.pin]), formId)?.version, U.pin.version);
  assert.equal(c.read(ctx([F.pin], ['editor'], 'production'), formId)?.version, F.pin.version);
  assert.equal(c.read(ctx([U.pin], ['editor'], 'production'), formId), undefined);
  const historic = { ...ctx([F.pin, U.pin]), receiptRelease: hash('first') };
  assert.equal(c.read(historic, formId)?.state, 'retained');
  assert.equal(c.read({ ...historic, grants: [U.pin] }, formId), undefined);
  await c.rollback('workshop', 'test', hash('first'), hash('updated'));
  assert.equal(c.read(ctx([F.pin]), formId)?.version, F.pin.version);
  c.close('workshop', 'test', F.pin, 'off', hash('first'));
  assert.equal(c.read(ctx([F.pin]), formId), undefined);
  assert.equal(c.read(historic, formId), undefined);
  assert.equal(c.read(ctx(), 'core/wiblet/recovery/en')?.state, 'core');
  await apply(c, model('reset', [F]));
  c.close('workshop', 'test', F.pin, 'quarantine', hash('reset'));
  assert.equal(c.search(ctx(), 'Forms').count, 0);
  await assert.rejects(c.rollback('workshop', 'test', hash('pending'), hash('reset')), /manual.rollback-quarantine/);
});

test('failed preparation, stale tokens, missing required links and index failure leave authorised direct reading intact', async () => {
  let index = true; const c = new ManualCatalogue(store, core, () => index);
  await apply(c, model('ready', [F]));
  const bad = structuredClone(F); bad.review.topics[0]!.digest = hash('changed');
  await assert.rejects(c.prepare(model('bad', [bad])), /manual.guide-digest/);
  const missing = structuredClone(F); missing.review.topics.pop();
  await assert.rejects(c.prepare(model('missing', [missing])), /manual.topics|manual.coverage/);
  const unlinked = structuredClone(F); unlinked.review.topics[0]!.related = [{topic: 'wiblet-works/resend/use/en'}];
  await assert.rejects(c.prepare(model('unlinked', [unlinked])), /manual.required-link/);
  const before = await c.prepare(model('old', [F]));
  await apply(c, model('new', [F, R]));
  assert.throws(() => c.commit(before), /manual.stale-preparation/);
  index = false;
  assert.deepEqual(c.search(ctx(), 'Forms'), { available: false, count: 0, hits: [] });
  assert.equal(c.read(ctx(), formId)?.state, 'active');
  c.close('workshop', 'test', R.pin, 'off', hash('new'));
  assert.equal(c.read(ctx(), providerId), undefined);
  assert.equal(c.read(ctx(), formId)?.state, 'active');
});

test('constrained text, inert fenced examples, no remote embeds or executable raw markup', () => {
  const blocks = manualBlocks(text('# Guide\n\n[Guide](https://example.test/secret)\n\n```html\n<script>never()</script>\n```'));
  assert.deepEqual(blocks.map(b => b.kind), ['heading', 'paragraph', 'code']);
  assert.doesNotMatch(blocks[1]!.text, /https:/); assert.equal(blocks[2]!.text, '<script>never()</script>');
  for (const value of ['<script>run()</script>', '![pixel](https://example.test/pixel)', '```\nnot closed', 'hidden\u0000'])
    assert.throws(() => manualBlocks(text(value)));
});

test('reviewed package documentation manifest and local assets are bound to captured immutable bytes', async () => {
  const p = await copyPackage('packaged-docs', 'plugins/forms');
  const manifest = JSON.parse(await readFile(join(p, 'plugin.json'), 'utf8')); manifest.version = '9.1.0';
  await writeFile(join(p, 'plugin.json'), JSON.stringify(manifest));
  const [use, build] = manifest.guides;
  const attachment = 'invented local steps'; await writeFile(join(p, 'steps.txt'), attachment);
  const topics: PackageGuideReview['topics'] = [
    { topic: 'use', title: 'Local packaged manual', locale: 'en', audience: ['editor'], path: use,
      digest: hash(await readFile(join(p, use))), contracts: ['forms.read'], related: [],
      assets: [{ id: 'steps', path: 'steps.txt', digest: hash(attachment) }] },
    { topic: 'build', title: 'Local build manual', locale: 'en', audience: ['developer'], path: build,
      digest: hash(await readFile(join(p, build))), contracts: ['forms.send'], related: [], assets: [] }
  ];
  const metadata = JSON.stringify({ contract: 1, topics }); await writeFile(join(p, 'manual.json'), metadata);
  const pin = await lookPlugin(p); await installOff(store, p, pin.digest);
  const slot: ManualPackageSlot = { pin, state: 'active', review: { pin, contract: 1, topics, manifestDigest: hash(metadata) } };
  const c = new ManualCatalogue(store, core);
  await apply(c, model('package-doc', [slot]));
  assert.equal(Buffer.from(c.asset(ctx([pin]), formId, 'steps')!.bytes).toString(), attachment);
  assert.equal(c.asset(ctx([]), formId, 'steps'), undefined);
  assert.equal(c.asset(ctx([pin], ['developer']), formId, 'steps'), undefined);
  assert.throws(() => c.asset(ctx([pin]), formId, '../steps'));
  const modified = structuredClone(slot); modified.review!.topics[0]!.title = 'Different metadata';
  await assert.rejects(c.prepare(model('modified', [modified])), /manual.metadata-reviewed/);
  const ignored = structuredClone(slot); delete ignored.review!.manifestDigest;
  await assert.rejects(c.prepare(model('ignored', [ignored])), /manual.metadata-digest/);
  // Change a retained file in our own disposable store. It must fail capture, never produce a fresh catalogue.
  const retained = join(store, 'off-' + pin.digest, 'steps.txt'); await chmod(retained, 0o600); await writeFile(retained, 'tampered'); await chmod(retained, 0o400);
  await assert.rejects(c.prepare(model('tampered', [slot])), /digest mismatch/i);
  // Previously prepared blocks are immutable snapshots; the host must quarantine on detected damage.
  c.close('workshop', 'test', pin, 'quarantine', hash('package-doc'));
  assert.equal(c.asset(ctx([pin]), formId, 'steps'), undefined);
  // Restore only this manufactured fixture after proving the refusal; later independent tests use the shared temporary store.
  await chmod(retained, 0o600); await writeFile(retained, attachment); await chmod(retained, 0o400);
});

test('quarantine survives unrelated snapshots and stale exact pins, locale fallback is visible', async () => {
  const c = new ManualCatalogue(store, core);
  await apply(c, model('one', [F]));
  c.close('workshop', 'test', F.pin, 'quarantine', hash('one'));
  await apply(c, model('two', [R]));
  await assert.rejects(c.prepare(model('three', [F])), /manual.quarantined-pin/);
  // The retained snapshot itself was closed. Rollback does not reopen it.
  await c.rollback('workshop', 'test', hash('one'), hash('two'));
  assert.equal(c.read(ctx(), formId), undefined);
  await c.rollback('workshop', 'test', hash('two'), hash('one'));
  assert.equal(c.read({ ...ctx(), receiptRelease: hash('one') }, formId), undefined);
  assert.equal(c.search({ ...ctx(), locale: 'en-au' }, 'Resend').hits[0]?.locale, 'en');
});


test('generic capability links require a current exact host provider selection and current reader grant', async () => {
  const p = await copyPackage('consumer', 'plugins/forms');
  const manifest = JSON.parse(await readFile(join(p, 'plugin.json'), 'utf8')); manifest.version = '9.2.0';
  manifest.settings = { office: { type: 'email', required: true } };
  manifest.uses = [{ service: 'email.transactional', major: 1, purpose: 'submission.notice', recipient: 'office', template: 'submission.notice.v1' }];
  await writeFile(join(p, 'plugin.json'), JSON.stringify(manifest));
  const consumer = await capture(p, 'Consumer', ['forms.read', 'email.transactional@1'], ['forms.send'],
    [{ capability: 'email.transactional@1', target: 'use', optional: true }]);
  const c = new ManualCatalogue(store, core); await apply(c, model('consumer-provider', [consumer, R]));
  const selection = { capability: 'email.transactional@1', pin: R.pin };
  assert.deepEqual(c.related(ctx([consumer.pin, R.pin]), formId), []);
  assert.equal(c.related({ ...ctx([consumer.pin, R.pin]), providers: [selection] }, formId)[0]?.id, providerId);
  assert.deepEqual(c.related({ ...ctx([consumer.pin]), providers: [selection] }, formId), []);
  assert.deepEqual(c.related({ ...ctx([consumer.pin, R.pin]), providers: [selection, selection] }, formId), []);
  assert.deepEqual(c.related({ ...ctx([consumer.pin, R.pin]), providers: [{ ...selection, pin: consumer.pin }] }, formId), []);
  c.close('workshop', 'test', R.pin, 'off', hash('consumer-provider'));
  assert.deepEqual(c.related({ ...ctx([consumer.pin, R.pin]), providers: [selection] }, formId), []);
});

test('explicit full reading audiences and exact local documentation revisions are not fixed person roles', async () => {
  const c = new ManualCatalogue(store, core); await apply(c, model('scope', [F, R]));
  const fullKey = ctx([F.pin, R.pin], ['editor', 'developer', 'agent', 'maintainer']);
  assert.equal(c.read(fullKey, formId)?.state, 'active');
  assert.equal(c.read(fullKey, 'wiblet-works/forms/build/en')?.state, 'active');
  assert.equal(c.read(fullKey, providerId)?.state, 'active');
  const restricted = { ...fullKey, audiences: ['agent' as const], grants: [F.pin], siteGrants: [] };
  assert.equal(c.read(restricted, formId), undefined);
  assert.equal(c.read(restricted, 'wiblet-works/forms/build/en')?.state, 'active');
  assert.equal(c.read(restricted, providerId), undefined);
  assert.equal(c.read(restricted, localGrant.id), undefined);
  assert.doesNotMatch(JSON.stringify(c.search(restricted, '')), /Forms user manual|Resend user manual|Private site procedure/);
  const replacement = model('new-local-title', [F, R]); replacement.siteGuides[0] = { ...local, title: 'New reviewed local title' };
  await apply(c, replacement);
  assert.equal(c.read(fullKey, localGrant.id), undefined); // same body bytes are not the same reviewed document
  const newlyGranted = { ...fullKey, siteGrants: [{ id: localGrant.id,
    digest: manualGuideRevision('site/workshop', 'v1', replacement.siteGuides[0]!) }] };
  assert.equal(c.read(newlyGranted, localGrant.id)?.title, 'New reviewed local title');
});
