import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Json } from '../../admin/src/contracts.ts';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { serveCopies } from '../../site/src/copies.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { allowOn, installedPublishing, openPublishing, openStages, setRunner, setStage } from '../src/releases/installed.ts';
import { updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// An installation with one test site and a history, whose template was updated between releases, and what stages make of it.
const work = mkdtempSync(join(tmpdir(), 'wiblet-stages-')), entry = join(work, 'main.ts'), folders = { delivery: join(work, 'delivery'), apart: { dev: join(work, 'one'), production: join(work, 'two') }, builds: join(work, 'designs') };
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const gallery = fileURLToPath(new URL('../../../projects/gallery', import.meta.url)), fixtures = JSON.parse(readFileSync(join(gallery, 'fixtures.json'), 'utf8'));
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic password 2' };
let state: Installation, on: Running, owner: string, show = '', ports: { dev: number; test: number; production: number }, waiting: Candidate, copies: Awaited<ReturnType<typeof serveCopies>>;
const sites: Awaited<ReturnType<typeof serveSite>>[] = [];

const ask = async (cookie: string, name: string, body: object = {}) => { const r = await on.http('POST', `/api/release/${name}`, { cookie, body }); assert.equal(r.status, 200, `${name}: ${r.text}`); return r.json; };
const url = (id: keyof typeof ports, path = '') => `http://127.0.0.1:${ports[id]}${path}`;
const visit = async (id: keyof typeof ports, path: string, cookie = '') => { const r = await fetch(url(id, path), { headers: { cookie }, redirect: 'manual' }); return { status: r.status, text: await r.text(), headers: r.headers }; };
const reviewer = async () => { const accounts = identityPool(state.database); try { return await addPerson(accounts, state.secret, kit); } finally { await accounts.end(); } };
const NONE = { open: [], elsewhere: [] };
const stages = (mode?: 'solo' | 'team', reach = {}) => openStages(state.database, folders, { dev: url('dev'), test: url('test'), production: url('production') }, mode, reviewer, reach);
async function save(cookie: string, change: { [fieldId: string]: Json }) {
  const path = `/api/exhibitions/${show}/draft`, now = (await on.http('GET', path, { cookie })).json.draft;
  assert.equal((await on.http('POST', path, { cookie, body: { draftId: show, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } })).json.status, 'saved');
}
async function freeze(cookie: string, id: string, body: { [fieldId: string]: Json }, more: object = {}): Promise<Candidate> {
  const { serving } = await ask(cookie, 'compare', { recordId: show, destinationId: id });
  const r = await ask(cookie, 'freeze', { operationId: randomUUID(), destinationId: id, expectedGeneration: serving.generation, note: '', changes: Object.entries(body).filter(([, v]) => v !== null && v !== '').map(([fieldId, value]) => ({ recordId: show, fieldId, value })), ...more });
  assert.equal(r.status, 'frozen', JSON.stringify(r));
  return (await ask(cookie, 'candidate', { candidateId: r.candidateId })).candidate;
}
const intent = (c: Candidate) => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: c.destination.id, expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
async function publish(cookie: string, c: Candidate) {
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(cookie, act, intent(c)), { status: 'applied' }, act);
  await ask(cookie, 'check', { candidateId: c.id, generation: c.base.generation + 1 });
  assert.equal((await ask(cookie, 'candidate', { candidateId: c.id })).candidate.activation.check.state, 'matched');
}
const enter = async (cookie: string, id: string) => { const { url: at } = await ask(cookie, 'visit', { destinationId: id }); const r = await fetch(at, { redirect: 'manual' }); assert.equal(r.status, 303); return r.headers.get('set-cookie')!.split(';')[0]!; };

before(async () => {
  ports = { dev: await freePort(), test: await freePort(), production: await freePort() };
  sites.push(await serveSite(join(folders.delivery, 'test'), ports.test));
  sites.push(copies = await serveCopies({ dev: join(folders.apart.dev, 'dev'), test: join(folders.delivery, 'test'), production: join(folders.apart.production, 'production') }, 0));
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders, {}, copies.origin) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada);
  await importSite(state.database, gallery);
  await openPublishing(state.database, folders, url('test'), 'solo', reviewer);
  show = (await on.http('POST', '/api/exhibitions', { cookie: owner, body: { title: 'Paper weather', operationId: randomUUID() } })).json.id;
  await save(owner, fixtures['paper-weather']);
  await publish(owner, await freeze(owner, 'test', fixtures['paper-weather']));
  // A newer template, which nothing published has yet.
  const next = join(work, 'next'); cpSync(gallery, next, { recursive: true });
  const file = join(next, 'template/components/page.ts'), code = readFileSync(file, 'utf8'), changed = code.replace('</title>', '</title><meta name="edition" content="second">');
  assert.notEqual(changed, code); writeFileSync(file, changed);
  const looked = await updateSite(state.database, next, { builds: folders.builds }) as { mark: string };
  assert.equal((await updateSite(state.database, next, { agreed: looked.mark, builds: folders.builds })).status, 'done');
  await save(owner, { title: 'Paper weather, later' });
  waiting = await freeze(owner, 'test', { title: 'Paper weather, later' });
  assert.deepEqual(await ask(owner, 'approve', intent(waiting)), { status: 'applied' });
});
after(async () => { await on?.stop(); await Promise.all(sites.map(s => s.stop())); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('until its operator adds stages, a test site from before them stays what it was', async () => {
  assert.equal((await visit('test', `/exhibitions/${show}`)).status, 200);
  assert.ok(!existsSync(join(folders.delivery, 'test/stage.json')));
  assert.deepEqual((await ask(owner, 'destinations')).map((d: { id: string }) => d.id), ['test']);
  assert.equal((await ask(owner, 'candidate', { candidateId: waiting.id })).candidate.approval.by, 'Ada Example');
  await assert.rejects(setStage(state.database, folders, 'test', { access: 'private' }), /has no stages yet/);
  assert.deepEqual(await ask(owner, 'visit', { destinationId: 'test' }), { url: url('test', '/') });
  assert.equal(await ask(owner, 'preview', { candidateId: waiting.id }), null, 'there is no key to let anyone in with');
});

test('stages keep its releases, history and address, make it private and end what was approved, without a restart', async () => {
  const page = (await visit('test', `/exhibitions/${show}`)).text, history = (await ask(owner, 'history', { destinationId: 'test' })).releases;
  assert.deepEqual(await stages(), { mode: 'solo', added: ['Development', 'Production'], moved: [], arranged: ['Development', 'Production'], empty: [], ajar: NONE });
  sites.push(await serveSite(join(folders.apart.dev, 'dev'), ports.dev), await serveSite(join(folders.apart.production, 'production'), ports.production));
  assert.deepEqual((await ask(owner, 'destinations')).map((d: any) => [d.id, d.url, d.alone]), [['test', url('test'), true], ['dev', url('dev'), true], ['production', url('production'), true]]);
  assert.deepEqual((await ask(owner, 'history', { destinationId: 'test' })).releases, history);
  assert.equal((await visit('test', `/exhibitions/${show}`)).status, 401);
  assert.equal((await visit('test', `/exhibitions/${show}`, await enter(owner, 'test'))).text, page);
  assert.equal((await visit('production', '/')).status, 200); assert.equal((await visit('production', '/')).headers.get('x-wiblet-release'), 'p-0');
  // The same by an ordinary link, for whoever is signed in.
  const link = await on.http('GET', '/open/test', { cookie: owner });
  assert.equal(link.status, 303); assert.ok(link.headers.location.startsWith(url('test', '/-/enter?t=')));
  assert.equal((await fetch(link.headers.location, { redirect: 'manual' })).status, 303);
  assert.equal((await on.http('GET', '/open/production', { cookie: owner })).headers.location, url('production', '/'));
  assert.equal((await on.http('GET', '/open/test')).headers.location, '/workbench/');
  assert.equal((await on.http('GET', '/open/elsewhere', { cookie: owner })).status, 404);
  assert.equal((await on.http('GET', '/open/test', { cookie: owner, 'sec-fetch-site': 'cross-site' })).status, 403);
  const { candidate } = await ask(owner, 'candidate', { candidateId: waiting.id });
  assert.deepEqual([candidate.digest, candidate.approval, candidate.approvalEnded], [waiting.digest, null, 'The review rules changed after this was approved.']);
  await publish(owner, candidate);

  // Repeating it changes nothing that is there.
  const next = await freeze(owner, 'test', {}, { design: (await ask(owner, 'compare', { recordId: show, destinationId: 'test' })).design.next });
  assert.deepEqual(await ask(owner, 'approve', intent(next)), { status: 'applied' });
  for (const word of [undefined, 'solo'] as const) assert.deepEqual(await stages(word), { mode: 'solo', added: [], moved: [], arranged: [], empty: [], ajar: NONE });
  assert.ok((await ask(owner, 'candidate', { candidateId: next.id })).candidate.approval);
});

test('each stage has its own version of the site’s design', async () => {
  const design = (await ask(owner, 'compare', { recordId: show, destinationId: 'test' })).design;
  // Production begins with the design the site has now. Test still serves the one from before the update.
  await publish(owner, await freeze(owner, 'production', fixtures['paper-weather']));
  assert.match((await visit('production', `/exhibitions/${show}`)).text, /content="second"/);
  assert.doesNotMatch((await visit('test', `/exhibitions/${show}`, await enter(owner, 'test'))).text, /content="second"/);
  await publish(owner, await freeze(owner, 'test', { title: 'Paper weather, on Test' }));
  assert.doesNotMatch((await visit('test', `/exhibitions/${show}`, await enter(owner, 'test'))).text, /content="second"/);
  assert.match((await visit('production', `/exhibitions/${show}`)).text, /<h1[^>]*>Paper weather<\/h1>/);
  assert.ok(design.next && design.live !== design.next);
});

test('its operator can open a stage, name who may do what there, and is told of one that isn’t private yet', async () => {
  assert.deepEqual(await setStage(state.database, folders, 'test', { access: 'open' }), { label: 'Test site', changed: true, ajar: NONE });
  assert.equal((await visit('test', '/exhibitions')).status, 200);
  await stages('solo');
  assert.equal((await visit('test', '/exhibitions')).status, 200, 'what someone chose stays');
  // A program that doesn’t know the file goes on showing pages.
  const old = createServer((_, res) => { res.end('pages'); }); await new Promise<void>(ok => old.listen(0, '127.0.0.1', ok));
  const reach = { test: `http://127.0.0.1:${(old.address() as { port: number }).port}` };
  assert.deepEqual(await setStage(state.database, folders, 'test', { access: 'private' }, reach), { label: 'Test site', changed: true, ajar: { open: ['Test site'], elsewhere: [] } });
  assert.deepEqual(await stages('solo', reach), { mode: 'solo', added: [], moved: [], arranged: [], empty: [], ajar: { open: ['Test site'], elsewhere: [] } });
  old.close();
  assert.deepEqual(await setStage(state.database, folders, 'test', { access: 'private' }), { label: 'Test site', changed: false, ajar: NONE });
  await assert.rejects(setStage(state.database, folders, 'dev', { after: 'test' }), /Only Production can come after another stage/);
  await assert.rejects(setStage(state.database, folders, 'test', { together: false }), /Only Production can be approved together with another stage/);
  await assert.rejects(setStage(state.database, folders, 'dev', { front: 'http://127.0.0.1:9' }), /Development is private, so nothing may stand in front/);
  await assert.rejects(setStage(state.database, folders, 'live', { access: 'open' }), /no stage called live. Use dev, test, production/);

  assert.deepEqual((await stages('team')).arranged, ['Development', 'Test site', 'Production']);
  const theirs = await on.signIn(kit), may = async () => Object.fromEntries((await ask(theirs, 'destinations')).map((d: any) => [d.id, d.may.join()]));
  assert.deepEqual(await may(), { test: 'approve,publish', dev: 'approve,publish', production: 'approve,publish' });
  assert.deepEqual(await allowOn(state.database, folders, 'Kit@example.test', 'production', ['approve']), { name: 'Kit Example', label: 'Production' });
  assert.deepEqual(await may(), { test: 'approve,publish', dev: 'approve,publish', production: 'approve' });
  // Neither running it again nor moving a stage to another port gives back what was taken away, or lets the owner approve their own work.
  const from = ports.dev; ports.dev = await freePort();
  assert.deepEqual([(await stages()).moved, (await stages('team')).arranged], [['Development'], []]);
  ports.dev = from; await stages();
  assert.deepEqual(await may(), { test: 'approve,publish', dev: 'approve,publish', production: 'approve' });
  assert.deepEqual((await ask(owner, 'destinations')).map((d: any) => d.may.join()), ['prepare', 'prepare', 'prepare']);
  await allowOn(state.database, folders, kit.email, 'production', []);
  assert.deepEqual(await may(), { test: 'approve,publish', dev: 'approve,publish' });
  // Nobody has a part there now, as when adding the stages was cut short. It is said, and one word gives the parts out again.
  await allowOn(state.database, folders, ada.email, 'production', []);
  const said = await stages();
  assert.deepEqual([said.arranged, said.empty], [[], ['Production']]);
  assert.deepEqual((await stages('team')).arranged, ['Production']); assert.equal((await may()).production, 'approve,publish');
  // The command for one test site would have let the owner approve alone again.
  await assert.rejects(openPublishing(state.database, folders, url('test'), 'solo', reviewer), /This site has stages/);
  assert.equal((await ask(owner, 'destinations'))[0].may.join(), 'prepare');
  rmSync(join(folders.apart.dev, 'dev/stage.json'));
  assert.equal((await visit('dev', '/')).status, 500);
  assert.deepEqual((await stages()).ajar, NONE); assert.equal((await visit('dev', '/')).status, 401, 'put right');
  await assert.rejects(allowOn(state.database, folders, 'nobody@example.test', 'test', []), /Nobody here signs in as nobody@example\.test/);
});

test('a site’s update drops a field, Production still serves the design from before it and is corrected, and Test’s work still comes across', async () => {
  await stages('solo');
  const bringing = async (more: object = {}) => {
    const b = await ask(owner, 'between', { from: 'test', to: 'production' });
    return [b, await ask(owner, 'bring', { operationId: randomUUID(), from: 'test', to: 'production', releaseId: b.from.releaseId, expectedGeneration: b.to.generation, choices: [], drops: b.drops.map((d: any) => d.fieldId), removes: b.removes.map((r: any) => r.path), note: '', ...more })];
  };
  const copy = async (r: any) => { assert.equal(r.status, 'frozen', JSON.stringify(r)); return (await ask(owner, 'candidate', { candidateId: r.candidateId })).candidate; };
  // Everything Test has goes to Production, room and all.
  const [first, r] = await bringing({ choices: (await ask(owner, 'between', { from: 'test', to: 'production' })).choose.map((l: any) => ({ recordId: l.recordId, fieldId: l.fieldId, take: 'source' })) });
  assert.ok(first.design); await publish(owner, await copy(r));
  assert.match((await visit('production', `/exhibitions/${show}`)).text, /class="room"[^>]*>\w/);

  const next = join(work, 'smaller'), at = (path: string) => join(next, path);
  cpSync(gallery, next, { recursive: true });
  const project = JSON.parse(readFileSync(at('wiblet.json'), 'utf8')), all = JSON.parse(readFileSync(at('fixtures.json'), 'utf8'));
  project.schema.fields = project.schema.fields.filter((f: { id: string }) => f.id !== 'room');
  for (const body of Object.values(all) as any[]) delete body.room;
  writeFileSync(at('wiblet.json'), JSON.stringify(project)); writeFileSync(at('fixtures.json'), JSON.stringify(all));
  writeFileSync(at('template/site.ts'), readFileSync(at('template/site.ts'), 'utf8').replace(/<p class="room"[^]*?<\/p>/, ''));
  const looked = await updateSite(state.database, next, { builds: folders.builds }) as { mark: string };
  assert.equal((await updateSite(state.database, next, { agreed: looked.mark, builds: folders.builds })).status, 'done');

  await publish(owner, await freeze(owner, 'test', {}, { design: (await ask(owner, 'compare', { recordId: show, destinationId: 'test' })).design.next }));
  // The correction goes out under the old design, which still shows the room.
  await publish(owner, await freeze(owner, 'production', { closes: '2027-09-30' }));
  assert.match((await visit('production', `/exhibitions/${show}`)).text, /class="room"/);

  const [b, unseen] = await bringing({ drops: [] });
  assert.deepEqual([b.kept.map((l: any) => l.fieldId), b.design.verdict, b.drops.map((d: any) => d.fieldId), b.wrong], [['closes'], 'goes', ['room'], []]);
  assert.match(unseen.message, /no place for Room, which Production shows now/);
  const c = await copy((await bringing())[1]);
  await publish(owner, c);
  const page = (await visit('production', `/exhibitions/${show}`)).text;
  assert.match(page, /30 September/); assert.doesNotMatch(page, /class="room"/);
});

test('people have their job on every stage, the operator can make an exception, and who approves is chosen for each', async () => {
  const people = async (change: object) => { const r = await on.http('POST', '/api/people', { cookie: owner, body: { operationId: randomUUID(), change } }); assert.equal(r.json.status, 'saved', r.text); return r.json; };
  const bo = { name: 'Bo Example', email: 'bo@example.test', password: 'synthetic password 3' };
  const join = async () => { const { link } = await people({ do: 'invite', name: bo.name, email: bo.email, jobs: ['reviewer'] }); assert.equal((await on.http('POST', '/api/join', { body: { code: link.code, password: bo.password } })).status, 201); return on.signIn(bo); };
  const settings = async () => (await on.http('GET', '/api/settings', { cookie: owner })).json.destinations, choose = async (destination: string, independent: boolean) => people({ do: 'approval', destination, version: (await settings()).find((d: any) => d.id === destination).version, independent });
  await stages('solo');
  const theirs = await join(), id = (await on.http('GET', '/api/people', { cookie: owner })).json.people.find((p: any) => p.email === bo.email).id;
  const may = async (cookie = theirs) => Object.fromEntries((await ask(cookie, 'destinations')).map((d: any) => [d.id, d.may.join()])), both = 'approve,publish', all = 'prepare,approve,publish';
  assert.deepEqual(await may(), { test: both, dev: both, production: both });
  await allowOn(state.database, folders, bo.email, 'production', []);
  assert.deepEqual(await may(), { test: both, dev: both });
  assert.deepEqual((await settings()).map((d: any) => [d.id, d.independent, d.others]), [['dev', false, [bo.name]], ['test', false, [bo.name]], ['production', false, []]]);
  // Choosing for one stage touches no other, and neither gives back what the operator took.
  await choose('test', true); await choose('dev', true); await choose('dev', false); await stages();
  assert.deepEqual([(await settings()).map((d: any) => d.independent), await may(), await may(owner)], [[false, true, false], { test: both, dev: both }, { test: all, dev: all, production: all }]);
  // Another word sets all three afresh. Whoever loses a right there loses the page they have open, and a job is no reason to.
  await allowOn(state.database, folders, bo.email, 'dev', ['prepare', 'approve', 'publish']);
  const [open, spare] = [await enter(theirs, 'dev'), await enter(theirs, 'test')];
  assert.equal((await visit('dev', '/', open)).status, 200);
  assert.deepEqual((await stages('team')).arranged, ['Development', 'Test site', 'Production']);
  assert.deepEqual(await may(), { test: both, dev: both, production: both });
  assert.deepEqual([(await visit('dev', '/', open)).status, (await visit('test', '/', spare)).status], [401, 401]);
  await stages('solo');
  const kept = await enter(theirs, 'dev'); await stages('solo'); assert.equal((await visit('dev', '/', kept)).status, 200);
  // A private stage tells an owner without a part in it nothing either.
  await allowOn(state.database, folders, ada.email, 'dev', []);
  assert.deepEqual((await settings()).map((d: any) => d.id), ['test', 'production']);
  assert.equal((await on.http('POST', '/api/people', { cookie: owner, body: { operationId: randomUUID(), change: { do: 'approval', destination: 'dev', version: 1, independent: false } } })).json.status, 'stale');
  await stages('team'); await stages('solo');
  await people({ do: 'remove', person: id });
  assert.equal((await on.http('GET', '/open/dev', { cookie: theirs })).headers.location, '/workbench/');
});

test('another address is another version of the terms, and a folder left half-changed is put right when the server starts', async () => {
  await stages('solo');
  await save(owner, { title: 'Paper weather, moved' });
  const c = await freeze(owner, 'production', { title: 'Paper weather, moved' });
  assert.deepEqual(await ask(owner, 'approve', intent(c)), { status: 'applied' });
  const before = ports.production; ports.production = await freePort();
  await stages('solo');
  assert.equal((await ask(owner, 'destinations'))[2].url, url('production'));
  const { candidate } = await ask(owner, 'candidate', { candidateId: c.id });
  assert.equal(candidate.approval, null);
  assert.match((await ask(owner, 'approve', intent(candidate))).message, /another address since this copy was made/);
  ports.production = before; await stages('solo');

  rmSync(join(folders.apart.dev, 'dev/stage.json'));
  writeFileSync(join(folders.delivery, 'test/stage.json'), readFileSync(join(folders.apart.production, 'production/stage.json')));
  assert.equal((await visit('test', '/exhibitions')).status, 200, 'the wrong file lies there');
  await on.stop(); on = await run(state, entry, { publishing: installedPublishing(folders, {}, copies.origin) });
  for (let i = 0; i < 40 && (await visit('test', '/exhibitions')).status !== 401; i++) await new Promise(r => setTimeout(r, 100)); // Nobody has asked for anything.
  assert.equal((await visit('test', '/exhibitions')).status, 401);
  owner = await on.signIn(ada);
  assert.equal((await visit('dev', '/exhibitions', await enter(owner, 'dev'))).status, 200);
});

test('its operator can have Production wait for a check, with a runner that gets a token once', async () => {
  const needs = async () => (await on.admin.query("SELECT body -> 'needs' AS n FROM releases.terms WHERE destination = 'production' ORDER BY version DESC LIMIT 1")).rows[0].n;
  await assert.rejects(setStage(state.database, folders, 'test', { need: { 'phone-controls': '1' } }), /Only Production can wait for a report/);
  for (const need of [{ 'Phone controls': '1' }, { phone: '' }]) await assert.rejects(setStage(state.database, folders, 'production', { need }), /Give the name of a check/);
  assert.equal((await setStage(state.database, folders, 'production', { need: { 'phone-controls': '1' } })).changed, true);
  assert.equal((await setStage(state.database, folders, 'production', { need: { 'phone-controls': '1' } })).changed, false);
  await setStage(state.database, folders, 'production', { need: { links: 'a.2' } }); await setStage(state.database, folders, 'production', { need: { 'phone-controls': '2' } });
  assert.deepEqual(await needs(), { links: 'a.2', 'phone-controls': '2' });
  await stages(); assert.deepEqual(await needs(), { links: 'a.2', 'phone-controls': '2' }, 'adding stages again leaves it');

  const token = (await setRunner(state.database, 'links'))!, waiting = () => on.http('POST', '/api/runner/waiting', { body: {}, origin: null, authorization: `Bearer ${token}` });
  assert.deepEqual([(await waiting()).status, (await waiting()).json.check], [200, 'links']);
  await assert.rejects(setRunner(state.database, 'links'), /already, and its token isn’t kept here/); await assert.rejects(setRunner(state.database, 'Links'), /in small letters/);
  assert.equal(await setRunner(state.database, 'links', true), null); await assert.rejects(setRunner(state.database, 'links', true), /There is no runner called links/);
  assert.equal((await waiting()).status, 401);
  assert.equal((await setStage(state.database, folders, 'production', { needs: null })).changed, true); assert.equal(await needs(), null);
});

test('a copy opens as whole pages by an ordinary link, and what is left of one that ended goes when the server starts', async () => {
  await save(owner, { title: 'Paper weather, as a copy' });
  const c = await freeze(owner, 'production', { title: 'Paper weather, as a copy' }), link = `/open/copy/${c.id}`;
  const enterCopy = async () => { const r = await on.http('GET', link, { cookie: owner }); assert.equal(r.status, 303); const got = await fetch(r.headers.location, { redirect: 'manual' }); assert.equal(got.status, 303); return got.headers.get('set-cookie')!.split(';')[0]!; };
  const page = (cookie: string) => fetch(`${copies.origin}/exhibitions/${show}`, { headers: { cookie } }), cookie = await enterCopy();
  assert.match(await (await page(cookie)).text(), /Paper weather, as a copy/); assert.doesNotMatch((await visit('production', `/exhibitions/${show}`)).text, /as a copy/);
  assert.equal((await on.http('GET', link)).headers.location, '/workbench/');
  assert.equal((await on.http('GET', link, { cookie: owner, 'sec-fetch-site': 'cross-site' })).status, 403);
  for (const path of ['/open/copy/c-999', '/open/copy', '/open/copy/']) assert.equal((await on.http('GET', path, { cookie: owner })).status, 404, path);
  assert.match((await on.http('GET', '/open/copy/c-999', { cookie: owner })).text, /no copy here that you can open/);

  // Taking a right away with the command ends it, though this stage is open to anyone.
  const theirs = readdirSync(join(folders.apart.production, 'production/copies'));
  await allowOn(state.database, folders, ada.email, 'production', ['prepare', 'approve']);
  assert.equal((await page(cookie)).status, 401); assert.equal((await visit('production', '/')).status, 200);
  const again = await enterCopy();
  assert.equal((await page(again)).status, 200);
  assert.deepEqual(await ask(owner, 'end-preview', { candidateId: c.id }), {});
  assert.equal((await page(again)).status, 401);
  mkdirSync(join(folders.apart.production, 'production/copies', theirs[0]!, 'files'), { recursive: true }); // As if it had not been removed.
  await on.stop(); on = await run(state, entry, { publishing: installedPublishing(folders, {}, copies.origin) });
  const left = () => readdirSync(join(folders.apart.production, 'production/copies'));
  for (let i = 0; i < 40 && left().length; i++) await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(left(), []);
});
