import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { adminPool, forServing, identityPool, setUp } from '../src/database.ts';
import { addFixture, DRAFT, SITE } from '../src/fixture.ts';
import { addPerson } from '../src/identity.ts';
import { compose, fixtureLogin, localState, startDatabase } from '../src/local.ts';
import { serve } from '../src/serve.ts';

// No doubles: the real Workbench, server, PostgreSQL and MCP program. A copy of its own, so it can run beside the journey.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const root = fileURLToPath(new URL('../../../', import.meta.url)), dir = join(root, '.wiblet-local/agents/');
const state = await localState(dir), database = { ...state.database, database: `agents_${Date.now()}` }, login = fixtureLogin(dir), sam = { name: 'Sam Example', email: 'sam@example.test', password: login.password };
let running: Awaited<ReturnType<typeof serve>>, admin: Pool, browser: any, program: ChildProcess | undefined;
before(async () => {
  startDatabase(state);
  const first = adminPool(state.database); await first.query(`CREATE DATABASE ${database.database}`); await first.end();
  await setUp(database, state.secret); await addFixture(database, state.secret, login);
  const accounts = identityPool(database); await addPerson(accounts, state.secret, sam); await accounts.end();
  admin = adminPool(database);
  running = await serve({ port: 0, secret: state.secret, database: forServing(database), site: SITE, draft: DRAFT });
  browser = await chromium.launch();
}, { timeout: 100_000 });
after(async () => { program?.kill(); await browser?.close(); await running?.stop(); await admin?.end(); compose(state, 'stop', 'db'); });

const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };
const problems: string[] = [];
async function visit(context: any, address: string) {
  const page = await context.newPage(); page.setDefaultTimeout(15_000);
  page.on('pageerror', (e: Error) => problems.push(e.message));
  page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  await page.goto(`${running.origin}/workbench/${address}`);
  return page;
}
async function signIn(page: any, who: { email: string; password: string }) {
  await page.getByLabel('Email').fill(who.email); await page.getByLabel('Password').fill(who.password).catch(() => { throw new Error('the password could not be typed'); });
  await page.getByRole('button', { name: 'Sign in' }).click();
}
/** Starts what the screen's own settings say, with only the two paths changed. */
function connect(settings: string, tokenFile: string) {
  const { command, args, env } = JSON.parse(settings).mcpServers.wiblet;
  assert.deepEqual([command, args], ['node', ['/path/to/wiblet/apps/server/src/mcp/stdio.ts']]);
  const child = spawn(process.execPath, [join(root, args[0].replace('/path/to/wiblet/', ''))], { stdio: 'pipe', env: { PATH: process.env.PATH, ...env, WIBLET_AGENT_TOKEN_FILE: tokenFile } });
  program = child;
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator](); let next = 0;
  const ask = async (method: string, params: object) => { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++next, method, params })}\n`); return JSON.parse((await lines.next()).value!).result; };
  return { start: () => ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'fixture', version: '1' } }),
    tool: async (name: string, args: object) => (await ask('tools/call', { name, arguments: args })).structuredContent,
    set: async (operationId: string, baseRevision: number, value: string) => (await ask('tools/call', { name: 'core_entry_set_field_v1', arguments: { draftId: DRAFT, operationId, baseRevision, field: 'title', value } })).structuredContent };
}

test('an owner lets an agent in, an open page shows its edit, and once ended it can do nothing more', { timeout: 120_000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const editing = await visit(context, `#/exhibitions/${DRAFT}`); await signIn(editing, login);
  const title = editing.getByRole('textbox', { name: 'Title', exact: true }); await title.waitFor();
  await editing.evaluate(() => { (globalThis as any).sameDocument = true; });

  const owner = await visit(context, ''), region = (name: string | RegExp) => owner.getByRole('region', { name });
  const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
  await nav(owner, 'Settings').click(); await nav(owner, 'Agents').click();
  await owner.getByRole('button', { name: 'Let an agent in', exact: true }).click();
  const form = owner.getByRole('dialog', { name: 'Let an agent in' });
  await form.getByLabel('Name of the agent').fill('Label writer'); await form.getByLabel('Also add new entries and pages').check(); await form.getByLabel('For how long').selectOption('1');
  await form.getByRole('button', { name: 'Make its token' }).click();
  const shown = owner.getByRole('dialog', { name: 'The token for Label writer' }), token: string = await shown.getByLabel('Token', { exact: true }).inputValue();
  assert.match(token, /^wiblet_agent_[\w-]{43}$/);
  const file = join(mkdtempSync(join(tmpdir(), 'wiblet-agents-')), 'token'); writeFileSync(file, `${token}\n`, { mode: 0o600 });
  const agent = connect(await shown.locator('details pre').textContent(), file); await agent.start();
  await shown.getByRole('button', { name: 'I’ve kept it, hide it now' }).click();
  assert.ok(!(await owner.content()).includes(token));

  // The whole site: it finds its way with nothing told to it but the token.
  const { collections } = await agent.tool('core_site_read_v1', {}), listed = (await agent.tool('core_entries_find_v1', {})).entries; assert.deepEqual([collections[0].id, listed.map((e: any) => e.draftId)], ['exhibition', [DRAFT]]);
  assert.equal((await agent.tool('core_entry_read_v1', { draftId: DRAFT })).revision, 0);
  assert.deepEqual(await agent.set('first', 0, 'Set by an agent'), { status: 'saved', revision: 1, operationId: 'first' });
  // The page that was open all along follows by itself.
  await editing.waitForFunction(() => (globalThis as any).document.activeElement && [...(globalThis as any).document.querySelectorAll('input,textarea')].some((e: any) => e.value === 'Set by an agent'));
  await editing.frameLocator('iframe').getByRole('heading', { name: 'Set by an agent' }).waitFor();
  assert.equal(await editing.evaluate(() => (globalThis as any).sameDocument), true, 'without a reload');

  const now = region('Agents with access'); await now.getByText('The whole site').waitFor(); await now.getByText('Last used just now').waitFor(); await now.getByRole('button', { name: 'End Label writer' }).click();
  await owner.getByRole('dialog', { name: 'End Label writer?' }).getByRole('button', { name: 'End it' }).click();
  await owner.getByText('Label writer has ended. Nothing it sends from now on is saved.').waitFor(); await now.getByText('No agent has access now.').waitFor();
  assert.deepEqual(await agent.set('second', 1, 'After the end'), { status: 'invalid-proof', operationId: 'second' });
  assert.deepEqual((await admin.query('SELECT revision::int, body ->> $1 AS title FROM edits', ['title'])).rows, [{ revision: 1, title: 'Set by an agent' }]);

  await owner.bringToFront(); await owner.reload();
  const did = region('Who did what').locator('ol > li > div'); await did.first().waitFor();
  assert.deepEqual((await did.allTextContents()), ['Label writer, an agent let in by Jo Example, wasn’t allowed to do that, in Set by an agent second', 'Jo Example ended Label writer', 'Label writer, an agent let in by Jo Example, saved revision 1 of Set by an agent first', 'Jo Example let in Label writer']);
  await shot(owner, 'agents-real');
  assert.equal(await title.inputValue(), 'Set by an agent');
  // The way to the settings waits for unsaved work, like the way to another exhibition.
  await editing.bringToFront(); await editing.getByRole('textbox', { name: 'Opens', exact: true }).fill('half a date');
  const link = nav(editing, 'Settings'), account = editing.getByRole('heading', { name: 'Your account', level: 1 });
  await link.click(); await editing.getByRole('button', { name: 'Stay here' }).click(); assert.equal(await account.count(), 0);
  await link.click(); await editing.getByRole('button', { name: 'Leave anyway' }).click(); await account.waitFor(); await nav(editing, 'Agents').click(); await editing.getByRole('heading', { name: 'Agents', level: 1 }).waitFor();
  await context.close();

  // Someone else who signs in is offered none of it.
  const other = await visit(await browser.newContext(), '#/agents'); await signIn(other, sam);
  await nav(other, 'Settings').click(); await other.getByRole('heading', { name: 'Your account', level: 1 }).waitFor();
  assert.deepEqual([await nav(other, 'Agents').count(), await nav(other, 'Collections and fields').count()], [0, 0]);
  assert.equal(await other.getByText('Label writer').count(), 0);
  assert.deepEqual(problems, []);
});
