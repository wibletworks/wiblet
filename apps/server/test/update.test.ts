import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import type { Json } from '../../admin/src/contracts.ts';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { addColleague } from '../src/colleague.ts';
import { draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { establish, newClaimCode, Stop, type Installation } from '../src/installation.ts';
import { Broken } from '../src/project.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { planned, updateSite, type Updated } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { ARTIST, LINK } from './linked-world.ts';
import { png } from './picture-kit.ts';

// Quarry Steps on an installation that has been used: two people, artists its owner added, drafts, an agent, a release and a copy
// that waits. Then newer versions of the project are brought in while the server runs. Nothing is started again unless it says so.
const work = mkdtempSync(join(tmpdir(), 'wiblet-update-')), entry = join(work, 'main.ts'), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, SITE = 'quarry-steps';
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const quarry = fileURLToPath(new URL('../../../projects/quarry-steps', import.meta.url)), fixtures = JSON.parse(readFileSync(join(quarry, 'fixtures.json'), 'utf8'));
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic password 2' };
let state: Installation, on: Running, site: Awaited<ReturnType<typeof serveSite>>, pool: Pool, owner: string, theirs: string;

type Manifest = { [key: string]: any };
let versions = 0;
/** A copy of a project with its manifest, fixtures or template changed, as a developer would. */
function version(change: { manifest?: (m: Manifest) => void; fixtures?: (f: Manifest) => void; template?: (t: string) => string }, from = quarry): string {
  const at = join(work, `version-${++versions}`);
  cpSync(from, at, { recursive: true });
  const json = (file: string, edit?: (v: Manifest) => void) => { if (!edit) return; const v = JSON.parse(readFileSync(join(at, file), 'utf8')); edit(v); writeFileSync(join(at, file), JSON.stringify(v, null, 2)); };
  json('wiblet.json', change.manifest); json('fixtures.json', change.fixtures);
  if (change.template) {
    const files = ['site.ts', 'exhibitions.ts', 'pages.ts'].map(f => join(at, 'template', f)), was = files.map(f => readFileSync(f, 'utf8')), now = was.map(change.template);
    assert.notDeepEqual(now, was); files.forEach((f, i) => writeFileSync(f, now[i]!));
  }
  return at;
}
const field = (m: Manifest, id: string) => m.schema.fields.find((f: Manifest) => f.id === id);
const each = (f: Manifest, edit: (body: Manifest) => void) => { for (const body of Object.values(f)) edit(body); };
const update = (at: string, agreed?: string) => updateSite(state.database, at, { agreed, builds: folders.builds });
const shown = (r: Updated) => { assert.ok('plan' in r, r.status); return { text: planned(r.plan), mark: r.mark, status: r.status }; };
/** Looks first, then does it, as the operator would. Gives what it said. */
async function bring(at: string): Promise<string> { const { text, mark } = shown(await update(at)); assert.equal((await update(at, mark)).status, 'done'); return text; }

const ask = async (cookie: string, name: string, body: object = {}) => { const r = await on.http('POST', `/api/release/${name}`, { cookie, body }); assert.equal(r.status, 200, `${name}: ${r.text}`); return r.json; };
const visit = async (path: string) => { const r = await fetch(new URL(path, site.origin)); return { status: r.status, text: await r.text() }; };
const read = async (cookie: string, id: string) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie })).json.draft;
const send = async (cookie: string, id: string, now: any, change: { [fieldId: string]: Json }, operationId = randomUUID()) => (await on.http('POST', `/api/entries/${id}/draft`, { cookie, body: { draftId: id, operationId, baseRevision: now.revision, body: { ...now.body, ...change } } })).json;
const save = async (cookie: string, id: string, change: { [fieldId: string]: Json }) => { const r = await send(cookie, id, await read(cookie, id), change); assert.equal(r.status, 'saved', JSON.stringify(r)); };
async function make(cookie: string, collection: string, name: string, body: { [fieldId: string]: Json } = {}): Promise<string> {
  const made = await on.http('POST', `/api/collections/${collection}/entries`, { cookie, body: { title: name, operationId: randomUUID() } });
  assert.equal(made.status, 201, made.text);
  if (Object.keys(body).length) await save(cookie, made.json.id, body);
  return made.json.id;
}
const structure = async (change: object) => { const r = (await on.http('POST', '/api/schema', { cookie: owner, body: { operationId: randomUUID(), change } })).json; assert.equal(r.status, 'saved', JSON.stringify(r)); return r; };
const fieldsOf = async (cookie: string) => (await on.http('GET', '/api/schema', { cookie })).json.collections.find((c: any) => c.main).fields.map((f: any) => f.id);
async function freeze(cookie: string, changes: [string, string, Json][], design?: string) {
  const { serving } = await ask(cookie, 'compare', { recordId: 'any', destinationId: 'test' });
  return ask(cookie, 'freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', ...(design ? { design } : {}), changes: changes.map(([recordId, fieldId, value]) => ({ recordId, fieldId, value })) });
}
const copy = async (cookie: string, r: { status: string; candidateId: string }): Promise<Candidate> => { assert.equal(r.status, 'frozen', JSON.stringify(r)); return (await ask(cookie, 'candidate', { candidateId: r.candidateId })).candidate; };
const intent = (c: Candidate) => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
async function publish(r: { status: string; candidateId: string }): Promise<Candidate> {
  const c = await copy(theirs, r);
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(theirs, act, intent(c)), { status: 'applied' }, act);
  await ask(theirs, 'check', { candidateId: c.id, generation: c.base.generation + 1 });
  assert.equal((await ask(theirs, 'candidate', { candidateId: c.id })).candidate.activation.check.state, 'matched');
  return c;
}
const whole = (id: string, body: { [fieldId: string]: Json }) => Object.entries(body).map(([f, v]): [string, string, Json] => [id, f, v]);
/** Everything people made here, and who may do what. An update adds rights to new things and touches none of the rest. */
const MADE = ['drafts.edits', 'drafts.edit_requests', 'drafts.edit_schemas', 'drafts.entry_links', 'drafts.entry_collections', 'drafts.site_drafts', 'drafts.draft_fields', 'drafts.delegations', 'drafts.delegated_saves', 'drafts.site_owners', 'releases.candidates', 'releases.contents', 'releases.bundles', 'releases.approvals', 'releases.activations', 'releases.grants', 'identity."user"'];
const RIGHTS = ['drafts.draft_grants', 'drafts.link_grants', 'drafts.draft_creators', 'drafts.link_targets', 'drafts.link_fields', 'drafts.collections', 'drafts.collection_fields', 'drafts.schema_revisions', 'installation.sites', 'installation.site_versions'];
const rows = async (tables: string[]) => Object.fromEntries(await Promise.all(tables.map(async t => [t, (await on.admin.query(`SELECT coalesce(array_agg(t::text ORDER BY t::text), '{}') AS all FROM ${t} t`)).rows[0].all as string[]])));

let slow = '', rain = '', iris = '', token = '', waiting: Candidate;
before(async () => {
  site = await serveSite(join(folders.delivery, 'test'), await freePort());
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders) }); pool = draftsPool(state.database);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada);
  await assert.rejects(update(quarry), /There is no site here yet/);
  await importSite(state.database, quarry);
  slow = await make(owner, 'exhibition', 'Slow granite', fixtures['slow-granite']); rain = await make(owner, 'exhibition', 'A ladder for rain', fixtures['a-ladder-for-rain']);
  const { collection } = await structure(ARTIST);
  await structure({ ...LINK, target: collection });
  iris = await make(owner, collection, 'Iris Calloway');
  await save(owner, slow, { artist: iris });
  assert.equal(await addColleague(state.database, state.secret, SITE, kit), 2);
  await openPublishing(state.database, folders, site.origin, 'team', async () => { const accounts = identityPool(state.database); try { return await addPerson(accounts, state.secret, kit); } finally { await accounts.end(); } });
  theirs = await on.signIn(kit);
  await publish(await freeze(owner, [...whole(slow, { ...fixtures['slow-granite'], artist: iris }), [iris, 'name', 'Iris Calloway'], ...whole(rain, fixtures['a-ladder-for-rain'])]));
  await save(owner, slow, { summary: 'Not finished yet.' });
  waiting = await copy(owner, await freeze(owner, [[slow, 'summary', 'Not finished yet.']]));
  const lent = await on.http('POST', '/api/agents', { cookie: owner, body: { client: 'Date helper', draftId: slow, fields: ['closes', 'opens'], links: {}, hours: 2 } });
  assert.equal(lent.status, 201, lent.text); token = lent.json.token;
});
after(async () => { await pool?.end(); await on?.stop(); await site?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

const agent = async (fieldId: string, value: Json) => (await on.http('POST', '/api/agent/draft/set-field', { origin: null, authorization: `Bearer ${token}`, body: { draftId: slow, operationId: randomUUID(), baseRevision: (await read(owner, slow)).revision, field: fieldId, value } })).json;
/** Closes goes, Room is new, Opens and the entries have other names, Description is short, and there is one more picture. */
const second = version({
  manifest: m => {
    m.name = 'Quarry Steps Gallery'; m.schema.label = 'Show'; m.schema.plural = 'Shows';
    m.schema.fields = m.schema.fields.filter((f: Manifest) => f.id !== 'closes');
    field(m, 'opens').label = 'Opening day';
    m.schema.fields.splice(1, 0, { id: 'room', label: 'Room', type: 'text' });
    m.pictures.push({ id: 'rope-rail', label: 'Rope along the steps', file: 'pictures/cut-stone.svg' });
  },
  fixtures: f => each(f, body => { delete body.closes; body.room = 'Upper steps'; }),
  template: t => t.replace(/ \+ part\('p', `\$\{slot\}-closes`.*?\);/, " + part('p', `${slot}-room`, id, body, 'room', 'No room yet');").replace('mind the last one', 'mind the wet one'),
});

test('it first says what would happen, and changes nothing', async () => {
  const before = await rows([...MADE, ...RIGHTS]), { text, mark, status } = shown(await update(second));
  assert.equal(status, 'shown');
  for (const line of [
    /^Names\n  The site is now called Quarry Steps Gallery\.\n  Exhibitions are now called Shows, and one of them show\.$/m,
    /  New: Room, one line of text\. It is empty in 2 shows\./, /  Opens is now called Opening day\./,
    /  Gone from the form: Closes\. 2 shows have something in it: (Slow granite and A ladder for rain|A ladder for rain and Slow granite)\. That stays in their drafts, and comes back if a later version has “closes” again\./,
    /  Kept as it is: Artist, which an owner added\./, /  New picture: Rope along the steps\./, /  Date helper can no longer set Closes\./,
    /^Pages\n  Different, with the same content: /m, /Visitors see no change until someone publishes one\. A copy that waits to be published keeps the design it was made with\./,
  ]) assert.match(text, line);
  assert.doesNotMatch(text, new RegExp(slow), 'pages go by their titles');
  assert.equal(shown(await update(second)).mark, mark, 'looking again gives the same');
  assert.deepEqual(await rows([...MADE, ...RIGHTS]), before);
});

test('one that would change what something means is refused with the reason, and nothing changes', async () => {
  const before = await rows([...MADE, ...RIGHTS]);
  const add = (extra: Manifest) => (m: Manifest) => { m.schema.fields.push(extra); }, fill = (id: string, value: Json) => (f: Manifest) => each(f, body => { body[id] = value; });
  for (const [change, says] of [
    [{ manifest: m => { field(m, 'opens').type = 'text'; delete field(m, 'closes').notBefore; } }, /Opens \(opens\) was a date, and would become one line of text.*give the new field an ID of its own/s],
    [{ manifest: m => { m.schema.fields.push({ id: 'name', label: 'Shop name', type: 'text' }); }, fixtures: fill('name', 'x') }, /name is a field that an owner added in the admin to another collection/],
    [{ manifest: m => { m.schema.ready = undefined; m.records = { makers: [{ id: 'a', label: 'A' }] }; add({ id: 'artist', label: 'Artist', type: 'choice', records: 'makers' })(m); }, fixtures: fill('artist', 'a') }, /artist is a field that an owner added in the admin, so.*keep it under "ready"/s],
    [{ manifest: add({ id: 'maker', label: 'Artist', type: 'text' }), fixtures: fill('maker', 'x') }, /a field called Artist, and an owner added one with that name/],
    [{ manifest: m => { m.schema.fields.unshift({ id: 'heading', label: 'Heading', type: 'text' }); m.schema.titleField = 'heading'; }, fixtures: fill('heading', 'x') }, /Each exhibition goes by its title, and here it would go by heading/],
    [{ manifest: m => { m.pictures[0].file = m.pictures[1].file; } }, /The picture cut-stone is another file than before.*an ID of its own/s],
    [{ manifest: m => { m.pictures[0].label = 'Steps'; } }, /The picture cut-stone was called Cut stone in three steps, and would be called Steps/],
    [{ manifest: m => { m.schema.label = 'Work'; m.schema.plural = 'Artists'; } }, /an owner made a collection called Artists/],
    [{ manifest: m => { m.schema.ready[0].type = 'text'; }, template: t => t.replace("'No artist yet', named('artist')", "'No artist yet', text") }, /ready for artist as one line of text, but on this site that is a choice/],
    [{ manifest: m => { field(m, 'summary').type = 'text'; }, fixtures: f => each(f, body => { if (body.summary) body.summary = String(body.summary).replace(/\s+/g, ' '); }) }, /Description \(summary\) would become one line of text, but it has several lines in 1 exhibition: A ladder for rain\./],
  ] as [Parameters<typeof version>[0], RegExp][]) {
    if (says.source.includes('several lines')) await save(owner, rain, { summary: 'One line.\nAnother.' });
    await assert.rejects(update(version(change)), (e: Error) => e instanceof Broken && says.test(e.message) && /Nothing was changed\. The site goes on with the version it has\.$/.test(e.message), String(says));
  }
  await save(owner, rain, { summary: fixtures['a-ladder-for-rain'].summary });
  await assert.rejects(update(version({ manifest: m => { m.id = 'elsewhere'; } })), (e: Error) => e instanceof Stop && /this is another project/.test(e.message));
  // Its check passes with the fixtures, and only something real here stops it.
  await save(owner, rain, { opens: '2031-01-01' });
  await assert.rejects(update(version({ template: t => t.replace('const own = shown', "if (shown.some(([, b]) => b.opens === '2031-01-01')) throw new Error('too far ahead');\n  const own = shown") })),
    (e: Error) => e instanceof Broken && /site\.ts:\d+:\d+: With what is on this site: .*too far ahead/.test(e.message));
  await save(owner, rain, { opens: fixtures['a-ladder-for-rain'].opens });
  const now = await rows([...MADE, ...RIGHTS]);
  for (const t of [...RIGHTS, ...MADE.filter(t => !t.startsWith('drafts.edit'))]) assert.deepEqual(now[t], before[t], t);
});

test('one that stops half-way leaves everything as it was, and does it when repeated', async () => {
  const { mark } = shown(await update(second)), before = await rows([...MADE, ...RIGHTS]), served = (await visit('/')).text;
  // The last thing it stores is refused, after everything else.
  await on.admin.query("ALTER TABLE installation.sites ADD CONSTRAINT stop_here CHECK (name <> 'Quarry Steps Gallery')");
  await assert.rejects(update(second, mark), /stop_here/);
  assert.deepEqual(await rows([...MADE, ...RIGHTS]), before);
  assert.deepEqual(await fieldsOf(owner), ['title', 'opens', 'closes', 'cover', 'summary', 'artist']);
  assert.equal((await visit('/')).text, served);
  await save(owner, rain, { opens: '2027-06-19' });
  await on.admin.query('ALTER TABLE installation.sites DROP CONSTRAINT stop_here');
});

test('it does only what was agreed to: a code for something else, or for how things were, does nothing', async () => {
  const { mark } = shown(await update(second)), before = await rows(RIGHTS);
  assert.equal(shown(await update(second, 'deadbeef')).status, 'moved');
  await save(owner, rain, { closes: null }); // Now only one show has something in Closes.
  const now = shown(await update(second, mark));
  assert.equal(now.status, 'moved'); assert.match(now.text, /1 show has something in it: Slow granite\. That stays in its draft/); assert.notEqual(now.mark, mark);
  assert.deepEqual(await rows(RIGHTS), before);
  await save(owner, rain, { closes: fixtures['a-ladder-for-rain'].closes });
  assert.equal(shown(await update(second)).mark, mark);
});

test('it is done once, while people work, and everything they made is still there', async () => {
  const open = await read(theirs, slow), lost = randomUUID(), late = { ...open.body, title: 'Slower granite' };
  const body = { draftId: slow, operationId: lost, baseRevision: open.revision, body: late };
  assert.equal((await on.http('POST', `/api/entries/${slow}/draft`, { cookie: theirs, body })).json.status, 'saved'); // Suppose the answer never came.
  const rainNow = await read(theirs, rain), before = await rows([...MADE, ...RIGHTS]), { digest } = (await on.http('GET', '/api/installation', { cookie: owner })).json.site, { mark } = shown(await update(second));
  const both = await Promise.all([update(second, mark), update(second, mark)]);
  assert.deepEqual(both.map(r => r.status).sort(), ['already', 'done']);
  assert.equal((await update(second)).status, 'already');

  const after = await rows([...MADE, ...RIGHTS]);
  for (const t of MADE) assert.deepEqual(after[t], before[t], t);
  for (const t of RIGHTS.filter(t => !['installation.sites', 'drafts.draft_creators'].includes(t))) assert.deepEqual(before[t]!.filter((r: string) => !after[t]!.includes(r)), [], `${t} is only added to`);
  assert.deepEqual([after['drafts.schema_revisions']!.length - before['drafts.schema_revisions']!.length, after['installation.site_versions']!.length], [1, 2]);

  // The running server has it. A page that was open can still ask for the template it was opened with.
  const { site: here, collections } = (await on.http('GET', '/api/installation', { cookie: owner })).json;
  assert.deepEqual([here.id, here.name, collections.map((c: any) => [c.plural, c.entries])], [SITE, 'Quarry Steps Gallery', [['Shows', 2], ['Artists', 1], ['Menus', 1], ['Pages', 3]]]);
  assert.notEqual(here.digest, digest);
  for (const d of [digest, here.digest]) assert.equal((await on.http('GET', `/workbench/site/${d}.js`, { cookie: theirs })).status, 200);
  for (const cookie of [owner, theirs]) assert.deepEqual(await fieldsOf(cookie), ['title', 'room', 'opens', 'cover', 'summary', 'artist'], 'the project’s own in its order, then what an owner added');
  assert.deepEqual((await read(theirs, slow)).body, { ...late, room: null });

  // Repeating a save from before gets its first answer. One made from before is asked to read again, and then keeps what was typed.
  assert.deepEqual((await on.http('POST', `/api/entries/${slow}/draft`, { cookie: theirs, body })).json, { status: 'saved', revision: open.revision + 1 });
  assert.deepEqual(await send(theirs, rain, rainNow, { closes: '2027-10-01' }), { status: 'stale' });
  await save(theirs, rain, { closes: '2027-10-01' }); await save(owner, rain, { room: 'Lower steps' });
  assert.deepEqual([(await read(owner, rain)).body.closes, (await read(owner, rain)).body.room], ['2027-10-01', 'Lower steps'], 'what someone had typed in Closes isn’t lost');

  const pictures = (await on.http('GET', `/api/entries/${slow}/choices/cover`, { cookie: theirs })).json.choices.map((c: any) => c.value);
  assert.deepEqual(pictures.sort(), ['cut-stone', 'rain-ladder', 'rope-rail']);
  const fresh = await make(theirs, 'exhibition', 'Third steps', { room: 'Gate' });
  assert.deepEqual((await read(theirs, fresh)).body, { title: 'Third steps', room: 'Gate', opens: null, closes: null, cover: null, summary: null, artist: null });
  // A structure change by an owner goes on from there.
  const main = (await on.http('GET', '/api/schema', { cookie: owner })).json.collections.find((c: any) => c.main);
  await structure({ make: 'field', collection: 'exhibition', base: main.revision, label: 'Credit', type: 'text', shared: true });
  assert.deepEqual(await fieldsOf(theirs), ['title', 'room', 'opens', 'cover', 'summary', 'artist', 'credit']);
});

test('an agent keeps what it was lent, but for a field that is gone', async () => {
  assert.equal((await agent('opens', '2027-04-04')).status, 'saved');
  const before = (await read(owner, slow)).body;
  assert.deepEqual(await agent('closes', '2027-07-07'), { status: 'denied' });
  assert.deepEqual(await agent('room', 'Gate'), { status: 'denied' }, 'and gets nothing that is new');
  assert.deepEqual((await read(owner, slow)).body, before);
});

test('visitors see it when it is published: a copy from before keeps its design, and an earlier release can come back', async () => {
  const old = await visit(`/exhibitions/${slow}`);
  assert.match(old.text, /Until 12 June 2027/); assert.match((await visit('/')).text, /mind the last one/);
  await publish({ status: 'frozen', candidateId: waiting.id });
  const kept = (await visit(`/exhibitions/${slow}`)).text;
  assert.match(kept, /Not finished yet\./); assert.match(kept, /Until 12 June 2027/); assert.match((await visit('/')).text, /mind the last one/);

  // A field that is gone isn’t offered, and can’t be sent. What is new can go out with the new design.
  const seen = await ask(owner, 'compare', { recordId: 'any', destinationId: 'test' });
  assert.equal(seen.serving.generation, 2); assert.ok(seen.design && seen.design.live !== seen.design.next);
  assert.ok(!seen.differences.some((d: any) => d.fieldId === 'closes'), 'Closes differs in a draft, and has no place to go');
  assert.deepEqual(await freeze(owner, [[rain, 'closes', '2027-10-01']]), { status: 'denied' });
  assert.match((await freeze(owner, [[rain, 'room', 'Lower steps']])).message, /page design doesn’t show Room/);
  const c = await publish(await freeze(owner, [[rain, 'room', 'Lower steps']], seen.design.next));
  assert.deepEqual([c.included.length, c.design!.after], [1, seen.design.next]);
  const page = (await visit(`/exhibitions/${rain}`)).text;
  assert.match(page, /<p>Lower steps<\/p>/); assert.doesNotMatch(page, /Until/); assert.match((await visit('/')).text, /mind the wet one/);
  assert.match(page, /From 19 June 2027/); assert.match((await visit(`/exhibitions/${slow}`)).text, /Iris Calloway/);

  const { releases } = await ask(owner, 'history', { destinationId: 'test' }), first = (releases as { generation: number; releaseId: string }[]).find(r => r.generation === 1)!;
  const back = async (part: 'all' | 'design') => { const { serving } = await ask(owner, 'compare', { recordId: 'any', destinationId: 'test' }); return publish(await ask(owner, 'restore', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, releaseId: first.releaseId, part, removes: [], note: '' })); };
  await back('design');
  assert.match((await visit(`/exhibitions/${rain}`)).text, /Until 4 September 2027/, 'with what that field had when it was published');
  const all = await back('all');
  assert.ok(all.included.some(i => i.fieldId === 'room' && i.after === null), 'a reviewer is told that Room goes');
  assert.equal((await visit(`/exhibitions/${slow}`)).text, old.text);
  assert.equal((await read(owner, rain)).body.room, 'Lower steps', 'the draft is as it was');
});

test('an earlier version of the project can come back, with what its fields had', async () => {
  const text = await bring(quarry);
  assert.match(text, /Back again: Closes, with what 2 exhibitions had in it\./); assert.match(text, /Gone from the form: Room\. 2 exhibitions have something in it/);
  assert.match(text, /kept here because drafts and releases may use it: Rope along the steps/);
  assert.deepEqual(await fieldsOf(theirs), ['title', 'opens', 'closes', 'cover', 'summary', 'artist', 'credit']);
  assert.equal((await read(theirs, rain)).body.closes, '2027-10-01');
  assert.equal((await agent('closes', '2027-07-08')).status, 'saved', 'it was lent that');
  await save(theirs, slow, { closes: '2027-07-09' });
  // Short text can become long, and what is there stays.
  const long = version({ manifest: m => { m.schema.fields.push({ id: 'room', label: 'Room', type: 'long-text' }); }, fixtures: f => each(f, body => { body.room = 'x'; }) });
  assert.match(await bring(long), /Back again: Room, with what 2 exhibitions had in it/);
  await save(owner, rain, { room: 'Lower steps\nPast the gate' });
  assert.equal((await on.http('GET', '/api/schema', { cookie: owner })).json.collections.find((c: any) => c.main).fields.find((f: any) => f.id === 'room').type, 'long-text');
  assert.match(await bring(quarry), /Gone from the form: Room/);
});

test('someone’s limited access stays limited, and someone who had left gets nothing', async () => {
  const accounts = identityPool(state.database); let bo: string, cy: string;
  try { bo = await addPerson(accounts, state.secret, { name: 'Bo Example', email: 'bo@example.test', password: 'synthetic password 3' }); cy = await addPerson(accounts, state.secret, { name: 'Cy Example', email: 'cy@example.test', password: 'synthetic password 4' }); } finally { await accounts.end(); }
  // Bo reads one show until a set time, and has one picture. Cy could use every picture until then.
  await on.admin.query("INSERT INTO drafts.draft_grants VALUES ($1, $2, $3, 'read', 'title', '2100-01-01')", [SITE, slow, bo]);
  await on.admin.query("INSERT INTO drafts.link_grants VALUES ($1, 'asset', 'cut-stone', $2)", [SITE, bo]);
  await on.admin.query("INSERT INTO drafts.link_grants SELECT site, kind, id, $1, '2100-01-01' FROM drafts.link_targets", [cy]);
  await bring(version({ manifest: m => { m.schema.fields.push({ id: 'wing', label: 'Wing', type: 'text' }); m.pictures.push({ id: 'low-sun', label: 'Low sun', file: 'pictures/cut-stone.svg' }); }, fixtures: f => each(f, body => { body.wing = 'x'; }) }));
  assert.deepEqual((await on.admin.query("SELECT name, action, expires_at > '2099-12-01' AS ends FROM drafts.draft_grants WHERE actor = $1 AND field = 'wing'", [bo])).rows, [{ name: slow, action: 'read', ends: true }]);
  assert.deepEqual((await on.admin.query("SELECT actor = $1 AS cy, expires_at IS NOT NULL AS ends FROM drafts.link_grants WHERE id = 'low-sun' AND actor = ANY ($2)", [cy, [bo, cy]])).rows, [{ cy: true, ends: true }]);
});

test('a save that is under way and an update wait for each other, and one held up for too long gives up', async () => {
  const next = version({ template: t => t.replace('mind the last one', 'mind the third one') }), { mark } = shown(await update(next)), saver = await on.admin.connect();
  try {
    await saver.query('BEGIN'); await saver.query('SELECT FROM drafts.drafts d JOIN drafts.site_drafts m ON m.draft = d.id WHERE m.name = $1 FOR UPDATE OF d', [slow]);
    const done = update(next, mark);
    assert.equal(await Promise.race([done, new Promise(ok => setTimeout(ok, 700, 'waits'))]), 'waits');
    await saver.query('COMMIT');
    assert.equal((await done).status, 'done');
    const again = shown(await update(quarry)); // First, because the database ends a transaction that is idle for eight seconds.
    await saver.query('BEGIN'); await saver.query('SELECT FROM drafts.drafts d JOIN drafts.site_drafts m ON m.draft = d.id WHERE m.name = $1 FOR UPDATE OF d', [slow]);
    await assert.rejects(update(quarry, again.mark), (e: Error) => e instanceof Stop && /held this up for too long\. Nothing was changed/.test(e.message));
  } finally { await saver.query('ROLLBACK').catch(() => {}); saver.release(); }
});

const LENDER = { id: 'lender', label: 'Lender', type: 'text' }, lending = (t: string) => t.replace("${dates('page', id, body)}", "${Object.hasOwn(body, 'lender') ? part('p', 'lender', id, body, 'lender', 'No lender yet') : ''}${dates('page', id, body)}");
const main = async () => (await on.http('GET', '/api/schema', { cookie: owner })).json.collections.find((c: any) => c.main);

test('a field the pages were ready for can become the project’s and go back, and every release can still come back', async () => {
  if ((await update(quarry)).status !== 'already') await bring(quarry);
  const waits = version({ manifest: m => { m.schema.ready.push({ ...LENDER, sample: 'The Example Trust' }); }, template: lending });
  assert.match(await bring(waits), /An owner can add Lender under Collections and fields, and the pages show it\./);
  const latest = async () => { const { serving, design } = await ask(owner, 'compare', { recordId: 'any', destinationId: 'test' }); return { serving, next: design?.next }; };
  const { next } = await latest(), drafted = (await read(owner, rain)).body.summary;
  await save(owner, rain, { summary: `${drafted} Bring a coat.` });
  const c = await publish(await freeze(owner, [[rain, 'summary', `${drafted} Bring a coat.`]], next));

  const listed = (type: string) => version({ manifest: m => { m.schema.fields.push({ ...LENDER, type }); }, fixtures: f => each(f, body => { body.lender = type === 'date' ? '2027-01-01' : 'The Example Trust'; }), template: lending });
  await assert.rejects(update(listed('date')), /earlier version’s pages were ready for lender as one line of text, and here it would be a date\. Nobody could go back to a release made with them\./);
  await assert.rejects(update(version({ manifest: m => { m.schema.ready.push({ ...LENDER, type: 'date', sample: '2027-01-01' }); }, template: lending })), /ready for lender as a date, and an earlier version’s was as one line of text/);
  assert.match(await bring(listed('text')), /New: Lender, one line of text\./);
  await save(owner, slow, { lender: 'The Example Trust' });
  await publish(await freeze(owner, [[slow, 'lender', 'The Example Trust']], (await latest()).next));
  assert.match((await visit(`/exhibitions/${slow}`)).text, /The Example Trust/);
  const restore = async (part: 'all' | 'design') => ask(owner, 'restore', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: (await latest()).serving.generation, releaseId: releaseOf, part, removes: [], note: '' });
  const releaseOf = ((await ask(owner, 'history', { destinationId: 'test' })).releases as { generation: number; releaseId: string }[]).find(r => r.generation === c.base.generation + 1)!.releaseId;
  await publish(await restore('all'));
  assert.doesNotMatch((await visit(`/exhibitions/${slow}`)).text, /The Example Trust/);

  // Back to the version that was only ready for it. No owner could add it now, so it stays the project’s, and people can still change it.
  const back = await bring(waits);
  assert.match(back, /Lender stays in the form, because the pages are still ready for it\./); assert.doesNotMatch(back, /Gone from the form/);
  assert.ok((await fieldsOf(owner)).includes('lender')); assert.ok(!(await main()).ready?.some((r: any) => r.id === 'lender'));
  await save(theirs, slow, { lender: 'Another Example Trust' });
  assert.match(await bring(quarry), /Gone from the form: Lender\. 1 exhibition has something in it/);
  assert.ok(!(await fieldsOf(owner)).includes('lender'));
  assert.match(await bring(waits), /Back again: Lender, with what 1 exhibition had in it\./);
  assert.equal((await read(theirs, slow)).body.lender, 'Another Example Trust');

  // An owner’s own field never gets an ID that an earlier version was ready for.
  await bring(version({ manifest: m => { m.schema.ready.push({ id: 'patron', label: 'Patron', type: 'text', sample: 'Someone' }); }, template: t => t.replace("${dates('page', id, body)}", "${Object.hasOwn(body, 'patron') ? part('p', 'patron', id, body, 'patron', 'No patron yet') : ''}${dates('page', id, body)}") }));
  await bring(quarry);
  assert.match((await structure({ make: 'field', collection: 'exhibition', base: (await main()).revision, label: 'Patron', type: 'date', shared: true })).field, /^patron-/);
});

test('a change of the page for an address that isn’t there is said as well', async () => {
  const other = shown(await update(version({ template: t => t.replace(/Page not found/g, 'Nothing is here') }))); assert.match(other.text, /The pages look the same as before\.\n +The page for an address that isn’t there is different\./);
});

test('the code stands for the pages it showed too, and dates in the wrong order are named', async () => {
  await save(owner, slow, { opens: '2027-08-01' }); // Closes is 9 July, which this version allows while someone is writing.
  const loose = version({ manifest: m => { delete field(m, 'closes').notBefore; } });
  await bring(loose);
  const next = version({ template: t => t.replace('const own = shown', 'let title = "Page not found", main = "";\n' + "  if (shown.some(([, b]) => b.summary === 'Say more')) title = 'More';\n  const own = shown").replace("title = String(", "title = title === 'More' ? title : String(").replace("let title = 'Page not found', main", "main") });
  const first = shown(await update(next));
  assert.match(first.text, /Closes can’t come before Opens any more\./);
  assert.match(first.text, /Closes comes before Opens in 1 exhibition: Slower granite\. Nothing is changed there, but it has to be put right before it can go out\./);
  assert.match(first.text, /Every page looks the same as before\./);
  await save(owner, slow, { summary: 'Say more' });
  const again = shown(await update(next, first.mark));
  assert.equal(again.status, 'moved'); assert.match(again.text, /Different, with the same content: \//); assert.notEqual(again.mark, first.mark);
  assert.equal((await update(next, again.mark)).status, 'done');
});

test('a right that ends while an update waits ends for what is new too', async () => {
  const { rows: [{ id: cy }] } = await on.admin.query('SELECT id FROM identity."user" WHERE email = $1', ['cy@example.test']), ends = await on.admin.connect();
  await on.admin.query('INSERT INTO drafts.link_grants (site, kind, id, actor) SELECT site, kind, id, $1 FROM drafts.link_targets ON CONFLICT (site, kind, id, actor) DO UPDATE SET expires_at = NULL', [cy]);
  const next = version({ manifest: m => { m.pictures.push({ id: 'night-steps', label: 'The steps at night', file: 'pictures/cut-stone.svg' }); } }), { mark } = shown(await update(next));
  try {
    await ends.query('BEGIN'); await ends.query("DELETE FROM drafts.link_grants WHERE actor = $1 AND id = 'cut-stone'", [cy]);
    const done = update(next, mark);
    assert.equal(await Promise.race([done, new Promise(ok => setTimeout(ok, 700, 'waits'))]), 'waits');
    await ends.query('COMMIT');
    assert.equal((await done).status, 'done');
  } finally { ends.release(); }
  const { rows } = await on.admin.query("SELECT actor FROM drafts.link_grants WHERE id = 'night-steps'");
  assert.ok(rows.length && !rows.some(r => r.actor === cy));
});

test('everyone with a job gets a new field and picture, pictures and documents people added are left alone, and nothing reaches someone whose access was taken away', async () => {
  const accounts = identityPool(state.database); let di: string, eli: string;
  try { di = await addPerson(accounts, state.secret, { name: 'Di Example', email: 'di@example.test', password: 'synthetic password 5' }); eli = await addPerson(accounts, state.secret, { name: 'Eli Example', email: 'eli@example.test', password: 'synthetic password 6' }); } finally { await accounts.end(); }
  const { rows: [{ boss }] } = await on.admin.query('SELECT owner AS boss FROM installation.installation');
  const give = (who: string, ...jobs: string[]) => on.admin.query('SELECT drafts.give_jobs($1, $2, $3::text[], $4)', [SITE, who, jobs, boss]);
  await give(di, 'editor'); await give(eli, 'reviewer');
  const { rows: [{ said: added }] } = await on.admin.query("SELECT drafts.add_picture($1, $2, 'harbour', 'Harbour', $3, 4, 3) AS said", [SITE, boss, `data:image/png;base64,${png(4, 3).toString('base64')}`]);
  assert.match(added, /^new /);
  const { rows: [{ said: listed }] } = await on.admin.query("SELECT drafts.add_document($1, $2, 'prices', 'Price list', 'pdf', 100, repeat('a', 64), 1000) AS said", [SITE, boss]); assert.match(listed, /^new /);
  /** What someone has beside what their job opens, and what they lack of it. The new field and the new ones of every kind included. */
  const differs = async (who: string) => (await on.admin.query(`WITH due AS (SELECT name, action, field FROM drafts.due($1, drafts.jobs_of($1, $2))), has AS (SELECT name, action, field FROM drafts.draft_grants WHERE site = $1 AND actor = $2 AND expires_at IS NULL)
    (TABLE due EXCEPT TABLE has) UNION ALL (TABLE has EXCEPT TABLE due)
    UNION ALL SELECT t.kind, 'use', t.id FROM drafts.link_targets t WHERE t.site = $1 AND NOT EXISTS (SELECT FROM drafts.link_grants g WHERE g.site = $1 AND g.kind = t.kind AND g.id = t.id AND g.actor = $2 AND g.expires_at IS NULL)`, [SITE, who])).rows;
  assert.deepEqual([await differs(di), await differs(eli)], [[], []]);
  const floor = (id: string, picture: string) => version({ manifest: m => { m.schema.fields.push({ id, label: id, type: 'text' }); m.pictures.push({ id: picture, label: picture, file: 'pictures/cut-stone.svg' }); }, fixtures: f => each(f, body => { body[id] = 'x'; }) });
  const said = await bring(floor('floor', 'lamp'));
  assert.match(said, /New picture: lamp\. Whoever could use every one there was can use it\./); assert.doesNotMatch(said, /Harbour/);
  assert.deepEqual([await differs(di), await differs(eli), await differs(boss)], [[], [], []]);
  assert.deepEqual((await on.admin.query("SELECT g.actor, array_agg(DISTINCT g.action ORDER BY g.action) AS may FROM drafts.draft_grants g WHERE g.field = 'floor' AND g.actor = ANY ($1) GROUP BY 1", [[di, eli]])).rows.map(r => [r.actor === di, r.may]).sort(), [[false, ['read']], [true, ['read', 'save']]]);
  assert.ok((await on.admin.query('SELECT drafts.read_schema($1, $2)::text AS seen', [SITE, eli])).rows[0].seen.includes('"floor"'));
  const later = await make(owner, 'exhibition', 'Made after both');
  assert.deepEqual([await differs(di), await differs(eli), (await read(owner, later)).body.floor], [[], [], null]);

  await give(di);
  const lamp = await bring(floor('stair', 'rope'));
  assert.match(lamp, /Gone from the form: floor\./); assert.match(lamp, /Not in the project any more, and kept here because drafts and releases may use (?:it|them): [^\n]*lamp/); assert.doesNotMatch(lamp, /Harbour|Price list/);
  assert.equal((await on.admin.query('SELECT (SELECT count(*) FROM drafts.draft_grants WHERE actor = $1) + (SELECT count(*) FROM drafts.link_grants WHERE actor = $1) + (SELECT count(*) FROM drafts.draft_creators WHERE actor = $1) AS n', [di])).rows[0].n, '0');
  assert.deepEqual(await differs(eli), []);
  // An owner’s access is being changed while an update starts. Neither ends the other.
  const next = version({ template: t => t.replace('mind the last one', 'mind the next one') }), { mark } = shown(await update(next)), changing = await on.admin.connect();
  try {
    await changing.query('BEGIN'); await changing.query('SELECT pg_advisory_xact_lock(drafts.structure_turn($1))', [SITE]);
    const done = update(next, mark);
    assert.equal(await Promise.race([done, new Promise(ok => setTimeout(ok, 700, 'waits'))]), 'waits');
    await changing.query("SELECT drafts.give_jobs($1, $2, '{owner}', $3)", [SITE, eli, boss]); await changing.query('SELECT FROM drafts.site_owners FOR UPDATE'); await changing.query('COMMIT');
    assert.equal((await done).status, 'done');
  } finally { await changing.query('ROLLBACK').catch(() => {}); changing.release(); }
  await give(eli);
});

test('a page that people moved stops no update, and two that share an address are both named', async () => {
  // The template links to / from the head of every page.
  const next = version({ template: t => t.replace('No description yet', 'No words so far') });
  await save(owner, 'home', { page_path: '/welcome' });
  try { assert.match(shown(await update(next)).text, /\/welcome/); } finally { await save(owner, 'home', { page_path: '/' }); }
  const links = version({ template: t => t.replace('Quarry Steps is invented.', '<a href="/about">Who we are</a> Quarry Steps is invented.') });
  assert.doesNotMatch(shown(await update(links)).text, /Links lead/);
  await save(owner, 'about', { page_path: '/us' });
  assert.match(shown(await update(links)).text, /Links lead to \/about, where this site has no page now\. People may have moved it or taken it off\./);
  await save(owner, 'about', { page_path: `/exhibitions/${slow}` });
  try { await assert.rejects(update(next), (e: Error) => /Two pages have the address \/exhibitions\/<[^>]+>: About the quarry and Its own page\. Give one of them another\./.test(e.message) && /To fix it: have someone move one of them, under Pages\. It is nothing in the project’s code\./.test(e.message)); }
  finally { await save(owner, 'about', { page_path: '/about' }); }
  // Two that the template lists itself are for the developer, also where people keep pages.
  await assert.rejects(update(version({ template: t => t.replace('`/exhibitions/${id}`', "'/exhibitions/one'") })), (e: Error) => /Two pages have the same address, \/exhibitions\/one\./.test(e.message) && /give each record and page its own path in pages\(\)/.test(e.message));
});

test('what people wrote can’t steer the operator’s terminal', async () => {
  await save(owner, slow, { title: `\u0007 $& \u009b2J\u202e${'long '.repeat(40)}` });
  const { text } = shown(await update(version({ template: t => t.replace('mind the last one', 'mind the first one').replace('No description yet', 'No words yet').replace('class="words"', 'class="words more"') })));
  assert.doesNotMatch(text.replaceAll('\n', ''), /[\p{C}\p{Zl}\p{Zp}]/u);
  assert.match(text, /\/exhibitions\/<\$& 2J long long [a-z ]+…>/);
  assert.ok(text.split('\n').every(l => l.length < 500));
  assert.doesNotMatch(planned({ refused: [], says: [{ about: 'Agents', lines: ['A\u001b[2Jb\nc'] }] }).slice(7), /[\u001b]|\n/);
  await save(owner, slow, { title: 'Slow granite' });
});

test('the first pictures a site gets go to whoever makes entries, and to who approves them', async () => {
  const own = await bare(), here = await run(own, entry, { publishing: installedPublishing(folders) });
  try {
    assert.equal((await here.http('POST', '/api/claim', { body: { code: await newClaimCode(own.database), ...ada } })).status, 201);
    const plain = version({ manifest: m => { delete m.pictures; m.schema.fields = m.schema.fields.filter((f: Manifest) => f.id !== 'cover'); }, fixtures: f => each(f, body => { delete body.cover; }), template: t => t.replace("${part('div', 'cover', id, body, 'cover', 'No cover yet', picture('cover', 'cover'), ' class=\"cover\"')}", '').replace(/ *\$\{picture\('photo'.*\n/, '') });
    await importSite(own.database, plain);
    const accounts = identityPool(own.database); let reviewer: string;
    try { reviewer = await addPerson(accounts, own.secret, kit); } finally { await accounts.end(); }
    await openPublishing(own.database, { delivery: join(work, 'delivery-2'), builds: folders.builds }, site.origin, 'team', async () => reviewer);
    const looked = shown(await updateSite(own.database, quarry, { builds: folders.builds }));
    assert.match(looked.text, /New pictures: .*Whoever can make exhibitions, or approve or publish here, can use them\./);
    assert.equal((await updateSite(own.database, quarry, { agreed: looked.mark, builds: folders.builds })).status, 'done');
    assert.deepEqual((await here.admin.query('SELECT count(*)::int AS n FROM drafts.link_grants GROUP BY actor')).rows, [{ n: 2 }, { n: 2 }]);
  } finally { await here.stop(); }
});

test('someone’s save just before the lock counts: it does nothing, and shows again with a code that works', async () => {
  await save(owner, slow, { closes: null });
  const next = version({ manifest: m => { m.schema.fields = m.schema.fields.filter((f: Manifest) => f.id !== 'closes'); }, fixtures: f => each(f, body => { delete body.closes; }), template: t => t.replace(/ \+ part\('p', `\$\{slot\}-closes`.*?\);/, ';') });
  const first = shown(await update(next)), before = await rows(RIGHTS), holder = await on.admin.connect();
  assert.match(first.text, /Gone from the form: Closes\. 1 exhibition has something in it/);
  try {
    await holder.query('BEGIN'); await holder.query('SELECT FROM installation.installation FOR UPDATE');
    const doing = update(next, first.mark);
    for (let i = 0; i < 250; i++) { if ((await on.admin.query("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted")).rows[0].n) break; await new Promise(ok => setTimeout(ok, 20)); }
    await save(owner, slow, { closes: '2028-01-01' });
    await holder.query('COMMIT');
    const again = shown(await doing);
    assert.equal(again.status, 'moved'); assert.match(again.text, /Closes\. 2 exhibitions have something in it/); assert.deepEqual(await rows(RIGHTS), before);
    assert.equal((await update(next, again.mark)).status, 'done');
  } finally { holder.release(); }
});

test('a field that is only ready for now keeps out of the way of the others', async () => {
  const smith = { id: 'smith', label: 'Smith', type: 'choice' }, forge = (t: string) => t.replace("${dates('page', id, body)}", "${Object.hasOwn(body, 'smith') ? part('p', 'smith', id, body, 'smith', 'No smith yet', exhibitions({ ...request, occurrences }).named('smith')) : ''}${dates('page', id, body)}");
  const waits = (label: string, more?: Manifest) => version({ manifest: m => { m.schema.ready.push({ ...smith, label, sample: 'Someone' }); if (more) m.schema.fields.push(more); }, fixtures: f => { if (more) each(f, body => { body[more.id] = 'x'; }); }, template: forge });
  // First only ready for it, then in the form with a list of the same name, and back.
  await bring(waits('Smith')); await bring(version({ manifest: m => { m.records = { smith: [{ id: 'wren', label: 'Wren Example' }] }; m.schema.fields.push({ ...smith, records: 'smith' }); }, fixtures: f => each(f, body => { body.smith = 'wren'; }), template: forge }));
  await assert.rejects(update(waits('Made by', { id: 'maker', label: 'Made by', type: 'text' })), /Two fields would be called Made by: maker, and smith, which stays in the form/);
  assert.match(await bring(waits('Made by')), /Smith is now called Made by\./);
  await save(owner, slow, { smith: 'wren' });
  await assert.rejects(update(version({ manifest: m => { m.records = { patron: [{ id: 'a', label: 'A' }] }; m.schema.fields.push({ id: 'giver', label: 'Giver', type: 'choice', records: 'patron' }); }, fixtures: f => each(f, body => { body.giver = 'a'; }) })), /The list patron has the ID of a field that an earlier version was ready for/);
});

test('what an owner put away keeps its ID and not its name, and an update leaves it there', async () => {
  const revision = async (what: string) => Number((await on.admin.query('SELECT revision FROM drafts.newest($1, $2)', [SITE, what])).rows[0].revision), schema = async () => (await on.http('GET', '/api/schema', { cookie: owner })).json;
  await bring(quarry);
  const kind = (await schema()).collections.find((c: any) => c.plural === 'Artists').id;
  await structure({ make: 'away', collection: kind, base: await revision(kind), links: ['artist'] });
  assert.doesNotMatch(await bring(version({ manifest: m => { m.name = 'Quarry Steps, renamed'; } })), /Different, with the same content/, 'what is away is no difference between two versions');
  assert.deepEqual((await on.http('GET', `/api/collections/${kind}/entries`, { cookie: owner })).json, { entries: [] }); assert.deepEqual((await on.http('GET', `/api/collections/${kind}/changes`, { cookie: owner })).json, { changes: {} });
  await assert.rejects(update(version({ manifest: m => { m.schema.ready = undefined; m.records = { makers: [{ id: 'a', label: 'A' }] }; m.schema.fields.push({ id: 'artist', label: 'Artist', type: 'choice', records: 'makers' }); }, fixtures: f => each(f, body => { body.artist = 'a'; }) })), /artist is a field that an owner added in the admin and put away/);
  // Neither name is in use now.
  const text = await bring(version({ manifest: m => { m.schema.label = 'Show'; m.schema.plural = 'Artists'; m.schema.fields.push({ id: 'maker', label: 'Artist', type: 'text' }); }, fixtures: f => each(f, body => { body.maker = 'x'; }), template: t => t.replace("${dates('page', id, body)}", "${part('p', 'maker', id, body, 'maker', 'No maker yet', text)}${dates('page', id, body)}") }));
  assert.match(text, /New: Artist/); assert.doesNotMatch(text, /Kept as (it is|they are):[^.]*Artist/);
  assert.deepEqual((await schema()).away.map((c: any) => c.id), [kind]); assert.deepEqual((await schema()).collections.find((c: any) => c.main).away.map((f: any) => f.id), ['artist']);
  await bring(quarry);
  await structure({ make: 'back', collection: kind, base: await revision(kind) });
  assert.ok((await fieldsOf(owner)).includes('artist')); assert.equal((await read(owner, slow)).body.artist, iris);
  await bring(version({ manifest: m => { m.name = 'Quarry Steps, again'; } }));
});

test('a site whose pages hold a picture that visitors would never see is put right by an update', async () => {
  await bring(quarry);
  // Imported before that was checked.
  await on.admin.query(`UPDATE installation.sites SET digest = repeat('e', 64), template = replace(template, 'Quarry Steps is invented.', '<img src="data:image/avif;base64,AAAA" alt="">Quarry Steps is invented.')`);
  const send = async () => { const { design } = await ask(owner, 'compare', { recordId: 'any', destinationId: 'test' }); return freeze(owner, [[rain, 'summary', (await read(owner, rain)).body.summary]], design.next); };
  await save(owner, rain, { summary: 'With an umbrella.' });
  assert.match((await send()).message, /visitors wouldn’t see/);
  // A kind that a site can give goes out as a file, and needs no correction.
  await on.admin.query("UPDATE installation.sites SET digest = repeat('d', 64), template = replace(template, 'data:image/avif;base64,AAAA', 'data:image/gif;base64,R0lGODlhAQABAAAAACw=')");
  await publish(await send());
  const { text } = await visit(`/exhibitions/${rain}`), file = await fetch(site.origin + /src="(\/media\/[0-9a-f]{64}\.gif)"/.exec(text)![1]!);
  assert.match(text, /With an umbrella\./); assert.doesNotMatch(text, /data:/); assert.deepEqual([file.status, file.headers.get('content-type'), Buffer.from(await file.arrayBuffer()).toString('base64')], [200, 'image/gif', 'R0lGODlhAQABAAAAACw=']);
  await save(owner, rain, { summary: 'Without one.' }); await bring(quarry); await publish(await send());
  assert.match((await visit(`/exhibitions/${rain}`)).text, /Without one\./);
});

test('nobody can do this over HTTP or with the server’s own logins, and a restart keeps it', async () => {
  for (const path of ['/api/update', '/api/import']) assert.equal((await on.http('POST', path, { cookie: owner, body: { project: 'projects/quarry-steps' } })).status, 404);
  for (const statement of ["SELECT update_project('quarry-steps', '{}', '{}')", "UPDATE installation.sites SET name = 'x'", 'SELECT * FROM installation.site_versions']) await assert.rejects(pool.query(statement), /permission denied/);
  for (const statement of ["UPDATE installation.sites SET template = 'x'", "UPDATE installation.sites SET id = 'x', digest = repeat('0', 64)", 'DELETE FROM installation.sites', 'DELETE FROM installation.site_versions']) await assert.rejects(on.admin.query(statement), /cannot be replaced|cannot change/);
  const before = await fieldsOf(theirs), kept = await rows(RIGHTS);
  await establish({ ...state, established: true });
  assert.deepEqual(await rows(RIGHTS), kept);
  await on.stop(); on = await run({ ...state, established: true }, entry, { publishing: installedPublishing(folders) }); theirs = await on.signIn(kit);
  assert.deepEqual(await fieldsOf(theirs), before);
});
