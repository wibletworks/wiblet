import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { build } from 'esbuild';
import { queueDatabase } from '../attention-fixture/database.mts';
import { importNotice, type NoticePin } from '../src/attention-host/bridge.ts';
import { reviewRoute } from '../src/attention-host/route.ts';
import { inbox, operator, type Access, type Action } from '../src/attention/queue.ts';

/**
 * The review queue in Chromium, through its real route and database logins, to jobs the Bridge's own recorder left unknown. Sessions are
 * Better Auth's, kept in memory. Who may do what is a stand-in in this file, because Wiblet has no issuer for it yet.
 */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const rights = new Map<string, readonly Action[]>(), pins: NoticePin[] = [], people: { [name: string]: { id: string; cookie: string } } = {};
let world: Awaited<ReturnType<typeof queueDatabase>>, browser: any, origin = '', stop = () => {}, late = 0, drop = '';
const problems: string[] = [], asked: string[] = [];

before(async () => {
  world = await queueDatabase();
  for (let n = 0; n < 2; n++) {
    const saved = await world.stage.receive(`private-canary ${n}`), pin = world.stage.pin(saved);
    await world.stage.send(saved.job, false);
    assert.equal(await importNotice(world.importer.host, async () => pin), true);
    pins.push(pin);
  }
  const page = await build({ entryPoints: [fileURLToPath(new URL('../../admin/browser/attention-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm',
    jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  let answer: (req: IncomingMessage, res: ServerResponse) => Promise<void> = async (_req, res) => { res.end(); };
  const server = createServer((req, res) => { answer(req, res).catch(() => res.destroy()); });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  stop = () => { server.closeAllConnections(); server.close(); };
  const auth = betterAuth({ database: memoryAdapter({ user: [], account: [], session: [], verification: [] }), baseURL: origin, secret: crypto.randomUUID(),
    emailAndPassword: { enabled: true }, telemetry: { enabled: false }, logger: { disabled: true } });
  for (const [name, may] of [['ops', ['status', 'request']], ['duty', ['status', 'request', 'acknowledge', 'handled']]] as const) {
    const made = await auth.api.signUpEmail({ body: { name, email: `${name}@example.test`, password: crypto.randomUUID() }, asResponse: true });
    people[name] = { id: ((await made.json()) as { user: { id: string } }).user.id, cookie: made.headers.get('set-cookie')!.split(';')[0]! };
    rights.set(people[name]!.id, may);
  }
  const route = reviewRoute(origin, async request => {
    const who = async () => (await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } }))?.user.id;
    const actor = await who();
    if (!actor) return null;
    const access = async (pin: NoticePin): Promise<Access | null> => {
      const may = await who() === actor && rights.get(actor);
      return may ? { target: pin.target, actor, sponsor: actor, epoch: '1', expires: pin.expires + late, rights: may } : null;
    };
    const clock = () => Date.now() + late;
    return { list: inbox(world.desk.host, async () => (await Promise.all(pins.map(access))).filter(a => a !== null), clock),
      review: resource => { const pin = pins.find(p => p.target.resource === resource); return pin ? operator(world.desk.host, () => access(pin), clock) : null; } };
  });
  answer = async (req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    if (ext) return void res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : 'text/css' }).end(page.outputFiles.find(f => f.path.endsWith(ext))!.contents);
    if (req.method === 'GET') return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Reviews</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/attention-page.css"><link rel="icon" href="data:,"><div class="wb-app" style="display:block"><main id="slot"></main></div><script type="module" src="/attention-page.js"></script></html>');
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    asked.push(req.url!);
    const reply = await route(new Request(origin + req.url, { method: req.method!, headers: Object.entries(req.headersDistinct).flatMap(([k, all]) => all!.map(v => [k, v] as [string, string])), body: Buffer.concat(chunks) }));
    if (drop && req.url!.endsWith(drop)) { // It was done. Only the answer is lost, after its first line: before that, Chromium itself may ask again.
      drop = ''; res.writeHead(reply!.status, { 'content-length': 999 }).flushHeaders(); return void setTimeout(() => res.destroy(), 50);
    }
    if (!reply) return void res.writeHead(404).end();
    res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(Buffer.from(await reply.arrayBuffer()));
  };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); await world?.stop(); });

async function enter(name: string, size = { width: 1100, height: 800 }) {
  const context = await browser.newContext({ viewport: size, reducedMotion: 'reduce', ...(process.env.WIBLET_SHOTS && { deviceScaleFactor: 2 }) }), [key, value] = people[name]!.cookie.split(/=(.*)/s) as [string, string];
  await context.addCookies([{ name: key, value, url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e: Error) => problems.push(e.message));
  await page.goto(origin);
  const press = (label: string | RegExp) => page.getByRole('button', { name: label }).click();
  const open = async (n: number) => { await press(`Open review ${pins[n]!.target.resource.slice(0, 8)}`); await page.getByRole('region', { name: 'Test review' }).waitFor(); };
  const inside = () => page.evaluate('document.activeElement !== document.body && document.getElementById("slot").contains(document.activeElement)');
  return { page, context, press, open, inside, says: (text: string | RegExp) => page.getByText(text).first().waitFor() };
}
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };

test('one person asks, another takes it on and closes it, and the job is never sent again', async () => {
  const ops = await enter('ops');
  await ops.page.getByRole('heading', { name: 'Open 2' }).waitFor(); await shot(ops.page, 'reviews-list');
  await ops.open(0); await ops.says('The job outcome is unknown.');
  assert.equal(await ops.page.getByRole('button', { name: 'Acknowledge review' }).count(), 0, 'not theirs to do');
  await ops.page.getByRole('button', { name: 'Request review' }).focus(); await ops.page.keyboard.press('Enter');
  await ops.page.getByRole('heading', { name: 'Review requested' }).waitFor(); assert.equal(await ops.inside(), true, 'the keyboard stays in the review');
  const duty = await enter('duty');
  await duty.open(0); await duty.page.getByRole('heading', { name: 'Review requested' }).waitFor(); await duty.press('Acknowledge review');
  await duty.says('Close this review'); await shot(duty.page, 'reviews-one');
  assert.equal(await duty.page.getByRole('button', { name: 'Record as handled elsewhere' }).isVisible(), false, 'one more step before it closes');
  await duty.page.getByText('Close this review').click(); await duty.press('Record as handled elsewhere');
  await duty.page.getByRole('heading', { name: 'Handled elsewhere' }).waitFor(); await duty.says('The job outcome is unknown.');
  await duty.press('All reviews'); await duty.page.getByRole('heading', { name: 'Open 1' }).waitFor(); assert.equal(await duty.inside(), true);
  assert.equal((await world.db.query("SELECT count(*)::int AS n FROM job_trial.jobs WHERE state='unknown' AND tries=1 AND revision=4")).rows[0].n, 2);
  for (const { page } of [ops, duty]) assert.doesNotMatch(await page.content(), /private-canary|visitor@example/);
  await ops.context.close(); await duty.context.close();
});

test('a lost answer is never sent again by itself, and looking again shows what happened', async () => {
  const { page, context, open, press } = await enter('ops'), before = asked.length;
  await open(1); drop = 'request'; await press('Request review');
  await page.getByText('Review unavailable.').waitFor(); await page.waitForTimeout(300);
  assert.deepEqual(asked.slice(before), ['/api/reviews/list', '/api/reviews/status', '/api/reviews/request']);
  await press('Check again'); await page.getByRole('heading', { name: 'Review requested' }).waitFor();
  await context.close();
});

test('an overdue review says so on a phone, and nothing runs off the side', async () => {
  late = 31 * 60_000;
  try {
    const { page, context, open, says } = await enter('ops', { width: 320, height: 640 });
    await says(/Duty owner · Overdue since/); await shot(page, 'reviews-phone-list'); await open(1); await says('Duty owner · Overdue'); await says(/Stale/); await shot(page, 'reviews-phone');
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    await context.close();
  } finally { late = 0; }
});

test('losing the right, signing out or never signing in shows nothing', async () => {
  const { page, context, open, press, says } = await enter('ops'), who = people.ops!.id, had = rights.get(who)!;
  await open(1); rights.delete(who); await press('Check again'); await says('Review unavailable.');
  assert.ok(!(await page.content()).includes(pins[1]!.target.resource));
  rights.set(who, had); await press('Check again'); await page.getByRole('region', { name: 'Test review' }).getByText(pins[1]!.target.resource).waitFor();
  await page.evaluate('dispatchEvent(new Event("signing-out"))'); assert.equal(await page.locator('#slot').innerHTML(), '');
  await context.clearCookies(); await page.reload(); await page.getByRole('heading', { name: 'Reviews unavailable' }).waitFor();
  await context.close();
  assert.deepEqual(problems, []);
});
