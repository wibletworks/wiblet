import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nameOf, newClaimCode } from '../src/installation.ts';
import { origins } from '../src/origin/origin.ts';
import { madeKey, repository, sshServer } from '../test/git-kit.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';

// The first launch in Chromium, with the real server, new databases and a made-up private repository on an SSH server of this computer. No double.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url)), work = mkdtempSync(join(tmpdir(), 'wiblet-first-')), ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
const problems: string[] = [], ends: (() => unknown)[] = []; let browser: any, repo: ReturnType<typeof repository>, ssh: Awaited<ReturnType<typeof sshServer>>, own: ReturnType<typeof madeKey>, n = 0;
before(async () => {
  repo = repository({ 'README.md': 'made up' }); cpSync(file('projects/gallery'), repo.work, { recursive: true }); repo.push(); own = madeKey(repo.dir, 'own', 'made up words'); ssh = await sshServer(repo.dir, () => [own.public]); browser = await chromium.launch();
});
after(async () => { await browser?.close(); for (const end of ends.reverse()) await end(); ssh?.stop(); repo?.done(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

const press = (page: any, name: string) => page.getByRole('button', { name, exact: true }).click(), fill = (page: any, label: string, text: string) => page.getByLabel(label, { exact: true }).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
const heading = (page: any, name: string | RegExp) => page.getByRole('heading', { name, level: 1 }).waitFor();
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
/** A new Wiblet that nobody owns, and its page, up to the choice. */
async function fresh(width = 1280): Promise<{ on: Running; page: any; projects: string }> {
  const at = join(work, `w${++n}`), projects = join(at, 'projects'); mkdirSync(projects, { recursive: true }); cpSync(file('projects/gallery'), join(projects, 'gallery'), { recursive: true });
  const state = await bare(), it = origins({ installation: nameOf(state), database: state.database, dir: join(at, 'private'), builds: join(at, 'builds'), projects, place: '/home/ada/wiblet', env: { WIBLET_SECRETS: join(at, 'secrets'), WIBLET_AGENTS: join(at, 'agents'), WIBLET_PROJECTS: projects, WIBLET_GIT_NEARBY: 'localhost' } });
  const on = await run(state, file('apps/admin/connected/installed.tsx'), { origins: it }); ends.push(() => on.stop(), () => it.end());
  const page = await (await browser.newContext({ viewport: { width, height: 844 } })).newPage(); page.setDefaultTimeout(15_000); page.on('pageerror', (e: Error) => problems.push(e.message));
  await page.goto(`${on.origin}/workbench/`); await heading(page, 'Welcome to Wiblet'); await fill(page, 'Code', await newClaimCode(state.database)); await press(page, 'Go on'); await fill(page, 'Your name', ada.name); await fill(page, 'Email', ada.email); await fill(page, 'Password', ada.password); await press(page, 'Claim it');
  await heading(page, 'Where does your site come from?'); return { on, page, projects };
}
/** The admin is there, with this site in it. */
const inside = (page: any, name: string) => page.locator('.wb-site').getByText(name, { exact: true }).waitFor();
const toGit = async (page: any) => { await page.getByRole('link', { name: /^Bring one in from Git/ }).click(); await heading(page, 'Where is its repository?'); };
const toKey = async (page: any) => { await toGit(page); await fill(page, 'Address', `ssh://${ssh.user}@localhost:${ssh.port}${repo.bare}`); await press(page, 'Look for it'); await heading(page, 'Is this the right server?'); await page.getByText(ssh.fingerprint).waitFor(); await press(page, 'Yes, it’s the same'); await heading(page, 'It needs a key'); };

test('a private repository comes in with a key that has access already, and the first launch is over', { timeout: 120_000 }, async () => {
  const { page, on } = await fresh(); await toKey(page); await shot(page, 'first-key');
  await fill(page, 'Private key', readFileSync(own.file, 'utf8')); await fill(page, 'Passphrase', 'not it'); await press(page, 'Add it and try'); await page.getByText('That passphrase doesn’t open the key.').waitFor();
  await fill(page, 'Passphrase', 'made up words'); await press(page, 'Add it and try'); await heading(page, 'This is Ninefold Yard'); await shot(page, 'first-here');
  // Closed and opened again: the same step.
  await page.reload(); await heading(page, 'This is Ninefold Yard'); await press(page, 'Bring it in'); await inside(page, 'Ninefold Yard'); await page.getByText('Invite someone').first().waitFor(); await shot(page, 'first-home');
  await page.reload(); await inside(page, 'Ninefold Yard'); await page.goto(`${on.origin}/workbench/#/source`); await heading(page, 'Source'); await page.getByText('In use').waitFor();
  await press(page, 'Look for changes'); await page.getByText('Nothing has changed there since').waitFor(); await shot(page, 'first-source'); assert.deepEqual(problems, []);
});

test('Git is skipped at the key, and an empty site of one’s own is made, shown and brought in', { timeout: 120_000 }, async () => {
  const { page, projects } = await fresh(390); await toKey(page); await press(page, 'Skip, start a new site'); await heading(page, 'What is it called?');
  await fill(page, 'Name', 'Side Room'); await press(page, 'Make it'); await heading(page, 'Its folder is ready'); await page.getByText('/home/ada/wiblet/projects/side-room').waitFor(); await shot(page, 'first-folder');
  const at = join(projects, 'side-room'); assert.ok(existsSync(join(at, 'wiblet.json'))); assert.equal(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: at, encoding: 'utf8' }), '1\n'); assert.equal(execFileSync('git', ['remote'], { cwd: at, encoding: 'utf8' }), '');
  await press(page, 'See its first page'); await heading(page, 'This is Side Room'); await press(page, 'Bring it in'); await page.getByRole('button', { name: 'Menu' }).waitFor(); await page.reload(); await page.getByRole('button', { name: 'Menu' }).waitFor(); assert.deepEqual(problems, []);
});

test('what isn’t a site is said so, and the example is one press away', { timeout: 120_000 }, async () => {
  const other = repository({ 'next.config.js': '', 'app/page.tsx': '' }), server = await sshServer(other.dir, () => [own.public]); ends.push(() => { server.stop(); other.done(); });
  const { page } = await fresh(); await toGit(page); await fill(page, 'Address', 'https://name:secret@github.com/a/b'); await press(page, 'Look for it'); await page.getByText('There is a name or a password in that address.').waitFor();
  await fill(page, 'Address', `ssh://${server.user}@localhost:${server.port}${other.bare}`); await press(page, 'Look for it'); await heading(page, 'Is this the right server?'); await press(page, 'Yes, it’s the same'); await heading(page, 'It needs a key');
  await fill(page, 'Private key', readFileSync(own.file, 'utf8')); await fill(page, 'Passphrase', 'made up words'); await press(page, 'Add it and try'); await heading(page, 'This isn’t a Wiblet site'); await page.getByText('It looks like a Next.js project').waitFor(); await shot(page, 'first-not-a-site');
  await press(page, 'Back'); await heading(page, 'Where does your site come from?'); await page.getByRole('button', { name: /^Try the example/ }).click(); await heading(page, 'This is Ninefold Yard'); await press(page, 'Bring it in'); await inside(page, 'Ninefold Yard'); assert.deepEqual(problems, []);
});
