import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { readInstallation } from '../src/installation.ts';
import { compose, freePort } from '../src/local.ts';

// Goes the way of “From your code to the test site” in docs/change-a-site.md, with a folder, one test site and an owner alone. No doubles: the documented commands, a new database, the real server, admin and test site, and a made-up site in a folder of its own.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url)), dir = join(root, '.wiblet-local/setup-check/'), tool = join(root, 'apps/server/src/wiblet.ts');
/** Wiblet makes a new site in this checkout’s projects/, so this has a name that nobody’s own site has. */
const NAME = `Source check ${process.pid}`, folder = join(root, `projects/source-check-${process.pid}`);
const PORT = String(await freePort()), SITE_PORT = String(await freePort()), siteUrl = `http://127.0.0.1:${SITE_PORT}`, url = `http://127.0.0.1:${PORT}/workbench/`;
const env = { ...process.env, WIBLET_LOCAL_COPY: '1', PORT, SITE_PORT }, ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
const running: ChildProcess[] = [], problems: string[] = []; let browser: any, page: any;

const wiblet = async (...args: string[]) => (await promisify(execFile)('node', [tool, ...args], { cwd: root, env })).stdout;
/** Runs it until it is stopped, and waits for the address that it prints. */
async function serve(what: string, address: string) {
  const child = spawn('node', [tool, what], { cwd: root, env }), said: string[] = []; running.push(child);
  await new Promise<void>((ok, no) => { child.once('close', code => no(new Error(`${what} ended with ${code}: ${said.join('')}`))); for (const out of [child.stdout!, child.stderr!]) out.on('data', d => { said.push(String(d)); if (said.join('').includes(address)) ok(); }); });
}
/** Only the checks’ own copy, which nothing else uses. */
function wipe() {
  const old = readInstallation<any>(dir), bridge = join(dir, 'bridge/keeper/test/state.json');
  if (old) compose(old, 'down', '--volumes');
  if (existsSync(bridge)) compose(JSON.parse(readFileSync(bridge, 'utf8')), 'down', '--volumes');
  rmSync(dir, { recursive: true, force: true });
}
before(async () => { wipe(); await serve('start', url); browser = await chromium.launch(); page = await (await browser.newContext({ viewport: { width: 1280, height: 1000 } })).newPage(); page.setDefaultTimeout(15_000); page.on('pageerror', (e: Error) => problems.push(e.message)); });
after(async () => { try { await browser?.close(); for (const child of running.reverse()) if (child.exitCode === null && child.signalCode === null) { const gone = once(child, 'close'); child.kill('SIGINT'); await gone; } wipe(); } finally { rmSync(folder, { recursive: true, force: true }); } });

const press = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).click(), fill = (label: string, text: string) => page.getByLabel(label, { exact: true }).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
const heading = (name: string) => page.getByRole('heading', { name, level: 1, exact: true }).waitFor();
const shot = async (name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
const toSource = async () => { await page.goto(`${url}#/source`); await heading('Source'); };
const way = () => page.getByRole('region', { name: 'On its way to visitors' }), says = (words: string | RegExp) => way().getByText(words).waitFor();
const visitors = async () => { const said = await fetch(siteUrl); assert.equal(said.status, 200, 'the test site answers'); return said.text(); };
/** What a developer does in their editor: one line under the heading of the front page. */
const write = (line: string) => { const file = join(folder, 'template/pages/home.tsx'), was = readFileSync(file, 'utf8'); assert.ok(was.includes('<h1>{heading}</h1>')); writeFileSync(file, was.replace('<h1>{heading}</h1>', `<h1>{heading}</h1>\n    <p>${line}</p>`)); };
const bringIn = async () => { await press('Look for changes'); await page.getByText('Something changed').waitFor(); await press('Bring them in'); await page.getByText('The changes are in.').waitFor(); };
const design = () => page.getByRole('checkbox', { name: 'Use the new page design' });

test('a site made here goes to the test site from its folder, with code that is newer than publishing itself', { timeout: 120_000 }, async () => {
  await page.goto(url); await heading('Welcome to Wiblet'); await fill('Code', /^\S+/.exec(await wiblet('claim'))![0]); await press('Go on'); await fill('Your name', ada.name); await fill('Email', ada.email); await fill('Password', ada.password); await press('Claim it');
  await heading('Where does your site come from?'); await page.getByRole('link', { name: /^Start a new site/ }).click(); await fill('Name', NAME); await press('Make it'); await press('See its first page'); await heading(`This is ${NAME}`); await press('Bring it in'); await page.locator('.wb-site').getByText(NAME, { exact: true }).waitFor();
  await toSource(); await says('You can’t publish from here yet'); assert.equal(await way().getByRole('link', { name: 'Open General' }).getAttribute('href'), '#/installation'); await shot('source-no-publishing');
  await wiblet('publishing'); await serve('site', siteUrl); await page.evaluate("dispatchEvent(new Event('focus'))");
  await says('The first release takes the newest page design with it.'); await shot('source-nothing-yet');
  // The empty stage keeps the design from when publishing was turned on, so this has to be ticked.
  write('Boats by the wall'); await bringIn(); await says(/first release goes out with an earlier one/); await shot('source-nothing-yet-newer'); await way().getByRole('link', { name: 'Review and publish' }).click(); await heading('Changes');
  for (const box of await page.getByRole('checkbox', { name: /^Everything in/ }).all()) await box.check();
  await design().waitFor(); assert.equal(await design().isChecked(), false, 'never ticked for anyone'); await design().check();
  await press(/^Publish \d+/); await page.getByRole('heading', { name: 'Published and checked' }).waitFor(); assert.match(await visitors(), /Hello[^]*Boats by the wall/);
  await toSource(); await says('Test site has everything'); assert.deepEqual(problems, []);
});

test('a change to its code is looked at, brought in, seen in the drafts, reviewed and published, and visitors have it only then', { timeout: 120_000 }, async () => {
  write('Open at low tide');
  await press('Look for changes'); await page.getByText('Something changed').waitFor(); assert.match(await page.getByRole('group', { name: 'What changed there' }).innerText(), /Different, with the same content/); assert.doesNotMatch(await visitors(), /low tide/, 'looking changes nothing');
  await press('Bring them in'); await page.getByText('The changes are in.').waitFor(); await says('The newest page design isn’t on Test site yet'); await shot('source-design-waits');
  await page.reload(); await says('The newest page design isn’t on Test site yet'); assert.doesNotMatch(await visitors(), /low tide/, 'nor does bringing it in');

  const [pages] = await Promise.all([page.waitForEvent('popup'), way().getByRole('link', { name: 'Look at the pages in a new tab' }).click()]); await pages.frameLocator('iframe').getByText('Open at low tide').waitFor(); await pages.close();
  await way().getByRole('link', { name: 'Review and publish' }).click(); await heading('Changes');
  await design().waitFor(); assert.equal(await design().isChecked(), false, 'never ticked for anyone'); await design().check(); await shot('source-review');
  await press(/^Publish/); await page.getByRole('heading', { name: 'Published and checked' }).waitFor(); assert.match(await visitors(), /Open at low tide/);
  await toSource(); await says('Test site has everything'); assert.equal(await way().getByRole('link', { name: 'Open Test site in a new tab' }).getAttribute('href'), siteUrl); await shot('source-all-there'); assert.deepEqual(problems, []);
});
