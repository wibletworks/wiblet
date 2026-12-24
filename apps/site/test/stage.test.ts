import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { door, readStage, ticket, TICKET, visit, VISIT, writeStage, type Stage } from '../../../internal/publishing/access.ts';
import { digestOf, sha256, Unreadable, writeDelivery, type Bundle, type Manifest } from '../../../internal/publishing/delivery.ts';
import { serveSite } from '../src/serve.ts';

const work = mkdtempSync(join(tmpdir(), 'wiblet-stage-')), stops: (() => Promise<void>)[] = [];
after(async () => { await Promise.all(stops.map(s => s())); rmSync(work, { recursive: true }); });
const NOW = 1_800_000_000_000, stage: Stage = { format: 1, id: 'test', access: 'private', search: false, cookie: 'wb-test-0a1b2c3d', key: 'ab'.repeat(32) };
const text = (url: string) => new URL(url, 'http://x').searchParams.get('t')!;

test('a ticket is good once, for a minute, for one release and for its own stage', () => {
  const here = door(NOW - 1000), t = (at = NOW, until?: number, s = stage) => text(ticket(s, 4, until, at));
  const first = t();
  assert.equal(here.enter(stage, first, 4, NOW + TICKET)?.seconds, (VISIT - TICKET) / 1000);
  assert.equal(here.enter(stage, first, 4, NOW + 1), null, 'used');
  assert.equal(here.enter(stage, t(), 4, NOW + TICKET + 1), null, 'a minute later');
  assert.equal(here.enter(stage, t(), 5, NOW), null, 'something newer is live');
  assert.equal(here.enter(stage, t(NOW - 2000), 4, NOW), null, 'from before this program began');
  assert.equal(here.enter(stage, t(NOW - 1000), 4, NOW), null, 'or from that very moment');
  assert.equal(here.enter(stage, t(NOW + 5000), 4, NOW), null, 'from the future');
  assert.equal(here.enter(stage, t(NOW, undefined, { ...stage, key: 'cd'.repeat(32) }), 4, NOW), null, 'another key');
  assert.equal(here.enter(stage, t(NOW, undefined, { ...stage, id: 'dev' }), 4, NOW), null, 'another stage');
  for (const bad of ['', '.', 'e30.', `${t()}.x`, t().slice(1), `${first.split('.')[0]}.${t().split('.')[1]}`]) assert.equal(here.enter(stage, bad, 4, NOW), null, bad);
  assert.equal(here.enter(stage, t(NOW, NOW + 5000), 4, NOW)?.seconds, 5, 'no longer than the right it rests on');
  assert.equal(here.enter(stage, t(NOW, NOW), 4, NOW), null);
});

test('a visit ends with its time, its release or its key', () => {
  const here = door(NOW), mine = `${stage.cookie}=${visit(stage, 4, NOW + 1000)}`, sees = (cookies: string | undefined, generation = 4, now = NOW, s = stage) => here.admits(s, cookies, generation, now);
  assert.ok(sees(mine)); assert.ok(sees(`a=b; ${mine}; c`));
  assert.ok(!sees(mine, 5)); assert.ok(!sees(mine, 4, NOW + 1000)); assert.ok(!sees(mine, 4, NOW, { ...stage, key: 'cd'.repeat(32) }));
  assert.ok(!sees(undefined)); assert.ok(!sees('')); assert.ok(!sees(mine.replace('wb-test', 'wb-dev'))); assert.ok(!sees(`${stage.cookie}=${text(ticket(stage, 4, undefined, NOW))}`));
});

test('changing a folder’s stage always takes a new key and keeps the cookie’s name', async () => {
  const at = join(work, 'keys');
  assert.equal(await readStage(at), null);
  const one = await writeStage(at, { id: 'dev', access: 'private', search: false }), two = await writeStage(at, { id: 'dev', access: 'private', search: false });
  assert.deepEqual(await readStage(at), two); assert.notEqual(one.key, two.key); assert.equal(one.cookie, two.cookie);
  for (const bad of ['', '{', '{"format":1}', JSON.stringify({ ...two, access: 'opne' }), JSON.stringify({ ...two, key: '' })]) { writeFileSync(join(at, 'stage.json'), bad); await assert.rejects(readStage(at), Unreadable); }
});

test('each stage answers for itself behind one cache, which keeps nothing private and mixes nothing', async () => {
  const make = (words: string): Bundle => {
    const page = Buffer.from(`<h1>${words}</h1>`), missing = Buffer.from('<h1>Not found</h1>'), picture = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const manifest: Manifest = { format: 1, content: sha256(words), design: sha256('d'), pages: [{ path: '/', label: 'Home', file: sha256(page) }], media: [{ path: '/media/a.svg', type: 'image/svg+xml', file: sha256(picture) }], missing: sha256(missing) };
    return { digest: digestOf(manifest), manifest, files: new Map([page, missing, picture].map(f => [sha256(f), f])) };
  };
  // A shared cache that ignores the host, as a badly set up one would, and otherwise does what the headers let it.
  const kept = new Map<string, { status: number; body: string; mark: string | null; fresh: boolean }>();
  async function through(origin: string, path: string, cookie = '') {
    const was = kept.get(path);
    if (was?.fresh) return was;
    const r = await fetch(origin + path, { headers: { cookie, ...(was?.mark ? { 'if-none-match': was.mark } : {}) } }), control = r.headers.get('cache-control') ?? '';
    if (r.status === 304) return was!;
    const now = { status: r.status, body: await r.text(), mark: r.headers.get('etag'), fresh: /max-age=[1-9]/.test(control) };
    if (!/no-store|private/.test(control)) kept.set(path, now);
    return now;
  }
  const three = [];
  for (const [id, access] of [['production', 'open'], ['second', 'open'], ['test', 'private']] as const) {
    const root = join(work, id), site = await serveSite(root, 0); stops.push(site.stop);
    const s = await writeStage(root, { id, access, search: true }), b = make(`Same page of ${id === 'second' ? 'production' : id}`);
    await writeDelivery(root).activate(b, { expected: -1, bundle: b.digest, approved: null, operationId: 'x', actor: 'kit', by: 'Kit', at: '2026-12-24T09:00:00Z' }, async () => {});
    three.push({ id, origin: site.origin, words: `<h1>Same page of ${id === 'second' ? 'production' : id}</h1>`, cookie: `${s.cookie}=${visit(s, 0)}` });
  }
  for (let round = 0; round < 3; round++) for (const s of three) assert.deepEqual([s.id, (await through(s.origin, '/', s.cookie)).body], [s.id, s.words]);
  assert.ok(![...kept.values()].some(k => k.body.includes('test')));
  await through(three[2]!.origin, '/media/a.svg', three[2]!.cookie);
  assert.equal(kept.size, 1, 'a private picture isn’t kept either');
  const marks = await Promise.all(three.slice(0, 2).map(async s => (await fetch(s.origin)).headers.get('etag')));
  assert.notEqual(marks[0], marks[1], 'the same bytes on two stages have two marks');
});
