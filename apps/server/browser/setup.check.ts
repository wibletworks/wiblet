import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { readInstallation } from '../src/installation.ts';
import { compose, freePort } from '../src/local.ts';

// No doubles: the documented commands on a new, empty database, the real server and the Workbench in Chromium.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url)), dir = join(root, '.wiblet-local/setup-check/');
const PORT = String(await freePort()), url = `http://127.0.0.1:${PORT}/workbench/`;
const env = { ...process.env, WIBLET_LOCAL_COPY: '1', PORT }, tool = join(root, 'apps/server/src/wiblet.ts');
const printed: string[] = [];
let server: ChildProcess | undefined, browser: any, page: any;

const wiblet = async (...args: string[]) => (await promisify(execFile)('node', [tool, ...args], { cwd: root, env })).stdout;
async function start() {
  server = spawn('node', [tool, 'start'], { cwd: root, env });
  await new Promise<void>((ok, no) => {
    server!.once('close', code => no(new Error(`the server ended with ${code}: ${printed.join('')}`)));
    for (const from of [server!.stdout!, server!.stderr!]) from.on('data', d => { printed.push(String(d)); if (printed.join('').includes(url)) ok(); });
  });
}
async function stop() { if (server?.exitCode === null) { const gone = once(server, 'close'); server.kill('SIGINT'); await gone; } }
/** Only this check’s own copy, which nothing else uses. */
function wipe() {
  const old = readInstallation<any>(dir);
  if (old) compose(old, 'down', '--volumes');
  rmSync(dir, { recursive: true, force: true });
}
before(async () => { wipe(); await start(); browser = await chromium.launch(); page = await visit(1440, 900); });
after(async () => { await browser?.close(); await stop(); wipe(); });

const problems: string[] = [];
async function visit(width: number, height: number, more: object = {}) {
  const p = await (await browser.newContext({ viewport: { width, height }, ...more })).newPage();
  p.setDefaultTimeout(10_000);
  p.on('pageerror', (e: Error) => problems.push(e.message));
  p.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  await p.goto(url);
  return p;
}
const shot = async (p: any, name: string) => { if (process.env.WIBLET_SHOTS) await p.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
/** Playwright’s own message about a failed `fill` quotes what was typed. */
const type = (p: any, label: string, text: string) => p.getByLabel(label, { exact: true }).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });

const inventory = () => page.locator('.wb-inventory dt, .wb-inventory dd').allInnerTexts();

test('an empty installation is claimed with a code from this computer, and is still empty', async () => {
  await page.getByRole('heading', { name: 'Claim this installation' }).waitFor();
  await page.getByText('pnpm wiblet claim', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Sign in' }).count(), 0);
  const code = /^\S+/.exec(await wiblet('claim'))![0];
  await type(page, 'Code', 'AAAA-AAAA-AAAA'); await type(page, 'Your name', ada.name); await type(page, 'Email', ada.email); await type(page, 'Password', ada.password);
  await page.getByRole('button', { name: 'Claim it' }).click();
  await page.getByText('That code isn’t right, or it has ended.').waitFor();
  await shot(page, 'setup-claim');
  await type(page, 'Code', code); await page.getByRole('button', { name: 'Claim it' }).click();
  await page.getByRole('heading', { name: 'This installation', level: 1 }).waitFor();
  await page.locator('.wb-person').getByText(ada.email).waitFor();
  assert.deepEqual(await inventory(), ['Site', 'None yet', 'Exhibitions', 'None yet', 'Plugins', 'None installed']);
  await shot(page, 'setup-empty');
  // Everyone else now gets sign-in, and no second code exists.
  const other = await visit(390, 844);
  await other.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();
  await other.context().close();
  await assert.rejects(wiblet('claim'), /has an owner already/);
  assert.ok(!printed.join('').includes(code) && !printed.join('').includes(ada.password));
  assert.deepEqual(problems, []);
});
