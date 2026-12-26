import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stopDatabase } from '../test/installation-kit.ts';
import { commandWorld } from '../test/release-commands-kit.ts';

// Finding a release task in the real Workbench in Chromium, with the real server, strict sign-in and PostgreSQL. ../test/release-commands-kit.ts says what is a stand-in.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let w: Awaited<ReturnType<typeof commandWorld>>, browser: any, ada = '', kit = '';
interface Sent { path: string; body: string }
const problems: string[] = [], sent: Sent[] = [];
before(async () => {
  w = await commandWorld(fileURLToPath(new URL('../../admin/connected/installed.tsx', import.meta.url)));
  ada = await w.enter(w.ada); kit = await w.enter(w.kit); w.use(ada); browser = await chromium.launch();
});
after(async () => { await browser?.close(); await w?.stop(); stopDatabase(); });

async function visit(session: string, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 900 } }), [name, value] = session.split(/=(.*)/s);
  await context.addCookies([{ name, value, url: w.server().origin }]);
  const page = await context.newPage(); page.setDefaultTimeout(6000);
  page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  page.on('request', (r: any) => { if (r.url().endsWith('/api/release/commands')) sent.push({ path: new URL(r.url()).pathname, body: r.postData() }); });
  await page.goto(`${w.server().origin}/workbench/#/releases/at/test`); await page.getByText('Find a Test release task').waitFor();
  return page;
}
const status = (page: any, text: string | RegExp) => page.locator('details [role=status]').filter({ hasText: text }).waitFor();
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
const focused = (page: any) => page.evaluate('document.activeElement?.closest("details") ? document.activeElement.textContent : `outside: ${document.activeElement?.tagName}`') as Promise<string>;

test('a reviewer finds how to approve with the keyboard alone, and looking it up again changes nothing', async () => {
  const page = await visit(kit); assert.equal(sent.length, 0); // Nothing is asked before someone searches.
  await page.getByText('Find a Test release task').focus(); await page.keyboard.press('Enter');
  await page.keyboard.press('Tab'); await page.keyboard.type('approve copy'); await page.keyboard.press('Enter');
  await status(page, /matching task/); await shot(page, 'commands-found');
  const check = page.getByRole('button', { name: /^Check access for Approve this exact copy/ });
  await check.focus(); await page.keyboard.press('Enter'); await status(page, 'Access checked.');
  await page.getByText('core_test_release_approve_v1', { exact: true }).waitFor(); await shot(page, 'commands-checked');
  assert.match(await focused(page), /Access checked\./); // The button that was pressed is gone, so the keyboard goes on from the answer.
  assert.deepEqual(sent.map(s => Object.keys(JSON.parse(s.body)).join()), ['query', 'open,version']);
  await page.context().close();
});

test('what was found goes away when the panel closes, the words change or access ends, and no screen shows what is only for others', async () => {
  const page = await visit(ada), box = page.getByRole('searchbox', { name: 'Release task' }), find = page.getByRole('button', { name: 'Find tasks' }), rows = page.locator('details li');
  await page.getByText('Find a Test release task').click(); await find.click(); await status(page, '9 matching tasks.'); assert.equal(await rows.count(), 9);
  assert.equal(await page.locator('details').getByText('Approve this exact copy').count(), 0);
  await box.fill('approve this exact'); assert.equal(await rows.count(), 0); await find.click(); await status(page, 'No matching tasks.');
  await box.fill('history'); await find.click(); await status(page, /matching task/);
  await page.getByText('Find a Test release task').click(); await page.getByText('Find a Test release task').click(); assert.equal(await rows.count(), 0);

  await find.click(); await status(page, /matching task/);
  await w.release({ title: 'Paper weather, again' }, kit);
  await page.getByRole('button', { name: /^Check access for/ }).first().click(); await status(page, 'Tasks unavailable. Search again.'); assert.equal(await rows.count(), 0);
  await find.click(); await status(page, /matching task/);
  await page.context().close();
});

test('it fits on a phone, and another stage has none', async () => {
  const page = await visit(ada, 320); await page.getByText('Find a Test release task').click(); await page.getByRole('button', { name: 'Find tasks' }).click(); await status(page, '9 matching tasks.'); await shot(page, 'commands-phone');
  assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'wider than the screen');
  for (const b of await page.locator('details button').all()) assert.ok((await b.boundingBox()).height >= 24);
  await page.evaluate("location.hash = '#/releases/at/production'"); await page.getByText('You don’t take part there').waitFor(); await shot(page, 'commands-production'); assert.equal(await page.getByText('Find a Test release task').count(), 0);
  await page.context().close();
  assert.deepEqual(problems, []);
});
