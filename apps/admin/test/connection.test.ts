import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, forget, signIn, signOut, whoIsHere, type Person } from '../connected/connection.ts';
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
    return typeof a === 'number' ? new Response('no', { status: a }) : Response.json(a);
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

test('a list answered for someone else is never used', async () => {
  let user = jo;
  const { whole, ended } = linked({ 'GET /api/auth/get-session': () => ({ user }), 'GET /api/exhibitions': () => { user = { ...jo, id: 'u-kit' }; return { entries }; } });
  await assert.rejects(whole.entries());
  assert.deepEqual(ended, [['changed', 'none']]);
});

test('creating sends a title once and never guesses that it worked', async () => {
  const make = (a: unknown) => { const l = linked({ 'POST /api/exhibitions': () => a }); return { ...l, done: l.whole.create('Low water') }; };
  const made = make({ id: 'e-3', title: 'Low water' });
  assert.deepEqual(await made.done, { status: 'created', entry: { id: 'e-3', title: 'Low water' } });
  assert.deepEqual(made.calls.filter(c => c.method === 'POST').map(c => [c.path, c.body]), [['/api/exhibitions', { title: 'Low water' }]]);
  for (const [a, status] of [[422, 'refused'], [400, 'refused'], [403, 'denied'], [503, 'unknown'], [{}, 'unknown'], [{ id: '', title: 'x' }, 'unknown']] as const) {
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
  await assert.rejects(whole.create('Low water'));
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  assert.deepEqual(ended, [['changed', 'none']]);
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
  assert.equal(whole.hasKept(), true);
  assert.equal(whole.leave(), 'cleared');
  assert.equal(kept.length, 0);
  assert.equal(whole.hasKept(), false);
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
  const src = 'data:image/svg+xml,x', choices = [{ value: 'sea', label: 'sea.svg', src }, { value: 'old', label: 'old.svg', src, archived: true }];
  const at = 'GET /api/exhibitions/e-1/choices/cover';
  const ask = (answer: unknown) => { const l = linked({ [at]: () => answer }); return { ...l, said: l.whole.open('e-1', 'e-1').choices.read('cover') }; };
  assert.deepEqual(await ask({ status: 'ok', choices: choices.map(c => ({ ...c, owner: 'private' })) }).said, { status: 'ok', choices });
  assert.deepEqual(await ask({ status: 'denied' }).said, { status: 'denied' });
  assert.deepEqual(await ask(404).said, { status: 'unlisted' });
  for (const odd of [503, null, {}, { status: 'ok' }, { status: 'missing' }, { status: 'ok', choices: [choices[0], choices[0]] }, { status: 'ok', choices: [{ value: '', label: 'x' }] },
    { status: 'ok', choices: [{ value: 'a' }] }, { status: 'ok', choices: [{ value: 'a', label: 'a', src: 'https://elsewhere.test/a.svg' }] }, { status: 'ok', choices: [{ value: 'a', label: 'a', archived: 'yes' }] }])
    await assert.rejects(ask(odd).said, JSON.stringify(odd));
  const gone = ask(401); await assert.rejects(gone.said); assert.deepEqual(gone.ended, [['expired', 'none']]);
});

test('a list meant for someone else is never returned, and one draft alone has no list to ask for', async () => {
  const { whole, ended } = linked({ 'GET /api/auth/get-session': () => ({ user: { ...jo, id: 'u-kit' } }), 'GET /api/exhibitions/e-1/choices/cover': () => ({ status: 'ok', choices: [] }) });
  await assert.rejects(whole.open('e-1', 'e-1').choices.read('cover')); assert.deepEqual(ended, [['changed', 'none']]);
  const only = linked({}); assert.deepEqual(await only.link.choices.read('cover'), { status: 'unlisted' }); assert.equal(only.calls.length, 0);
});

test('once the server has answered with a field’s list, a 404 for that field in any exhibition is a failure and not a reason to use built-in examples', async () => {
  const { whole } = linked({ 'GET /api/exhibitions/e-1/choices/cover': () => ({ status: 'ok', choices: [] }), 'GET /api/exhibitions/e-2/choices/cover': () => 404 });
  assert.deepEqual(await whole.open('e-2', 'e-2').choices.read('cover'), { status: 'unlisted' });
  await whole.open('e-1', 'e-1').choices.read('cover');
  await assert.rejects(whole.open('e-2', 'e-2').choices.read('cover'));
  assert.deepEqual(await whole.open('e-1', 'e-1').choices.read('artist'), { status: 'unlisted' }, 'a server may have one list and not the other');
});
