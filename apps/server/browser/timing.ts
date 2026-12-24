// Measures the waits people notice, on this computer, with the real programs. Prints a table. Not a test: run it on purpose.
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { cpus, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { compose, fixtureLogin, localState } from '../src/local.ts';

const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
const root = fileURLToPath(new URL('../../../', import.meta.url)), copy = `timing-${process.pid}`, dir = join(root, `.wiblet-local/${copy}/`);
const freePort = () => new Promise<string>(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(String(port))); }); });
const PORT = await freePort(), SITE_PORT = await freePort(), env = { ...process.env, WIBLET_LOCAL_COPY: copy, PORT, SITE_PORT }, site = `http://127.0.0.1:${SITE_PORT}`;
const node = (...args: string[]) => promisify(execFile)('node', args, { cwd: root, env });
async function program(ready: string, ...args: string[]): Promise<ChildProcess> {
  const child = spawn('node', args, { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  let said = ''; for await (const d of child.stdout!) if ((said += d).includes(ready)) break;
  return child;
}
const end = async (child: ChildProcess) => { const closed = once(child, 'exit'); child.kill('SIGINT'); await closed; };
const found: { [what: string]: number[] } = {};
const took = async (what: string, since: number, until: Promise<unknown>) => { await until; (found[what] ??= []).push(performance.now() - since); };

await node('apps/server/src/local.ts', 'fixture'); await node('apps/server/src/releases/local.ts', 'solo', 'example');
const server = await program('Local Workbench', 'apps/server/src/local.ts', 'start');
let visitors = await program('Test site:', 'apps/site/src/serve.ts');
const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), button = (name: string | RegExp) => page.getByRole('button', { name });
  const go = (hash: string) => page.evaluate(`location.hash = ${JSON.stringify(hash)}`), saved = () => page.locator('.wb-status').getByText('Saved to draft').waitFor();
  await page.goto(`http://127.0.0.1:${PORT}/workbench/`);
  const login = fixtureLogin(dir);
  await page.getByLabel('Email').fill(login.email); await page.getByLabel('Password').fill(login.password); await button('Sign in').click();
  await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  await go('#/exhibitions/banks'); await page.locator('.wb-status').getByText('Test site serves t-1').waitFor();
  const title = page.getByRole('textbox', { name: 'Title', exact: true }), heading = page.frameLocator('iframe').getByRole('heading', { level: 1 });
  for (let i = 0; i < 30; i++) {
    const words = `Banks ${i}`, at = performance.now();
    await title.fill(words);
    await Promise.all([took('Typing to preview', at, heading.getByText(words, { exact: true }).waitFor()), took('Typing to “Saved to draft”', at, page.locator('.wb-status').getByText(/Saving|Not saved/).waitFor({ timeout: 2000 }).catch(() => {}).then(saved))]);
  }
  const visible = async (words: string) => { while (!(await (await fetch(`${site}/exhibitions/banks`)).text()).includes(`>${words}<`)) await pause(2); };
  for (let i = 0; i < 10; i++) {
    const words = `Banks again ${i}`;
    await go('#/exhibitions/banks'); await title.fill(words); await saved(); await go('#/review/banks/title');
    await button('Look at the copy before publishing').click(); await button('Approve this copy for Test site').click();
    const publish = button('Publish to Test site'); await publish.waitFor();
    const at = performance.now();
    await Promise.all([publish.click(), took('Pressing Publish to a visitor getting it', at, visible(words)), took('Pressing Publish to “Published and checked”', at, page.getByRole('heading', { level: 2, name: 'Published and checked' }).waitFor())]);
  }
  const visit = async (path: string) => (await fetch(site + path)).arrayBuffer();
  for (let i = 0; i < 10; i++) {
    await end(visitors); visitors = await program('Test site:', 'apps/site/src/serve.ts');
    await took('First page from a site just started', performance.now(), visit('/exhibitions/tides'));
  }
  for (let i = 0; i < 100; i++) await took('The same page again', performance.now(), visit('/exhibitions/tides'));
} finally {
  await browser.close(); await Promise.all([end(server), end(visitors)]);
  compose(await localState(dir), 'down', '--volumes'); rmSync(dir, { recursive: true });
}
const ms = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`;
console.log(`${new Date().toISOString().slice(0, 10)}, ${cpus().length} × ${cpus()[0]?.model.trim() || 'unnamed processor'}, ${Math.round(totalmem() / 2 ** 30)} GB, Linux ${release()}, Node ${process.version}, Chromium ${browser.version()}\n\n| Wait | Times | Middle | 95th | Longest |\n| --- | --- | --- | --- | --- |`);
for (const [what, all] of Object.entries(found)) { all.sort((a, b) => a - b); const at = (part: number) => ms(all[Math.min(all.length - 1, Math.floor(all.length * part))]!); console.log(`| ${what} | ${all.length} | ${at(0.5)} | ${at(0.95)} | ${ms(all.at(-1)!)} |`); }
