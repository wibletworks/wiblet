import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, forget, signIn, signOut, whoIsHere, type Person } from '../connected/connection.ts';
import { releaseConnection } from '../connected/release-connection.ts';
import { DraftSession } from '../src/draft-session.ts';

// A stand-in for the transport only. Nothing here proves Better Auth, the server or the database.
const jo: Person = { id: 'u-jo', name: 'Jo', email: 'jo@example.test' };
const draft = { draftId: 'spring', revision: 3, body: { title: 'Tides' }, readOnly: [] };
type Call = { method: string; path: string; body: any; signal: AbortSignal | undefined };
function wire(answers: { [route: string]: (call: Call) => unknown }) {
  const calls: Call[] = [];
  const send = (async (path: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? 'GET', path, body: init.body ? JSON.parse(String(init.body)) : undefined, signal: init.signal ?? undefined };
    calls.push(call);
    assert.equal(init.credentials, 'same-origin');
    const a = await (answers[`${call.method} ${path}`] ?? (() => 404))(call);
    return a instanceof Response ? a : typeof a === 'number' ? new Response('no', { status: a }) : Response.json(a);
  }) as typeof fetch;
  return { send, calls };
}
function storage() {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear() } as Storage;
}
const here = () => ({ session: {}, user: jo });
function linked(answers: Parameters<typeof wire>[0], kept = storage(), person = jo) {
  const w = wire({ 'GET /api/auth/get-session': here, 'GET /api/draft': () => ({ status: 'ok', draft }), 'POST /api/draft': () => ({ status: 'saved', revision: 4 }), ...answers });
  const ended: unknown[] = [];
  const whole = connect({ person, send: w.send, storage: kept, onEnd: (why, left) => ended.push([why, left]) });
  return { ...w, whole, link: { ...whole, ...whole.open(null, 'tides') }, kept, ended };
}
const request = { draftId: 'tides', operationId: 'op-1', baseRevision: 3, body: { title: 'Tide' } };

test('who is here: someone, nobody, or no answer', async () => {
  const ask = (a: unknown) => whoIsHere(wire({ 'GET /api/auth/get-session': () => a }).send);
  assert.deepEqual(await ask({ session: {}, user: { ...jo, image: null } }), jo);
  assert.equal(await ask(null), null);
  assert.equal(await ask(401), null);
  await assert.rejects(ask(503));
  await assert.rejects(ask({ user: { name: 'no id' } }), 'an answer we don’t understand isn’t “nobody”');
});

test('signing in sends the email and password once and says what happened', async () => {
  const sent = wire({ 'POST /api/auth/sign-in/email': () => ({ user: jo }) });
  assert.equal(await signIn('jo@example.test', 'synthetic', sent.send), 'in');
  assert.deepEqual(sent.calls.map(c => c.body), [{ email: 'jo@example.test', password: 'synthetic' }]);
  for (const [status, said] of [[401, 'refused'], [422, 'refused'], [429, 'wait'], [500, 'unknown']] as const)
    assert.equal(await signIn('a', 'b', wire({ 'POST /api/auth/sign-in/email': () => status }).send), said);
  assert.equal(await signIn('a', 'b', async () => { throw new Error('offline'); }), 'unknown');
});

test('sign-out is only confirmed by the server', async () => {
  assert.equal(await signOut(wire({ 'POST /api/auth/sign-out': () => ({ success: true }) }).send), true);
  assert.equal(await signOut(wire({ 'POST /api/auth/sign-out': () => 500 }).send), false);
  assert.equal(await signOut(async () => { throw new Error('offline'); }), false);
});

test('a save is the request as given, under the server’s name for the draft', async () => {
  const { link, calls } = linked({});
  const read = await link.gateway.read('tides');
  assert.deepEqual(read, { status: 'ok', draft: { ...draft, draftId: 'tides' } });
  assert.deepEqual(await link.gateway.save(request), { status: 'saved', revision: 4 });
  assert.deepEqual(calls.find(c => c.method === 'POST')!.body, { ...request, draftId: 'spring' });
});

test('domain answers pass through, and anything else is an unknown outcome', async () => {
  for (const status of ['stale', 'mismatch', 'missing', 'denied', 'invalid']) {
    const { link } = linked({ 'POST /api/draft': () => ({ status }) });
    await link.gateway.read('tides');
    assert.deepEqual(await link.gateway.save(request), { status });
  }
  for (const odd of [500, {}, null, { status: 'saved' }, { status: 'fine' }]) {
    const { link, ended } = linked({ 'POST /api/draft': () => odd });
    await link.gateway.read('tides');
    await assert.rejects(link.gateway.save(request), JSON.stringify(odd));
    assert.deepEqual(ended, []);
  }
  for (const odd of [503, null, { status: 'ok' }, { status: 'ok', draft: { ...draft, body: null } }, { status: 'ok', draft: { ...draft, readOnly: 'all' } }])
    await assert.rejects(linked({ 'GET /api/draft': () => odd }).link.gateway.read('tides'), JSON.stringify(odd));
});

test('an expired session ends the connection once and clears kept work', async () => {
  const { link, kept, ended } = linked({ 'POST /api/draft': () => 401 });
  await link.gateway.read('tides');
  link.recovery.store('tides', 'unsent');
  await assert.rejects(link.gateway.save(request));
  await assert.rejects(link.gateway.read('tides'));
  assert.deepEqual(ended, [['expired', 'cleared']]);
  link.recovery.store('tides', 'late');
  assert.equal(kept.length, 0, 'nothing late is kept either');
  assert.equal(link.recovery.load('tides'), null);
});

test('nothing is saved as someone else who has signed in from another tab', async () => {
  let user = jo;
  const { link, calls, ended } = linked({ 'GET /api/auth/get-session': () => ({ user }) });
  await link.gateway.read('tides');
  user = { ...jo, id: 'u-kit' };
  await assert.rejects(link.gateway.save(request));
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  assert.deepEqual(ended, [['changed', 'none']]);
});

test('a read answered for someone else is never used', async () => {
  let user = jo;
  const { link, ended } = linked({ 'GET /api/auth/get-session': () => ({ user }), 'GET /api/draft': () => { user = { ...jo, id: 'u-kit' }; return { status: 'ok', draft }; } });
  await assert.rejects(link.gateway.read('tides'));
  assert.deepEqual(ended, [['changed', 'none']]);
});

test('leaving stops what is out and ignores its answer', async () => {
  let answer!: (v: unknown) => void;
  const { link, calls, ended } = linked({ 'GET /api/draft': () => new Promise(r => { answer = r; }) });
  const reading = assert.rejects(link.gateway.read('tides'));
  await new Promise(r => setImmediate(r));
  assert.equal(link.leave(), 'none');
  assert.equal(calls.at(-1)!.signal!.aborted, true);
  answer({ status: 'ok', draft }); await reading;
  assert.deepEqual(ended, []);
});

test('kept work belongs to one person and one draft', async () => {
  const kept = storage();
  const first = linked({}, kept); await first.link.gateway.read('tides');
  first.link.recovery.store('tides', 'Jo’s');
  const again = linked({}, kept); await again.link.gateway.read('tides');
  assert.equal(again.link.recovery.load('tides'), 'Jo’s');
  const other = linked({ 'GET /api/draft': () => ({ status: 'ok', draft: { ...draft, draftId: 'another' } }) }, kept); await other.link.gateway.read('tides');
  assert.equal(other.link.recovery.load('tides'), null, 'another draft');
  linked({}, kept, { ...jo, id: 'u-kit' });
  assert.equal(kept.length, 0, 'someone else signing in removes it');
});

test('clearing says when the browser refused', () => {
  const kept = storage();
  assert.equal(forget(kept), 'none');
  kept.setItem('wiblet:draft:u-jo:x', 'unsent'); kept.setItem('unrelated', 'stays');
  assert.equal(forget({ ...kept, length: 2, key: kept.key, removeItem: () => { throw new Error('no'); } } as Storage), 'failed');
  assert.equal(forget(kept), 'cleared');
  assert.equal(kept.getItem('unrelated'), 'stays');
});

test('a different draft in place of this one is refused', async () => {
  let id = 'spring';
  const { link } = linked({ 'GET /api/draft': () => ({ status: 'ok', draft: { ...draft, draftId: id } }) });
  await link.gateway.read('tides');
  id = 'another';
  await assert.rejects(link.gateway.read('tides'));
});

test('a draft session over the connection reopens unsent work and settles the same operation', async () => {
  const seen: any[] = [];
  let lose = true;
  const kept = storage();
  const server = { 'POST /api/draft': (c: Call) => { seen.push(c.body); return lose ? 503 : { status: 'saved', revision: 4 }; } };
  const run = () => {
    const l = linked(server, kept), due: (() => void)[] = [];
    return { ...l, due, session: new DraftSession({ draftId: 'tides', gateway: l.link.gateway, recovery: l.link.recovery, schedule: r => { due.push(r); return () => {}; } }) };
  };
  const settle = () => new Promise(r => setTimeout(r, 5));
  const one = run(); await one.session.open();
  one.session.edit('title', 'Tide'); one.due.at(-1)!(); await settle();
  assert.equal(one.session.get().phase, 'unconfirmed');
  one.session.close(); lose = false;
  const two = run(); await two.session.open(); await settle();
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[1], seen[0], 'the same operation, base and value');
});

const entries = [{ id: 'e-1', title: 'Tides' }, { id: 'e-2', title: '' }];

test('the list holds what the server names, and an older server has none', async () => {
  const list = (a: unknown) => linked({ 'GET /api/exhibitions': () => a }).whole.entries();
  assert.deepEqual(await list({ entries: [{ ...entries[0], extra: 1 }, entries[1]] }), entries);
  assert.deepEqual(await list({ entries: [] }), []);
  assert.equal(await list(404), null, 'only the single draft is there');
  for (const odd of [503, null, [], { entries: null }, { entries: [{ id: 'e-1' }] }, { entries: [{ id: '../draft', title: 'x' }] }, { entries: [entries[0], entries[0]] }])
    await assert.rejects(list(odd), JSON.stringify(odd));
  const gone = linked({ 'GET /api/exhibitions': () => 401 });
  await assert.rejects(gone.whole.entries());
  assert.deepEqual(gone.ended, [['expired', 'none']]);
});

test('when each last changed is what the server says, and what isn’t a time is left out', async () => {
  const last = (a: unknown) => linked({ 'GET /api/collections/exhibition/changes': () => a }).whole.lastChanges('exhibition'), kit = { at: '2027-01-02T10:00:00Z', by: 'Kit Example', agent: 'Tidy' };
  assert.deepEqual(await last({ changes: { 'e-1': kit, 'e-2': { at: 'soon' }, 'e-3': null, 'e-4': { ...kit, mine: 'yes' } } }), { 'e-1': kit });
  assert.equal(await last(404), null, 'an older server has no such answer');
  for (const odd of [503, null, [], { changes: null }]) await assert.rejects(last(odd), JSON.stringify(odd));
});

test('a list answered for someone else is never used', async () => {
  let user = jo;
  const { whole, ended } = linked({ 'GET /api/auth/get-session': () => ({ user }), 'GET /api/exhibitions': () => { user = { ...jo, id: 'u-kit' }; return { entries }; } });
  await assert.rejects(whole.entries());
  assert.deepEqual(ended, [['changed', 'none']]);
});

test('creating sends a title once and never guesses that it worked', async () => {
  const make = (a: unknown) => { const l = linked({ 'POST /api/exhibitions': () => a }); return { ...l, done: l.whole.create('Low water', 'a') }; };
  const made = make({ id: 'e-3', title: 'Low water' });
  assert.deepEqual(await made.done, { status: 'created', entry: { id: 'e-3', title: 'Low water' } });
  assert.deepEqual(made.calls.filter(c => c.method === 'POST').map(c => [c.path, c.body]), [['/api/exhibitions', { title: 'Low water', operationId: 'a' }]]);
  for (const [a, status] of [[422, 'refused'], [400, 'refused'], [409, 'refused'], [403, 'denied'], [503, 'unknown'], [{}, 'unknown'], [{ id: '', title: 'x' }, 'unknown']] as const) {
    const l = make(a);
    assert.deepEqual(await l.done, { status }, JSON.stringify(a));
    assert.equal(l.calls.filter(c => c.method === 'POST').length, 1, 'and never sends it again');
  }
  const gone = make(401);
  await assert.rejects(gone.done);
  assert.deepEqual(gone.ended, [['expired', 'none']]);
});

test('nothing is created as someone else', async () => {
  const { whole, calls, ended } = linked({ 'GET /api/auth/get-session': () => ({ user: { ...jo, id: 'u-kit' } }), 'POST /api/exhibitions': () => entries[0] });
  await assert.rejects(whole.create('Low water', 'a'));
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  assert.deepEqual(ended, [['changed', 'none']]);
});

test('the list of who signed in is whole and understood, or not shown', async () => {
  const one = { id: 7, at: '2026-12-24T10:15:00Z', what: 'ended', person: { id: 'u-kit', name: 'Kit' } }, gone = { ...one, id: 6, person: { id: 'u-old' } };
  const ask = (a: unknown, before?: number) => linked({ 'GET /api/sign-ins': () => a, 'GET /api/sign-ins?before=7': () => a }).whole.signIns(before);
  assert.deepEqual(await ask({ status: 'ok', more: true, signIns: [one, gone] }), { status: 'ok', more: true, signIns: [one, gone] });
  assert.deepEqual(await ask({ status: 'ok', more: false, signIns: [gone] }, 7), { status: 'ok', more: false, signIns: [gone] });
  assert.deepEqual(await ask({ status: 'denied' }), { status: 'denied' });
  for (const bad of [503, 404, {}, { status: 'ok', signIns: [] }, ...[{ id: '7' }, { at: 'soon' }, { what: 'left' }, { person: {} }].map(x => ({ status: 'ok', more: false, signIns: [{ ...one, ...x }] }))]) await assert.rejects(ask(bad), JSON.stringify(bad));
  const over = linked({ 'GET /api/sign-ins': () => 401 });
  await assert.rejects(over.whole.signIns()); assert.deepEqual(over.ended, [['expired', 'none']]);
});

test('each entry has its own address, draft name and kept work', async () => {
  const draftOf = (id: string) => () => ({ status: 'ok', draft: { ...draft, draftId: `server-${id}` } });
  const { whole, calls, kept } = linked({ 'GET /api/exhibitions/e-1/draft': draftOf('1'), 'GET /api/exhibitions/e-2/draft': draftOf('2'), 'POST /api/exhibitions/e-2/draft': () => ({ status: 'saved', revision: 4 }) });
  const one = whole.open('e-1', 'e-1'), two = whole.open('e-2', 'e-2');
  await one.gateway.read('e-1'); await two.gateway.read('e-2');
  assert.deepEqual(await two.gateway.save({ ...request, draftId: 'e-2' }), { status: 'saved', revision: 4 });
  assert.deepEqual(calls.filter(c => c.method === 'POST').map(c => [c.path, c.body.draftId]), [['/api/exhibitions/e-2/draft', 'server-2']]);
  assert.equal(whole.hasKept(), false);
  one.recovery.store('e-1', 'one'); two.recovery.store('e-2', 'two');
  two.recovery.clear('e-2');
  assert.equal(one.recovery.load('e-1'), 'one', 'clearing one entry leaves the other');
  assert.equal(two.recovery.load('e-2'), null);
  assert.deepEqual([whole.hasKept(), whole.keptIn()], [true, ['e-1']]);
  assert.equal(whole.leave(), 'cleared');
  assert.equal(kept.length, 0);
  assert.equal(whole.hasKept(), false);
});

test('the ID of an unanswered request is kept, isn’t called unsaved work, and goes with the person', async () => {
  const kept = storage(), { whole } = linked({ 'POST /api/release/history': () => undefined }, kept);
  whole.keep('copy').store('c-7', 'o-1');
  assert.deepEqual([whole.keep('copy').load('c-7'), whole.keep('review').load('c-7')], ['o-1', null]);
  assert.equal(linked({}, kept).whole.keep('copy').load('c-7'), 'o-1', 'after a reload too');
  assert.equal(whole.hasKept(), false);
  assert.equal(whole.leave(), 'none', 'so nobody is told that work was removed');
  assert.equal(kept.length, 0);
  assert.equal(whole.keep('copy').load('c-7'), null);
});

test('a server from before publishing offers nowhere to publish, and one that can’t answer isn’t taken for it', async () => {
  const place = { id: 'test', label: 'Test site', url: 'http://127.0.0.1:4321', may: ['prepare'] };
  const asked = (answer: () => Promise<unknown>) => releaseConnection({ request: answer, keep: () => ({ load: () => null, store() {}, clear() {} }) }).places();
  assert.deepEqual(await asked(async () => [place]), [place]);
  assert.deepEqual(await asked(async () => { throw Object.assign(new Error('no such address'), { status: 404 }); }), []);
  await assert.rejects(asked(async () => { throw Object.assign(new Error('unavailable'), { status: 503 }); }));
});

test('a served page is asked of the stage that was chosen', async () => {
  const sent: unknown[] = [], line = { request: async (path: string, body: unknown) => { sent.push([path, body]); return { html: '<h1>Tides</h1>' }; }, keep: () => ({ load: () => null, store() {}, clear() {} }) } as never;
  for (const id of ['test', 'production']) assert.equal(await releaseConnection(line).servedPage('/exhibitions/tides', id), '<h1>Tides</h1>');
  assert.deepEqual(sent, ['test', 'production'].map(destinationId => ['/api/release/served-page', { path: '/exhibitions/tides', destinationId }]));
});

/** One answer to every request, or a status that isn’t one. */
const said = (answer: unknown) => releaseConnection({ request: async () => { if (typeof answer === 'number') throw Object.assign(new Error('no'), { status: answer }); return answer; }, keep: () => ({ load: () => null, store() {}, clear() {} }), keptIn: () => [] });
const at = (id: string, n: number) => ({ id, label: id, url: '', releaseId: `${id[0]}-${n}`, generation: n });
const opens = { recordId: 'tides', recordTitle: 'Tides', fieldId: 'opens', source: '2027-02-05', target: null, take: 'source' };
const between = { from: at('test', 4), to: at('production', 11), base: ['p-10', null], goes: [opens], kept: [{ ...opens, fieldId: null, has: 'target', take: 'target', since: 'p-11' }], choose: [{ ...opens, take: null }], design: { source: 'a', target: 'b', verdict: 'choose', take: null }, exact: false, nothing: false,
  drops: [{ fieldId: 'room', recordId: 'tides', recordTitle: 'Tides' }], removes: [{ path: '/a', label: 'A' }], wrong: ['Because.'] };

test('what is between two stages is taken only whole, and only for the two that were asked about', async () => {
  const ask = (answer: unknown) => said(answer).between({ from: 'test', to: 'production' });
  assert.deepEqual(await ask(between), between); assert.equal(await ask(null), null);
  assert.equal(await ask(404), null, 'a server from before stages'); await assert.rejects(ask(503));
  const { design: _, ...plain } = between; assert.deepEqual(await ask(plain), plain);
  for (const odd of [{}, [], 'no', { from: at('dev', 1) }, { to: at('test', 4) }, { to: { ...at('production', 11), generation: '11' } }, { base: 'p-10' }, { goes: undefined }, { kept: [{ ...opens, take: 'both' }] }, { choose: [{ recordId: 'tides', recordTitle: 'Tides', fieldId: 'opens', take: null }] }, { goes: [{ ...opens, fieldId: 7 }] },
    { design: {} }, { design: { ...between.design, verdict: 'maybe' } }, { exact: undefined }, { nothing: 'no' }, { drops: [{ fieldId: 'room' }] }, { removes: ['/a'] }, { wrong: [1] }].map(x => typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length ? { ...between, ...x } : x)) await assert.rejects(ask(odd), JSON.stringify(odd));
});

test('another copy that could be approved with it is taken only whole, and never for the same stage', async () => {
  const copy = { id: 'c-7', digest: 'sha256:0', destination: at('test', 0), base: { releaseId: 't-4', generation: 4 }, serving: null, preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: '', policyVersion: 'p1', included: [], leftOut: [], pages: [], approval: null, blockers: [], activation: null, may: { approve: true, publish: true } };
  const ask = async (together: unknown) => (await said({ status: 'ok', candidate: { ...copy, together } }).candidate('c-7') as { candidate: { together: unknown } }).candidate.together;
  const twin = { id: 'c-9', digest: 'sha256:0', destination: at('production', 0), base: { releaseId: 'p-11', generation: 11 }, policyVersion: 'p3', changes: 1, note: '' }, more = { ...twin, design: { before: 'a', after: 'b' }, restores: { releaseId: 'p-9', part: 'all' }, removes: [{ path: '/a', label: 'A' }], drops: ['room'] };
  for (const good of [twin, more]) assert.deepEqual(await ask(good), good);
  for (const odd of [null, {}, { ...twin, destination: at('test', 0) }, { ...twin, base: undefined }, { ...twin, digest: 7 }, { ...twin, changes: '1' }, { ...twin, removes: ['/a'] }, { ...twin, drops: [1] }, { ...twin, design: 'new' }]) await assert.rejects(ask(odd), JSON.stringify(odd));
});

test('what was found on a copy, and what reports say, count only in a shape that is known', async () => {
  const copy = { id: 'c-7', digest: 'sha256:0', destination: at('test', 0), base: { releaseId: 't-4', generation: 4 }, serving: null, preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: '', policyVersion: 'p1', included: [], leftOut: [], pages: [], approval: null, blockers: [], activation: null, may: { approve: true, publish: true } };
  const ask = async (more: object) => (await said({ status: 'ok', candidate: { ...copy, ...more } }).candidate('c-7') as { candidate: unknown }).candidate;
  const finding = { kind: 'file', state: 'new', stops: true, address: '/a.webp', pages: [{ path: '/a', label: 'A' }], on: 12, message: 'On /a.' }, report = { check: 'phone-controls', version: '1', state: 'failed', message: 'It failed.', said: [{ passed: false, version: '1', at: '2026-12-24T10:05:00Z', counts: true, found: [{ path: '/a', what: 'Cut off' }] }] };
  for (const good of [{ findings: [], reports: [] }, { findings: [finding, { ...finding, kind: 'link', state: 'fixed', stops: undefined }], reports: [report, { ...report, state: 'missing', said: [] }] }]) assert.deepEqual(await ask(good), { ...copy, ...good });
  for (const odd of [{ findings: {} }, { findings: [{ ...finding, kind: 'other' }] }, { findings: [{ ...finding, state: 'old' }] }, { findings: [{ ...finding, stops: 'yes' }] }, { findings: [{ ...finding, on: undefined }] }, { reports: 'none' }, { reports: [{ ...report, state: 'fine' }] }, { reports: [{ ...report, said: [{}] }] }, { reports: [{ ...report, said: [{ ...report.said[0], found: ['/a'] }] }] }]) await assert.rejects(ask(odd), JSON.stringify(odd));
});

test('a whole copy is opened only at a web address, with its end, and a server without that has none', async () => {
  const open = (answer: unknown) => said(answer).preview({ candidateId: 'c-7' }), shown = { url: 'http://127.0.0.1:4328/-/enter?t=x', until: '2026-12-24T11:00:00Z' };
  assert.deepEqual(await open(shown), shown); assert.equal(await open(null), null); assert.equal(await open(404), null); await assert.rejects(open(503));
  for (const odd of [{}, { url: shown.url }, { ...shown, url: 'javascript:alert(1)' }, { ...shown, url: '/open/copy/c-7' }, { ...shown, until: 'soon' }]) await assert.rejects(open(odd), JSON.stringify(odd));
  await said({}).endPreview({ candidateId: 'c-7' }); await said(404).endPreview({ candidateId: 'c-7' }); await assert.rejects(said(503).endPreview({ candidateId: 'c-7' }));
});

test('a copy that came from another stage says where from in full, or only what stops showing', async () => {
  const copy = { id: 'c-9', digest: 'sha256:0', destination: at('production', 0), base: { releaseId: 'p-11', generation: 11 }, serving: null, preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: '', policyVersion: 'p1', included: [], leftOut: [], pages: [], approval: null, blockers: [], activation: null, may: { approve: true, publish: true } };
  const ask = async (brings: unknown) => (await said({ status: 'ok', candidate: { ...copy, brings } }).candidate('c-9') as { candidate: unknown }).candidate;
  const whole = { from: at('test', 4), base: ['p-10', null], exact: false, kept: between.kept, drops: ['room'] };
  for (const good of [whole, { elsewhere: true, drops: [] }]) assert.deepEqual(await ask(good), { ...copy, brings: good });
  for (const odd of [null, {}, { drops: [] }, { elsewhere: true }, { ...whole, from: { id: 'test' } }, { ...whole, kept: [{}] }, { ...whole, exact: 'no' }]) await assert.rejects(ask(odd), JSON.stringify(odd));
  const sent: unknown[] = [], line = { request: async (path: string, body: unknown) => { sent.push([path, body]); return { status: 'frozen', candidateId: 'c-9' }; } } as never, request = { operationId: 'o', from: 'test', releaseId: 't-4', to: 'production', expectedGeneration: 11, choices: [], drops: [], removes: [], note: '' };
  assert.deepEqual(await releaseConnection(line).bring(request), { status: 'frozen', candidateId: 'c-9' }); assert.deepEqual(sent, [['/api/release/bring', request]]);
});

test('a release says what its check found, or nothing about it', async () => {
  const release = { releaseId: 't-4', generation: 4, by: 'Kit', at: '2026-12-24T09:00:00Z', note: '', current: true, otherDesign: false, removes: [] };
  for (const one of [release, { ...release, check: 'matched' }]) assert.deepEqual(await said({ releases: [one] }).releases('test'), [one]);
  await assert.rejects(said({ releases: [{ ...release, check: 'fine' }] }).releases('test'));
  await assert.rejects(said([{ ...at('test', 4), may: [], private: 'yes' }]).places());
});

test('an entry whose access ended before it was read still loses its kept copy', async () => {
  const kept = storage();
  const first = linked({ 'GET /api/exhibitions/e-1/draft': () => ({ status: 'ok', draft }) }, kept).whole.open('e-1', 'e-1');
  await first.gateway.read('e-1'); first.recovery.store('e-1', 'one');
  const later = linked({ 'GET /api/exhibitions/e-1/draft': () => ({ status: 'denied' }) }, kept).whole.open('e-1', 'e-1');
  assert.deepEqual(await later.gateway.read('e-1'), { status: 'denied' });
  later.recovery.clear('e-1');
  assert.equal(kept.length, 0);
});

test('what a field may point at is asked for by exhibition and field, and checked before it is used', async () => {
  const src = 'data:image/svg+xml,x', sea = { value: 'sea', label: 'sea.svg', src }, choices = [sea, { value: 'plain', label: 'Plain' }];
  const ask = (answer: unknown) => { const l = linked({ 'GET /api/exhibitions/e-1/choices/cover': () => answer }); return { ...l, said: l.whole.open('e-1', 'e-1').choices.read('cover') }; };
  assert.deepEqual(await ask({ status: 'ok', choices: choices.map(c => ({ ...c, owner: 'private' })) }).said, { status: 'ok', choices });
  assert.deepEqual(await ask({ status: 'denied' }).said, { status: 'denied' });
  assert.deepEqual(await ask(404).said, { status: 'unlisted' });
  for (const odd of [503, null, {}, { status: 'ok' }, { status: 'missing' }, { status: 'ok', choices: { cover: [sea] } }, ...[[sea, sea], [{ value: '', label: 'x' }], [{ value: 'a' }], [{ value: 'a', label: 'a', src: 'https://elsewhere.test/a.svg' }], 'sea'].map(choices => ({ status: 'ok', choices }))])
    await assert.rejects(ask(odd).said, JSON.stringify(odd));
  const gone = ask(401); await assert.rejects(gone.said); assert.deepEqual(gone.ended, [['expired', 'none']]);
});

test('a picture is asked for by its ID, and checked before it is used', async () => {
  const src = 'data:image/svg+xml,x', ask = (answer: unknown) => linked({ 'GET /api/pictures/sea': () => answer }).whole.open('e-1', 'e-1').choices.picture!('sea');
  assert.equal(await ask({ id: 'sea', label: 'sea.svg', src }), src); assert.equal(await ask(404), null);
  for (const odd of [503, null, {}, { id: 'other', src }, { id: 'sea' }, { id: 'sea', src: 'https://elsewhere.test/a.svg' }]) await assert.rejects(ask(odd), JSON.stringify(odd));
});

test('a list meant for someone else is never returned, and one draft alone has none to ask for', async () => {
  const { whole, ended } = linked({ 'GET /api/auth/get-session': () => ({ user: { ...jo, id: 'u-kit' } }), 'GET /api/exhibitions/e-1/choices/cover': () => ({ status: 'ok', choices: [] }) });
  await assert.rejects(whole.open('e-1', 'e-1').choices.read('cover')); assert.deepEqual(ended, [['changed', 'none']]);
  const only = linked({}); assert.deepEqual(await only.link.choices.read('cover'), { status: 'unlisted' }); assert.equal(only.calls.length, 0);
});

test('once a field has had an answer, a 404 for it in any exhibition is a failure and not a reason to use built-in examples', async () => {
  const { whole } = linked({ 'GET /api/exhibitions/e-1/choices/cover': () => ({ status: 'denied' }), 'GET /api/exhibitions/e-2/choices/cover': () => 404 });
  assert.deepEqual(await whole.open('e-2', 'e-2').choices.read('cover'), { status: 'unlisted' });
  await whole.open('e-1', 'e-1').choices.read('cover');
  await assert.rejects(whole.open('e-2', 'e-2').choices.read('cover'));
  assert.deepEqual(await whole.open('e-1', 'e-1').choices.read('artist'), { status: 'unlisted' }, 'a server may have one list and not the other');
});

/** An outage, then a quiet reopen whose answer is held at one of its two steps, with an unsettled save kept in this tab. */
async function reopening(held: 'the draft' | 'who is here') {
  const kept = storage(), path = '/api/exhibitions/e-1/draft', posts: any[] = [];
  const before = linked({ [`GET ${path}`]: () => ({ status: 'ok', draft }), [`POST ${path}`]: () => 503 }, kept);
  const settle = () => new Promise(r => setTimeout(r, 5));
  const session = (l: typeof before, due: (() => void)[] = []) => { const { gateway, recovery } = l.whole.open('e-1', 'e-1'); return new DraftSession({ draftId: 'e-1', gateway, recovery, schedule: r => { due.push(r); return () => {}; } }); };
  const due: (() => void)[] = [], first = session(before, due);
  await first.open(); first.edit('title', 'Unsent words'); due.at(-1)!(); await settle(); first.close();
  assert.match(JSON.stringify([...Array(kept.length)].map((_, i) => kept.getItem(kept.key(i)!))), /Unsent words/);
  let down = true, release = () => {}, who: unknown = here();
  let waited = false;
  const wait = () => waited ? undefined : new Promise<void>(r => { waited = true; release = r; }); // Once: what follows is answered at once.
  const l = linked({
    [`GET ${path}`]: async () => { if (down) return 503; if (held === 'the draft') await wait(); return { status: 'ok', draft }; },
    'GET /api/auth/get-session': async () => { if (!down && held === 'who is here') await wait(); return who; },
    [`POST ${path}`]: (c: Call) => { posts.push(c.body); return { status: 'saved', revision: 4 }; },
    'GET /api/exhibitions': () => 401,
  }, kept);
  const reopened = session(l); await reopened.open();
  assert.equal(reopened.get().phase, 'unavailable');
  down = false; void reopened.refresh(); await settle();
  let told = 0; reopened.subscribe(() => { told++; });
  return { ...l, session: reopened, posts, told: () => told, become: (w: unknown) => { who = w; }, answer: async () => { release(); await settle(); await settle(); }, words: () => JSON.stringify([...Array(kept.length)].map((_, i) => kept.getItem(kept.key(i)!))) };
}
for (const held of ['the draft', 'who is here'] as const) {
  test(`a draft reopening by itself, waiting for ${held}, comes back and settles what was kept`, async () => {
    const { session, answer, posts, kept } = await reopening(held);
    await answer();
    assert.deepEqual([session.get().phase, session.get().body.title, posts.length, kept.length], ['saved', 'Unsent words', 1, 0]);
  });
  test(`a draft reopening by itself, waiting for ${held}, stays shut after sign-out`, async () => {
    const { session, whole, answer, posts, kept, told } = await reopening(held);
    assert.equal(whole.leave(), 'cleared'); // Before the screen has closed the session.
    await answer();
    assert.deepEqual([session.get().phase, session.get().body, posts, kept.length, told()], ['unavailable', {}, [], 0, 0]);
    session.close(); await session.refresh(); session.retry();
    assert.deepEqual([session.get().body, kept.length, told()], [{}, 0, 0]);
  });
  test(`a draft reopening by itself, waiting for ${held}, stays shut after it is closed, and keeps its unsent work`, async () => {
    const { session, answer, posts, words, told } = await reopening(held);
    const before = words();
    session.close(); await answer(); await session.refresh(); session.retry();
    assert.deepEqual([session.get().phase, session.get().body, posts, words(), told()], ['unavailable', {}, [], before, 0]);
  });
  for (const [why, who] of [['expired', null], ['changed', { user: { ...jo, id: 'u-kit' } }]] as const) test(`a draft reopening by itself, waiting for ${held}, shows nothing once the session has ${why}`, async () => {
    const { session, answer, become, posts, ended, kept } = await reopening(held);
    become(who); await answer();
    assert.deepEqual([session.get().phase, session.get().body, posts, ended, kept.length], ['unavailable', {}, [], [[why, 'cleared']], 0]);
  });
}
test('a 401 to any other request also shuts a draft that is reopening by itself', async () => {
  const { session, whole, answer, posts, ended, kept } = await reopening('the draft');
  await assert.rejects(whole.entries());
  await answer();
  assert.deepEqual([session.get().phase, session.get().body, posts, ended, kept.length], ['unavailable', {}, [], [['expired', 'cleared']], 0]);
});

test('the structure is the server’s answer, null where it has none, and anything odd is no answer', async () => {
  const exhibition = { id: 'exhibition', label: 'Exhibition', plural: 'Exhibitions', main: true, nameField: 'title', mayAdd: true, fields: [{ id: 'title', label: 'Title', type: 'text' }] };
  const ask = (a: unknown) => linked({ 'GET /api/schema': () => a }).whole.structure();
  assert.deepEqual(await ask({ mayChange: false, mark: 'm', collections: [exhibition], more: 1 }), { mayChange: false, mark: 'm', collections: [exhibition] });
  assert.equal(await ask(404), null);
  for (const odd of [503, {}, { mayChange: true, mark: 'm', collections: [{ ...exhibition, id: '../x' }] }, { mayChange: true, mark: 'm', collections: [{ ...exhibition, fields: [{ id: 'x', label: 'X', type: 'hologram' }] }] }]) await assert.rejects(ask(odd));
});

test('a change to the structure is asked once, and only a clear answer counts', async () => {
  const change = { make: 'label', collection: 'artist', base: 1, label: 'Maker', plural: 'Makers' } as const;
  const said = async (a: unknown) => { const w = linked({ 'POST /api/schema': () => a }); return [await w.whole.change('op', change), w.calls.filter(c => c.method === 'POST').map(c => c.body)]; };
  assert.deepEqual(await said({ status: 'saved', collection: 'artist', revision: 2 }), [{ status: 'saved', collection: 'artist', revision: 2 }, [{ operationId: 'op', change }]]);
  assert.deepEqual((await said({ status: 'invalid', issues: { label: 'Taken', odd: 7 } }))[0], { status: 'invalid', issues: { label: 'Taken' } });
  for (const status of ['stale', 'mismatch', 'denied']) assert.deepEqual((await said({ status }))[0], { status });
  for (const lost of [503, {}, { status: 'saved' }, { status: 'odd' }]) assert.deepEqual((await said(lost))[0], { status: 'unknown' });
});

test('an owner’s collection has its own list, and its entries are opened like any other', async () => {
  const w = linked({ 'GET /api/collections/artist/entries': () => ({ entries: [{ id: 'iris', title: 'Iris' }] }), 'POST /api/collections/artist/entries': () => ({ id: 'oona', title: 'Oona' }),
    'GET /api/entries/iris/uses': () => ({ status: 'ok', uses: [{ id: 'tides', collection: 'exhibition', field: 'artist', title: 'Tides' }] }), 'GET /api/entries/gone/uses': () => ({ status: 'denied' }), 'GET /api/entries/odd/uses': () => ({ status: 'ok', uses: [{ id: 'x' }] }) });
  assert.deepEqual(await w.whole.entries('artist'), [{ id: 'iris', title: 'Iris' }]);
  assert.deepEqual(await w.whole.create('Oona', 'op', 'artist'), { status: 'created', entry: { id: 'oona', title: 'Oona' } });
  assert.deepEqual([(await w.whole.uses('iris'))!.map(u => u.title), await w.whole.uses('gone')], [['Tides'], null]);
  await assert.rejects(w.whole.uses('odd'));
});

test('a file goes as it is, any status comes back, and nothing is sent or shown for someone else', async () => {
  const sent: { path: string; init: RequestInit }[] = [], ended: unknown[] = []; let who: Person = jo, answer = () => Response.json({ error: 'kind', message: 'Not a picture.' }, { status: 422 });
  const link = connect({ person: jo, storage: storage(), onEnd: why => ended.push(why), send: async (path, init = {}) => { if (path === '/api/auth/get-session') return Response.json({ session: {}, user: who }); sent.push({ path, init }); return answer(); } });
  const file = new Blob(['x']);
  assert.deepEqual(await link.exchange('/api/pictures?name=x', { file }), { status: 422, said: { error: 'kind', message: 'Not a picture.' } });
  const { method, headers, body, credentials } = sent[0]!.init; assert.deepEqual([method, headers, body === file, credentials], ['POST', { 'content-type': 'application/octet-stream' }, true, 'same-origin']);
  await link.exchange('/api/pictures/a', { json: { base: 0 } }); assert.deepEqual([sent[1]!.init.method, sent[1]!.init.body], ['POST', '{"base":0}']);
  answer = () => new Response('no', { status: 503 }); assert.deepEqual(await link.exchange('/api/pictures'), { status: 503, said: undefined }); assert.equal(sent[2]!.init.method, undefined);
  who = { ...jo, id: 'u-kit' };
  await assert.rejects(link.exchange('/api/pictures', { file })); assert.deepEqual([sent.length, ended], [3, ['changed']]);
  await assert.rejects(link.exchange('/api/pictures')); assert.equal(sent.length, 3);
});

test('the whole site is the server’s answer, or nothing new, and anything odd is no answer', async () => {
  const site = { mark: 'm', entries: { visit: { collection: 'page', revision: 2, body: { page_title: 'Visit' } } }, names: { cover: { dune: 'A dune' } }, mayChange: ['visit'] };
  const ask = (a: unknown, mark?: string) => linked({ [`GET /api/site${mark ? `?mark=${mark}` : ''}`]: () => a }).whole.site(mark);
  assert.deepEqual(await ask({ ...site, more: 1 }), site);
  assert.deepEqual(await ask({ ...site, mayChange: undefined }), { ...site, mayChange: [] }, 'a server that doesn’t say offers nothing');
  assert.equal(await ask({ mark: 'm' }, 'm'), 'same');
  assert.deepEqual(await ask({ ...site, mark: 'n' }, 'm'), { ...site, mark: 'n' });
  assert.equal(await ask(404), null);
  for (const odd of [503, {}, { mark: 'm' }, { ...site, entries: { '../x': site.entries.visit } }, { ...site, entries: { visit: { body: {} } } }, { ...site, names: { cover: { dune: 1 } } }, { ...site, mayChange: true }]) await assert.rejects(ask(odd));
});

test('a picture is asked for once, and its bytes are in the answer', async () => {
  const dune = { id: 'dune', label: 'A dune', src: 'data:image/svg+xml,x' }, w = linked({ 'GET /api/pictures/dune': () => dune, 'GET /api/pictures/far': () => ({ ...dune, id: 'far', src: 'https://away.example/x.png' }) });
  assert.deepEqual(await w.whole.picture('dune'), { label: 'A dune', src: dune.src });
  await w.whole.picture('dune');
  assert.equal(w.calls.filter(c => c.path === '/api/pictures/dune').length, 1);
  assert.equal(await w.whole.picture('gone'), null);
  await assert.rejects(w.whole.picture('far'), 'an address would make this browser fetch from anywhere');
});

test('something new can begin with more than a title, and a refusal says what about', async () => {
  const values = { page_path: '/shop', page_template: 'words' };
  const w = linked({ 'POST /api/collections/page/entries': ({ body }) => body.values?.page_path === '/shop' ? { id: 'p-1', title: body.title } : Response.json({ error: 'address' }, { status: 422 }) });
  assert.deepEqual(await w.whole.create('Shop', 'op', 'page', values), { status: 'created', entry: { id: 'p-1', title: 'Shop' } });
  assert.deepEqual(w.calls.find(c => c.method === 'POST')?.body, { title: 'Shop', operationId: 'op', values });
  assert.deepEqual(await w.whole.create('Shop', 'op-2', 'page', { page_path: '/visit' }), { status: 'refused', about: 'address' });
  assert.deepEqual(await linked({ 'POST /api/exhibitions': () => Response.json({ error: 'title' }, { status: 422 }) }).whole.create('', 'op'), { status: 'refused' });
});

test('the structure says which collection holds the pages, and what a page can be', async () => {
  const pages = { id: 'page', label: 'Page', plural: 'Pages', part: 'pages', templates: [{ id: 'words', label: 'Words', fields: ['lead'] }], mayAdd: true, fields: [{ id: 'page_template', label: 'Template', type: 'option', of: [{ value: 'words', label: 'Words' }] }] };
  const ask = (c: object) => linked({ 'GET /api/schema': () => ({ mayChange: false, mark: 'm', collections: [c] }) }).whole.structure();
  assert.deepEqual((await ask(pages))!.collections, [pages]);
  for (const odd of [{ ...pages, templates: undefined }, { ...pages, part: 'footer' }, { ...pages, fields: [{ id: 'x', label: 'X', type: 'option' }] }]) await assert.rejects(ask(odd));
});
