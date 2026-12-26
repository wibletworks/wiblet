import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asTheyAre, named, permits, sameJobs, settled, told } from '../connected/jobs.ts';
import { codeIn, linkTo, peopleAccess, readLink, readRecovery, useCode, useRecovery, type Happened, type PeopleChange } from '../connected/people-access.ts';

// What the People screen says and how it reads the server. A stand-in for the transport only: apps/server/test/people.test.ts has the real answers.
const answers = (value: unknown) => peopleAccess({ request: async () => { if (value instanceof Error) throw value; return value; } });
const web = (status: number, value?: unknown) => (async () => value === undefined ? new Response('no', { status }) : Response.json(value, { status })) as unknown as typeof fetch;
const lost = (async () => { throw new Error('lost'); }) as unknown as typeof fetch;
const bo = { id: 'u-bo', name: 'Bo', email: 'bo@example.test', you: false, first: false, jobs: ['editor'], agents: 0, acts: [], lastSignIn: '2026-12-24T10:00:00Z' };

test('jobs add up, and Owner covers the others', () => {
  assert.deepEqual([settled(['owner', 'editor']), settled(['reviewer', 'editor']), settled([])], [['owner'], ['editor', 'reviewer'], []]);
  assert.ok(sameJobs(['reviewer', 'editor'], ['editor', 'reviewer']) && sameJobs(['owner', 'editor'], ['owner']) && !sameJobs(['editor'], ['reviewer']));
  assert.deepEqual([named(['reviewer', 'editor']), named(['owner'])], ['Editor and Reviewer', 'Owner']);
});

test('what a job permits is said in full, with what it doesn’t', () => {
  const say = (...jobs: Parameters<typeof permits>[0]) => { const { can, cannot } = permits(jobs, 'Exhibitions'); return { can: can.join(' '), cannot: cannot.join(' ') }; };
  const editor = say('editor'), reviewer = say('reviewer'), both = say('editor', 'reviewer'), owner = say('owner', 'editor');
  assert.match(editor.can, /Open and change all exhibitions .*later\. Add exhibitions.*Send changes for approval\.$/); assert.match(editor.cannot, /^Approve or publish\./);
  assert.match(reviewer.can, /^Open and read all exhibitions .* Approve changes and publish them\.$/); assert.match(reviewer.cannot, /^Change or add anything\./);
  assert.ok(/Send/.test(both.can) && /Approve/.test(both.can) && !/Approve|Change or add/.test(both.cannot));
  for (const { cannot } of [editor, reviewer, both]) assert.match(cannot, /kept to the owners\. Use Settings, apart from their own account\./);
  assert.match(owner.can, /kept to the owners.*People, Agents/); assert.match(owner.cannot, /their own access/);
  assert.deepEqual(permits([], 'Exhibitions'), { can: [], cannot: [] });
});

test('someone from before is described by what they have', () => {
  assert.match(asTheyAre({ has: { create: true, read: 3, save: 2 }, acts: [] }, 'Exhibitions'), /^Got access outside this screen\. Can add exhibitions, change 2 of the entries there are now and read 1 more\. Choose/);
  assert.match(asTheyAre({ has: { create: false, read: 4, save: 0 }, acts: ['approve', 'publish'] }, 'Exhibitions'), /Can read 4 of the entries there are now and approve and publish\./);
  assert.match(asTheyAre({ acts: [] }, 'Exhibitions'), /Can open nothing now\./);
});

test('the record names who, what and about whom', () => {
  const line = (e: Partial<Happened>) => told({ id: 1, at: bo.lastSignIn, by: 'Ada', about: 'Bo', what: 'changed', ...e });
  assert.equal(line({ was: ['editor'], jobs: ['owner'] }), 'Ada changed what Bo may do from Editor to Owner');
  assert.equal(line({ was: [], jobs: ['editor'] }), 'Ada changed what Bo may do to Editor');
  assert.deepEqual([line({ what: 'removed' }), line({ what: 'joined', by: 'Bo', jobs: ['reviewer'] }), line({ what: 'took-back', by: undefined as unknown as string })], ['Ada took away Bo’s access', 'Bo joined as Reviewer', 'Someone no longer here took back a link for Bo']);
  assert.deepEqual([true, false].map(independent => line({ what: 'approval', about: undefined, independent })), ['Ada chose who approves changes: someone who didn’t work on the change', 'Ada chose who approves changes: the owner alone']);
  assert.equal(line({ what: 'approval', about: undefined, independent: false, stage: 'Production' }), 'Ada chose who approves changes on Production: the owner alone');
  assert.deepEqual([line({ what: 'recovery-made', by: undefined }), line({ what: 'recovered', by: 'Bo' })], ['Whoever runs this installation made a code for Bo to replace a lost authenticator', 'Bo replaced a lost authenticator']);
  assert.match(line({ what: 'something new' as Happened['what'] }), /doesn’t know/);
});

test('a list is taken whole or not at all', async () => {
  assert.deepEqual(await answers({ status: 'ok', people: [bo], invitations: [] }).read(), { people: [bo], invitations: [] });
  assert.equal(await answers({ status: 'denied' }).read(), null);
  for (const odd of [null, {}, { status: 'ok', people: [{ ...bo, jobs: ['admin'] }], invitations: [] }, { status: 'ok', people: [{ ...bo, jobs: [] }], invitations: [] }, { status: 'ok', people: [bo] }, new Error('503')]) await assert.rejects(answers(odd).read(), JSON.stringify(odd));
  assert.deepEqual(await answers({ status: 'ok', more: true, events: [{ id: 1, at: bo.lastSignIn, what: 'joined' }] }).events(), { more: true, events: [{ id: 1, at: bo.lastSignIn, what: 'joined' }] });
  await assert.rejects(answers({ status: 'ok', more: true, events: [{ id: 'x' }] }).events());
});

test('where the site goes is taken whole or not at all, and only as a web address', async () => {
  const place = { id: 'test', label: 'Test site', url: 'http://127.0.0.1:4322', private: false, version: 1, independent: false, others: ['Bo'] };
  assert.deepEqual([await answers({ status: 'ok', destinations: [place] }).settings(), await answers({ status: 'ok', destinations: [] }).settings(), await answers({ status: 'denied' }).settings()], [[place], [], null]);
  for (const odd of [null, {}, { status: 'ok' }, ...[{ url: 'javascript:alert(1)' }, { version: '1' }, { independent: null }, { others: [1] }, { private: undefined }].map(o => ({ status: 'ok', destinations: [{ ...place, ...o }] })), new Error('503')]) await assert.rejects(answers(odd).settings(), JSON.stringify(odd));
});

test('a change sends its operation ID, and anything unclear may have been done', async () => {
  const sent: unknown[] = [], change: PeopleChange = { do: 'remove', person: 'u-bo' };
  await peopleAccess({ request: async (...asked) => { sent.push(asked); return { status: 'saved' }; } }).change('op-1', change);
  assert.deepEqual(sent, [['/api/people', { operationId: 'op-1', change }]]);
  const link = { code: 'x'.repeat(43), endsAt: bo.lastSignIn };
  for (const said of [{ status: 'saved' }, { status: 'saved', link }, { status: 'stale' }, { status: 'repeated' }, { status: 'denied', why: 'self' }, { status: 'denied' }, { status: 'invalid', issues: { email: 'No.' } }]) assert.deepEqual(await answers(said).change('a', change), said);
  for (const odd of [new Error('lost'), null, {}, { status: 'fine' }]) assert.deepEqual(await answers(odd).change('a', change), { status: 'unknown' });
});

test('a link’s code stays behind the #, and only a clear answer counts', async () => {
  const code = 'a1_-'.repeat(11).slice(0, 43), link = linkTo('http://127.0.0.1:4320', code);
  assert.equal(link, `http://127.0.0.1:4320/workbench/#/join/${code}`);
  assert.deepEqual([codeIn(new URL(link).hash), codeIn('#/exhibitions'), codeIn('#/join/short'), codeIn(`#/join/${code}/x`)], [code, undefined, undefined, undefined]);
  const shown = { kind: 'invitation', name: 'Bo', email: 'bo@example.test', jobs: ['editor'], by: 'Ada', site: 'Ninefold Yard', endsAt: bo.lastSignIn };
  assert.deepEqual([await readLink(code, web(200, shown)), await readLink(code, web(403, { error: 'code' }))], [shown, null]);
  for (const odd of [web(503), web(200, { kind: 'invitation' }), lost]) await assert.rejects(readLink(code, odd));
  assert.deepEqual([await useCode(code, 'p', web(201, { status: 'joined' })), await useCode(code, 'p', web(403, { error: 'code' })), await useCode(code, 'p', web(422, { error: 'password' }))], ['joined', 'code', 'password']);
  const key = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  for (const authenticator of ['yours', { key, setup: 'sealed' }]) assert.deepEqual(await readLink(code, web(200, { ...shown, authenticator })), { ...shown, authenticator });
  for (const authenticator of ['mine', null, { key }, { key: 'javascript:', setup: 'sealed' }]) await assert.rejects(readLink(code, web(200, { ...shown, authenticator })));
  assert.deepEqual([await useCode(code, 'p', web(422, { error: 'authenticator' })), await useCode(code, 'p', web(429, { error: 'wait' }))], ['authenticator', 'wait']);
  let body: unknown; await useCode(code, 'p', async (_, init) => { body = JSON.parse(String(init!.body)); return web(201, {})('', {}); }, { setup: 's', authenticator: '123456' });
  assert.deepEqual(body, { code, password: 'p', setup: 's', authenticator: '123456' });
  for (const odd of [web(503, { error: 'unavailable' }), web(200, {}), lost, web(500)]) assert.equal(await useCode(code, 'p', odd), 'unknown');
});

test('replacing a lost authenticator says done only for a clear answer', async () => {
  const given = { email: bo.email, password: 'p', code: 'c' }, more = { ...given, setup: 's', authenticator: '123456' }, key = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  assert.deepEqual(await readRecovery(given, web(200, { key, setup: 'sealed' })), { key, setup: 'sealed' });
  assert.deepEqual([await readRecovery(given, web(403, { error: 'refused' })), await readRecovery(given, web(404, { error: 'off' }))], ['refused', 'off']);
  assert.deepEqual([await readRecovery(given, web(429, { error: 'wait' })), await useRecovery(more, web(429, { error: 'wait' }))], ['wait', 'wait']);
  for (const odd of [web(503, {}), web(200, {}), web(200, 'yours'), web(200, { key: 'javascript:', setup: 's' }), lost]) assert.equal(await readRecovery(given, odd), 'unknown');
  assert.deepEqual([await useRecovery(more, web(201, { status: 'recovered' })), await useRecovery(more, web(403, { error: 'refused' })), await useRecovery(more, web(422, { error: 'authenticator' }))], ['recovered', 'refused', 'authenticator']);
  for (const odd of [web(503, { error: 'unavailable' }), web(200, {}), web(403, {}), lost]) assert.equal(await useRecovery(more, odd), 'unknown');
  let body: unknown; await useRecovery(more, async (_, init) => { body = JSON.parse(String(init!.body)); return web(201, {})('', {}); }); assert.deepEqual(body, more);
});
