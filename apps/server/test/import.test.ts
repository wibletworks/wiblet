import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { Broken } from '../src/project.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

const work = mkdtempSync(join(tmpdir(), 'wiblet-import-')), entry = join(work, 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const gallery = fileURLToPath(new URL('../../../projects/gallery', import.meta.url));
let copies = 0;
function changed(file: string, from: string, to: string): string {
  const at = join(work, `site-${++copies}`);
  cpSync(gallery, at, { recursive: true });
  const was = readFileSync(join(at, file), 'utf8'), now = was.replaceAll(from, to);
  assert.notEqual(now, was);
  writeFileSync(join(at, file), now);
  return at;
}
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, bo = { ...ada, name: 'Bo Example', email: 'bo@example.test' };
let state: Installation, on: Running, owner: string, other: string;
before(async () => { state = await bare(); on = await run(state, entry); });
after(async () => { await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

/** Everything an import touches, or shouldn't. */
const TABLES = ['installation.sites', 'installation.plugins', 'drafts.link_targets', 'drafts.link_grants', 'drafts.link_fields', 'drafts.site_owners', 'drafts.draft_creators', 'drafts.drafts', 'drafts.site_drafts', 'drafts.draft_grants', 'drafts.edits', 'identity."user"'];
const counts = async () => Object.fromEntries(await Promise.all(TABLES.map(async t => [t, (await on.admin.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n])));
const nothing = Object.fromEntries(TABLES.map(t => [t, 0]));

test('nothing can be imported before someone owns the installation', async () => {
  await assert.rejects(importSite(state.database, gallery), /Claim it first/);
  assert.deepEqual(await counts(), nothing);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  const accounts = identityPool(state.database);
  try { await addPerson(accounts, state.secret, bo); } finally { await accounts.end(); }
  owner = await on.signIn(ada); other = await on.signIn(bo);
});

test('a project that fails its check is refused before anything is stored', async () => {
  for (const [at, says] of [
    [changed('template/site.ts', './components/cover.ts', './components/covr.ts'), /site\.ts:1:23: There is no \.\/components\/covr\.ts/],
    [changed('wiblet.json', '"type": "image"', '"type": "picture"'), /cover has no type/],
    [changed('template/components/dates.ts', 'until', "until ${(body.opens as string).length}"), /while it is empty/],
  ] as const) await assert.rejects(importSite(state.database, at), (e: Error) => e instanceof Broken && says.test(e.message));
  assert.deepEqual(await counts(), { ...nothing, 'identity."user"': 2 });
});

test('an import that stops part-way leaves nothing, and works when repeated', async () => {
  // The last thing it stores is refused, after everything else.
  await on.admin.query('ALTER TABLE installation.sites ADD CONSTRAINT stop_here CHECK (id IS NULL)');
  await assert.rejects(importSite(state.database, gallery), /stop_here/);
  assert.deepEqual(await counts(), { ...nothing, 'identity."user"': 2 });
  await on.admin.query('ALTER TABLE installation.sites DROP CONSTRAINT stop_here');
  assert.equal((await on.http('GET', '/api/installation', { cookie: owner })).json.site, null);
});

test('two imports at once store one site, which the running server then has', async () => {
  const both = await Promise.all([importSite(state.database, gallery), importSite(state.database, gallery)]);
  assert.deepEqual(both.map(r => r.already).sort(), [false, true]);
  const { digest, code } = both[0]!.project;
  assert.deepEqual(await counts(), { ...nothing, 'identity."user"': 2, 'installation.sites': 1, 'drafts.link_targets': 6, 'drafts.link_grants': 6, 'drafts.link_fields': 2, 'drafts.site_owners': 1, 'drafts.draft_creators': 1 });
  assert.deepEqual((await on.http('GET', '/api/installation', { cookie: owner })).json, { owner: true, site: { id: 'ninefold-yard', name: 'Ninefold Yard', digest }, collections: [{ id: 'exhibition', label: 'Exhibition', plural: 'Exhibitions', entries: 0 }], plugins: [], tool: 'pnpm wiblet' });
  const file = await on.http('GET', `/workbench/site/${digest}.js?1`, { cookie: owner });
  assert.deepEqual([file.status, file.text], [200, code]); assert.match(file.headers['content-type'], /^text\/plain/, 'no browser runs that as a script'); assert.equal(file.headers['x-content-type-options'], 'nosniff', 'nor makes one of it');
  assert.equal((await on.http('GET', `/workbench/site/${digest}.js`)).status, 401);
  assert.equal((await on.http('GET', `/workbench/site/${'0'.repeat(64)}.js`, { cookie: owner })).status, 404);
});

test('a site’s code gets a frame with nothing of the admin’s, and the admin’s own page can run none', async () => {
  const rules = (r: { headers: any }) => Object.fromEntries((r.headers['content-security-policy'] as string).split(';').map(rule => { const [name, ...values] = rule.trim().split(' '); return [name, values.join(' ')]; }));
  const frame = await on.http('GET', '/workbench/site-code'), script = /<script>(.*)<\/script>/s.exec(frame.text)![1]!, own = createHash('sha256').update(script).digest('base64');
  assert.equal(frame.status, 200); assert.match(frame.headers['content-type'], /^text\/html/); assert.equal(frame.headers['x-frame-options'], 'SAMEORIGIN');
  assert.deepEqual(rules(frame), { sandbox: 'allow-scripts', 'default-src': "'none'", 'script-src': `'sha256-${own}' blob:`, 'worker-src': 'blob:', 'base-uri': "'none'", 'form-action': "'none'", 'frame-ancestors': "'self'" }, 'nothing is loaded or sent, and only its own script runs with what that makes');
  assert.equal([...frame.text.matchAll(/<script/g)].length, 1); assert.ok(!frame.text.includes('Ninefold'), 'there is no site’s code in it');
  const page = rules(await on.http('GET', '/workbench/'));
  assert.deepEqual([page['default-src'], page['script-src'], page['worker-src'], page['connect-src'], page['frame-src'], page['frame-ancestors']], ["'none'", "'self' 'unsafe-inline'", "'none'", "'self'", "'self'", "'none'"], 'no blob:, data: or eval');
});

test('repeating it changes nothing, and neither newer files nor another site replace it', async () => {
  const before = await counts();
  assert.equal((await importSite(state.database, gallery)).already, true);
  await assert.rejects(importSite(state.database, changed('template/site.ts', 'one kettle', 'two kettles')), /is here already, from other files/);
  await assert.rejects(importSite(state.database, changed('wiblet.json', '"id": "ninefold-yard"', '"id": "elsewhere"')), /already has a site, Ninefold Yard \(ninefold-yard\)\. It can’t be replaced by/);
  assert.equal((await importSite(state.database, changed('fixtures.json', 'Paper weather', 'Paper rain'))).already, true, 'fixtures aren’t imported');
  assert.deepEqual(await counts(), before);
  for (const statement of ["UPDATE installation.sites SET template = 'x'", 'DELETE FROM installation.sites', 'TRUNCATE installation.sites']) await assert.rejects(on.admin.query(statement), /cannot be replaced/);
});

test('the owner creates an exhibition with the site’s own fields and choices', async () => {
  assert.deepEqual((await on.http('GET', '/api/exhibitions', { cookie: owner })).json, { entries: [] });
  const made = await on.http('POST', '/api/exhibitions', { cookie: owner, body: { title: 'Salt paper', operationId: 'first' } });
  assert.equal(made.status, 201);
  const at = `/api/exhibitions/${made.json.id}`, { draft } = (await on.http('GET', `${at}/draft`, { cookie: owner })).json;
  assert.deepEqual(draft.body, { title: 'Salt paper', artist: null, opens: null, closes: null, room: null, cover: null, summary: null });
  assert.deepEqual((await on.http('GET', `${at}/choices/artist`, { cookie: owner })).json.choices.map((c: any) => c.value), ['iris-calloway', 'oona-blyth', 'tomas-reve']);
  assert.match((await on.http('GET', `/api/pictures/${(await on.http('GET', `${at}/choices/cover`, { cookie: owner })).json.choices[0].value}`, { cookie: owner })).json.src, /^data:image\/svg\+xml;base64,/);
  const save = (operationId: string, body: object) => on.http('POST', `${at}/draft`, { cookie: owner, body: { draftId: made.json.id, operationId, baseRevision: 1, body: { ...draft.body, ...body } } });
  assert.deepEqual((await save('a', { artist: 'alex-lee' })).json, { status: 'invalid', issues: { artist: 'This isn’t available to you. Choose another.' } }, 'an artist of the local example is not one here');
  assert.deepEqual((await save('b', { artist: 'oona-blyth', room: 'Rope room', cover: { asset: 'lamp-window', alt: 'A lit window.' } })).json, { status: 'saved', revision: 2 });
  assert.equal((await on.http('GET', '/api/installation', { cookie: owner })).json.collections[0].entries, 1);
});

test('someone else gets no access from the import, and nobody can import over HTTP', async () => {
  assert.deepEqual((await on.http('GET', '/api/exhibitions', { cookie: other })).json, { entries: [] });
  assert.equal((await on.http('POST', '/api/exhibitions', { cookie: other, body: { title: 'x', operationId: 'x' } })).status, 403);
  const theirs = (await on.http('GET', '/api/installation', { cookie: other })).json;
  assert.deepEqual([theirs.owner, theirs.site.name, theirs.collections, theirs.plugins], [false, 'Ninefold Yard', undefined, undefined]);
  assert.deepEqual((await on.http('GET', '/api/schema', { cookie: other })).json.collections, [], 'nor what its fields are');
  for (const cookie of [owner, other]) for (const path of ['/api/import', '/api/installation', '/api/setup']) assert.equal((await on.http('POST', path, { cookie, body: { project: 'projects/gallery' } })).status, 404, path);
  const drafts = draftsPool(state.database);
  try { await assert.rejects(drafts.query("INSERT INTO installation.sites (id) VALUES ('x')"), /permission denied/); } finally { await drafts.end(); }
});

test('after a restart it is still there without the project’s folder', async () => {
  await on.stop();
  state = { ...state, established: true };
  on = await run(state, entry);
  const { site } = (await on.http('GET', '/api/installation', { cookie: owner })).json;
  assert.equal((await on.http('GET', `/workbench/site/${site.digest}.js`, { cookie: owner })).status, 200);
});
