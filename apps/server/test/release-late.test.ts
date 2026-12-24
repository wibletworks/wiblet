import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request, type IncomingHttpHeaders } from 'node:http';
import { serveSite } from '../../site/src/serve.ts';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { compose } from '../src/checkout.ts';
import type { StageId } from '../src/releases/stages.ts';
import { stagesWorld, type StagesWorld } from './stages-world.ts';

// What stands between a stage and a visitor. Each test goes on from the one before.
let w: StagesWorld; const closing: (() => Promise<void>)[] = [];
before(async () => { w = await stagesWorld('late'); await w.drafts(); await w.publish(await w.frozen('test', w.everything())); await w.publish(await w.brought('test', 'production')); await w.publish(await w.brought('test', 'dev')); });
after(async () => { for (const stop of closing) await stop(); await w?.stop(); });

interface Answer { status: number; headers: IncomingHttpHeaders; body: Buffer }
const get = (origin: string, path: string, headers: Record<string, string> = {}) => new Promise<Answer>((ok, no) => request(new URL(path, origin), { agent: false, headers }, res => {
  const got: Buffer[] = []; res.on('data', c => got.push(c)).on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(got) }));
}).on('error', no).end());
/** Another address in front of a stage. */
async function front(answer: (path: string, headers: IncomingHttpHeaders) => Promise<Answer>) {
  const server = createServer((req, res) => { answer(req.url!, req.headers).then(({ status, headers: { 'transfer-encoding': _, connection: __, ...headers }, body }) => { res.writeHead(status, headers).end(body); }, () => res.destroy()); });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  closing.push(() => new Promise(done => { server.close(() => done()); server.closeAllConnections(); }));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}
const pages = async (id: string) => (await w.copy(id)).activation!.check;

test('a front that catches up in time is no news, and one that doesn’t is named with the release it still gives', async () => {
  const kept = new Map<string, Answer>(); let until = 0;
  const cache = await front(async (path, headers) => { const had = kept.get(path); if (had && Date.now() < until && headers['cache-control'] !== 'no-cache') return had; const got = await get(w.sites.production.origin, path); kept.set(path, got); return got; });
  const keep = async (ms: number) => { until = 0; for (const { path } of (await w.stage('production').delivery.manifest((await w.live('production')).bundle)).pages) await get(cache, path); until = Date.now() + ms; };
  await w.terms('production', { fronts: [cache] });
  const publish = async (opens: string, ms: number) => {
    const c = await w.approve(await w.correct('production', 'opens', opens)); await keep(ms);
    assert.deepEqual(await w.as('kit').activate(w.intent(c)), { status: 'applied' });
    const began = Date.now(); await w.as('kit').check({ candidateId: c.id, generation: c.base.generation + 1 });
    return { check: await pages(c.id), took: Date.now() - began };
  };
  const soon = await publish('2027-02-11', 700);
  assert.equal(soon.check.state, 'matched', JSON.stringify(soon)); assert.ok(soon.took > 400 && soon.took < 2500, String(soon.took));
  assert.ok(soon.check.pages.some(p => p.front === cache && p.path === '/exhibitions/tides'));

  const late = await publish('2027-02-12', 60_000), old = late.check.pages.filter(p => p.result !== 'matched');
  assert.equal(late.check.state, 'failed'); assert.ok(late.took < 3500, String(late.took));
  assert.ok(old.length && old.every(p => p.result === 'earlier' && p.release === 'p-2' && p.front === cache), JSON.stringify(old));
  assert.deepEqual(old.map(p => p.path).sort(), ['/', '/exhibitions', '/exhibitions/tides'], 'the page of the other exhibition is the same in both releases');
  // Production itself is right, and nobody is told that every visitor has it.
  assert.ok(late.check.pages.filter(p => !p.front).every(p => p.result === 'matched'));
  // One that never answers takes nothing from the others.
  const quiet = await front(() => new Promise(() => {}));
  await w.terms('production', { fronts: [cache, quiet] });
  const third = await publish('2027-02-14', 700), at = (front: string) => new Set(third.check.pages.filter(p => p.front === front).map(p => p.result));
  assert.deepEqual([[...at(cache)], [...at(quiet)]], [['matched'], ['unreachable']]); assert.ok(third.took < 7000, String(third.took));
  await w.terms('production', { fronts: [cache] });
  // Asked again once the front has let go.
  until = 0; const c = (await w.live('production')).approved!.candidateId;
  await w.as('kit').check({ candidateId: c, generation: (await w.live('production')).generation });
  assert.equal((await pages(c)).state, 'matched');
});

test('a page that isn’t right is asked again, an address where nobody answers isn’t asked for all of them', async () => {
  const { look } = await import('../src/releases/gateway.ts'), wants = Array.from({ length: 200 }, (_, n) => ({ path: `/${n}`, status: 200, file: sha256('new') }));
  let asked = 0, most = 0, now = 0; const later = Date.now() + 2300;
  // The first round alone takes longer than the two seconds.
  const slow = await look(wants, async path => { asked++; most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 280)); now--; return { status: 200, hash: sha256(Number(path.slice(1)) < 5 && Date.now() < later ? 'old' : 'new') }; });
  assert.ok(slow.every(x => x.matched)); assert.deepEqual([asked, most], [205, 24]);
  asked = 0; const none = await look(wants, async () => { asked++; throw new Error('nobody'); });
  assert.ok(none.every(x => !x.got && !x.matched)); assert.ok(asked < 400, String(asked));
  // Half of it answers, and the other half would take minutes at three seconds each.
  asked = 0; const some = await look(Array.from({ length: 1000 }, (_, n) => ({ ...wants[0]!, path: `/${n}` })), async path => { if (Number(path.slice(1)) % 2) { asked++; throw new Error('silent'); } return { status: 200, hash: sha256('new') }; });
  assert.ok(asked < 1000, String(asked)); assert.ok(some.every(x => x.matched || !x.got));
});

test('an old name on other words isn’t an earlier release, a silent front isn’t a wrong one, and a page that was taken away can be late too', async () => {
  const lies = await front(async path => { const { status } = await get(w.sites.production.origin, path); return { status, headers: { 'x-wiblet-release': 'p-1' }, body: Buffer.from('Something else') }; });
  await w.terms('production', { fronts: [lies, 'http://127.0.0.1:9'] });
  const c = await w.publish(await w.correct('production', 'opens', '2027-02-13')), by = (address: string) => new Set(c.activation!.check.pages.filter(p => p.front === address).map(p => p.result));
  assert.ok(!c.activation!.check.pages.some(p => p.result === 'earlier'));
  assert.deepEqual([[...by(lies)], [...by('http://127.0.0.1:9')]], [['different'], ['unreachable']]);

  // An exhibition that only this release has, and a front that goes on showing it.
  await w.terms('production', { fronts: null });
  const was = await w.live('production');
  await w.exhibition('cliffs'); await w.edit('ana', 'cliffs', { title: 'Cliffs', opens: '2027-05-01', closes: '2027-06-01' });
  await w.publish(await w.made(await w.freeze('production', [w.change('title', 'Cliffs', 'cliffs'), w.change('opens', '2027-05-01', 'cliffs'), w.change('closes', '2027-06-01', 'cliffs')])));
  const old = await get(w.sites.production.origin, '/exhibitions/cliffs'), shows = await front(path => path === '/exhibitions/cliffs' ? Promise.resolve(old) : get(w.sites.production.origin, path));
  await w.terms('production', { fronts: [shows] });
  const back = await w.publish(await w.made(await w.as('jo').restore({ operationId: w.op(), destinationId: 'production', expectedGeneration: was.generation + 1, releaseId: was.releaseId, part: 'all', removes: ['/exhibitions/cliffs'], note: '' })));
  assert.deepEqual(back.activation!.check.pages.filter(p => p.result !== 'matched'), [{ path: '/exhibitions/cliffs', result: 'earlier', release: `p-${was.generation + 1}`, front: shows }]);
  await w.terms('production', { fronts: null });
});

test('one shared cache in front of all three stages mixes nothing, keeps nothing private, and gives a new release at once', async () => {
  // It does what RFC 9111 asks of a shared cache. `by` is how it tells one answer from another.
  const shared = async (by: (stage: StageId, path: string) => string) => {
    const store = new Map<string, Answer>(), count = { stored: 0, asked: 0 }, origins = {} as { [s in StageId]: string };
    for (const stage of ['dev', 'test', 'production'] as const) origins[stage] = await front(async (path, { cookie }) => {
      const key = by(stage, path), had = store.get(key), may = String(had?.headers['cache-control'] ?? '');
      if (had && /max-age=\d/.test(may)) return had;
      count.asked++;
      const got = await get(w.sites[stage].origin, path, { ...(cookie ? { cookie } : {}), ...(had ? { 'if-none-match': String(had.headers.etag) } : {}) });
      if (got.status === 304) return { ...had!, headers: { ...had!.headers, ...got.headers } };
      if (!/no-store|private/.test(String(got.headers['cache-control'])) && [200, 404].includes(got.status)) { store.set(key, got); count.stored++; }
      return got;
    });
    return { store, count, origins };
  };
  await w.publish(await w.correct('test', 'title', 'Only on Test')); await w.publish(await w.correct('dev', 'title', 'Only on Development'));
  const paths = async (s: StageId) => { const m = await w.stage(s).delivery.manifest((await w.live(s)).bundle); return { pages: m.pages.map(p => p.path), media: m.media.map(m => m.path) }; };
  const cookies = { dev: await w.enter('dev'), test: await w.enter('test'), production: '' }, cache = await shared((stage, path) => `${stage} ${path}`);
  for (let round = 0; round < 2; round++) for (const s of ['dev', 'test', 'production'] as const) for (const path of Object.values(await paths(s)).flat()) {
    const [through, own] = [await get(cache.origins[s], path, { cookie: cookies[s] }), await get(w.sites[s].origin, path, { cookie: cookies[s] })];
    assert.deepEqual([through.status, through.body.equals(own.body)], [200, true], `${s} ${path}`);
    if (s === 'production') continue;
    // Right after someone who was let in, a stranger gets the one answer there is.
    const stranger = await get(cache.origins[s], path); assert.equal(stranger.status, 401); assert.ok(!stranger.body.includes('Only on') && !stranger.headers['x-wiblet-release']);
  }
  assert.ok([...cache.store.keys()].every(k => k.startsWith('production ')), 'nothing of a private stage was kept');
  assert.ok(![...cache.store.values()].some(a => a.body.includes('Only on')));
  const { media } = await paths('production'); assert.ok(media.length && media.every(m => cache.store.has(`production ${m}`)), 'and the public pictures were');
  await w.publish(await w.correct('production', 'opens', '2027-02-21'));
  assert.match((await get(cache.origins.production, '/exhibitions/tides')).body.toString(), />21 February/);

  // Even one that forgets which address it asked keeps open stages apart, because each marks its pages with its own name.
  await w.terms('test', { access: 'open' });
  const careless = await shared((_, path) => path);
  for (const s of ['production', 'test', 'production', 'test'] as const) {
    const got = (await get(careless.origins[s], '/exhibitions/tides')).body.toString();
    assert.equal(got.includes('Only on Test'), s === 'test', s);
  }
  await w.terms('test', { access: 'private' });
});

test('with the database stopped, every stage started afresh gives its first page, and lets in whoever was let in before', async () => {
  const cookies = { dev: await w.enter('dev'), test: await w.enter('test'), production: '' }, want = Object.fromEntries(await Promise.all(Object.keys(cookies).map(async s => [s, await w.page(s as StageId)])));
  compose(w.state, 'stop', 'db');
  await assert.rejects(w.pool.query('SELECT 1'));
  for (const s of ['dev', 'test', 'production'] as const) {
    const fresh = await serveSite(w.folders[s], 0); closing.push(fresh.stop);
    if (s !== 'production') { const stranger = await get(fresh.origin, '/exhibitions/tides'); assert.equal(stranger.status, 401); assert.ok(!stranger.body.includes('Only on')); }
    const page = await get(fresh.origin, '/exhibitions/tides', { cookie: cookies[s] });
    assert.deepEqual([page.status, page.body.toString() === want[s], page.headers['x-wiblet-release']], [200, true, (await w.live(s)).releaseId], s);
  }
});
