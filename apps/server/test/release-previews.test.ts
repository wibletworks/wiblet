// Whole copies for a limited time, with three real stages and the program that shows them. Every ending is tried again at the end with the database stopped.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { readStage, ticket } from '../../../internal/publishing/access.ts';
import { asStage, readCopy, type Copy } from '../../../internal/publishing/copies.ts';
import { serveCopies } from '../../site/src/copies.ts';
import { compose } from '../src/local.ts';
import type { StageId } from '../src/releases/stages.ts';
import { SITE } from './release-world.ts';
import { ORDER, stagesWorld, type StagesWorld } from './stages-world.ts';

const MINUTE = 60_000, PAGE = '/exhibitions/tides', logged: string[] = [], log = console.error;
let w: StagesWorld, site: Awaited<ReturnType<typeof serveCopies>>, later = 0, day = 1;
/** What a browser had of a copy that is over: its cookie, a link it used and one it didn’t. */
interface Over { why: string; cookie: string; used: string; unused: string; picture: string }
const over: Over[] = [];

const as = (actor: string) => w.as(actor, { all: { copies: site.origin } });
/** Links from before the program was started afresh go to where it is now. */
const get = async (at: string, cookie = '', more: object = {}) => { const { pathname, search } = new URL(at, site.origin), r = await fetch(site.origin + pathname + search, { redirect: 'manual', headers: { cookie, ...more } }); return { status: r.status, text: await r.text(), headers: r.headers }; };
const link = async (c: Candidate, actor = 'kit', hours?: number) => { const r = await as(actor).preview({ candidateId: c.id, ...(hours ? { hours } : {}) }); assert.ok(r, `${actor} can’t open ${c.id}`); assert.ok(r.url.startsWith(`${site.origin}/-/enter?t=`)); return r; };
const cookieOf = (r: { status: number; headers: Headers }) => { assert.equal(r.status, 303); return r.headers.get('set-cookie')!.split(';')[0]!; };
/** A change with a day of its own, so each copy has other words. */
const fresh = async (id: StageId) => { const n = ++day; return { c: await w.correct(id, 'closes', `2027-05-${String(n).padStart(2, '0')}`), words: new RegExp(`${n} May`) }; };
async function opened(id: StageId, why: string, hours?: number) {
  const { c, words } = await fresh(id), { url: used } = await link(c, 'kit', hours), cookie = cookieOf(await get(used)), { url: unused } = await link(c), page = await get(PAGE, cookie);
  assert.equal(page.status, 200); assert.match(page.text, words);
  const picture = /src="(\/media\/[^"]+)"/.exec(page.text)![1]!;
  assert.equal((await get(picture, cookie)).status, 200);
  return { c, words, had: { why, cookie, used, unused, picture } satisfies Over };
}
/** The one answer, whatever is asked and however. */
async function closed({ why, cookie, used, unused, picture }: Over) {
  const never = await get('/');
  assert.equal(never.status, 401); assert.match(never.text, /This copy isn’t open, or not any more/);
  for (const [path, mine] of [[PAGE, cookie], [picture, cookie], ['/nothing', cookie], [used, cookie], [used, ''], [unused, ''], [unused, cookie], ['/-/', cookie], ['/copies/x', cookie]] as const) {
    const r = await get(path, mine);
    assert.deepEqual([r.status, r.text, r.headers.get('set-cookie')], [401, never.text, null], `${why}: ${path.slice(0, 30)}`);
    assert.deepEqual([...r.headers].filter(([k]) => k !== 'date'), [...never.headers].filter(([k]) => k !== 'date'), why);
  }
}
const names = (id: StageId) => existsSync(join(w.folders[id], 'copies')) ? readdirSync(join(w.folders[id], 'copies')) : [];
const rows = async (c: Candidate) => (await w.admin.query('SELECT id, actor, name, destination, until > clock_timestamp() AS open, extract(epoch FROM until - at)::float AS seconds FROM releases.previews WHERE candidate = $1 ORDER BY at', [c.id])).rows;
const copyOf = (id: StageId, name: string) => JSON.parse(readFileSync(join(w.folders[id], 'copies', name, 'copy.json'), 'utf8')) as Copy;

before(async () => {
  console.error = (...said) => { logged.push(said.join(' ')); };
  w = await stagesWorld('previews'); await w.drafts();
  site = await serveCopies(w.folders, 0, { clock: () => Date.now() + later });
  for (const id of ORDER) await w.publish(await w.frozen(id, w.everything()));
});
after(async () => { console.error = log; await site?.stop(); await w?.stop(); });

test('someone who may open a copy sees all of it at an address of its own, by a link that works once', async () => {
  for (const id of ['test', 'production'] as const) {
    const { c, words } = await fresh(id), { url, until } = await link(c), first = await get(url), said = first.headers.get('set-cookie')!;
    assert.ok(Math.abs(Date.parse(until) - Date.now() - 60 * MINUTE) < 5000);
    assert.match(said, /^wb-copy-[0-9a-f]{8}=[^;]+; Path=\/; Max-Age=(359\d|3600); HttpOnly; SameSite=Strict$/); assert.equal(first.headers.get('location'), '/');
    const cookie = cookieOf(first), page = await get(PAGE, `other=1; ${cookie}`), picture = await get(/src="(\/media\/[^"]+)"/.exec(page.text)![1]!, cookie), missing = await get('/nothing', cookie);
    assert.match(page.text, words); assert.doesNotMatch(await w.page(id), words);
    assert.deepEqual([page.status, picture.status, missing.status], [200, 200, 404]); assert.match(picture.headers.get('content-type')!, /^image\//); assert.match(missing.text, /not found/i);
    // The stage’s own pages have the same rules about what they may load.
    const own = await w.visit(id, PAGE, id === 'test' ? await w.enter('test') : '');
    for (const r of [first, page, missing]) assert.equal(r.headers.get('content-security-policy'), own.headers.get('content-security-policy'));
    for (const r of [first, page, picture, missing, await get('/'), await get(PAGE, '', { host: 'elsewhere' })]) assert.deepEqual(['cache-control', 'x-robots-tag', 'x-content-type-options', 'referrer-policy', 'etag'].map(h => r.headers.get(h)), ['private, no-store', 'noindex, nofollow', 'nosniff', 'no-referrer', null]);
    assert.equal((await get(url)).status, 401, 'the same link again'); assert.equal((await get(PAGE)).status, 401, 'without the cookie');
    assert.equal((await fetch(site.origin, { method: 'POST' })).status, 405);
    assert.deepEqual(await rows(c), [{ id: names(id).at(-1), actor: 'kit', name: 'Kit', destination: id, open: true, seconds: 3600 }]);
    // Opening it again is the same one, and it ends when it would have.
    assert.deepEqual([(await link(c, 'kit', 24)).until, (await rows(c)).length], [until, 1]);
    // Each person has their own.
    const jo = cookieOf(await get((await link(c, 'jo', 24)).url));
    await as('kit').endPreview({ candidateId: c.id });
    assert.deepEqual([(await get(PAGE, cookie)).status, (await get(PAGE, jo)).status], [401, 200]);
    assert.deepEqual((await rows(c)).map(r => [r.actor, r.open]), [['kit', false], ['jo', true]]); assert.equal((await rows(c))[1].seconds, 86_400);
    await as('jo').endPreview({ candidateId: c.id });
    assert.deepEqual(names(id), []);
  }
});

test('someone who may not open a copy, or no longer, gets no address, and neither does a program', async () => {
  const { c } = await fresh('test'), other = await fresh('production'), agent = (await w.admin.query("INSERT INTO delegations (site, sponsor, client, expires_at) VALUES ($1, 'kit', 'Example agent', now() + interval '1 hour') RETURNING actor", [SITE])).rows[0].actor as string;
  await w.admin.query("INSERT INTO releases.grants (site, destination, actor, action) SELECT $1, d, $2, 'approve' FROM unnest('{test,production}'::text[]) d", [SITE, agent]);
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT site, name, $1, action, field FROM draft_grants WHERE actor = 'kit'", [agent]);
  for (const who of ['ana', 'sam', agent]) for (const x of [c, other.c]) assert.equal(await as(who).preview({ candidateId: x.id }), null, who);
  assert.equal(await as('kit').preview({ candidateId: 'c-999' }), null);
  assert.equal(await w.as('kit').preview({ candidateId: c.id }), null, 'a server without such a program');
  await w.allowed('test', 'ana', ['approve']);
  await link(c, 'ana');
  // One value of it is out of their sight now.
  await w.admin.query("DELETE FROM draft_grants WHERE actor = 'ana' AND name = 'tides' AND field = 'closes'");
  assert.equal(await as('ana').preview({ candidateId: c.id }), null);
  await w.allowed('test', 'ana', []);
  assert.deepEqual((await rows(other.c)).length, 0);
});

test('it ends with its time, and a visit after 15 minutes or with a right that ends sooner', async () => {
  const { c, had } = await opened('test', 'the clock'), [name] = (await rows(c)).map(r => r.id as string);
  later = 14 * MINUTE; assert.equal((await get(PAGE, had.cookie)).status, 200);
  later = 15 * MINUTE + 5000; await closed(had);
  // Opened again from Wiblet it goes on, until its own end.
  const enter = async (at: number) => { later = at; const copy = copyOf('test', name!); return get(ticket(asStage(copy), copy.generation, copy.until, Date.now() + at)); };
  assert.equal((await get(PAGE, cookieOf(await enter(16 * MINUTE)))).status, 200);
  const last = await enter(59 * MINUTE), cookie = cookieOf(last);
  assert.match(last.headers.get('set-cookie')!, /Max-Age=(5\d|60);/); assert.equal((await get(PAGE, cookie)).status, 200);
  later = 60 * MINUTE + 5000; await closed({ ...had, cookie });
  assert.equal((await enter(60 * MINUTE + 5000)).status, 401, 'a link that is signed well and new');
  later = 0;
  await as('kit').endPreview({ candidateId: c.id }); over.push({ ...had, cookie });

  await w.admin.query("UPDATE releases.grants SET expires_at = now() + interval '5 minutes' WHERE actor = 'kit' AND destination = 'test' AND action = 'publish'");
  const short = await opened('test', 'a right that ends');
  later = 4 * MINUTE; assert.equal((await get(PAGE, short.had.cookie)).status, 200);
  later = 6 * MINUTE; assert.equal((await get(PAGE, short.had.cookie)).status, 401);
  later = 0; await w.allowed('test', 'kit', ['approve', 'publish']); await as('kit').endPreview({ candidateId: short.c.id });
});

test('ending it by hand, publishing on that stage and taking a right away there each end it at once', async () => {
  for (const id of ['test', 'production'] as const) {
    const hand = await opened(id, `by hand, ${id}`);
    await as('kit').endPreview({ candidateId: hand.c.id });
    await closed(hand.had); assert.deepEqual(names(id), []); over.push(hand.had);
    await as('kit').endPreview({ candidateId: hand.c.id }); await as('ana').endPreview({ candidateId: 'c-999' }); // Says nothing either way.

    // Another stage publishes, and someone loses a right there. This one goes on.
    const right = await opened(id, `a right, ${id}`), elsewhere = id === 'test' ? 'production' : 'dev';
    await w.publish((await fresh(elsewhere)).c); await w.allowed(elsewhere, 'jo', []); await w.allowed(elsewhere, 'jo', ['prepare']);
    await w.allowed(id, 'kit', ['approve', 'publish']);
    assert.equal((await get(PAGE, right.had.cookie)).status, 200, 'the same rights again');
    const was = (await readStage(w.folders[id]))!.key;
    await w.allowed(id, 'kit', ['approve']);
    assert.notEqual((await readStage(w.folders[id]))!.key, was);
    await closed(right.had); over.push(right.had);
    assert.equal((await w.visit('production', PAGE)).status, 200, 'visitors notice nothing');
    // Someone who still may can open it again, as a new one.
    assert.equal((await get(PAGE, cookieOf(await get((await link(right.c)).url)))).status, 200);
    assert.deepEqual((await rows(right.c)).map(r => r.open), [false, true]);
    await w.allowed(id, 'kit', []); assert.equal(await as('kit').preview({ candidateId: right.c.id }), null);
    await w.allowed(id, 'kit', ['approve', 'publish']);

    const release = await opened(id, `a release, ${id}`), next = (await fresh(id)).c;
    await w.approve(next); assert.equal((await get(PAGE, release.had.cookie)).status, 200, 'approving isn’t publishing');
    await w.publish(await w.copy(next.id));
    await closed(release.had); over.push(release.had);
  }
  const terms = await opened('test', 'who may look');
  await w.terms('test', { access: 'open' }); await closed(terms.had);
  await w.terms('test', { access: 'private' }); await closed(terms.had); over.push(terms.had);
  // Something that someone else put there, as a Mac does, is nobody’s business and stops nothing.
  writeFileSync(join(w.folders.test, 'copies', '.DS_Store'), 'x');
  // What is over goes the next time the server looks, and the database says that it ended.
  assert.ok(names('test').length); await link((await fresh('test')).c);
  assert.deepEqual([names('test').length, names('test').includes('.DS_Store')], [2, true]); rmSync(join(w.folders.test, 'copies', '.DS_Store')); assert.deepEqual((await rows(terms.c)).map(r => r.open), [false]);
});

test('a second copy in the same browser asks before it takes the place of the first', async () => {
  const a = await opened('test', 'the first'), b = await fresh('production'), c = await fresh('production');
  const jar = a.had.cookie, asked = await get((await link(b.c)).url, jar);
  assert.deepEqual([asked.status, asked.headers.get('set-cookie'), asked.headers.get('cache-control')], [200, null, 'private, no-store']);
  assert.match(asked.text, /This browser has another copy open/); for (const x of [a, b]) { assert.doesNotMatch(asked.text, x.words); assert.ok(!asked.text.includes(x.c.id)); }
  assert.match((await get(PAGE, jar)).text, a.words, 'nothing has changed');
  const yes = /href="(\/-\/enter[^"]+)"/.exec(asked.text)![1]!, there = cookieOf(await get(yes, jar));
  assert.equal(there.split('=')[0], jar.split('=')[0], 'a browser keeps one'); assert.match((await get(PAGE, there)).text, b.words);
  assert.equal((await get(yes, jar)).status, 401, 'the answer counts once');
  // A yes to leaving one copy isn’t a yes to leaving another that was opened meanwhile.
  const stale = /href="(\/-\/enter[^"]+)"/.exec((await get((await link(c.c)).url, jar)).text)![1]!;
  assert.match((await get(stale, there)).text, /Show another copy\?/);
  // Also when the visit to the first has run out, because a window may still show it. The copy itself is still open.
  later = 16 * MINUTE;
  const copy = (await readCopy(w.folders.production, 'production', (await rows(b.c))[0].id))!;
  assert.match((await get(ticket(asStage(copy), copy.generation, copy.until, Date.now() + later), jar)).text, /Show another copy\?/);
  later = 0;
  assert.equal((await get((await link(a.c)).url, jar)).status, 303, 'the same copy again needs no question');
  // Being asked again and again, by turns with another one open, gives no more time than the first link had.
  const [one, two] = await Promise.all([a.c, c.c].map(async x => { const { url } = await link(x); return cookieOf(await get(url)); })), third = (await readCopy(w.folders.production, 'production', (await rows(b.c))[0].id))!;
  const ends = Date.now() + 1500; let to = ticket(asStage(third), third.generation, ends), last = 200;
  for (let n = 0; last === 200 && n < 20; n++) { const r = await get(to, n % 2 ? one : two); last = r.status; if (last === 200) to = /href="(\/-\/enter[^"]+)"/.exec(r.text)![1]!; await new Promise(ok => setTimeout(ok, 150)); }
  assert.equal(last, 401); assert.ok(Date.now() - ends < 400, String(Date.now() - ends));
  await as('kit').endPreview({ candidateId: a.c.id });
  assert.equal((await get((await link(c.c)).url, jar)).status, 303, 'neither does the next once the first has ended');
  assert.equal((await get((await link(c.c)).url, '', { 'sec-fetch-site': 'cross-site' })).status, 401, 'a page elsewhere can’t send someone in');
});

test('nothing of a copy opens its stage, or the reverse, or another copy', async () => {
  const a = await opened('test', 'mixed'), b = await opened('production', 'mixed'), stage = await w.enter('test'), value = (c: string) => c.slice(c.indexOf('=') + 1), name = a.had.cookie.split('=')[0]!;
  assert.notEqual(stage.split('=')[0], name);
  for (const cookie of [a.had.cookie, `${stage.split('=')[0]}=${value(a.had.cookie)}`]) assert.equal((await w.visit('test', PAGE, cookie)).status, 401);
  for (const cookie of [stage, `${name}=${value(stage)}`]) assert.equal((await get(PAGE, cookie)).status, 401);
  for (const at of [a.had.unused, b.had.unused]) assert.equal((await w.visit('test', new URL(at).pathname + new URL(at).search)).status, 401);
  assert.equal((await get(new URL((await w.as('kit').visit('test'))!).pathname + new URL((await w.as('kit').visit('test'))!).search)).status, 401);
  const [body, seal] = value(a.had.cookie).split('.'), [other, otherSeal] = value(b.had.cookie).split('.'), said = JSON.parse(Buffer.from(body!, 'base64url').toString()), as64 = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
  for (const bad of ['', '.', `${body}.${otherSeal}`, `${other}.${seal}`, `${as64({ ...said, until: said.until + 1 })}.${seal}`, `${as64({ ...said, id: 'copy/test/../../../production' })}.${seal}`, as64({ id: 'copy/toString/' + '0'.repeat(32) }), as64([]), new URL(a.had.unused).searchParams.get('t')!]) assert.equal((await get(PAGE, `${name}=${bad}`)).status, 401, bad);
  // Their two windows can’t be told apart by a stage’s address either: its files hold them, and its site doesn’t.
  for (const id of ['test', 'production'] as const) for (const file of ['copy.json', 'files']) assert.equal((await w.visit(id, `/copies/${names(id)[0]}/${file}`, id === 'test' ? stage : '')).status, 404);
  for (const x of [a, b]) await as('kit').endPreview({ candidateId: x.c.id });
});

test('one that is cut short while it is made is never open, and goes', async () => {
  // Everything is written, and then the database doesn’t keep it.
  const { c } = await fresh('dev');
  await w.admin.query(`CREATE FUNCTION releases.cut() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'cut short'; END $$;
    CREATE CONSTRAINT TRIGGER cut AFTER INSERT ON releases.previews DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION releases.cut()`);
  await assert.rejects(as('kit').preview({ candidateId: c.id }), /cut short/);
  await w.admin.query('DROP TRIGGER cut ON releases.previews');
  const [whole] = names('dev'); assert.ok(whole && copyOf('dev', whole)); assert.deepEqual(await rows(c), []);
  // Or it stops before its last file, so even a link that is signed well opens nothing.
  const half = 'ab'.repeat(16), copy = { ...copyOf('dev', whole), name: half };
  mkdirSync(join(w.folders.dev, 'copies', half, 'files'), { recursive: true }); writeFileSync(join(w.folders.dev, 'copies', half, 'files', copy.bundle), 'half');
  assert.equal((await get(ticket(asStage(copy), copy.generation))).status, 401);
  writeFileSync(join(w.folders.dev, 'copies', half, 'copy.json'), JSON.stringify(copy)); // Nor does a file that was copied from another.
  assert.equal((await get(ticket(asStage(copy), copy.generation))).status, 401);
  await link(c); assert.equal(names('dev').length, 1); assert.ok(!names('dev').includes(whole) && !names('dev').includes(half));
});

test('the database keeps it, and lets only the end be moved, and only sooner', async () => {
  const { c } = await fresh('dev'); await link(c);
  const refused = async (sql: string, by = w.admin) => assert.rejects(by.query(sql), /can only end sooner|permission denied|check constraint/, sql);
  for (const by of [w.admin, w.pool]) {
    await refused(`UPDATE releases.previews SET until = until + interval '1 second' WHERE candidate = '${c.id}'`, by);
    await refused(`UPDATE releases.previews SET actor = 'sam' WHERE candidate = '${c.id}'`, by);
    await refused('DELETE FROM releases.previews', by); await refused('TRUNCATE releases.previews', by);
  }
  await refused(`INSERT INTO releases.previews SELECT 'ff000000000000000000000000000000', site, destination, candidate, actor, name, at, at + interval '25 hours' FROM releases.previews WHERE candidate = '${c.id}'`);
  await w.pool.query(`UPDATE releases.previews SET until = until - interval '1 minute' WHERE candidate = '${c.id}'`);
  assert.equal((await rows(c))[0].seconds, 3540);
});

test('with management and the database stopped, a copy goes on until its end, and one that ended stays so', async () => {
  const { c, words, had } = await opened('test', 'the clock, alone'), prod = await opened('production', 'the clock, alone', 24), [[{ id: name }], [{ id: day }]] = [await rows(c), await rows(prod.c)], kept = (await get(PAGE, had.cookie)).text;
  compose(w.state, 'stop', 'db');
  // The program is started afresh too, so it has nothing but the folders.
  const again = await serveCopies(w.folders, 0, { clock: () => Date.now() + later }), first = site; site = again;
  await first.stop();
  assert.equal((await get(PAGE, had.cookie)).text, kept); assert.match(kept, words); assert.equal((await get(had.picture, had.cookie)).status, 200);
  assert.ok(over.length >= 8); for (const one of over) await closed(one);
  // A cookie that a browser kept past its visit, and one that is signed for longer than the copy.
  later = 61 * MINUTE; await closed(had);
  const copy = copyOf('test', name);
  assert.equal((await get(ticket(asStage(copy), copy.generation, Infinity, Date.now() + later))).status, 401);
  const long = copyOf('production', day);
  assert.equal((await get(PAGE, cookieOf(await get(ticket(asStage(long), long.generation, long.until, Date.now() + later))))).status, 200, 'one for a day');
  later = 24 * 60 * MINUTE + 5000; await closed(prod.had);
  later = 0;
  // A damaged page is an error without a word of what it was.
  const file = join(w.folders.production, 'copies', long.name, 'files'); for (const f of readdirSync(file)) writeFileSync(join(file, f), 'Changed');
  logged.length = 0;
  assert.equal((await get(PAGE, prod.had.cookie)).status, 500);
  assert.deepEqual(logged, ['A page of a copy can’t be shown.']);
});
