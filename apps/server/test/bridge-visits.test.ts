// What a visitor sends with a form: from a browser’s request to the row, with the pages, the live side, PostgreSQL and the admin as programs of
// their own, stopped and killed in between. A to F are the cases in docs/architecture/07-bridge.md.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, createServer } from 'node:net';
import { request } from 'node:http';
import { join } from 'node:path';
import { introduce, type Stage } from '../../bridge/src/folder.ts';
import { keepStage } from '../../bridge/src/keeper.ts';
import { TABLE } from '../../bridge/test/trial.ts';
import { apart } from '../../site/src/forms.ts';
import { serveSite } from '../../site/src/serve.ts';
import { post } from '../../../internal/bridge/post.ts';
import { canonical, digestOf, sha256, writeDelivery, type Manifest } from '../../../internal/publishing/delivery.ts';
import { keepBridges } from '../src/bridge.ts';
import { compose, startDatabase } from '../src/checkout.ts';
import { bridgeWorld, until, wait } from './bridge-kit.ts';

const w = await bridgeWorld(), TRIAL = '../../bridge/test/trial.ts', STAGE_LIST = ['test', 'production'] as const;
const FORM = `/-/forms/enquiry/${'ab'.repeat(8)}`;
type Site = Awaited<ReturnType<typeof serveSite>>;
const sites = {} as Record<(typeof STAGE_LIST)[number], Site>, running = {} as Record<(typeof STAGE_LIST)[number], Awaited<ReturnType<typeof w.live>>>;
let number = 0;
/** What the admin says is open, as it does every ten seconds. */
const say = (stage: Stage, open: object = { enquiry: { to: 'trial' } }, fresh = 60) => w.ask(stage)('policy.publish', { number: ++number, fresh, open });
const rows = async (stage: Stage = 'test') => (await w.top.query('SELECT message FROM live.trial ORDER BY message', `wiblet_${stage}`)).rows.map(r => r.message as string);

interface Said { status: number; headers: Record<string, any>; text: string }
const call = (url: string, { method = 'GET', headers = {}, body = '' }: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<Said>((ok, no) => {
  const r = request(url, { method, agent: false, headers }, res => { let text = ''; res.on('data', c => { text += c; }).on('end', () => ok({ status: res.statusCode!, headers: res.headers, text })); }); r.on('error', no); r.end(body);
});
/** As a browser sends a form, without any script. */
const send = (fields: Record<string, string>, { stage = 'test' as 'test' | 'production', path = FORM, headers = {} } = {}) => call(sites[stage].origin + path, { method: 'POST', headers: { origin: sites[stage].origin, 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields).toString() });
/** The form in a page, as a browser would send it if someone pressed its button. */
function pressed(page: string, change: Record<string, string> = {}): Record<string, string> {
  const plain = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  return { ...Object.fromEntries([...page.matchAll(/<input[^>]* name="([^"]*)" value="([^"]*)"/g), ...page.matchAll(/<textarea[^>]* name="([^"]*)"[^>]*>\n([^<]*)/g)].map(m => [plain(m[1]!), plain(m[2]!)])), ...change };
}
const confirmed = async (r: Said, stage: 'test' | 'production' = 'test') => { assert.equal(r.status, 303, r.text); const page = await call(sites[stage].origin + r.headers.location); assert.equal(page.status, 200); assert.match(page.text, /We have received it/); return r.headers.location as string; };

before(async () => {
  for (const stage of STAGE_LIST) {
    await keepStage(w.server, stage, w.lives(stage)); introduce(w.admins(stage), w.lives(stage));
    await w.top.query(`${TABLE}; GRANT ALL ON live.trial TO wiblet_${stage}_live`, `wiblet_${stage}`);
    running[stage] = await w.live(stage, TRIAL); assert.equal((await w.now(stage)).is, 'ready');
    const page = Buffer.from(`<h1>${stage}</h1>`), folder = join(w.root, 'published', stage);
    const manifest: Manifest = { format: 1, content: sha256(stage), design: sha256('d'), pages: [{ path: '/', label: 'Home', file: sha256(page) }, { path: '/ask', label: 'Ask', file: sha256(page), sends: true }], media: [], missing: sha256(page) };
    await writeDelivery(folder).activate({ digest: digestOf(manifest), manifest, files: new Map([[sha256(page), page]]) }, { expected: -1, bundle: digestOf(manifest), approved: null, operationId: 'x', actor: 'kit', by: 'Kit', at: '2026-12-25T09:00:00Z' }, async () => {});
    sites[stage] = await serveSite(folder, 0, { live: w.fronts[stage], wait: 1000 });
  }
});
after(async () => { await Promise.all(Object.values(sites).map(s => s.stop())); await w.stop(); });

test('nothing is taken until an owner has opened it, and what is taken once is there once', async () => {
  const early = await send({ message: 'early' }); assert.equal(early.status, 503); assert.match(early.text, /can’t confirm that this was received/); assert.match(early.text, />early</);
  await say('test');
  // They press the button on that page, twice, and then load the confirmation again.
  const again = pressed(early.text), first = await send(again), where = await confirmed(first);
  assert.equal(await confirmed(await send(again)), where); await confirmed(first);
  assert.deepEqual(await rows(), ['early']);
  // A page that everyone gets has no key in it. Two presses there are two.
  await confirmed(await send({ message: 'twin' })); await confirmed(await send({ message: 'twin' })); assert.deepEqual(await rows(), ['early', 'twin', 'twin']);
  assert.equal((await call(`${sites.test.origin}/-/received/00000000-0000-4000-8000-000000000000`)).status, 404);
});

test('the same key with other words changes nothing, and the page says how to send this as well', async () => {
  const key = 'k'.repeat(24); await confirmed(await send({ 'wiblet-key': key, message: 'one' }));
  const other = await send({ 'wiblet-key': key, message: 'other' }); assert.equal(other.status, 409); assert.match(other.text, /already received from this page/);
  assert.ok(!(await rows()).includes('other'));
  await confirmed(await send(pressed(other.text))); assert.ok((await rows()).includes('other'));
});

test('what isn’t filled in right comes back with what they wrote, and goes out once it is', async () => {
  const wrong = await send({ name: 'Ana "<b>"', message: ' ', topic: 'Hours\r\nand days' });
  assert.equal(wrong.status, 422); assert.match(wrong.text, /Write something first/); assert.match(wrong.text, /aria-invalid="true" aria-describedby="w1" autofocus/); assert.ok(!wrong.text.includes('<b>'));
  const filled = pressed(wrong.text, { message: 'corrected\r\nin two lines' }); assert.deepEqual([filled.name, filled.topic], ['Ana "<b>"', 'Hours\nand days']);
  await confirmed(await send(filled));
  // A browser sends line ends in its own way, also when it sends back what this program wrote.
  await confirmed(await send({ ...filled, message: 'corrected\nin two lines' })); assert.equal((await rows()).filter(m => m === 'corrected\nin two lines').length, 1);
});

test('only this site’s own pages may send, and only a small, plain form', async () => {
  const had = await rows();
  for (const origin of ['http://elsewhere.test', 'null', sites.production.origin]) assert.equal((await send({ message: 'no' }, { headers: { origin } })).status, 403);
  assert.equal((await call(sites.test.origin + FORM, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'message=no' })).status, 403, 'one that doesn’t say');
  assert.deepEqual(await Promise.all([send({ message: 'no' }, { headers: { 'content-type': 'multipart/form-data; boundary=x' } }), send({ message: 'no' }, { headers: { 'content-type': 'text/plain' } }), send({ message: 'x'.repeat(5001) }), send(Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`m${i}`, 'x'.repeat(4900)]))), send({ message: 'no' }, { path: '/-/forms/enquiry' }), send({ message: 'no' }, { path: '/-/other' }), call(sites.test.origin + FORM), send({ message: 'no' }, { path: '/ask' })].map(async r => (await r).status)), [415, 415, 413, 413, 404, 404, 405, 405]);
  for (const form of ['other', 'constructor']) assert.equal((await send({ message: 'no' }, { path: `/-/forms/${form}/${'ab'.repeat(8)}` })).status, 503);
  assert.deepEqual(await rows(), had);
  // A page with a form may send here and says to this site alone where from. The others are as they were.
  const [plain, asks] = [await call(`${sites.test.origin}/`), await call(`${sites.test.origin}/ask`)];
  assert.match(plain.headers['content-security-policy'], /form-action 'none'/); assert.equal(plain.headers['referrer-policy'], 'no-referrer');
  assert.match(asks.headers['content-security-policy'], /form-action 'self'/); assert.equal(asks.headers['referrer-policy'], 'same-origin');
});

test('any script counts by its letters, several answers under one name keep their lines, and what no database can hold is left out', async () => {
  for (const letter of ['я', '界', '🙂']) await confirmed(await send({ message: letter.repeat(letter === '🙂' ? 2500 : 5000) }));
  await confirmed(await send({ message: 'a\0b', 'na\0me': 'x' })); assert.ok((await rows()).includes('ab'));
  const body = 'name=one&name=two&message=', back = await call(sites.test.origin + FORM, { method: 'POST', headers: { origin: sites.test.origin, 'content-type': 'application/x-www-form-urlencoded' }, body });
  assert.equal(back.status, 422); assert.equal(pressed(back.text).name, 'one\ntwo'); assert.match(back.text, /<textarea id="f0"/);
});

test('pressing again while a form is closed isn’t counted as a flood', async () => {
  // As if it came straight from elsewhere. Here everyone has this computer’s own address.
  const give = (key: string, message: string) => post(w.fronts.test, '/take', JSON.stringify({ form: 'enquiry', digest: 'ab'.repeat(8), key, from: '203.0.113.9', fields: { message } })).then(r => JSON.parse(r.text).is);
  await say('test', {}); for (let i = 0; i < 8; i++) assert.equal(await give('p'.repeat(20), 'patient'), 'closed');
  await say('test'); assert.equal(await give('p'.repeat(20), 'patient'), 'received');
  for (let i = 0; i < 6; i++) assert.equal(await give(`${i}`.repeat(20), `hasty ${i}`), 'received');
  const marked = async (message: string) => (await w.top.query(`SELECT rush FROM live.trial WHERE message = '${message}'`, 'wiblet_test')).rows[0].rush;
  assert.equal(await marked('patient'), false); assert.equal(await marked('hasty 5'), true);
  assert.deepEqual(['::ffff:203.0.113.9', '2001:DB8:1:2:3:4:5:6', '2001:db8::7', '::1', 'fd00::1', '192.168.1.4', '172.17.0.1', undefined].map(apart), ['203.0.113.9', '2001:db8:1:2::/64', '2001:db8:0:0::/64', null, null, null, null, null]);
});

test('killed before, in the middle and after: the page says that it can’t confirm, and pressing again leaves exactly one', async () => {
  for (const [DIE, there] of [['before', 0], ['kept', 0], ['committed', 1]] as const) {
    await running.test.stop(); running.test = await w.live('test', TRIAL, { DIE });
    const lost = await send({ message: DIE }); assert.equal(lost.status, 503); assert.match(lost.text, /can’t confirm/);
    assert.equal((await call(`${sites.test.origin}/`)).status, 200, 'the pages go on');
    assert.equal((await rows()).filter(m => m === DIE).length, there);
    running.test.child.kill('SIGKILL'); running.test = await w.live('test', TRIAL);
    await confirmed(await send(pressed(lost.text))); await confirmed(await send(pressed(lost.text)));
    assert.equal((await rows()).filter(m => m === DIE).length, 1);
  }
  // One that breaks by itself leaves nothing, not even the attempt.
  const broke = await send({ message: 'break' }); assert.equal(broke.status, 503);
  assert.equal((await w.top.query(`SELECT FROM live.attempts WHERE key = '${pressed(broke.text)['wiblet-key']}'`, 'wiblet_test')).rowCount, 0);
});

test('an answer that comes too late is a “can’t confirm”, and the same at the same moment is one', async () => {
  const slow = await send({ message: 'slow' }); assert.equal(slow.status, 503);
  await until('it is kept all the same', async () => (await rows()).includes('slow'));
  await confirmed(await send(pressed(slow.text))); assert.equal((await rows()).filter(m => m === 'slow').length, 1);
  const key = 'm'.repeat(24), all = await Promise.all(Array.from({ length: 20 }, () => send({ 'wiblet-key': key, message: 'at once' })));
  assert.deepEqual([...new Set(await Promise.all(all.map(r => confirmed(r))))].length, 1); assert.equal((await rows()).filter(m => m === 'at once').length, 1);
});

test('fifty at once, each with its own words: every one that was confirmed is there', async () => {
  // Count one fresh form. The address test above has already marked some enquiries.
  await say('test', { 'rush-check': { to: 'trial' } });
  const path = FORM.replace('enquiry', 'rush-check');
  const messages = Array.from({ length: 50 }, (_, i) => `crowd ${i}`);
  const from = Date.now();
  const all = await Promise.all(messages.map(message => send({ message }, { path })));
  const took = Date.now() - from;
  console.log(`fifty at once: ${took} ms`); assert.ok(took < 3000);
  const locations = new Set<string>();
  for (const r of all) locations.add(await confirmed(r));
  assert.equal(locations.size, 50);
  const committed = async () => (await w.top.query("SELECT receipt, message, rush FROM live.trial WHERE form = 'rush-check'", 'wiblet_test')).rows;
  const first = await committed();
  assert.equal(first.length, 50);
  assert.deepEqual(new Set(first.map(row => `/-/received/${row.receipt}`)), locations);
  assert.deepEqual(first.map(row => row.message).sort(), messages.sort());

  // Cross the threshold one commit at a time within the same rolling minute.
  for (let i = 0; i < 10; i++) await confirmed(await send({ message: `calm ${i}` }, { path }));
  const calm = await committed();
  assert.equal(calm.length, 60); assert.ok(calm.every(row => row.rush === false));
  for (let i = 0; i < 8; i++) await confirmed(await send({ message: `rush ${i}` }, { path }));
  const final = await committed();
  assert.ok(Date.now() - from < 60_000);
  assert.equal(final.filter(row => !row.rush).length, 60);
  assert.deepEqual(final.filter(row => row.rush).map(row => row.message).sort(), Array.from({ length: 8 }, (_, i) => `rush ${i}`));
});

test('A to D: without the admin a form closes by itself, a low-risk one after its own time, and a word that arrives counts at once', async () => {
  let open: object = { enquiry: { to: 'trial' }, note: { to: 'trial', low: 3 } }; const NOTE = FORM.replace('enquiry', 'note');
  await w.pool.query("INSERT INTO bridges.policies (stage, number) VALUES ('test', $1) ON CONFLICT (stage) DO UPDATE SET number = greatest(policies.number, excluded.number)", [number]);
  const admin = () => keepBridges(w.pool, { ...w.bridges, open: async () => open as never }), one = admin();
  await until('both are open', async () => (await send({ message: 'a0' }, { path: NOTE })).status === 303);
  await one.stop(); const stopped = Date.now(); await wait(1300);
  const a = await send({ message: 'a1' }); assert.equal(a.status, 503); assert.equal((await call(`${sites.test.origin}/`)).status, 200);
  // B. The program is started again meanwhile, and the answer is asked for twice.
  await running.test.stop('SIGKILL'); running.test = await w.live('test', TRIAL);
  const key = 'n'.repeat(24), b = { 'wiblet-key': key, message: 'b1' }; assert.ok(Date.now() - stopped < 2900); const where = await confirmed(await send(b, { path: NOTE })); assert.equal(await confirmed(await send(b, { path: NOTE })), where);
  // C.
  await wait(3300 - (Date.now() - stopped)); assert.equal((await send({ message: 'b2' }, { path: NOTE })).status, 503); assert.equal(await confirmed(await send(b, { path: NOTE })), where, 'what was confirmed stays confirmed');
  // The admin is back. What was refused is sent with the same button.
  const two = admin(); await until('it opens again', async () => (await send(pressed(a.text))).status === 303);
  assert.deepEqual((await rows()).filter(m => /^[ab]\d$/.test(m)), ['a0', 'a1', 'b1']);
  // D.
  open = {}; await until('closed', async () => (await send({ message: 'd1' }, { path: NOTE })).status === 503); await two.stop();
  assert.equal((await send({ message: 'd2' }, { path: NOTE })).status, 503); assert.ok(!(await rows()).includes('d2'));
});

test('once a word that closes a form has arrived, nothing that was under way is still taken after it', async () => {
  number += 1000; await say('test');
  const slow = send({ message: 'slow' }); await wait(300);
  const had = (await rows()).filter(m => m === 'slow').length;
  await say('test', {}); const then = await rows(); assert.equal(then.filter(m => m === 'slow').length, had + 1, 'what was under way was kept first');
  assert.equal((await slow).status, 503); // It took longer than the page waits.
  await wait(2000); assert.deepEqual(await rows(), then, 'and nothing came later');
  assert.equal((await send({ message: 'after' })).status, 503); assert.ok(!(await rows()).includes('after'));
});

test('a crowd that never stops sending can’t keep a form open, and neither can it keep the admin out', async () => {
  await say('test'); let going = true, kept = 0;
  const crowd = Array.from({ length: 40 }, async () => { while (going) if ((await send({ message: 'crowd' })).status === 303) kept++; });
  try {
    await wait(700); const from = Date.now(); await say('test', {}); const took = Date.now() - from, then = (await rows()).length;
    assert.ok(took < 2000, `${took} ms`); await wait(500); assert.equal((await rows()).length, then);
  } finally { going = false; await Promise.all(crowd); }
  assert.ok(kept > 20, String(kept)); assert.equal((await send({ message: 'after' })).status, 503);
});

test('a form that closes by itself while something is under way doesn’t take that either', async () => {
  await say('test', { enquiry: { to: 'trial' } }, 1); const had = (await rows()).length;
  assert.equal((await send({ message: 'slow' })).status, 503); await wait(1000); assert.equal((await rows()).length, had);
});

test('of two admins at once, the one with the older reading never has the last word', async () => {
  let slow = true, open: object = { enquiry: { to: 'trial' } };
  await w.pool.query("INSERT INTO bridges.policies (stage, number) VALUES ('test', $1) ON CONFLICT (stage) DO UPDATE SET number = greatest(policies.number, excluded.number)", [number]);
  // The first has read that the form is open, and is held up. Meanwhile it is closed, and the second says so.
  const one = keepBridges(w.pool, { ...w.bridges, every: 60_000, fresh: 60, open: async () => { const was = open; if (slow) { slow = false; await wait(800); } return was as never; } });
  await wait(300); open = {}; const two = keepBridges(w.pool, { ...w.bridges, every: 60_000, fresh: 60, open: async () => open as never });
  await wait(1500); assert.equal((await send({ message: 'after closing' })).status, 503); await one.stop(); await two.stop();
  number = Number((await w.pool.query("SELECT number FROM bridges.policies WHERE stage = 'test'")).rows[0].number);
});

test('E: when nothing can be kept, nothing is confirmed, and the pages go on', async () => {
  await say('test');
  await w.top.query('ALTER DATABASE wiblet_test SET default_transaction_read_only = on; SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = \'wiblet_test\'');
  const full = await send({ message: 'read only' }); assert.equal(full.status, 503);
  await w.top.query('ALTER DATABASE wiblet_test RESET default_transaction_read_only; SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = \'wiblet_test\'');
  compose(w.bridgeState, 'stop', 'db');
  const away = await send({ message: 'no database' }); assert.equal(away.status, 503); assert.equal((await call(`${sites.test.origin}/`)).status, 200);
  startDatabase(w.bridgeState);
  for (const page of [full, away]) { await until('it is back', async () => (await send(pressed(page.text))).status === 303); }
  assert.deepEqual((await rows()).filter(m => / /.test(m) && /read|no d/.test(m)), ['no database', 'read only']);
});

test('the live side hangs, or something else answers in its place: each page is there at once, and a form says that it can’t confirm', async () => {
  running.test.child.kill('SIGSTOP');
  const from = Date.now(), form = send({ message: 'hung' }); for (let i = 0; i < 20; i++) assert.equal((await call(`${sites.test.origin}/`)).status, 200);
  assert.ok(Date.now() - from < 900); assert.equal((await form).status, 503); running.test.child.kill('SIGCONT');
  const nonsense = join(w.root, 'nonsense.sock'), odd = createServer(c => { c.on('error', () => {}); c.end('HTTP/1.1 200 OK\r\ncontent-length: 5\r\n\r\nhello'); }); await new Promise<void>(ok => odd.listen(nonsense, ok));
  for (const live of [nonsense, join(w.root, 'nothing.sock'), undefined]) {
    const site = await serveSite(join(w.root, 'published', 'test'), 0, { live, wait: 500 });
    const r = await call(site.origin + FORM, { method: 'POST', headers: { origin: site.origin, 'content-type': 'application/x-www-form-urlencoded' }, body: 'message=x' }); assert.equal(r.status, 503); assert.equal((await call(`${site.origin}/`)).status, 200); await site.stop();
  }
  odd.close();
});

test('a slow request is ended, and one that is under way when the pages stop gets its answer', async () => {
  await say('test'); const { port } = new URL(sites.test.origin), from = Date.now();
  const slow = new Promise<number>(ok => { const c = connect(Number(port), '127.0.0.1'); c.on('error', () => {}); c.write(`POST ${FORM} HTTP/1.1\r\nhost: 127.0.0.1:${port}\r\norigin: ${sites.test.origin}\r\ncontent-type: application/x-www-form-urlencoded\r\ncontent-length: 1000\r\n\r\n`); const drip = setInterval(() => c.write('a'), 300); c.on('close', () => { clearInterval(drip); ok(Date.now() - from); }); });
  const site = await serveSite(join(w.root, 'published', 'test'), 0, { live: w.fronts.test, wait: 4000 });
  const under = call(site.origin + FORM, { method: 'POST', headers: { origin: site.origin, 'content-type': 'application/x-www-form-urlencoded' }, body: 'message=slow' }); await wait(200);
  const stopped = site.stop(5000); assert.equal((await under).status, 303); await stopped;
  assert.ok(await slow < 14_000);
});

test('F: the address decides the stage, and two stages with the same form and key share nothing', async () => {
  await say('test'); const key = 's'.repeat(24);
  assert.equal((await send({ 'wiblet-key': key, message: 'for production' }, { stage: 'production' })).status, 503, 'only Test is open');
  const onTest = await confirmed(await send({ 'wiblet-key': key, message: 'for test', stage: 'production' }));
  await say('production'); const there = await confirmed(await send({ 'wiblet-key': key, message: 'for production' }, { stage: 'production' }), 'production');
  assert.notEqual(onTest, there); assert.deepEqual(await rows('production'), ['for production']); assert.ok(!(await rows()).includes('for production'));
  assert.equal((await call(sites.test.origin + there)).status, 404);
});

test('what stays of an attempt has none of the words, and the login can’t be used to guess them', async () => {
  const { rows: all } = await w.top.query('SELECT * FROM live.attempts', 'wiblet_test'); assert.ok(all.length > 50);
  const text = JSON.stringify(all); for (const word of ['crowd', 'corrected', 'twin']) assert.ok(!text.includes(word));
  const seals = new Set(all.map(a => a.seal.toString('hex'))), plain = canonical(['enquiry', 'ab'.repeat(8), { message: 'twin' }]);
  assert.ok(!seals.has(sha256('twin')) && !seals.has(sha256(plain))); assert.equal(new Set(all.map(a => a.sealed_by)).size, 1);
});
