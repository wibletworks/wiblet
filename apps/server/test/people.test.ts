import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addColleague } from '../src/colleague.ts';
import { draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { establish, newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openPublishing, openStages } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// Who has access to an installation's site, over HTTP on the real server and PostgreSQL. Everyone is invented.
const work = mkdtempSync(join(tmpdir(), 'wiblet-people-')), entry = join(work, 'main.ts'), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, SITE = 'ninefold-yard';
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const who = (name: string) => ({ name: `${name} Example`, email: `${name.toLowerCase()}@example.test`, password: `synthetic words for ${name}` });
const ada = who('Ada'), bo = who('Bo'), cy = who('Cy'), kit = who('Kit');
let state: Installation, on: Running, owner: string, theirs: string, first: string;
const printed: string[] = [];
const get = async (cookie: string | undefined, path: string) => on.http('GET', path, { cookie }), post = (cookie: string | undefined, path: string, body: unknown, more = {}) => on.http('POST', path, { cookie, body, ...more });
const ask = async (cookie: string, change: object, operationId: unknown = randomUUID()) => { const r = await post(cookie, '/api/people', { operationId, change }); assert.equal(r.status, 200, r.text); return r.json; };
const people = async (cookie = owner) => (await get(cookie, '/api/people')).json;
const events = async () => (await get(owner, '/api/people/events')).json.events;
const person = async (p: { email: string }) => (await people()).people.find((x: any) => x.email === p.email);
const invite = async (p: { name: string; email: string }, ...jobs: string[]) => { const said = await ask(owner, { do: 'invite', name: p.name, email: p.email, jobs }); assert.equal(said.status, 'saved', JSON.stringify(said)); return said.link.code as string; };
const enter = async (code: string, password: string) => { const r = await post(undefined, '/api/join', { code, password }); return [r.status, r.json.error ?? r.json.status]; };
const joins = async (p: typeof ada, ...jobs: string[]) => { assert.deepEqual(await enter(await invite(p, ...jobs), p.password), [201, 'joined']); return on.signIn(p); };
const create = async (cookie: string, title: string): Promise<string> => { const r = await post(cookie, '/api/exhibitions', { title, operationId: randomUUID() }); assert.equal(r.status, 201, r.text); return r.json.id; };
const titles = async (cookie: string) => (await get(cookie, '/api/exhibitions')).json.entries.map((e: any) => e.title);
const save = async (cookie: string, id: string, change: object, operationId: string = randomUUID()) => {
  const at = `/api/entries/${id}/draft`, { draft } = (await get(cookie, at)).json;
  return (await post(cookie, at, { draftId: id, operationId, baseRevision: draft.revision, body: { ...draft.body, ...change } }));
};
const release = async (cookie: string, name: string, body: object = {}) => { const r = await post(cookie, `/api/release/${name}`, body); assert.equal(r.status, 200, r.text); return r.json; };
const count = async (sql: string, ...values: unknown[]) => (await on.admin.query(`SELECT count(*)::int AS n FROM ${sql}`, values)).rows[0].n;
/** Every right there is, as the database has it. */
const rights = async () => (await on.admin.query(`SELECT to_jsonb(x)::text AS r FROM draft_grants x UNION ALL SELECT to_jsonb(x)::text FROM link_grants x UNION ALL SELECT to_jsonb(x)::text FROM draft_creators x
  UNION ALL SELECT to_jsonb(x)::text FROM site_owners x UNION ALL SELECT to_jsonb(x)::text FROM releases.grants x UNION ALL SELECT to_jsonb(x)::text FROM delegations x UNION ALL SELECT jsonb_build_array(a."userId", a.password)::text FROM identity.account a ORDER BY 1`)).rows.map(r => r.r);

before(async () => {
  const error = console.error; console.error = (...said: unknown[]) => { printed.push(said.join(' ')); error(...said); };
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders) });
  assert.equal((await post(undefined, '/api/claim', { code: await newClaimCode(state.database), ...ada })).status, 201);
  owner = await on.signIn(ada);
  assert.deepEqual((await get(owner, '/api/people')).json, { error: 'no-site' });
  await importSite(state.database, fileURLToPath(new URL('../../../projects/gallery', import.meta.url)));
  first = await create(owner, 'Salt paper');
  await addColleague(state.database, state.secret, SITE, kit); theirs = await on.signIn(kit);
});
after(async () => { await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('an installation with people and content from before starts with every right as it was, and lists them as they are', async () => {
  await create(theirs, 'Kit’s own');
  // What an earlier version left has none of these tables, and its owner had no membership.
  await on.admin.query('DROP TABLE drafts.members, drafts.invitations, drafts.access_events CASCADE');
  const was = await rights();
  await establish({ ...state, established: true }); await establish({ ...state, established: true });
  assert.deepEqual(await rights(), was);
  assert.deepEqual([await titles(owner), await titles(theirs)], [['Salt paper'], ['Kit’s own', 'Salt paper']]);
  const said = await people(); assert.deepEqual([said.status, said.invitations], ['ok', []]);
  assert.deepEqual(said.people.map(({ id: _, lastSignIn, ...p }: any) => ({ ...p, lastSignIn: typeof lastSignIn })), [
    { name: 'Ada Example', email: ada.email, you: true, first: true, jobs: ['owner'], agents: 0, acts: [], lastSignIn: 'string' },
    { name: 'Kit Example', email: kit.email, you: false, first: false, jobs: [], agents: 0, has: { create: true, read: 2, save: 2 }, acts: [], lastSignIn: 'string' }]);
});

test('only an owner sees or changes who has access, and never an agent or someone signed out', async () => {
  assert.deepEqual([(await get(undefined, '/api/people')).status, (await post(undefined, '/api/people', {})).status, (await get(undefined, '/api/people/events')).status], [401, 401, 401]);
  assert.deepEqual([await people(theirs), (await get(theirs, '/api/people/events')).json], [{ status: 'denied' }, { status: 'denied' }]);
  const { id } = await person(kit), me = (await person(ada)).id;
  for (const change of [{ do: 'invite', name: 'X', email: 'x@example.test', jobs: ['owner'] }, { do: 'change', person: id, was: [], jobs: ['owner'] }, { do: 'remove', person: me }, { do: 'link', person: me }])
    assert.deepEqual(await ask(theirs, change), { status: 'denied' }, change.do);
  const issued = (await post(owner, '/api/agents', { client: 'Agent', draftId: first, fields: ['title'] })).json;
  assert.equal((await post(undefined, '/api/people', { operationId: 'a', change: { do: 'remove', person: id } }, { authorization: `Bearer ${issued.token}` })).status, 401);
  // Even asked for in the agent's own name, and with a row that says it owns the site, the database refuses.
  const drafts = draftsPool(state.database);
  try {
    await on.admin.query('INSERT INTO site_owners VALUES ($1, $2)', [SITE, issued.id]);
    assert.deepEqual(JSON.parse((await drafts.query('SELECT installation.change_people($1, $2, $3, $4::jsonb, NULL) AS said', [SITE, issued.id, 'a', JSON.stringify({ do: 'remove', person: id })])).rows[0].said), { status: 'denied' });
    for (const sql of ["SELECT installation.set_jobs('x', 'x', '{owner}', 'x')", "SELECT installation.finish_invitation('x', 'x')", 'SELECT * FROM invitations', 'SELECT * FROM access_events']) await assert.rejects(drafts.query(sql), /permission denied/, sql);
  } finally { await on.admin.query('DELETE FROM site_owners WHERE actor = $1', [issued.id]); await drafts.end(); }
  assert.ok(await count("refused_saves WHERE outcome = 'denied' AND name IS NULL") >= 5, 'each refusal is on record');
  assert.deepEqual(await events(), []);
});

let came = '', boId = '';
test('an owner invites someone with a link that is shown once, works once and gives what it said', async () => {
  const asked = { do: 'invite', name: ' Bo Example ', email: 'Bo@Example.test', jobs: ['editor'] };
  const said = await ask(owner, asked, 'one'), { code, endsAt } = said.link;
  assert.match(code, /^[\w-]{43}$/);
  assert.ok(Math.abs(Date.parse(endsAt) - Date.now() - 7 * 86_400_000) < 10_000);
  assert.deepEqual([await ask(owner, asked, 'one'), await ask(owner, { ...asked, name: 'Bob' }, 'one')], [{ status: 'repeated' }, { status: 'mismatch' }]);
  const kept = (await on.admin.query('SELECT to_jsonb(v)::text || (SELECT string_agg(to_jsonb(e)::text, $$ $$) FROM access_events e) AS all_ FROM invitations v')).rows;
  assert.equal(kept.length, 1); assert.ok(!kept[0].all_.includes(code), 'only its hash is stored');
  assert.deepEqual((await people()).invitations.map(({ id: _, ...v }: any) => v), [{ name: 'Bo Example', email: 'bo@example.test', jobs: ['editor'], endsAt, by: 'Ada Example' }]);

  // Whoever has the link sees who it is from and for what, and nothing else tells them anything.
  assert.deepEqual((await post(undefined, '/api/join/read', { code })).json, { name: 'Bo Example', email: 'bo@example.test', jobs: ['editor'], endsAt, by: 'Ada Example', site: 'Ninefold Yard', kind: 'invitation' });
  for (const wrong of ['', 'x'.repeat(43), 7, null]) assert.deepEqual([(await post(undefined, '/api/join/read', { code: wrong })).status, await enter(wrong as string, bo.password)], [403, [403, 'code']]);
  assert.equal((await post(undefined, '/api/join', { code, password: bo.password }, { origin: 'http://elsewhere.test' })).status, 403);
  for (const password of ['too short', 'x'.repeat(129), undefined]) assert.deepEqual(await enter(code, password as string), [422, 'password']);
  const both = await Promise.all([enter(code, bo.password), enter(code, 'someone else’s words')]);
  assert.deepEqual(both.map(b => b[0]).sort(), [201, 403], 'once, however often it is sent');
  if (both[0]![0] !== 201) { const again = (await ask(owner, { do: 'link', person: (await person(bo)).id })).link.code; assert.deepEqual(await enter(again, bo.password), [201, 'joined']); }
  assert.equal((await post(undefined, '/api/join/read', { code })).status, 403);

  came = await on.signIn(bo); boId = (await person(bo)).id;
  assert.deepEqual(await titles(came), ['Kit’s own', 'Salt paper'], 'what there is, also what the owner couldn’t open');
  assert.deepEqual(await titles(owner), ['Kit’s own', 'Salt paper'], 'which the owner can now');
  for (const [cookie, title] of [[owner, 'Ada’s next'], [came, 'Bo’s first'], [theirs, 'Kit’s next']] as const) { await create(cookie, title); for (const c of [owner, came]) assert.ok((await titles(c)).includes(title), title); }
  assert.equal((await get(theirs, '/api/exhibitions')).json.entries.length, 3, 'someone from before gets nothing new by themselves');
  assert.deepEqual([(await get(came, '/api/schema')).json.mayChange, (await get(came, '/api/installation')).json.owner, await people(came)], [false, false, { status: 'denied' }]);
  assert.equal((await save(came, first, { room: 'Rope room', cover: { asset: 'kite-field', alt: 'A kite.' } })).json.status, 'saved');
  const told = await events();
  assert.deepEqual(told.filter((e: any) => /^(joined|invited)$/.test(e.what)).map(({ id: _, at: __, ...e }: any) => e), [{ what: 'joined', jobs: ['editor'], by: 'Bo Example', about: 'Bo Example' }, { what: 'invited', jobs: ['editor'], by: 'Ada Example', about: 'Bo Example' }]);
  assert.deepEqual((await get(owner, `/api/people/events?before=${told.at(-1).id}`)).json, { status: 'ok', more: false, events: [] });
});

test('an invitation that can’t work is refused with the reason, and one that no longer should stops', async () => {
  const wrong = async (more: object) => (await ask(owner, { do: 'invite', name: 'Cy', email: cy.email, jobs: ['reviewer'], ...more }));
  for (const [more, part] of [[{ name: ' ' }, 'name'], [{ name: 'A\nB' }, 'name'], [{ email: 'cy' }, 'email'], [{ email: 'a..b@example.test' }, 'email'], [{ email: 'cy@example' }, 'email'], [{ email: bo.email.toUpperCase() }, 'email'], [{ email: ada.email }, 'email'], [{ jobs: [] }, 'jobs']] as [object, string][])
    assert.deepEqual([(await wrong(more)).status, Object.keys((await wrong(more)).issues)], ['invalid', [part]], JSON.stringify(more));
  for (const more of [{ jobs: ['admin'] }, { jobs: 'owner' }, { jobs: [['owner']] }, { more: 1 }, { do: 'nothing' }]) assert.deepEqual(await wrong(more), { status: 'invalid' }, JSON.stringify(more));
  for (const sent of [[], 'x', { operationId: 'x' }, { operationId: 7, change: { do: 'remove', person: boId } }]) assert.deepEqual((await post(owner, '/api/people', sent)).json, { status: 'invalid' });

  const code = await invite(cy, 'reviewer'), open = async () => (await post(undefined, '/api/join/read', { code: code })).status;
  assert.match((await wrong({})).issues.email, /open invitation/);
  const { invitations: [held] } = await people();
  assert.deepEqual([await open(), await ask(owner, { do: 'take-back', invitation: held.id }, 'back'), await open()], [200, { status: 'saved' }, 403]);
  assert.deepEqual([await ask(owner, { do: 'take-back', invitation: held.id }, 'back'), await ask(owner, { do: 'take-back', invitation: held.id })], [{ status: 'saved' }, { status: 'stale' }]);
  assert.deepEqual(await enter(code, cy.password), [403, 'code']);
  const late = await invite(cy, 'reviewer');
  await on.admin.query('ALTER TABLE invitations DISABLE TRIGGER keep_invitation'); // Seven days in a moment.
  await on.admin.query("UPDATE invitations SET expires_at = clock_timestamp() - interval '1 second' WHERE ended_at IS NULL"); await on.admin.query('ALTER TABLE invitations ENABLE TRIGGER keep_invitation');
  assert.deepEqual([await enter(late, cy.password), (await people()).invitations], [[403, 'code'], []]);
  assert.equal(await count('identity."user" WHERE email = $1', cy.email), 0, 'nobody was made');
  for (const sql of ['UPDATE invitations SET ended_at = NULL WHERE ended_at IS NOT NULL', 'DELETE FROM invitations', 'DELETE FROM access_events', 'TRUNCATE access_events']) await assert.rejects(on.admin.query(sql), /once|cannot change/, sql);
});

test('jobs change what someone may do, but never one’s own or the first owner’s', async () => {
  const me = (await person(ada)).id, change = (person: string, was: string[], ...jobs: string[]) => ask(owner, { do: 'change', person, was, jobs });
  assert.deepEqual([await change(me, ['owner'], 'editor'), await ask(owner, { do: 'remove', person: me })], [{ status: 'denied', why: 'self' }, { status: 'denied', why: 'self' }]);
  assert.deepEqual([await change(boId, ['reviewer'], 'owner'), await change('nobody', [], 'editor')], [{ status: 'stale' }, { status: 'stale' }]);
  assert.deepEqual(await change(boId, ['editor'], 'owner', 'editor'), { status: 'saved' });
  assert.deepEqual([(await person(bo)).jobs, (await get(came, '/api/schema')).json.mayChange, (await people(came)).status, (await get(came, '/api/sign-ins')).json.status], [['owner'], true, 'ok', 'ok']);
  assert.ok((await get(came, '/api/installation')).json.collections);
  assert.deepEqual(await ask(came, { do: 'remove', person: me }), { status: 'denied', why: 'first' });
  assert.deepEqual(await ask(came, { do: 'link', person: me }), { status: 'denied', why: 'first' });
  // An owner who stops being one leaves no open invitation behind.
  const code = (await ask(came, { do: 'invite', name: cy.name, email: cy.email, jobs: ['owner'] })).link.code;
  assert.deepEqual(await change(boId, ['owner'], 'reviewer'), { status: 'saved' });
  assert.deepEqual([await enter(code, cy.password), (await people()).invitations], [[403, 'code'], []]);
  assert.equal((await save(came, first, { room: 'No' })).json.status, 'denied');
  assert.equal((await post(came, '/api/exhibitions', { title: 'No', operationId: 'no' })).status, 403);
  assert.deepEqual((await get(came, '/api/schema')).json.collections.map((c: any) => [c.mayAdd, c.fields.length]), [[false, 7]]);
  // Someone from before gets a job, and with it what is made from now on.
  const { id } = await person(kit); assert.deepEqual(await change(id, [], 'editor'), { status: 'saved' });
  assert.deepEqual([(await titles(theirs)).length, (await person(kit)).has], [5, undefined]);
  assert.deepEqual((await events())[0], { ...(await events())[0], what: 'changed', by: 'Ada Example', about: 'Kit Example', jobs: ['editor'], was: [] });
});

test('publishing follows the jobs, and the command that turns it on ends nobody’s', async () => {
  const open = (mode: 'solo' | 'team') => openPublishing(state.database, folders, 'http://127.0.0.1:9', mode, async () => { const accounts = identityPool(state.database); try { return await addPerson(accounts, state.secret, kit); } finally { await accounts.end(); } });
  const acts = async () => Object.fromEntries((await people()).people.map((p: any) => [p.name.split(' ')[0], p.acts]));
  await open('solo');
  assert.deepEqual(await acts(), { Ada: ['approve', 'prepare', 'publish'], Bo: ['approve', 'publish'], Kit: ['prepare'] });
  await ask(owner, { do: 'approval', destination: 'test', version: (await get(owner, '/api/settings')).json.destinations[0].version, independent: true });
  const freeze = async (cookie: string, title: string) => { const { serving } = await release(cookie, 'compare', { recordId: first, destinationId: 'test' }), made = await release(cookie, 'freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: title, changes: [{ recordId: first, fieldId: 'title', value: title }] });
    assert.equal(made.status, 'frozen', JSON.stringify(made)); return (await release(owner, 'candidate', { candidateId: made.candidateId })).candidate; };
  const intent = (c: any) => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
  await save(theirs, first, { title: 'Salt and paper' });
  const copy = await freeze(theirs, 'Salt and paper');
  assert.deepEqual(await release(theirs, 'approve', intent(copy)), { status: 'denied' });
  assert.deepEqual(await release(came, 'approve', intent(copy)), { status: 'applied' });
  const approved = async () => !!(await release(owner, 'candidate', { candidateId: copy.id })).candidate.approval;
  assert.equal(await approved(), true);
  // A job that keeps the right to approve keeps what was approved. One without it doesn't.
  assert.deepEqual(await ask(owner, { do: 'change', person: boId, was: ['reviewer'], jobs: ['editor', 'reviewer'] }), { status: 'saved' }); assert.equal(await approved(), true);
  await ask(owner, { do: 'change', person: boId, was: ['editor', 'reviewer'], jobs: ['editor'] }); assert.equal(await approved(), false);
  await ask(owner, { do: 'change', person: boId, was: ['editor'], jobs: ['reviewer'] }); assert.equal(await approved(), false, 'and it doesn’t come back');
  await open('team');
  assert.deepEqual(await acts(), { Ada: ['prepare'], Bo: ['approve', 'publish'], Kit: ['approve', 'prepare', 'publish'] });
  await open('solo');
  assert.deepEqual(await acts(), { Ada: ['approve', 'prepare', 'publish'], Bo: ['approve', 'publish'], Kit: ['prepare'] });
});

test('an owner says who approves, once somebody else may, and that ends approvals that wait', async () => {
  const settings = async (cookie = owner) => (await get(cookie, '/api/settings')).json, now = async () => (await settings()).destinations[0];
  const choose = async (independent: unknown, more: object = {}, cookie = owner) => ask(cookie, { do: 'approval', destination: 'test', version: (await now()).version, independent, ...more });
  assert.deepEqual([(await get(undefined, '/api/settings')).status, await settings(theirs)], [401, { status: 'denied' }]);
  assert.deepEqual({ ...(await settings()), destinations: [{ ...(await now()), version: 0 }] }, { status: 'ok', destinations: [{ id: 'test', label: 'Test site', url: 'http://127.0.0.1:9', private: false, version: 0, independent: false, others: ['Bo Example'] }] });
  assert.deepEqual([await choose(true, {}, theirs), await choose(true, { version: 0 }), await choose(true, { destination: 'nowhere' }), await choose('yes'), await choose(undefined), await choose(true, { version: 'x' })], [{ status: 'denied' }, { status: 'stale' }, { status: 'stale' }, { status: 'invalid' }, { status: 'invalid' }, { status: 'stale' }]);

  await save(owner, first, { title: 'Paper and salt' });
  const { serving } = await release(owner, 'compare', { recordId: first, destinationId: 'test' }), made = await release(owner, 'freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', changes: [{ recordId: first, fieldId: 'title', value: 'Paper and salt' }] });
  const copy = async () => (await release(owner, 'candidate', { candidateId: made.candidateId })).candidate, approve = async (cookie: string) => { const c = await copy(); return (await release(cookie, 'approve', { operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion })).status; };
  assert.equal(await approve(owner), 'applied', 'alone, the owner approves their own work');
  const asked = { do: 'approval', destination: 'test', version: (await now()).version, independent: true };
  assert.deepEqual([await ask(owner, asked, 'rules'), await ask(owner, asked, 'rules'), await ask(owner, { ...asked, independent: false }, 'rules')], [{ status: 'saved' }, { status: 'saved' }, { status: 'mismatch' }]);
  assert.deepEqual([(await now()).independent, (await now()).version, (await copy()).approval], [true, asked.version + 1, null]);
  assert.deepEqual([await approve(owner), await approve(came)], ['denied', 'applied']);
  assert.deepEqual([(await events())[0].what, (await events())[0].independent], ['approval', true]);
  // Nobody else left who may: back to the owner alone, and not away from it again.
  await ask(owner, { do: 'change', person: boId, was: ['reviewer'], jobs: ['editor'] });
  assert.deepEqual([(await now()).others, await choose(false)], [[], { status: 'saved' }]);
  assert.match((await choose(true)).issues.independent, /Nobody else may approve yet/); assert.equal((await now()).independent, false);
  await ask(owner, { do: 'change', person: boId, was: ['editor'], jobs: ['reviewer'] });
  // After the command gave approving to Kit alone, choosing the owner gives it back to the owner.
  await openPublishing(state.database, folders, 'http://127.0.0.1:9', 'team', async () => { const accounts = identityPool(state.database); try { return await addPerson(accounts, state.secret, kit); } finally { await accounts.end(); } });
  assert.equal(await approve(owner), 'denied'); assert.deepEqual(await choose(false), { status: 'saved' }); assert.equal(await approve(owner), 'applied');
});

test('taking someone’s access away ends everything they have open, keeps what they wrote, and they can come back', async () => {
  await ask(owner, { do: 'change', person: boId, was: ['reviewer'], jobs: ['owner'] });
  assert.equal((await save(came, first, { room: 'Upper loft' })).json.status, 'saved');
  const agent = (await post(came, '/api/agents', { client: 'Bo’s agent', draftId: first, fields: ['title'] })).json, before = await count("draft_grants WHERE actor = $1", (await person(kit)).id);
  const [invited, link] = [(await ask(came, { do: 'invite', name: cy.name, email: cy.email, jobs: ['editor'] })).link.code, (await ask(owner, { do: 'link', person: boId })).link.code];
  assert.deepEqual(await ask(owner, { do: 'remove', person: boId }, 'bye'), { status: 'saved' });
  assert.deepEqual(await ask(owner, { do: 'remove', person: boId }, 'bye'), { status: 'saved' }, 'the same request again');
  assert.deepEqual([(await get(came, '/api/exhibitions')).status, await person(bo)], [401, undefined]);
  await assert.rejects(on.signIn(bo), /401/);
  assert.deepEqual([await enter(invited, cy.password), await enter(link, bo.password)], [[403, 'code'], [403, 'code']]);
  assert.equal((await on.http('POST', '/api/agent/draft/set-field', { origin: null, authorization: `Bearer ${agent.token}`, body: { draftId: first, operationId: 'x', baseRevision: 1, field: 'title', value: 'No' } })).status, 401);
  for (const table of ['draft_grants', 'link_grants', 'draft_creators', 'site_owners', 'releases.grants', 'identity.session', 'identity.account']) assert.equal(await count(`${table} WHERE ${table.startsWith('identity') ? '"userId"' : 'actor'} = $1`, boId), 0, table);
  assert.equal(await count('draft_grants WHERE actor = $1', (await person(kit)).id), before, 'nobody else lost anything');
  assert.ok((await get(owner, `/api/entries/${first}/activity`)).json.activity.some((a: any) => a.person.name === 'Bo Example' && a.what === 'saved'));
  assert.deepEqual((await get(owner, '/api/sign-ins')).json.signIns[0], { ...(await get(owner, '/api/sign-ins')).json.signIns[0], what: 'ended', person: { id: boId, name: 'Bo Example' } });
  assert.deepEqual([(await events())[0].what, (await events())[0].was], ['removed', ['owner']]);

  came = await joins({ ...bo, password: 'other synthetic words' }, 'reviewer');
  assert.deepEqual([(await person(bo)).id, (await person(bo)).jobs, (await titles(came)).length], [boId, ['reviewer'], 5], 'the same person as before');
});

test('an invitation that waits ends with the access of whoever came in another way meanwhile', async () => {
  const una = who('Una'), code = await invite(una, 'owner');
  await addColleague(state.database, state.secret, SITE, una); // As a command does, without the link.
  const { id } = await person(una); assert.deepEqual(await ask(owner, { do: 'remove', person: id }), { status: 'saved' });
  assert.deepEqual([await enter(code, una.password), await person(una), (await people()).invitations], [[403, 'code'], undefined, []]);
});

test('someone who lost their password gets a new way in, which ends their sessions', async () => {
  const { code } = (await ask(owner, { do: 'link', person: boId })).link, old = (await ask(owner, { do: 'link', person: boId })).link.code === code;
  assert.equal(old, false); assert.equal((await post(undefined, '/api/join/read', { code })).status, 403, 'a newer one replaces it');
  const now = (await ask(owner, { do: 'link', person: boId })).link.code, shown = (await post(undefined, '/api/join/read', { code: now })).json;
  assert.deepEqual([shown.kind, shown.email, shown.jobs, !!(await person(bo)).link], ['link', bo.email, [], true]);
  assert.equal((await get(came, '/api/exhibitions')).status, 200, 'until it is used');
  assert.deepEqual(await enter(now, bo.password), [201, 'joined']);
  assert.equal((await get(came, '/api/exhibitions')).status, 401);
  came = await on.signIn(bo);
  await assert.rejects(on.signIn({ ...bo, password: 'other synthetic words' }), /401/);
  assert.deepEqual([(await person(bo)).jobs, (await person(bo)).link, (await events())[0].what], [['reviewer'], undefined, 'used-link']);
  // Choosing a password themselves ends one that is still open, and an owner can take one back.
  const open = (await ask(owner, { do: 'link', person: boId })).link.code, next = 'synthetic words chosen by Bo';
  assert.equal((await post(came, '/api/account/password', { current: bo.password, password: next })).status, 200);
  assert.deepEqual([await enter(open, 'words someone else would choose'), (await person(bo)).link], [[403, 'code'], undefined]);
  assert.equal((await post(came, '/api/account/password', { current: next, password: bo.password })).status, 200);
  const last = (await ask(owner, { do: 'link', person: boId })).link.code;
  assert.deepEqual(await ask(owner, { do: 'take-back', invitation: (await person(bo)).link.id }), { status: 'saved' });
  assert.deepEqual([await enter(last, bo.password), (await events())[0].what, (await events())[0].about], [[403, 'code'], 'took-back', 'Bo Example']);
});

test('someone left with only the pictures gets no new one, is listed, and can lose those too. The command gives all of it back', async () => {
  const { id } = await person(kit); await on.admin.query('DELETE FROM members WHERE actor = $1', [id]); // As from before there were jobs.
  await on.admin.query('SELECT end_access($1, $2)', [SITE, id]); await on.admin.query('DELETE FROM draft_creators WHERE actor = $1', [id]); await on.admin.query('DELETE FROM releases.grants WHERE actor = $1', [id]);
  const pictures = async () => (await get(theirs, '/api/pictures')).json.pictures.map((p: any) => p.id), had = await pictures(); assert.ok(had.length);
  const add = async (n: string) => { await on.admin.query("INSERT INTO link_targets VALUES ($1, 'asset', $2, 'New', 'data:image/svg+xml,x')", [SITE, n]); await on.admin.query("SELECT share_target($1, 'asset', $2)", [SITE, n]); };
  await add('new-one'); assert.deepEqual(await pictures(), had);
  assert.deepEqual([(await person(kit)).has, await ask(owner, { do: 'remove', person: id })], [{ create: false, read: 0, save: 0 }, { status: 'saved' }]);
  assert.deepEqual([await person(kit), await count('link_grants WHERE actor = $1', id)], [undefined, 0]);
  await addColleague(state.database, state.secret, SITE, kit); theirs = await on.signIn(kit);
  await add('newer'); assert.ok((await pictures()).includes('newer'), 'as before their access was taken away');
  // Also when they were the only one with a job: what they make next still reaches the owner.
  const { rows: others } = await on.admin.query('SELECT actor, jobs FROM members'); await on.admin.query('DELETE FROM members'); await on.admin.query("INSERT INTO members VALUES ($1, $2, '{}')", [SITE, id]);
  await addColleague(state.database, state.secret, SITE, kit); const made = await create(theirs, 'Late light'); assert.equal((await get(owner, `/api/entries/${made}/draft`)).status, 200);
  for (const o of others) await on.admin.query('INSERT INTO members VALUES ($1, $2, $3) ON CONFLICT (site, actor) DO UPDATE SET jobs = excluded.jobs', [SITE, o.actor, o.jobs]);
  assert.deepEqual(await ask(owner, { do: 'change', person: id, was: [], jobs: ['editor'] }), { status: 'saved' });
});

test('two owners who remove each other at once leave one, and a save beside a removal is stored whole or not at all', { timeout: 60_000 }, async () => {
  const cookies: { [email: string]: string } = {}; for (const p of [bo, cy]) if (p === cy) cookies[p.email] = await joins(cy, 'owner');
  await ask(owner, { do: 'change', person: boId, was: ['reviewer'], jobs: ['owner'] }); cookies[bo.email] = came;
  const cyId = (await person(cy)).id;
  const both = await Promise.all([post(cookies[bo.email], '/api/people', { operationId: 'a', change: { do: 'remove', person: cyId } }), post(cookies[cy.email], '/api/people', { operationId: 'b', change: { do: 'remove', person: boId } })]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 401], both.map(r => r.text).join(' '));
  assert.equal(await count('site_owners WHERE actor = ANY ($1::text[])', [boId, cyId]), 1);
  const left = both[0]!.status === 200 ? bo : cy, id = left === bo ? boId : cyId, cookie = cookies[left.email]!;
  // Many of their saves and new entries on the way when their access goes. Each is stored or refused, and nothing is left over.
  const saves = Array.from({ length: 12 }, (_, n) => n % 3 ? save(cookie, first, { room: `Room ${n}` }, `beside-${n}`) : post(cookie, '/api/exhibitions', { title: `Beside ${n}`, operationId: `beside-${n}` }));
  const [gone, ...sent] = await Promise.all([ask(owner, { do: 'remove', person: id }), ...saves.map(s => s.catch(() => null))]);
  assert.deepEqual(gone, { status: 'saved' });
  assert.ok(sent.every(r => r === null || [200, 201, 401].includes(r.status)), sent.map(r => r?.status).join());
  assert.equal(await count('draft_grants WHERE actor = $1', id), 0);
  assert.equal(await count("edits WHERE operation LIKE 'beside-%' AND actor = $1", id), sent.filter(r => r?.json?.status === 'saved').length);
  assert.equal((await get(cookie, '/api/exhibitions')).status, 401);
});

test('stages added where the owners said who approves have the same rule and the same people, and no invented reviewer', async () => {
  const no = async () => { throw new Error('nobody is made up for a site that has its own reviewers'); }, urls = { dev: 'http://127.0.0.1:7', test: 'http://127.0.0.1:9', production: 'http://127.0.0.1:8' };
  await openPublishing(state.database, folders, urls.test, 'solo', no);
  const dee = who('Dee'), hers = await joins(dee, 'reviewer'), settings = async () => (await get(owner, '/api/settings')).json.destinations;
  assert.deepEqual(await ask(owner, { do: 'approval', destination: 'test', version: (await settings())[0].version, independent: true }), { status: 'saved' });
  // Someone leaves at that very moment. Adding the stages waits for that, and gives them nothing there.
  const eve = who('Eve'); await joins(eve, 'reviewer'); const { id: gone } = await person(eve), leaves = await on.admin.connect();
  await leaves.query('BEGIN'); await leaves.query("SELECT installation.set_jobs($1, $2, '{}', $3)", [SITE, gone, (await person(ada)).id]);
  const adding = openStages(state.database, folders, urls, undefined, no);
  while (!(await on.admin.query("SELECT FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).rowCount) await new Promise(r => setTimeout(r, 20));
  await leaves.query('COMMIT'); leaves.release(); const { mode, added } = await adding; assert.equal(await count('releases.grants WHERE actor = $1', gone), 0);
  assert.deepEqual([mode, added, (await settings()).map((d: any) => [d.id, d.independent])], ['jobs', ['Development', 'Production'], [['dev', true], ['test', true], ['production', true]]]);
  assert.deepEqual([(await settings()).map((d: any) => d.private), (await events()).find((e: any) => e.what === 'approval').stage], [[true, true, false], 'Test site']);
  const may = async (cookie: string) => (await release(cookie, 'destinations')).map((d: any) => d.may.join());
  assert.deepEqual([await may(hers), await may(owner)], [Array(3).fill('approve,publish'), Array(3).fill('prepare,approve,publish')]);
});

test('it takes a moment on a site with many entries, and nothing private is printed', { timeout: 60_000 }, async () => {
  const [{ collection, fields }] = (await on.admin.query("SELECT c.id AS collection, array_agg(f.id) AS fields FROM collections c JOIN collection_fields f ON f.site = c.site AND f.collection = c.id WHERE c.owner = 'project' GROUP BY c.id")).rows;
  await on.admin.query('SELECT create_draft($1, $$many-$$ || n, $2::text[]) FROM generate_series(1, 1000) n', [SITE, fields]);
  assert.equal(await count('entry_collections WHERE collection = $1', collection) > 1000, true);
  const { id } = await person(kit), timed = async (change: object) => { const at = performance.now(); assert.deepEqual(await ask(owner, change), { status: 'saved' }); return Math.round(performance.now() - at); };
  const times = [await timed({ do: 'change', person: id, was: ['editor'], jobs: ['owner'] }), await timed({ do: 'change', person: id, was: ['owner'], jobs: ['reviewer'] }), await timed({ do: 'remove', person: id })];
  // The operator's command still gives that back, as its guide says.
  await assert.rejects(on.signIn(kit), /401/);
  await addColleague(state.database, state.secret, SITE, kit); assert.ok((await get(await on.signIn(kit), '/api/exhibitions')).json.entries.length > 1000);
  assert.ok(times.every(t => t < 6000), times.join()); console.log(`1,000 more entries: made an owner in ${times[0]} ms, a reviewer in ${times[1]} ms, removed in ${times[2]} ms`);
  assert.doesNotMatch(printed.join('\n'), /synthetic|example\.test/);
});
