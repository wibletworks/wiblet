import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { colleagueLogin, compose, fixtureLogin, localState } from '../src/local.ts';
import { adminPool } from '../src/database.ts';

// No doubles: the documented commands, the real server, PostgreSQL, the Workbench, and the test site as a program of its own.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url)), copy = `publish-${process.pid}`, dir = join(root, `.wiblet-local/${copy}/`);
const freePort = () => new Promise<string>(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(String(port))); }); });
const [PORT, SITE_PORT] = [await freePort(), await freePort()], env = { ...process.env, WIBLET_LOCAL_COPY: copy, PORT, SITE_PORT };
const said: string[] = [], problems: string[] = [];
let server: ChildProcess | undefined, site: ChildProcess | undefined, browser: any;
const siteUrl = `http://127.0.0.1:${SITE_PORT}`, workbench = `http://127.0.0.1:${PORT}/workbench/`;

const run = async (file: string, ...args: string[]) => { await promisify(execFile)('node', [join(root, file), ...args], { cwd: root, env }); };
async function program(ready: RegExp, ...args: string[]): Promise<ChildProcess> {
  const child = spawn('node', args, { cwd: root, env });
  let now = '';
  child.stderr!.on('data', d => said.push(String(d)));
  await new Promise<void>((ok, no) => { child.once('close', code => no(new Error(`${args.at(-1)} ended with ${code}: ${said.join('')}`))); child.stdout!.on('data', d => { now += d; if (ready.test(now)) ok(); }); });
  return child;
}
/** Kills its own process as it begins to answer a publish, so the switch has happened and nobody is told. The lines are here, not in the server. */
const DIES = `--import=data:text/javascript,${encodeURIComponent(`import { ServerResponse } from 'node:http';
const write = ServerResponse.prototype.writeHead;
ServerResponse.prototype.writeHead = function (...args) { if (this.req.url === '/api/release/activate') process.kill(process.pid, 'SIGKILL'); return write.apply(this, args); };`)}`;
const startServer = async (...options: string[]) => { server = await program(/Local Workbench/, ...options, 'apps/server/src/local.ts', 'start'); };
const startSite = async () => { site = await program(/Test site:/, 'apps/site/src/serve.ts'); };
async function end(child: ChildProcess | undefined) { if (!child || child.exitCode !== null || child.signalCode !== null) return; const closed = once(child, 'close'); child.kill('SIGINT'); await closed; }

before(async () => {
  await run('apps/server/src/local.ts', 'fixture');
  await run('apps/server/src/releases/local.ts', 'team', 'example');
  await Promise.all([startServer(), startSite()]);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close(); await Promise.all([end(server), end(site)]);
  compose(await localState(dir), 'down', '--volumes'); // This run's own database and files. Yours are elsewhere.
  rmSync(dir, { recursive: true });
});

const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
async function person(who: { email: string; password: string }, size = { width: 1440, height: 900 }) {
  const page = await (await browser.newContext({ viewport: size })).newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e: Error) => problems.push(e.message));
  page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  await page.goto(workbench);
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password).catch(() => { throw new Error('the password could not be typed'); });
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  return page;
}
const button = (page: any, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
/** Opens every entry of a review, so each change has its own tick on screen. */
const unfold = async (page: any) => { const shut = button(page, /^Show changes/); await button(page, /^(Show|Hide) changes/).first().waitFor(); while (await shut.count()) await shut.first().click(); };
const headline = (page: any, name: string) => page.getByRole('heading', { level: 2, name, exact: true }).waitFor();
const go = (page: any, hash: string) => page.evaluate(`location.hash = ${JSON.stringify(hash)}`);
const visit = async (path: string) => { const r = await fetch(siteUrl + path); return { status: r.status, text: await r.text() }; };
async function type(page: any, field: string, date: string) {
  const box = page.getByRole('textbox', { name: field, exact: true });
  await box.fill(date); await box.press('Enter');
  await page.locator('.wb-status').getByText(/Saved to draft/).waitFor();
}
/** Sends the field that is open for approval. */
async function send(page: any) {
  await button(page, 'Review just this change').click();
  await button(page, 'Send 1 change for approval').click();
  await headline(page, 'Waiting for approval');
}

test('correct a date, have someone else approve it, lose the answer to the publish, and go back again', { timeout: 120_000 }, async () => {
  const jo = await person(fixtureLogin(dir)), before = await visit('/exhibitions/tides');
  assert.match(before.text, /5 February/);
  await jo.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Tides', exact: true }).click();
  await jo.locator('.wb-status').getByText('Test site serves t-1').waitFor();
  await type(jo, 'Opens', '12 feb 2027');
  await shot(jo, 'publish-editor');
  // All of Jo's changes, without having come from one of them.
  await jo.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Changes', exact: true }).click(); await jo.getByRole('heading', { name: 'Changes', level: 1 }).waitFor(); await unfold(jo);
  assert.equal(await jo.getByRole('region', { name: 'Tides' }).getByRole('checkbox', { name: 'Opens', exact: true }).isChecked(), true);
  // A correction that can't be saved. The draft still has the older date, so that one mustn't go out for them.
  await go(jo, '#/exhibitions/tides'); await jo.route('**/draft', (r: any) => r.request().method() === 'POST' ? r.abort() : r.continue());
  await jo.getByRole('textbox', { name: 'Opens', exact: true }).fill('13 feb 2027'); await jo.keyboard.press('Enter');
  await go(jo, '#/changes'); await button(jo, 'Leave anyway').click(); await jo.getByText('You have work that isn’t saved to the draft yet in Tides.').waitFor(); await unfold(jo);
  assert.equal(await jo.getByRole('region', { name: 'Tides' }).getByRole('checkbox', { name: 'Opens', exact: true }).isChecked(), false);
  await jo.unroute('**/draft'); await jo.locator('.wb-release').getByRole('link', { name: 'Tides', exact: true }).click(); await jo.getByRole('textbox', { name: 'Opens', exact: true }).waitFor();
  await type(jo, 'Opens', '12 feb 2027'); await jo.getByRole('textbox', { name: 'Opens', exact: true }).focus();
  await button(jo, 'Review just this change').click();
  assert.match(await jo.getByRole('complementary', { name: 'This release' }).innerText(), /Staying in the draft[\s\S]*Cover image[\s\S]*Description/);
  await shot(jo, 'publish-review');
  await button(jo, 'Send 1 change for approval').click();
  await headline(jo, 'Waiting for approval');
  await jo.getByText('A reviewer needs to approve this.').waitFor();
  assert.equal(await button(jo, /^Approve/).count(), 0);

  // Kit has their own sign-in and browser. The page they compare is the stored one.
  const kit = await person(colleagueLogin(dir));
  await kit.getByRole('link', { name: 'Releases of Test site' }).click();
  await shot(kit, 'publish-waiting');
  await kit.getByRole('link', { name: 'Copy c-2' }).click(); // Nobody has to pass the address on.
  await headline(kit, 'Waiting for approval');
  await kit.frameLocator('iframe').getByText('12 February').waitFor();
  assert.match(await kit.frameLocator('iframe').locator('.text').innerText(), /one for each day/);
  await shot(kit, 'publish-copy');
  await button(kit, 'Approve this copy for Test site').click();
  await headline(kit, 'Approved, not published');
  assert.equal((await visit('/exhibitions/tides')).text, before.text, 'approving changes nothing for visitors');

  // Jo goes on working. Then the server dies between the switch and its answer.
  await go(jo, '#/exhibitions/tides');
  await type(jo, 'Opens', '1 mar 2027');
  await end(server); await startServer(DIES);
  await button(kit, 'Publish to Test site').click();
  await kit.getByRole('heading', { level: 2, name: 'Don’t know if it was published' }).waitFor();
  assert.equal(server!.signalCode, 'SIGKILL');
  const live = await visit('/exhibitions/tides');
  assert.match(live.text, /12 February/, 'visitors have it although nobody was told');
  assert.match(live.text, /one for each day/); assert.doesNotMatch(live.text, /still being decided|March|data-wb/);
  assert.match((await visit('/exhibitions')).text, /12 February/);
  await shot(kit, 'publish-unknown');
  await startServer();
  await kit.reload(); // It asks what happened. It doesn't publish again.
  await headline(kit, 'Published and checked');
  await kit.getByText(/published t-2/).waitFor();
  await shot(kit, 'publish-done');

  // Nothing but the site is running, and it starts from nothing.
  await end(server); compose(await localState(dir), 'stop', 'db'); await end(site);
  await startSite();
  assert.deepEqual([(await visit('/exhibitions/banks')).status, (await visit('/exhibitions/tides')).text], [200, live.text]);
  await startServer();

  await jo.reload();
  await jo.getByRole('link', { name: 'Releases of Test site' }).click();
  await headline(jo, 'Test site serves t-2');
  await button(jo, 'Bring back t-1').click();
  await jo.getByLabel('Note for the reviewer (optional)').fill('The date was right before.');
  await shot(jo, 'publish-restore');
  await button(jo, 'Make a fixed copy for approval').click();
  await headline(jo, 'Waiting for approval');
  await jo.getByText('This brings back t-1 as it was.').first().waitFor();
  await go(kit, new URL(jo.url()).hash);
  await button(kit, 'Approve this copy for Test site').click();
  await button(kit, 'Publish to Test site').click();
  await headline(kit, 'Published and checked');
  assert.equal((await visit('/exhibitions/tides')).text, before.text, 'byte for byte what it was');
  await go(jo, '#/exhibitions/tides');
  await jo.frameLocator('iframe').getByText('1 March').waitFor();
  await jo.frameLocator('iframe').getByText('still being decided').waitFor();
  assert.deepEqual(problems, []);
});

test('the screens follow what someone may see and do, and keep the keyboard', { timeout: 90_000 }, async () => {
  const at = (page: any) => page.evaluate('document.activeElement.id || document.activeElement.tagName'), admin = adminPool((await localState(dir)).database);
  const jo = await person(fixtureLogin(dir), { width: 390, height: 844 }), kit = await person(colleagueLogin(dir));
  try {
    // A new exhibition has nothing served yet, so this link is the only way to its review.
    await button(jo, 'New exhibition').click(); await jo.getByLabel('Title of the new exhibition').fill('Low water'); await button(jo, 'Create exhibition').click();
    await jo.getByRole('link', { name: 'Review changes' }).waitFor(); await shot(jo, 'publish-phone-new');
    // The list says so too, to someone who may prepare a release and to nobody else.
    const changed = (page: any) => page.locator('.wb-entries li').filter({ hasText: 'Low water' }).getByText('Changed'), mine = new URL(jo.url()).hash;
    await go(jo, '#/exhibitions'); await changed(jo).waitFor(); await go(jo, mine);
    await go(kit, '#/exhibitions'); await kit.locator('.wb-entries li').first().waitFor(); assert.equal(await kit.locator('.wb-entries').getByText('Changed').count(), 0);
    await jo.getByRole('link', { name: 'Review changes' }).press('Enter');
    await jo.getByRole('heading', { name: 'Review changes' }).waitFor();
    assert.equal(await at(jo), 'wb-main');
    assert.ok(await jo.evaluate('document.documentElement.scrollWidth <= innerWidth'));

    // Taken away while the screen is open. Nothing in the draft changes to say so.
    await go(jo, '#/review/tides'); await jo.getByRole('region', { name: 'Tides' }).waitFor(); await unfold(jo);
    const words = jo.getByText(/still being decided/); await words.first().waitFor();
    const gone = (await admin.query("DELETE FROM drafts.draft_grants WHERE name = 'tides' AND field = 'summary' AND actor = (SELECT id FROM identity.\"user\" WHERE email = $1) RETURNING *", [fixtureLogin(dir).email])).rows;
    assert.equal(gone.length, 2);
    await words.first().waitFor({ state: 'detached', timeout: 9000 });
    for (const g of gone) await admin.query('INSERT INTO drafts.draft_grants (site, name, actor, action, field) VALUES ($1, $2, $3, $4, $5)', [g.site, g.name, g.actor, g.action, g.field]);
    await words.first().waitFor({ timeout: 9000 });

    // By keyboard from the list to a copy. Then an address for something Kit can't do.
    await jo.getByRole('checkbox', { name: 'Description' }).check();
    await button(jo, 'Send 1 change for approval').press('Enter');
    await headline(jo, 'Waiting for approval');
    assert.equal(await at(jo), 'wb-main');
    await go(kit, '#/review/tides');
    await kit.getByText('You can’t prepare a release for Test site.').waitFor();
    await go(kit, '#/releases/c-999');
    await kit.getByText('or there is none at this address').waitFor();
    assert.deepEqual(problems, []);
  } finally { await admin.end(); }
});

test('one person alone, on a phone, corrects, approves and publishes when the site’s rules allow it', { timeout: 60_000 }, async () => {
  await end(server);
  await run('apps/server/src/releases/local.ts', 'solo');
  await startServer();
  const jo = await person(fixtureLogin(dir), { width: 390, height: 844 });
  await go(jo, '#/exhibitions/banks');
  await jo.getByRole('button', { name: 'Show fields' }).click();
  await type(jo, 'Closes', '20 mar 2027');
  await jo.getByRole('link', { name: 'Review and publish' }).click(); // Two presses from the draft to visitors having it.
  await jo.getByText('1 change goes out.').waitFor(); await shot(jo, 'publish-phone-alone');
  await button(jo, 'Publish 1 change to Test site').click();
  await headline(jo, 'Published and checked');
  await jo.getByText(/approved this exact copy for Test site/).waitFor(); // Recorded, though nobody was asked twice.
  await shot(jo, 'publish-phone');
  assert.ok(await jo.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'nothing runs off the side');
  assert.match((await visit('/exhibitions/banks')).text, /20 March/);
  await go(jo, '#/releases');
  await headline(jo, 'Test site serves t-4');
  await shot(jo, 'publish-phone-history');
  assert.deepEqual(problems, []);
});
