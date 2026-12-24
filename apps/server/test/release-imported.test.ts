import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Json } from '../../admin/src/contracts.ts';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { addColleague } from '../src/colleague.ts';
import { identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { assemble, templateDesign, Unfit } from '../src/releases/design.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// An installation whose site was imported, published through the server its owner uses.
const work = mkdtempSync(join(tmpdir(), 'wiblet-imported-')), entry = join(work, 'main.ts'), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const gallery = fileURLToPath(new URL('../../../projects/gallery', import.meta.url)), fixtures = JSON.parse(readFileSync(join(gallery, 'fixtures.json'), 'utf8'));
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic password 2' };
let state: Installation, on: Running, site: Awaited<ReturnType<typeof serveSite>>, owner: string;

const ask = async (cookie: string, name: string, body: object = {}) => { const r = await on.http('POST', `/api/release/${name}`, { cookie, body }); assert.equal(r.status, 200, `${name}: ${r.text}`); return r.json; };
const visit = async (path: string) => { const r = await fetch(new URL(path, site.origin)); return { status: r.status, text: await r.text() }; };
const reviewer = async () => { const accounts = identityPool(state.database); try { return await addPerson(accounts, state.secret, kit); } finally { await accounts.end(); } };
const open = (mode: 'solo' | 'team') => openPublishing(state.database, folders, site.origin, mode, reviewer);
/** As someone fills in a new exhibition. */
async function exhibition(cookie: string, body: { [fieldId: string]: Json }): Promise<string> {
  const made = await on.http('POST', '/api/exhibitions', { cookie, body: { title: String(body.title), operationId: randomUUID() } });
  assert.equal(made.status, 201, made.text);
  await save(cookie, made.json.id, body);
  return made.json.id;
}
async function save(cookie: string, id: string, change: { [fieldId: string]: Json }) {
  const path = `/api/exhibitions/${id}/draft`, now = (await on.http('GET', path, { cookie })).json.draft;
  assert.equal((await on.http('POST', path, { cookie, body: { draftId: now.draftId ?? id, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } })).json.status, 'saved');
}
async function prepare(cookie: string, id: string, body: { [fieldId: string]: Json }): Promise<Candidate> {
  const { serving } = await ask(cookie, 'compare', { recordId: id, destinationId: 'test' });
  const r = await ask(cookie, 'freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', changes: Object.entries(body).filter(([, v]) => v !== null && v !== '').map(([fieldId, value]) => ({ recordId: id, fieldId, value })) });
  assert.equal(r.status, 'frozen', JSON.stringify(r));
  return (await ask(cookie, 'candidate', { candidateId: r.candidateId })).candidate;
}
const intent = (c: Candidate) => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion });

before(async () => {
  site = await serveSite(join(folders.delivery, 'test'), await freePort());
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders) });
});
after(async () => { await on?.stop(); await site?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('an installation publishes nothing until its operator says who may, and then without a restart', async () => {
  await assert.rejects(open('solo'), /Import one first/);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada);
  await importSite(state.database, gallery);
  assert.deepEqual(await ask(owner, 'destinations'), []);
  assert.equal((await visit('/')).status, 503);
  await open('solo');
  assert.deepEqual(await ask(owner, 'destinations'), [{ id: 'test', label: 'Test site', url: site.origin, may: ['prepare', 'approve', 'publish'], alone: true }]);
  assert.equal((await visit('/')).status, 200, 'the site’s own pages, with nothing in them yet');
  assert.doesNotMatch((await visit('/exhibitions')).text, /<li/);
});

let first = '';
test('its owner publishes an exhibition, and visitors get the site’s own page as it was approved', async () => {
  const body = fixtures['paper-weather'];
  first = await exhibition(owner, body);
  assert.equal((await visit(`/exhibitions/${first}`)).status, 404);
  const seen = await ask(owner, 'compare', { recordId: first, destinationId: 'test' });
  assert.equal(seen.alone, true); assert.ok(seen.differences.length > 5 && seen.differences.every((d: { mine?: true }) => d.mine), 'all of a new exhibition is its maker’s, the title it was made with too');
  const c = await prepare(owner, first, body);
  assert.deepEqual(c.pages.map(p => p.label).sort(), ['Exhibitions', 'Paper weather', 'Visit'], 'each record’s page goes by its title');
  assert.deepEqual(c.names, { artist: { 'iris-calloway': 'Iris Calloway' }, cover: { 'kite-field': 'Kite over a field' } });
  await save(owner, first, { title: 'Not this yet', artist: 'oona-blyth' });
  assert.deepEqual(await ask(owner, 'approve', intent(c)), { status: 'applied' });
  assert.deepEqual(await ask(owner, 'activate', intent(c)), { status: 'applied' });
  await ask(owner, 'check', { candidateId: c.id, generation: 1 });
  assert.equal((await ask(owner, 'candidate', { candidateId: c.id })).candidate.activation.check.state, 'matched');

  const { template } = (await on.admin.query('SELECT template FROM installation.sites')).rows[0], { render } = await import(`data:text/javascript;base64,${Buffer.from(template).toString('base64')}`);
  const shown = await visit(`/exhibitions/${first}`), src = /src="(\/media\/[0-9a-f]{64}\.svg)"/.exec(shown.text)![1]!;
  const labels: { [id: string]: { label: string; src?: string } } = { 'iris-calloway': { label: 'Iris Calloway' }, 'kite-field': { label: 'Kite over a field', src } };
  assert.equal(shown.text, render({ path: `/exhibitions/${first}`, records: { [first]: body }, purpose: 'public', look: (_: string, id: string) => labels[id]! }).html);
  assert.match(shown.text, /scale\(1\.8\)/); assert.doesNotMatch(shown.text, /data-wb-|Not this yet/);
  assert.equal((await visit(src)).text, readFileSync(join(gallery, 'pictures/kite-field.svg'), 'utf8'));
  const nowhere = await visit('/exhibitions/nothing');
  assert.deepEqual([nowhere.status, /Page not found/.test(nowhere.text)], [404, true]);
});

test('with a second person nobody approves their own work, and only an exhibition with a title goes out', async () => {
  await open('team');
  const second = await exhibition(owner, fixtures['second-hand-light']);
  const { serving, alone } = await ask(owner, 'compare', { recordId: second, destinationId: 'test' });
  assert.deepEqual([alone, (await ask(owner, 'destinations'))[0].alone], [undefined, undefined], 'and nobody is told they may do it alone');
  const untitled = await ask(owner, 'freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', changes: [{ recordId: second, fieldId: 'opens', value: '2027-05-29' }] });
  assert.equal(untitled.status, 'changed'); assert.match(untitled.message, /Title/);
  const c = await prepare(owner, second, fixtures['second-hand-light']);
  assert.deepEqual(await ask(owner, 'approve', intent(c)), { status: 'denied' });
  const theirs = await on.signIn(kit);
  assert.deepEqual(await ask(theirs, 'candidate', { candidateId: c.id }), { status: 'denied' }, 'an exhibition made since isn’t shared with them');
  await open('team');
  assert.deepEqual(await ask(theirs, 'approve', intent(c)), { status: 'applied' });
  await open('team'); // Repeating it ends nothing.
  assert.deepEqual(await ask(theirs, 'activate', intent(c)), { status: 'applied' });
  const list = (await visit('/exhibitions')).text;
  assert.ok(list.indexOf('Paper weather') < list.indexOf('Second-hand light'), 'the template’s own order');
  // Names come only with values someone may see.
  await on.admin.query("DELETE FROM drafts.link_grants WHERE id = 'oona-blyth' AND actor <> (SELECT owner FROM installation.installation)");
  assert.match(JSON.stringify(await ask(owner, 'compare', { recordId: first, destinationId: 'test' })), /Oona Blyth/);
  assert.doesNotMatch(JSON.stringify(await ask(theirs, 'compare', { recordId: first, destinationId: 'test' })), /oona/i);
  // The same Kit can edit too, once the operator says so.
  assert.equal(await addColleague(state.database, state.secret, 'ninefold-yard', kit), 2);
  await save(theirs, second, { room: 'Upper loft' });
  assert.deepEqual(await ask(theirs, 'approve', intent(await prepare(owner, second, { room: 'Upper loft' }))), { status: 'denied' });
});

test('after a restart it is all there, and a lost folder is said to be lost', async () => {
  await on.stop(); on = await run(state, entry, { publishing: installedPublishing(folders) }); owner = await on.signIn(ada);
  assert.equal((await ask(owner, 'history', { destinationId: 'test' })).releases.length, 2);
  renameSync(folders.delivery, `${folders.delivery}-away`);
  assert.equal((await on.http('POST', '/api/release/served', { cookie: owner, body: { recordId: first } })).status, 503);
  await assert.rejects(open('team'), /Put the folder back/);
  rmSync(folders.delivery, { recursive: true, force: true }); renameSync(`${folders.delivery}-away`, folders.delivery);
  assert.match(JSON.stringify(await ask(owner, 'served', { recordId: first })), /Paper weather/);
});

test('a template that stops says where, without quoting anyone, and one without a “not found” page gets a plain one', async () => {
  const schema = { label: 'Page', titleField: 'title', fields: [{ id: 'title', label: 'Title', type: 'text' as const }] };
  const built = (code: string) => templateDesign('small', schema, code, folders.builds), content = { records: { b: { title: 'Secret plan' }, a: { title: 'A' } }, links: {} }, none = async () => Buffer.alloc(0);
  const whole = "const page = words => ({ html: '<!doctype html><html><head></head><body>' + words + '</body></html>' });";
  await assert.rejects(assemble(await built(`export const pages = r => Object.keys(r).map(id => ({ path: '/' + id, label: 'Own' })); export const render = ({ records }) => { throw new Error(records.b.title); };`), content, none),
    (e: Error) => e instanceof Unfit && /stopped while drawing \/a\./.test(e.message) && !/Secret/.test(e.message));
  await assert.rejects(assemble(await built(`export const pages = r => { throw new Error(r.b.title); }; export const render = () => ({ html: '' });`), content, none), (e: Error) => e instanceof Unfit && /stopped while listing its pages\./.test(e.message) && !/Secret/.test(e.message));
  await assert.rejects(assemble(await built(`export const pages = () => [{ path: '/', label: 'Home' }]; export const render = () => ({});`), content, none), (e: Error) => e instanceof Unfit && /gave no page for \/\./.test(e.message));
  const plain = await assemble(await built(`${whole} export const pages = r => Object.keys(r).map(id => ({ path: '/' + id, label: 'Own' })); export const render = ({ path, records }) => { if (!records[path.slice(1)]) throw new Error('no'); return page(records[path.slice(1)].title); };`), content, none);
  assert.deepEqual(plain.manifest.pages.map(p => [p.path, p.label]), [['/a', 'A'], ['/b', 'Secret plan']], 'by ID, whatever order they were stored in');
  assert.match(String(plain.files.get(plain.manifest.missing)), /<h1>Page not found<\/h1>/);
});

test('a template that changes what it is given changes no content, and the order things were stored in changes nothing', async () => {
  const schema = { label: 'Page', titleField: 'title', fields: [{ id: 'title', label: 'Title', type: 'text' as const }, { id: 'note', label: 'Note', type: 'text' as const }] };
  const design = await templateDesign('small', schema, `export const pages = r => Object.keys(r).map(id => ({ path: '/' + id, label: 'Own' }));
    export const render = ({ path, records }) => { const b = records[path.slice(1)] ?? {}; b.title += '!'; b.note ||= 'Soon'; return { html: '<!doctype html><p>' + Object.entries(b) + '</p>' }; };`, folders.builds);
  const none = async () => Buffer.alloc(0), one = { records: { b: { title: 'B', note: null }, a: { title: 'A', note: 'Now' } }, links: {} }, before = JSON.stringify(one);
  const drawn = await assemble(design, one, none), again = await assemble(design, { records: { a: { note: 'Now', title: 'A' }, b: { note: null, title: 'B' } }, links: {} }, none);
  assert.equal(JSON.stringify(one), before);
  assert.equal(String(drawn.files.get(drawn.manifest.pages[1]!.file)), '<!doctype html><p>title,B!,note,Soon</p>');
  assert.equal(again.digest, drawn.digest);
});
