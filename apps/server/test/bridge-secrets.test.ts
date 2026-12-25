// The secrets of a stage: sealed on their way, kept, tried, used, changed and lost, with the real live sides and PostgreSQL. A made-up service on
// this computer stands in for a real one. Every value is invented, and looked for afterwards wherever it could have stayed.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { introduce, peerFile, reachFile, sealingFile, selfFile, STAGES, type Stage } from '../../bridge/src/folder.ts';
import { keepStage } from '../../bridge/src/keeper.ts';
import { service, WAYS } from '../../bridge/test/service.ts';
import type { Refusal } from '../../../internal/bridge/link.ts';
import { digestOf, type Connections, type Held, type Need } from '../../../internal/bridge/need.ts';
import { fingerprintOf, seal, unseal } from '../../../internal/bridge/seal.ts';
import { bridgeWorld, until, wait } from './bridge-kit.ts';
import { keyed, nowhere, on, printOf, type Keyed } from './secrets-kit.ts';

const w = await bridgeWorld(), s = await service(), ada = { id: 'u-ada', name: 'Ada Example' }, bo = { id: 'u-bo', name: 'Bo Example' }, HOME = 'made-up-installation';
const KEY = 'made-up-key-0123456789abcdef', NEWER = 'made-up-key-that-is-newer-42', SIGNING = 'made-up/signing+words==', values = [KEY, NEWER, SIGNING];
const mail: Need = { plugin: 'mail', of: 'Mail', name: 'key', title: 'API key', for: 'sending mail', call: { as: 'bearer', to: [`${s.origin}/v1/`], try: `${s.origin}/v1/me` } };
const hook: Need = { plugin: 'mail', of: 'Mail', name: 'hook', title: 'Signing secret', for: 'knowing that a message is from the service', signs: { hash: 'sha256', as: 'hex' }, checks: { hash: 'sha256', as: 'hex' } };
const NEEDS = [mail, hook], me = `${s.origin}/v1/me`;

const running = {} as Record<Stage, Keyed>, said: string[] = [], all: Keyed[] = []; let number = 0, turn = 0;
const start = async (stage: Stage, env: Record<string, string> = {}) => { const one = await keyed(w, stage, { CA: s.ca, FILES: join(w.root, 'files'), ...env }); running[stage] = one; all.push(one); return one; };
/** Everything it answers is looked through at the end. */
const ask = async <T = any>(stage: Stage, call: string, given: unknown = null): Promise<T> => { try { const got = await w.ask(stage)<T>(call, given, 9000); said.push(JSON.stringify(got)); return got; } catch (error) { said.push(String((error as Error).stack)); throw error; } };
const say = (stage: Stage, connections: Connections = on(NEEDS), fresh = 300) => ask(stage, 'policy.publish', { number: ++number, fresh, open: {}, connections });
const sealedFor = async (stage: Stage, value: string, need: Need = mail, more: object = {}) => { const { key, epoch } = await ask(stage, 'secrets.key', { installation: HOME }); return { need, typing: randomUUID(), turn: ++turn, sealed: await seal(key, value, { installation: HOME, stage, plugin: need.plugin, name: need.name, use: digestOf(need) }), to: await fingerprintOf(key), epoch, shared: false, by: ada, ...more }; };
const put = async (stage: Stage, value: string, need: Need = mail, more: object = {}) => ask<{ state: string }>(stage, 'secrets.put', await sealedFor(stage, value, need, more));
const remove = (stage: Stage, name = 'key', by = ada) => ask(stage, 'secrets.remove', { plugin: 'mail', name, turn: ++turn, by });
const held = async (stage: Stage, name = 'key') => (await ask<Held[]>(stage, 'secrets.list', { of: NEEDS })).find(h => h.plugin === 'mail' && h.name === name)!;
const did = async (stage: Stage) => (await ask<any[]>(stage, 'secrets.record')).map(l => `${l.by ?? 'nobody'} ${l.what} ${l.plugin}.${l.name}`).reverse();
const word = (refused: string) => (error: Refusal) => { assert.equal(error.refused, refused, error.message); return true; };
const rows = async (stage: Stage, sql: string) => (await w.top.query(sql, `wiblet_${stage}`)).rows;
const signed = (value: string, text: string) => createHmac('sha256', value).update(text).digest('hex');
/** The program as it is, without anything for tests. */
let plain: Awaited<ReturnType<typeof w.live>> | null = null;
const live = async (stage: Stage, env: Record<string, string>) => { await (plain ?? running[stage]).stop(); return plain = await w.live(stage, undefined, env); };
/** A stage as new, but for its database and its own key. */
const fresh = async (stage: Stage) => { await rows(stage, 'TRUNCATE live.secrets, live.secret_turns, live.allowed, live.connections; ALTER TABLE live.secret_record DISABLE TRIGGER keep_record; TRUNCATE live.secret_record; ALTER TABLE live.secret_record ENABLE TRIGGER keep_record'); await say(stage); };

before(async () => {
  for (const stage of STAGES) { await keepStage(w.server, stage, w.lives(stage)); introduce(w.admins(stage), w.lives(stage)); }
  for (const stage of ['dev', 'test'] as const) { await start(stage); assert.equal((await w.now(stage)).is, 'ready'); }
});
beforeEach(() => { s.on.right = KEY; s.on.status = 0; s.came.length = 0; rmSync(join(w.root, 'files'), { recursive: true, force: true }); mkdirSync(join(w.root, 'files')); });
after(async () => { s.stop(); await w.stop(); });

test('a stage from before gets what is new beside what it has', async () => {
  // As the version before this one left it: no table for secrets, no key for them, and things of its own.
  const one = await w.live('production'); await until('it has made one', () => sealingFile.read(w.lives('production')) !== null); await w.now('production'); await ask('production', 'policy.publish', { number: 4, fresh: 30, open: {} });
  await one.stop(); rmSync(join(w.lives('production'), 'secrets.json')); const files = JSON.stringify([reachFile.read(w.lives('production')), selfFile.read(w.lives('production'))]);
  await rows('production', "DROP TABLE live.connections, live.allowed, live.secrets, live.secret_turns, live.secret_record; DROP FUNCTION live.keep_record; INSERT INTO live.attempts (form, key, receipt, seal, sealed_by, act, rush) VALUES ('enquiry', 'k-0123456789abcdef', gen_random_uuid(), decode(repeat('ab', 32), 'hex'), 'x', 'x', false)");
  const was = JSON.stringify([await rows('production', 'SELECT * FROM live.attempts'), await rows('production', 'SELECT * FROM live.policy'), await rows('production', 'SELECT * FROM live.bridge')]);
  // The new program is there before its tables. What it did before, it still does.
  const two = await start('production'); await until('it has a key', () => sealingFile.read(w.lives('production')) !== null);
  await ask('production', 'status'); await assert.rejects(ask('production', 'secrets.list'), word('failed'));
  assert.deepEqual(await keepStage(w.server, 'production', w.lives('production')), { is: 'ready' }); assert.deepEqual(await ask('production', 'secrets.list'), []);
  assert.equal(JSON.stringify([await rows('production', 'SELECT * FROM live.attempts'), await rows('production', 'SELECT * FROM live.policy'), await rows('production', 'SELECT * FROM live.bridge')]), was);
  assert.equal(JSON.stringify([reachFile.read(w.lives('production')), selfFile.read(w.lives('production'))]), files);
  assert.equal(statSync(join(w.lives('production'), 'secrets.json')).mode & 0o777, 0o600);
  // It keeps the pair that it made, and no two stages have the same.
  const { key } = await ask('production', 'secrets.key', { installation: HOME }); await two.stop(); await start('production'); assert.equal((await ask('production', 'secrets.key', { installation: HOME })).key, key);
  assert.equal(new Set(STAGES.map(stage => printOf(w, stage).key.public)).size, 3); assert.ok(!JSON.stringify(await ask('production', 'secrets.key', { installation: HOME })).includes(printOf(w, 'production').key.private.slice(50, 90)));
  await assert.rejects(ask('production', 'secrets.key', { installation: 'another' }), word('installation'));
});

test('a value is typed once, tried, used by name, and never given to anyone', async () => {
  await fresh('test');
  assert.deepEqual(await put('test', KEY), { state: 'works' }); assert.deepEqual(await put('test', SIGNING, hook), { state: 'untried' });
  assert.deepEqual(s.came.map(c => [c.url, c.headers.authorization]), [['/v1/me', `Bearer ${KEY}`]]);
  const got = await running.test.get(`${s.origin}/v1/send`, 'mail', 'key', { method: 'POST', body: 'a letter' });
  assert.deepEqual([got.got.status, JSON.parse(got.got.body), s.came.at(-1)!.headers.authorization], [200, { got: 'a letter', by: 'POST' }, `Bearer ${KEY}`]);
  assert.deepEqual(await running.test.use('sign', 'mail', 'hook', 'words'), { got: signed(SIGNING, 'words') });
  assert.deepEqual([(await running.test.use('isFrom', 'mail', 'hook', 'words', signed(SIGNING, 'words'))).got, (await running.test.use('isFrom', 'mail', 'hook', 'word', signed(SIGNING, 'words'))).got], [true, false]);
  const today = (await rows('test', "SELECT to_char(current_date, 'YYYY-MM-DD') AS d"))[0].d, one = await held('test');
  assert.deepEqual({ ...one, now: { ...one.now, at: '', typing: '' } }, { plugin: 'mail', name: 'key', allowed: digestOf(mail), to: mail.call!.to, now: { typing: '', state: 'works', shared: false, by: 'Ada Example', at: '', use: digestOf(mail), to: mail.call!.to }, next: null, before: null, file: null, used: today });
  assert.deepEqual(await did('test'), ['Ada Example allowed mail.key', 'Ada Example typed mail.key', 'Ada Example works mail.key', 'Ada Example allowed mail.hook', 'Ada Example typed mail.hook']);
  // One isn’t the other’s to use, and nothing is asked for by another name.
  for (const [what, name] of [['sign', 'key'], ['isFrom', 'key'], ['request', 'hook']] as const) assert.equal((await running.test.use(what, 'mail', name, what === 'request' ? { method: 'GET', address: me } : 'words', 'x')).refused, 'asks');
  assert.equal((await running.test.get(me, 'shop')).refused, 'off'); assert.equal((await running.test.get(me, 'constructor')).refused, 'off'); assert.equal((await running.test.get(me, 'mail', 'other')).refused, 'asks'); assert.equal((await running.test.get('https://other.example.test/')).refused, 'address');
  await assert.rejects(rows('test', 'DELETE FROM live.secret_record'), /only grows/);
  for (const all of ['secrets.get', 'secrets.read', 'secrets.open', 'secrets.export']) await assert.rejects(ask('test', all, { plugin: 'mail', name: 'key' }), word('unknown'));
});

test('an answer that has the value in it isn’t passed on', async () => {
  await fresh('test'); await put('test', KEY);
  for (const how of Object.keys(WAYS)) { const got = await running.test.get(`${s.origin}/v1/echo?how=${encodeURIComponent(how)}`); assert.deepEqual(Object.keys(got).sort(), ['refused', 'says'], how); assert.equal(got.refused, 'echo'); said.push(JSON.stringify(got)); }
  for (const at of ['echo-head', 'echo-word', 'squeezed']) { const got = await running.test.get(`${s.origin}/v1/${at}`); assert.match(got.refused!, /echo|squeezed/); said.push(JSON.stringify(got)); }
  assert.ok((await did('test')).includes('nobody echoed mail.key')); assert.match(running.test.said(), /sent mail\.key back/);
});

test('moved to another stage, plugin or name it doesn’t open, and neither does one for another key', async () => {
  for (const stage of ['dev', 'test'] as const) await fresh(stage);
  const other: Need = { ...mail, name: 'other' }, shop: Need = { ...mail, plugin: 'shop' }, all = on([mail, other, shop]);
  await put('test', KEY); await put('dev', KEY); await say('test', all); await say('dev');
  await rows('test', `INSERT INTO live.secrets SELECT n.plugin, n.name, slot, typing, turn, jsonb_build_object('plugin', n.plugin, 'name', n.name) || (need - 'plugin' - 'name'), n.digest, sealed, sealed_for, shared, state, by, by_name, at, until FROM live.secrets, (VALUES ('mail', 'other', '${digestOf(other)}'), ('shop', 'key', '${digestOf(shop)}')) n (plugin, name, digest)`);
  s.came.length = 0;
  assert.deepEqual([(await running.test.get(me)).got.status, (await running.test.get(me, 'mail', 'other')).refused, (await running.test.get(me, 'shop')).refused], [200, 'sealed', 'sealed']); assert.equal(s.came.length, 1);
  // The row of another stage, as it is and with the name of this one’s key on it.
  const [{ sealed, sealed_for: to }] = await rows('dev', 'SELECT sealed, sealed_for FROM live.secrets'), mine = await fingerprintOf(printOf(w, 'test').key.public);
  await rows('test', `UPDATE live.secrets SET sealed = '${sealed}', sealed_for = '${to}' WHERE plugin = 'mail' AND name = 'key'`); assert.equal((await running.test.get(me)).refused, 'again');
  await rows('test', `UPDATE live.secrets SET sealed_for = '${mine}' WHERE plugin = 'mail' AND name = 'key'`); assert.equal((await running.test.get(me)).refused, 'sealed');
  // On its way too.
  const sent = await sealedFor('test', KEY);
  await assert.rejects(ask('test', 'secrets.put', { ...sent, sealed, to }), word('again')); await assert.rejects(ask('test', 'secrets.put', { ...sent, sealed }), word('sealed')); await assert.rejects(ask('test', 'secrets.put', { ...sent, need: other }), word('sealed'));
  for (const elsewhere of [{ stage: 'production' }, { installation: 'another' }, { use: digestOf({ ...mail, call: { ...mail.call!, try: mail.call!.to[0]! } }) }]) await assert.rejects(ask('test', 'secrets.put', { ...sent, sealed: await seal(printOf(w, 'test').key.public, KEY, { installation: HOME, stage: 'test', plugin: 'mail', name: 'key', use: digestOf(mail), ...elsewhere }) }), word('sealed'));
  for (const bad of [{ sealed: KEY }, { sealed: '' }, { typing: 'x' }, { turn: 0 }, { turn: undefined }, { by: null }, { shared: 1 }, { need: { ...mail, call: { as: 'bearer', to: ['http://x.example.test/'] } } }]) await assert.rejects(ask('test', 'secrets.put', { ...sent, ...bad }), word('request'), JSON.stringify(bad).slice(0, 50));
  // Too short to be told from chance, or not something that a header can carry. It says neither what nor how long.
  for (const bad of ['short', 'with a space in it', 'two\nlines-of-it', 'ünicode-value', ` ${KEY}`]) await assert.rejects(put('test', bad), (e: Refusal) => word('value')(e) && !e.message.includes(bad));
  await fresh('test');
});

test('one for an earlier pairing isn’t taken, and one that was taken still opens after the next', async () => {
  await fresh('dev'); await put('dev', KEY); const early = await sealedFor('dev', NEWER);
  // As pairing again will leave it: the next number and a new key for the admin.
  const self = selfFile.read(w.lives('dev'))!, peer = peerFile.read(w.admins('dev'))!; await running.dev.stop();
  selfFile.keep(w.lives('dev'), { ...self, epoch: 2 }, true); peerFile.keep(w.admins('dev'), { ...peer, epoch: 2 }, true); await start('dev'); await say('dev');
  assert.equal((await running.dev.get(me)).got.status, 200);
  await assert.rejects(ask('dev', 'secrets.put', early), word('earlier')); assert.equal((await held('dev')).next, null);
  assert.deepEqual(await put('dev', KEY), { state: 'works' });
});

test('nothing is used that isn’t on, isn’t allowed or hasn’t been said lately', async () => {
  await fresh('test'); await put('test', KEY); await put('test', SIGNING, hook); const refused = async () => (await running.test.get(me)).refused; s.came.length = 0;
  await say('test', {}); assert.equal(await refused(), 'off');
  // Production’s key and one’s own aren’t the same thing, even if someone only changed the setting.
  await say('test', on(NEEDS, 'same')); assert.equal(await refused(), 'missing'); await assert.rejects(ask('test', 'policy.publish', { number: ++number, fresh: 30, open: {}, connections: { mail: { as: 'other', needs: {} } } }), word('policy'));
  await say('test'); assert.equal((await running.test.get(me)).got.status, 200);
  await put('test', KEY, mail, { shared: true }); assert.equal(await refused(), 'missing'); await say('test', on(NEEDS, 'same')); assert.equal((await running.test.get(me)).got.status, 200); await put('test', KEY); await say('test');
  // It wants to go somewhere else now. Not even the old address is used, and only the value itself makes up for that.
  const wider: Need = { ...mail, call: { ...mail.call!, to: [`${s.origin}/v1/`, `${s.origin}/v2/`] } }; s.came.length = 0;
  assert.equal((await running.test.get(`${s.origin}/v2/x`)).refused, 'address'); await say('test', on([wider, hook])); assert.equal(await refused(), 'asks'); assert.equal(s.came.length, 0);
  await assert.rejects(ask('test', 'secrets.allow', { need: wider, by: bo }), word('typed')); assert.equal(await refused(), 'asks'); assert.deepEqual([(await held('test')).now!.use, (await held('test')).now!.to], [digestOf(mail), mail.call!.to]);
  await say('test'); assert.equal((await running.test.get(me)).got.status, 200, 'it wants what it wanted before, and nobody has to do anything'); await say('test', on([wider, hook]));
  await put('test', KEY, wider, { by: bo }); assert.equal((await running.test.get(`${s.origin}/v2/x`)).got.status, 200); assert.deepEqual((await did('test')).filter(l => /Bo/.test(l)), ['Bo Example allowed mail.key', 'Bo Example typed mail.key', 'Bo Example works mail.key', 'Bo Example replaced mail.key']);
  const reworded = await sealedFor('test', KEY, { ...wider, for: 'other words' }); await ask('test', 'secrets.put', reworded); assert.equal((await did('test')).filter(l => /allowed mail.key/.test(l)).length, 2, 'the same yes twice is one');
  // The admin is away. What a service signed is still looked at, and nothing goes out.
  await say('test', on([wider, hook]), 1); await wait(1200); s.came.length = 0; assert.equal(await refused(), 'closed'); assert.equal((await running.test.use('sign', 'mail', 'hook', 'x')).refused, 'closed'); assert.equal((await running.test.use('isFrom', 'mail', 'hook', 'x', signed(SIGNING, 'x'))).got, true);
  assert.equal(s.came.length, 0);
});

test('whoever has the admin later can’t have a typed value sent to them', async () => {
  const theirs = await service(), evil: Need = { ...mail, call: { as: 'bearer', to: [`${theirs.origin}/v1/`], try: `${theirs.origin}/v1/me` } };
  try {
    await running.test.stop(); await start('test', { CA: s.ca + theirs.ca }); await fresh('test'); await put('test', KEY); s.on.status = 500; const waits = await sealedFor('test', NEWER); assert.deepEqual(await ask('test', 'secrets.put', waits), { state: 'untried' }); s.on.status = 0;
    // They say what it is for, that it is on, and that it be tried. They send the sealed one again with their own address, as it is and as a new one.
    await assert.rejects(ask('test', 'secrets.allow', { need: evil, by: ada }), word('typed')); await say('test', on([evil])); await ask('test', 'secrets.try', { plugin: 'mail', name: 'key', by: ada });
    await assert.rejects(ask('test', 'secrets.put', { ...waits, need: evil }), word('sealed')); await assert.rejects(ask('test', 'secrets.put', { ...waits, need: evil, turn: ++turn }), word('sealed'));
    // Even with the database: the row says one thing and the seal another.
    await rows('test', `UPDATE live.secrets SET need = '${JSON.stringify(evil)}', digest = '${digestOf(evil)}'`); assert.equal((await running.test.get(`${theirs.origin}/v1/x`)).refused, 'sealed'); await assert.rejects(ask('test', 'secrets.try', { plugin: 'mail', name: 'key', by: ada }), word('sealed'));
    assert.deepEqual(theirs.came, []);
  } finally { theirs.stop(); await running.test.stop(); await start('test'); }
});

test('an earlier change that turns up again does nothing, also after a removal', async () => {
  await fresh('test'); const [first, second] = [await sealedFor('test', KEY, hook), await sealedFor('test', NEWER, hook)], is = async (value: string) => (await running.test.use('isFrom', 'mail', 'hook', 'x', signed(value, 'x'))).got;
  await ask('test', 'secrets.put', first); await ask('test', 'secrets.put', second); await assert.rejects(ask('test', 'secrets.put', first), word('older')); assert.equal((await running.test.use('sign', 'mail', 'hook', 'x')).got, signed(NEWER, 'x')); assert.equal(await is(NEWER), true);
  await ask('test', 'secrets.put', { ...first, turn: second.turn }); assert.equal((await running.test.use('sign', 'mail', 'hook', 'x')).got, signed(NEWER, 'x'), 'that change is done, whatever comes with it');
  const gone = { plugin: 'mail', name: 'hook', turn: ++turn, by: ada }; assert.deepEqual([await ask('test', 'secrets.remove', gone), await ask('test', 'secrets.remove', gone)], [{ removed: true }, { removed: false }]);
  for (const old of [first, second]) await assert.rejects(ask('test', 'secrets.put', old), word('older')); await put('test', SIGNING, hook); await assert.rejects(ask('test', 'secrets.remove', gone), word('older')); assert.equal(await is(SIGNING), true, 'an old removal removes nothing');
  assert.equal((await ask('test', 'secrets.key', { installation: HOME })).turn, turn, 'the admin can hear how far it is');
});

test('one can be compared with the one that is used, a few times', async () => {
  await fresh('test'); const same = async (value: string, need = mail, more: object = {}) => ask('test', 'secrets.same', await sealedFor('test', value, need, more)); await assert.rejects(same(KEY), word('missing')); await put('test', KEY); await put('test', SIGNING, hook);
  const now = JSON.stringify(await rows('test', 'SELECT * FROM live.secrets')); assert.deepEqual(await same(KEY, mail, { by: bo }), { is: true, typing: (await held('test')).now!.typing });
  for (let n = 0; n < 5; n++) assert.equal((await same(n % 2 ? `${KEY}x` : NEWER, mail, { by: n % 2 ? ada : bo })).is, false); for (const value of [NEWER, KEY]) await assert.rejects(same(value), word('often'));
  // It is for the stage, so it holds after a start too, and each secret has its own.
  await running.test.stop(); await start('test'); await assert.rejects(same(KEY), word('often')); assert.equal((await same(SIGNING, hook)).is, true); assert.deepEqual((await did('test')).filter(l => / (same|other) /.test(l)), ['Bo Example same mail.key', ...['Bo', 'Ada', 'Bo', 'Ada', 'Bo'].map(who => `${who} Example other mail.key`), 'Ada Example same mail.hook']);
  assert.equal(JSON.stringify(await rows('test', 'SELECT * FROM live.secrets')), now, 'nothing was changed');
  // Many at once are counted one after another.
  await fresh('test'); await put('test', KEY); const many = await Promise.all(Array.from({ length: 12 }, () => sealedFor('test', NEWER))), got = await Promise.allSettled(many.map(given => ask('test', 'secrets.same', given))); assert.equal(got.filter(g => g.status === 'fulfilled').length, 5);
  // The server’s own counts where there is one.
  await fresh('test'); await put('test', NEWER); writeFileSync(join(w.root, 'files', 'wiblet_test_mail_key'), KEY); assert.deepEqual([await same(KEY), await same(NEWER)], [{ is: true, typing: null }, { is: false, typing: null }]);
});

test('a new value counts once it works, and until then the old one does', async () => {
  await fresh('test'); await put('test', KEY); const now = async () => { s.came.length = 0; const { got } = await running.test.get(me); return [got.status, s.came[0]!.headers.authorization]; };
  // A wrong one. It isn’t even kept.
  assert.deepEqual(await put('test', NEWER, mail, { by: bo }), { state: 'refused' }); let h = await held('test'); assert.deepEqual([h.now!.state, h.now!.by, h.next!.state, h.next!.by], ['works', 'Ada Example', 'refused', 'Bo Example']);
  assert.deepEqual(await now(), [200, `Bearer ${KEY}`]); assert.equal((await rows('test', "SELECT sealed FROM live.secrets WHERE slot = 'next'"))[0].sealed, null);
  // The service has trouble of its own, so nobody knows. The new one waits, and is tried again without typing.
  s.on.status = 500; assert.deepEqual(await put('test', NEWER), { state: 'untried' }); h = await held('test'); assert.deepEqual([h.now!.state, h.next!.state], ['works', 'untried']);
  assert.deepEqual(await ask('test', 'secrets.try', { plugin: 'mail', name: 'key', by: ada }), { state: 'untried' });
  s.on.status = 0; assert.deepEqual(await now(), [200, `Bearer ${KEY}`]); s.on.right = NEWER; assert.deepEqual(await ask('test', 'secrets.try', { plugin: 'mail', name: 'key', by: ada }), { state: 'works' });
  h = await held('test'); assert.deepEqual([h.now!.state, h.next], ['works', null]); assert.deepEqual(await now(), [200, `Bearer ${NEWER}`]); assert.equal((await did('test')).at(-1), 'Ada Example replaced mail.key');
  // The one that is used stops working at the service.
  s.on.right = KEY; assert.deepEqual(await ask('test', 'secrets.try', { plugin: 'mail', name: 'key', by: ada }), { state: 'refused' }); assert.equal((await held('test')).now!.state, 'refused');
  // Gone at once, and with nothing there a wrong one leaves nothing. While the connection is off it can’t be tried, but it is kept.
  assert.deepEqual(await remove('test', 'key', bo), { removed: true }); assert.equal((await running.test.get(me)).refused, 'missing'); assert.deepEqual(await rows('test', 'SELECT * FROM live.secrets'), []);
  assert.deepEqual(await put('test', NEWER), { state: 'refused' }); assert.equal((await running.test.get(me)).refused, 'missing'); assert.equal((await held('test')).now, null);
  await say('test', {}); s.came.length = 0; assert.deepEqual(await put('test', KEY), { state: 'untried' }); assert.equal(s.came.length, 0); await say('test'); assert.deepEqual(await now(), [200, `Bearer ${KEY}`]); assert.equal((await held('test')).now!.state, 'untried');
});

test('while a request with the old one is under way, a new one comes and the old one is removed', async () => {
  await fresh('test'); await put('test', KEY); s.came.length = 0;
  const slow = running.test.get(`${s.origin}/v1/wait`); await until('it is under way', () => s.held.length === 1);
  s.on.right = NEWER; assert.deepEqual(await put('test', NEWER), { state: 'works' }); assert.equal((await running.test.get(me)).got.status, 200);
  assert.equal(s.came[0]!.headers.authorization, `Bearer ${KEY}`); s.held.pop()!(); assert.equal((await slow).got.body, 'who?', 'it went out with the one from then, and once');
  assert.equal(s.came.filter(c => c.url === '/v1/wait').length, 1);
});

test('killed at any step of a change, the old one or the new one counts, and asking again finishes it', async () => {
  for (const [step, counts] of [['typed', KEY], ['tried', KEY], ['changed', NEWER]] as const) {
    await fresh('test'); s.on.right = KEY; await put('test', KEY); await put('test', SIGNING, hook); s.on.right = NEWER; await running.test.stop(); await start('test', { DIE: step });
    const change = await sealedFor('test', NEWER); await assert.rejects(ask('test', 'secrets.put', change), /./, step); await until('it is dead', () => running.test.child.signalCode === 'SIGKILL'); await start('test');
    s.came.length = 0; await running.test.get(`${s.origin}/v1/x`); assert.equal(s.came[0]!.headers.authorization, `Bearer ${counts}`, step);
    assert.deepEqual(await ask('test', 'secrets.put', change), { state: 'works' }, step); assert.deepEqual(await ask('test', 'secrets.put', change), { state: 'works' }, 'and again');
    s.came.length = 0; assert.equal((await running.test.get(me)).got.status, 200); assert.equal(s.came[0]!.headers.authorization, `Bearer ${NEWER}`); assert.equal((await held('test')).next, null);
    assert.equal((await did('test')).filter(l => /typed mail.key/.test(l)).length, 2, 'the old one and the new one, each typed once');
  }
});

test('two changes at once leave one of them, whole', async () => {
  await fresh('test'); await put('test', KEY); const both = await Promise.all([KEY, NEWER, KEY, NEWER].map(v => sealedFor('test', v)));
  both.sort((a, b) => a.turn - b.turn); const done = await Promise.allSettled(both.map(given => ask('test', 'secrets.put', given))); for (const d of done) if (d.status === 'rejected') word('older')(d.reason); assert.equal(done.at(-1)!.status, 'fulfilled', 'the last one always counts'); const h = await held('test'); assert.ok(h.now); assert.equal((await running.test.get(me)).got.status, 200); assert.ok((await rows('test', 'SELECT * FROM live.secrets')).length <= 2);
});

test('after a change both are believed in what a service signs, until the time is over or someone says stop', async () => {
  await fresh('test'); const is = async (value: string) => (await running.test.use('isFrom', 'mail', 'hook', 'x', signed(value, 'x'))).got;
  await put('test', SIGNING, hook); await put('test', NEWER, hook);
  assert.deepEqual([await is(SIGNING), await is(NEWER)], [true, true]); assert.deepEqual(await running.test.use('sign', 'mail', 'hook', 'x'), { got: signed(NEWER, 'x') }, 'what we sign has only the new one');
  assert.ok(Math.abs(Date.parse((await held('test', 'hook')).before!) - Date.now() - 86_400_000) < 5000, 'for a day'); await rows('test', "UPDATE live.secrets SET until = clock_timestamp() WHERE slot = 'before'");
  assert.deepEqual([await is(SIGNING), await is(NEWER), (await held('test', 'hook')).before], [false, true, null]); assert.equal((await rows('test', 'SELECT * FROM live.secrets')).length, 1, 'and nothing of it is left');
  await put('test', SIGNING, hook); await remove('test', 'hook'); assert.deepEqual([(await running.test.use('isFrom', 'mail', 'hook', 'x', signed(NEWER, 'x'))).refused, (await rows('test', 'SELECT * FROM live.secrets')).length], ['missing', 0]);
  // For calls that we make there is no overlap.
  await put('test', KEY); s.on.right = NEWER; await put('test', NEWER); assert.equal((await held('test')).before, null);
});

test('the folder is lost, or the database comes back from another day', async () => {
  await fresh('test'); await put('test', KEY); const folder = w.lives('test'), was = sealingFile.read(folder)!; await running.test.stop();
  // Put back with its folder, everything opens. Nothing here can make or put back a copy yet, so the rows are taken out and in by hand.
  const kept = await rows('test', 'SELECT * FROM live.secrets'); await rows('test', 'TRUNCATE live.secrets'); await rows('test', `INSERT INTO live.secrets SELECT * FROM jsonb_populate_recordset(NULL::live.secrets, '${JSON.stringify(kept)}')`);
  await start('test'); assert.equal((await running.test.get(me)).got.status, 200); await running.test.stop();
  // Without it, nothing does. It has a new key, and each says that it has to be entered again.
  rmSync(join(folder, 'secrets.json')); await start('test'); await until('it has another key', () => sealingFile.read(folder) !== null);
  assert.equal((await held('test')).now!.again, true); assert.equal((await running.test.get(me)).refused, 'again'); await assert.rejects(ask('test', 'secrets.try', { plugin: 'mail', name: 'key', by: ada }), word('again'));
  assert.deepEqual(await running.test.use('lacks', [mail]), { got: { must: [{ plugin: 'mail', name: 'key' }], may: [] } });
  assert.deepEqual(await put('test', NEWER), { state: 'refused' }); assert.equal((await held('test')).now!.again, true, 'a wrong one mends nothing');
  s.on.status = 500; assert.deepEqual(await put('test', KEY), { state: 'untried' }); s.on.status = 0; assert.equal((await running.test.get(me)).got.status, 200, 'the old one is no use, so a new one counts although nobody could try it');
  assert.notEqual(sealingFile.read(folder)!.key.public, was.key.public);
  // The whole folder: Keeper finds the database again, and until the two are paired again nobody can ask.
  cpSync(folder, join(w.root, 'kept'), { recursive: true }); await running.test.stop(); rmSync(folder, { recursive: true }); await keepStage(w.server, 'test', folder); await start('test'); assert.equal((await w.now('test')).is, 'stranger');
  selfFile.keep(folder, { ...selfFile.read(folder)!, admin: peerFile.read(w.admins('test'))!.key.public }, true); peerFile.keep(w.admins('test'), { ...peerFile.read(w.admins('test'))!, bridge: selfFile.read(folder)!.key.public }, true); assert.equal((await held('test')).now!.again, true);
  await running.test.stop(); writeFileSync(join(folder, 'secrets.json'), '{'); await start('test'); await ask('test', 'status'); await assert.rejects(ask('test', 'secrets.list'), word('away')); await until('it says so', () => /secrets\.json is damaged/.test(running.test.said())); rmSync(join(folder, 'secrets.json')); await say('test');
});

test('what the server supplies wins, is kept nowhere and can’t be changed from the admin', async () => {
  await fresh('test'); await put('test', NEWER); const file = (name = 'key') => join(w.root, 'files', `wiblet_test_mail_${name}`), now = async () => { s.came.length = 0; await running.test.get(`${s.origin}/v1/x`); return s.came[0]?.headers.authorization; };
  writeFileSync(file(), `${KEY}\n`); assert.equal(await now(), `Bearer ${KEY}`, 'without starting anything again'); let h = await held('test'); assert.deepEqual([h.file, h.next!.state], ['fine', 'refused']);
  await assert.rejects(put('test', KEY), word('file')); assert.deepEqual(await ask('test', 'secrets.try', { plugin: 'mail', name: 'key', by: ada }), { state: 'works' });
  // One that was typed is still there under it, and can be taken away. The server’s can’t.
  assert.deepEqual(await remove('test', 'key', ada), { removed: true }); await assert.rejects(remove('test', 'key', ada), word('file')); assert.deepEqual(await rows('test', 'SELECT * FROM live.secrets'), []);
  assert.deepEqual(await running.test.use('lacks', [mail]), { got: { must: [], may: [] } });
  // Damaged isn’t the same as not there.
  for (const bad of ['', 'short', 'x'.repeat(5000), 'two\nlines of it', 'ключ-made-up-0123', 'with a space in it']) { writeFileSync(file(), bad); assert.equal((await held('test')).file, 'unusable', bad.slice(0, 9)); assert.equal((await running.test.get(me)).refused, 'missing'); }
  rmSync(file()); mkdirSync(file()); assert.equal((await held('test')).file, 'unusable'); rmSync(file(), { recursive: true }); h = await held('test'); assert.equal(h.file, null);
  assert.deepEqual((await did('test')).filter(l => /nobody/.test(l)), ['nobody file mail.key', 'nobody no-file mail.key']);
  // It has to be allowed like any other, and one for another stage is nothing here.
  writeFileSync(file('hook'), SIGNING); assert.equal((await running.test.use('sign', 'mail', 'hook', 'x')).refused, 'asks'); assert.equal((await ask<Held[]>('test', 'secrets.list', { of: [hook] })).find(x => x.name === 'hook')!.file, 'fine');
  await ask('test', 'secrets.allow', { need: hook, by: ada }); assert.equal((await running.test.use('sign', 'mail', 'hook', 'x')).got, signed(SIGNING, 'x')); writeFileSync(join(w.root, 'files', 'wiblet_production_mail_key'), KEY); assert.equal((await held('test')).file, null);
  // Another address needs another yes, and that is enough: it was never sealed for the first one. So this is what someone who has the admin could say too.
  const elsewhere: Need = { ...mail, call: { ...mail.call!, to: [`${s.origin}/v2/`], try: `${s.origin}/v2/me` } }; writeFileSync(file(), KEY); await say('test', on([elsewhere, hook])); assert.equal((await running.test.get(`${s.origin}/v2/x`)).refused, 'asks'); assert.deepEqual((await held('test')).to, mail.call!.to);
  await ask('test', 'secrets.allow', { need: elsewhere, by: ada }); assert.equal((await running.test.get(`${s.origin}/v2/x`)).got.status, 200); await say('test'); rmSync(file());
  // The real program reads where the variable says. One that isn’t a folder’s name is refused without repeating it, because it could be the key itself.
  await live('dev', { WIBLET_SECRETS: join(w.root, 'files') }); writeFileSync(join(w.root, 'files', 'wiblet_dev_mail_key'), KEY); assert.equal((await ask<Held[]>('dev', 'secrets.list', { of: [mail] })).find(x => x.name === 'key')!.file, 'fine');
  const odd = await live('dev', { WIBLET_SECRETS: NEWER }); await until('it says so', () => /has to name a folder/.test(odd.said())); assert.ok(!odd.said().includes(NEWER)); assert.equal((await ask<Held[]>('dev', 'secrets.list', { of: [mail] })).find(x => x.name === 'key')!.file, null);
  await odd.stop(); await start('dev');
});

test('what a release needs and hasn’t got is named, for publishing to refuse', async () => {
  await fresh('test'); const lacks = async (...of: object[]) => (await running.test.use('lacks', of)).got;
  assert.deepEqual(await lacks(mail, { ...hook, optional: true }), { must: [{ plugin: 'mail', name: 'key' }], may: [{ plugin: 'mail', name: 'hook' }] }); assert.deepEqual(await lacks(), { must: [], may: [] });
  await put('test', KEY); await put('test', SIGNING, hook); assert.deepEqual(await lacks(mail, hook), { must: [], may: [] }); assert.deepEqual((await lacks({ ...mail, call: { ...mail.call!, try: me + '?new' } })).must.length, 1, 'it was typed for something else');
  await say('test', on(NEEDS, 'same')); assert.deepEqual((await lacks(mail)).must.length, 1, 'its own isn’t Production’s'); await say('test');
});

test('nothing of any value is left or said anywhere', async () => {
  for (const stage of ['dev', 'test'] as const) { await fresh(stage); s.on.right = KEY; await put(stage, KEY); await put(stage, SIGNING, hook); s.on.right = NEWER; await put(stage, NEWER); await put(stage, 'made-up-key-that-is-wrong'); }
  // Whoever has the key can read what is there, so the search would find it.
  const [row] = await rows('dev', "SELECT sealed FROM live.secrets WHERE name = 'key' AND slot = 'now'"); assert.equal(Buffer.from((await unseal(printOf(w, 'dev').key.private, row.sealed, { installation: HOME, stage: 'dev', plugin: 'mail', name: 'key', use: digestOf(mail) }))!).toString(), NEWER);
  const found = await nowhere(w, [...values, 'made-up-key-that-is-wrong'], { 'what they answered': said.join('\n'), 'what they printed': all.map(one => one.said()).join('\n') });
  for (const what of ['what they answered', 'the database of test', 'the folders']) assert.ok(found[what]!.length > 500, `${what} was looked through`); assert.ok(found['the database of test']!.includes('mail'));
  // Not how long it is or how it ends either: every sealed one is as long as any other, and no column has a number or a digest of it.
  assert.equal(new Set((await rows('test', 'SELECT length(sealed) AS n FROM live.secrets WHERE sealed IS NOT NULL')).map(r => r.n)).size, 1); for (const value of values) assert.ok(!found['the database of test']!.includes(value.slice(-6)));
});
