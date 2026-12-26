import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import type { Pool } from 'pg';
import { contactTool as op } from '../../../internal/plugin/contact-contract.mts';
import { PEOPLE_TURN } from '../src/database.ts';
import { CONTACTS_LIMIT, CONTACTS_PATH, installedContacts, type InstalledContactsAuthority } from '../src/installed-contacts.ts';
import { files, fixture, scope } from './contacts-kit.ts';

// The signed-in side of Contacts, with an invented authority and session. PostgreSQL is stood in for here.
const origin = 'https://workbench.invalid', session = { id: 'active', actor: 'operator', name: 'Sample' };
const list = { query: '', state: 'active', offset: 0 };
function trial(t: TestContext) {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  const { access } = fixture(db), steps: string[] = [], withdrawn = new AbortController();
  const state = { signedIn: true, site: scope.site, granted: true, audit: true };
  const pool = { async connect() {
    return { on() {}, off() {}, release() {}, async query(q: string | { text: string; values: string[] }) {
      if (typeof q === 'string') { steps.push(q.split(' ')[0]!); return { command: q }; }
      if (q.text === PEOPLE_TURN) return { rows: [] };
      if (q.text === 'SELECT identity.hold_session($1, $2)') { assert.deepEqual(q.values, [session.id, session.actor]); steps.push('session'); return { rows: [[state.signedIn ? 't' : 'f']] }; }
      assert.equal(q.text, 'SELECT installation.site()');
      return { rows: [[state.site]] };
    } };
  } } as unknown as Pool;
  const authority: InstalledContactsAuthority = { async hold(_value, subject, use) {
    assert.deepEqual({ ...subject, binding: '' }, { ...scope, actor: 'operator', binding: '' });
    assert.match(subject.binding, /^[0-9a-f]{64}$/); assert.ok(Object.isFrozen(subject));
    if (!state.granted) throw Error('No grant');
    steps.push('grant');
    await use(access, withdrawn.signal, async () => { steps.push('audit'); if (!state.audit) throw Error('No record'); });
    steps.push('grant released');
  } };
  const handle = installedContacts({ db, scope, files, authority });
  let sent = '';
  async function wire(text: string, change: Record<string, string> = {}, deliver = async () => {}) {
    sent = '';
    const request = new Request(origin + CONTACTS_PATH, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...change } });
    await handle(pool, { current: async () => session }, origin, request, text, async body => { await deliver(); sent = body; steps.push('sent'); });
    return JSON.parse(sent).result;
  }
  const call = (operation: string, args: object, deliver?: () => Promise<void>) => wire(JSON.stringify({ v: 1, stage: 'test', operation, args }), {}, deliver);
  return { db, access, state, steps, withdrawn, wire, call, handle, authority, sent: () => sent,
    tools: () => wire(JSON.stringify({ v: 1, stage: 'test', tools: true })), rows: () => db.prepare('SELECT count(*) n FROM contacts_directory').get()!.n };
}

test('the session and the grant are held until the answer is delivered and on record', async t => {
  const k = trial(t);
  assert.equal((await k.call(op('create'), { request: 'one', name: 'Alex' })).status, 'saved');
  assert.deepEqual(k.steps, ['BEGIN', 'session', 'grant', 'sent', 'audit', 'grant released', 'COMMIT']);
  assert.deepEqual((await k.call(op('list'), list)).rows.map((r: { name: string }) => r.name), ['Alex']);
});

test('a page is told only what this person may do now', async t => {
  const k = trial(t);
  assert.ok((await k.tools()).operations.includes(op('archive')));
  k.access.operations = new Set([op('list')]);
  assert.deepEqual(await k.tools(), { status: 'ok', operations: [op('list')] });
  assert.deepEqual(await k.call(op('create'), { request: 'one', name: 'Alex' }), { status: 'unavailable' });
  assert.equal(k.rows(), 0);
});

test('signed out, without a grant, on another site or with someone else’s grant, nothing is read or written', async t => {
  const k = trial(t), refused = async (why: string) => {
    await assert.rejects(k.call(op('create'), { request: 'one', name: 'Alex' }), why);
    assert.deepEqual([k.rows(), k.sent()], [0, ''], why);
  };
  k.state.signedIn = false; await refused('signed out'); k.state.signedIn = true;
  k.state.granted = false; await refused('no grant'); k.state.granted = true;
  k.state.site = 'south'; await refused('another site'); k.state.site = scope.site;
  k.access.actor = 'someone'; await refused('someone else’s grant'); k.access.actor = 'operator';
  k.access.expires = Date.now() - 1; await refused('an ended grant'); k.access.expires = Date.now() + 60_000;
  k.withdrawn.abort(); await refused('a withdrawn grant');
});

test('a grant for another directory, and a call after the hold, reach nothing', async t => {
  const k = trial(t);
  k.access.instance = 'other';
  assert.deepEqual(await k.call(op('list'), list), { status: 'unavailable' });
  k.access.instance = scope.instance;
  let later: (() => Promise<void>) | undefined;
  const early = installedContacts({ db: k.db, scope, files, authority: { async hold(_value, _subject, use) { later = () => use(k.access, new AbortController().signal, async () => {}); } } });
  const pool = { async connect() { return { on() {}, off() {}, release() {}, query: async (q: string | { text: string }) =>
    typeof q === 'string' ? { command: q } : { rows: [[q.text.includes('hold_session') ? 't' : scope.site]] } }; } } as unknown as Pool;
  await assert.rejects(early(pool, { current: async () => session }, origin, new Request(origin + CONTACTS_PATH, { method: 'POST', headers: { origin, 'content-type': 'application/json' } }),
    JSON.stringify({ v: 1, stage: 'test', operation: op('create'), args: { request: 'one', name: 'Alex' } }), async () => { throw Error('Nothing may be sent'); }));
  await assert.rejects(later!());
  assert.equal(k.rows(), 0);
});

test('a lost answer is settled by the same request, once', async t => {
  const k = trial(t), args = { request: 'one', name: 'Alex' };
  await assert.rejects(k.call(op('create'), args, async () => { throw Error('The connection is gone'); }));
  assert.equal(k.steps.includes('audit'), false);
  assert.equal(k.rows(), 1);
  assert.equal((await k.call(op('create'), args)).status, 'saved');
  assert.equal(k.rows(), 1);
  k.state.audit = false;
  await assert.rejects(k.call(op('list'), list), 'a read that can’t be put on record isn’t finished');
});

test('only this exact shape is a request, and only from the Workbench itself', async t => {
  const k = trial(t), good = JSON.stringify({ v: 1, stage: 'test', tools: true });
  for (const text of ['', 'null', '[]', good + ' ', '{"v":1,"stage":"test","tools":true,"tools":true}', JSON.stringify({ v: 1, stage: 'production', tools: true }), JSON.stringify({ v: 1, stage: 'test', tools: true, actor: 'owner' }),
    JSON.stringify({ v: 1, stage: 'test', operation: op('list') }), JSON.stringify({ v: 1, stage: 'test', operation: op('create'), args: { request: 'one', name: 'x'.repeat(CONTACTS_LIMIT) } })]) await assert.rejects(k.wire(text), text.slice(0, 80));
  for (const change of [{ origin: 'https://other.invalid' }, { 'content-type': 'text/plain' }, { authorization: 'Bearer token' }]) await assert.rejects(k.wire(good, change), JSON.stringify(change));
  assert.equal(k.steps.length, 0, 'none of them got as far as the session');
  assert.throws(() => installedContacts({ db: k.db, scope: { ...scope, stage: 'dev' }, files, authority: k.authority }));
  assert.throws(() => installedContacts({ db: k.db, scope: { ...scope, digest: 'b'.repeat(64) }, files, authority: k.authority }));
});
