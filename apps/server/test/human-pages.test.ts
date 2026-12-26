// The page checks of a private Test release for a signed-in owner: real PostgreSQL, sessions, release history and approvals, over an invented site.
// The parser is a stand-in, so nothing here says how a browser reads a page. ../browser/test-seo.rehearsal.ts does.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import type { RecordSchema } from '../../admin/src/contracts.ts';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { draftGateway } from '../../../internal/persistence/gateway.ts';
import { writeDelivery } from '../../../internal/publishing/delivery.ts';
import { adminPool, draftsHost, draftsPool, SignedOut } from '../src/database.ts';
import type { Session } from '../src/identity.ts';
import { establish } from '../src/installation.ts';
import { buildDesign } from '../src/releases/design.ts';
import { releases, type Publishing } from '../src/releases/gateway.ts';
import { addDestination, allowReleasing } from '../src/releases/setup.ts';
import { humanSeo, humanSeoRequest } from '../src/seo/human-pages.ts';
import type { SeoReview } from '../src/seo/installed-seo.ts';
import type { PageParser } from '../src/seo/approved-pages.ts';
import { privateTestRegistration } from '../src/seo/postgres-test.ts';
import { reviewTestRelease } from '../src/seo/test-release.ts';
import { bare, stopDatabase } from './installation-kit.ts';

const SITE = 'gallery', INSTALLATION = 'example', ORIGIN = 'http://127.0.0.1:4100', FIELDS = ['title', 'address', 'summary', 'choice'];
const schema: RecordSchema = { label: 'Page', titleField: 'title', fields: FIELDS.map(id => ({ id, label: id, type: 'text' as const })) };
const jo: Session = { id: 's-jo', actor: 'jo', name: 'Jo' }, kit: Session = { id: 's-kit', actor: 'kit', name: 'Kit' }, folder = mkdtempSync(join(tmpdir(), 'wiblet-human-seo-'));
const one = (html: string, what: RegExp) => [...html.matchAll(what)].map(m => m[1]!);
const parse: PageParser = async html => ({ titles: one(html, /<title>([^<]*)/g), descriptions: one(html, /name="description" content="([^"]*)/g), preferred: [], noindex: html.includes('noindex'), restricted: false,
  links: one(html, /<a href="([^"]*)/g), imagesWithoutAlt: 0, structured: 0, invalidJson: 0, images: [], headings: 1, language: true });

let admin: Pool, drafts: Pool, publishing: Publishing, review: SeoReview, seo: ReturnType<typeof humanSeo>, receipts = 0, n = 0;
const op = () => `op-${++n}`, as = (actor: string) => releases(draftsHost(drafts, async () => {}), { actor, name: actor }, SITE, publishing);
const signIn = (s: Session) => admin.query(`INSERT INTO identity.session (id, token, "userId", "expiresAt", "createdAt", "updatedAt") VALUES ($1, $1, $2, now() + interval '1 hour', now(), now()) ON CONFLICT DO NOTHING`, [s.id, s.actor]);
/** What the drafts have, approved by someone else and made live on Test. */
async function release() {
  const home = draftGateway(draftsHost(drafts, async () => {}), 'jo', SITE), now = await home.read('home'), live = (await publishing.delivery.live())!; assert.equal(now.status, 'ok');
  const compared = (await as('jo').compare({ destinationId: 'test' }))!, made = await as('jo').freeze({ operationId: op(), destinationId: 'test', expectedGeneration: live.generation, note: '', changes: compared.differences.map(d => ({ recordId: d.recordId, fieldId: d.fieldId, value: d.draft })) });
  assert.equal(made.status, 'frozen', JSON.stringify(made));
  const said = await as('kit').candidate((made as { candidateId: string }).candidateId) as { candidate: Candidate }, c = said.candidate;
  const intent = () => ({ operationId: op(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: live.generation, policyVersion: c.policyVersion });
  assert.deepEqual(await as('kit').approve(intent()), { status: 'applied' }); assert.deepEqual(await as('kit').activate(intent()), { status: 'applied' });
}
const sessions = new Map([['jo', jo], ['kit', kit]]);
const identity = { current: async (headers: Headers) => sessions.get(headers.get('cookie') ?? '') ?? null };
const ask = (what: string, input: unknown, revision: string, more: { [header: string]: string | null } = {}) => {
  const headers = new Headers(); for (const [k, v] of Object.entries({ origin: ORIGIN, cookie: 'jo', 'content-type': 'application/json', 'x-seo-revision': revision, ...more })) if (v !== null) headers.set(k, v);
  return humanSeoRequest(identity, seo, ORIGIN, new Request(ORIGIN + what, { method: 'POST', headers }), JSON.stringify(input));
};
const where = (release: string) => ({ installation: INSTALLATION, site: SITE, workspace: 'main', stage: 'test', destination: 'test', release });
const PAGES = '/api/release/seo-pages', whole = (release: string) => ({ ...where(release), limit: 20, cursor: null });

before(async () => {
  const installation = await bare(); await establish(installation);
  const database = installation.database; admin = adminPool(database); drafts = draftsPool(database);
  await admin.query(`INSERT INTO installation.sites (id, name, digest, schema, template) VALUES ($1, 'Gallery', $2, $3, 'export {}')`, [SITE, 'a'.repeat(64), schema]);
  for (const person of ['jo', 'kit', 'ana']) await admin.query(`INSERT INTO identity."user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $1, $1 || '@example.test', true, now(), now())`, [person]);
  await admin.query('INSERT INTO site_owners VALUES ($1, $2)', [SITE, 'jo']); await signIn(jo); await signIn(kit);
  const builds = join(folder, 'builds'), delivery = join(folder, 'test'), design = await buildDesign(fileURLToPath(new URL('../browser/test-seo-design.ts', import.meta.url)), builds);
  await addDestination(database, SITE, { id: 'test', label: 'Test', url: 'http://127.0.0.1:4999' }, delivery, design, { access: 'private', search: false });
  await allowReleasing(database, SITE, 'test', 'jo', ['prepare']); await allowReleasing(database, SITE, 'test', 'kit', ['approve', 'publish']);
  publishing = { destination: 'test', delivery: writeDelivery(delivery), builds, design, schema, folder: delivery };
  await admin.query('SELECT create_draft($1, $2, $3::text[])', [SITE, 'home', FIELDS]);
  await admin.query(`INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, 'home', w.who, w.act, f FROM (VALUES ('jo', 'read'), ('jo', 'save'), ('kit', 'read')) w(who, act), unnest($2::text[]) f ON CONFLICT DO NOTHING`, [SITE, FIELDS]);
  const home = draftGateway(draftsHost(drafts, async () => {}), 'jo', SITE);
  assert.equal((await home.save({ draftId: 'home', operationId: op(), baseRevision: (await home.read('home') as any).draft.revision, body: { title: 'Gallery', address: '/', summary: null, choice: 'inherit' } })).status, 'saved');
  await release();
  const route = (await admin.query('SELECT draft FROM site_drafts WHERE site = $1 AND name = $2', [SITE, 'home'])).rows[0].draft, control = new AbortController();
  const held = privateTestRegistration({ installation: INSTALLATION, site: SITE, publishing, design: design.id, signal: control.signal, current: async () => true, record: async () => { receipts++; },
    rules: [{ route, draft: 'home', path: '/', field: 'description', column: 'summary', modeColumn: 'choice', addressColumn: 'address' }] });
  review = reviewTestRelease(held.runtime(null as never).release, parse, control.signal);
  seo = humanSeo({ pool: drafts, installation: INSTALLATION, site: async () => SITE, review });
});
after(async () => { await Promise.all([admin?.end(), drafts?.end()]); stopDatabase(); rmSync(folder, { recursive: true, force: true }); });

test('an owner is offered the release on Test and what they may write, without a receipt', async () => {
  const offer = (await seo.offer(jo))!;
  assert.deepEqual({ ...offer, revision: '' }, { revision: '', installation: INSTALLATION, release: 't-1', fields: [{ path: '/', field: 'description' }] });
  assert.deepEqual(await seo.offer(jo), offer, 'and it stays the same'); assert.equal(receipts, 0);
  assert.equal(await seo.offer(kit), undefined, 'a reviewer who doesn’t own the site');
});

test('each request answers only this session, with the revision it was offered', async () => {
  const { revision } = (await seo.offer(jo))!, r = await ask(PAGES, whole('t-1'), revision); assert.equal(r.status, 200);
  assert.deepEqual((r.answer as any).pages.map((p: any) => [p.path, p.description]), [['/', 'Current exhibition'], ['/visit', 'Plan your visit']]); assert.equal(receipts, 1);
  for (const [what, input] of [['/api/seo/audit', { ...where('t-1'), path: '/' }], ['/api/seo/site-audit', { ...whole('t-1'), issue: 'all', priority: 'all', prefix: '/' }], ['/api/seo/inspect', { ...where('t-1'), path: '/', field: 'description' }]] as const)
    assert.equal(((await ask(what, input, revision)).answer as any).status, 'ok', what);
  const refused = { status: 403, answer: { error: 'denied' } }, kept = receipts;
  for (const more of [{ cookie: 'kit' }, { 'x-seo-revision': 'f'.repeat(64) }, { 'x-seo-revision': null }, { origin: 'http://elsewhere.test' }, { origin: null }, { authorization: 'Bearer x' }, { 'content-type': 'text/plain' }]) assert.deepEqual(await ask(PAGES, whole('t-1'), revision, more), refused, JSON.stringify(more));
  assert.deepEqual(await ask('/api/seo/publish', {}, revision), refused); await assert.rejects(ask(PAGES, whole('t-1'), revision, { cookie: null }), SignedOut);
  for (const input of [{ ...whole('t-1'), actor: 'kit' }, { ...whole('t-1'), site: 'other' }, { ...whole('t-1'), stage: 'production', destination: 'production', release: 'p-1' }, { ...whole('t-9') }]) assert.notEqual(((await ask(PAGES, input, revision)).answer as any).status, 'ok', JSON.stringify(input));
  assert.equal(receipts, kept, 'nothing refused was recorded as read');
});

test('a saved draft keeps the revision, and the next release ends it', async () => {
  const { revision } = (await seo.offer(jo))!, field = { ...where('t-1'), path: '/', field: 'description' }, was = (await ask('/api/seo/inspect', field, revision)).answer as any;
  const edit = { ...field, expected: was.result.revision, operationId: 'one', mode: 'override', value: 'Tides and banks' }, saved = await ask('/api/seo/edit', edit, revision);
  assert.equal((saved.answer as any).status, 'ok'); assert.deepEqual(await ask('/api/seo/edit', edit, revision), saved, 'the same one again'); assert.equal(((await ask('/api/seo/edit', { ...edit, operationId: 'two' }, revision)).answer as any).status, 'conflict');
  assert.equal((await seo.offer(jo))!.revision, revision); assert.equal(((await ask('/api/seo/audit', { ...where('t-1'), path: '/' }, revision)).answer as any).result.description, 'Current exhibition');
  await release();
  assert.equal((await ask(PAGES, whole('t-1'), revision)).status, 403);
  const next = (await seo.offer(jo))!; assert.equal(next.release, 't-2'); assert.notEqual(next.revision, revision);
  assert.equal(((await ask('/api/seo/audit', { ...where('t-2'), path: '/' }, next.revision)).answer as any).result.description, 'Tides and banks');
});

test('another session of the same person and another run of the server have revisions of their own', async () => {
  const second: Session = { ...jo, id: 's-jo-2' }; await signIn(second); sessions.set('second', second);
  const mine = (await seo.offer(jo))!.revision, theirs = (await seo.offer(second))!.revision; assert.notEqual(mine, theirs);
  assert.equal((await ask(PAGES, whole('t-2'), mine, { cookie: 'second' })).status, 403);
  assert.notEqual((await humanSeo({ pool: drafts, installation: INSTALLATION, site: async () => SITE, review }).offer(jo))!.revision, mine);
});

test('losing the site or the session ends the offer and every request at once', async () => {
  const { revision } = (await seo.offer(jo))!;
  await admin.query('DELETE FROM site_owners WHERE site = $1 AND actor = $2', [SITE, 'jo']);
  assert.equal(await seo.offer(jo), undefined); assert.equal((await ask(PAGES, whole('t-2'), revision)).status, 403);
  await admin.query('INSERT INTO site_owners VALUES ($1, $2)', [SITE, 'jo']); assert.ok(await seo.offer(jo));
  await admin.query('DELETE FROM identity.session WHERE id = $1', [jo.id]);
  await assert.rejects(seo.offer(jo), SignedOut); await assert.rejects(ask(PAGES, whole('t-2'), revision), SignedOut);
});
