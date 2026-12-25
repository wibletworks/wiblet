import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileStore } from '../../../internal/files/files.ts';
import { moved } from '../../admin/browser/still.ts';
import { addColleague } from '../src/colleague.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { colleagueLogin } from '../src/local.ts';
import { docx, PDF } from '../test/documents-kit.ts';
import { bare, run, stopDatabase, type Running } from '../test/installation-kit.ts';
import { png } from '../test/picture-kit.ts';

// Documents in Chromium, on an imported site: added beside a picture, named, opened and removed. The real server, a new
// database and a folder of its own. What a draft would say is a double, until a field can hold one.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const file = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'wiblet-documents-')), ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, kit = colleagueLogin(work), problems: string[] = [];
let state: Installation, on: Running, browser: any, owner: any;
before(async () => {
  state = await bare(); on = await run(state, file('apps/admin/connected/installed.tsx'), { documents: { store: fileStore(join(work, 'media')), limits: { each: 300_000, all: 2_000_000 } } });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  await importSite(state.database, file('projects/gallery')); await addColleague(state.database, state.secret, 'ninefold-yard', kit);
  browser = await chromium.launch(); owner = await enter(ada);
});
after(async () => { await browser?.close(); await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

async function enter(who: { email: string; password: string }, width = 1440) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000); page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  await page.goto(`${on.origin}/workbench/`);
  for (const [label, text] of [['Email', who.email], ['Password', who.password]] as const) await page.getByLabel(label).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });
  await page.getByRole('button', { name: 'Sign in' }).click(); await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor(); await page.evaluate("location.hash = '#/media'"); await page.locator('.wb-library .wb-shots a').first().waitFor();
  return page;
}
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };
const press = (page: any, name: string) => page.getByRole('button', { name, exact: true }).first().click();
const status = (page: any, words: string) => page.getByRole('status').filter({ hasText: words }).first().waitFor(), tells = (page: any, words: string) => page.locator('.wb-bar').getByRole('status').getByText(words, { exact: true }).waitFor();
const shown = (page: any, words: string) => page.getByRole('status').getByText(words, { exact: true }).waitFor({ state: 'attached' });
const filter = (page: any, name: string) => page.getByRole('navigation', { name: 'Which media' }).getByRole('link', { name: new RegExp(`^${name}`) });
const rows = (page: any) => page.locator('.wb-library .wb-shots-in .wb-row a'), row = (page: any, name: string) => rows(page).filter({ hasText: name });
const focused = (page: any) => page.evaluate('document.activeElement.textContent') as Promise<string>;
const pdf = (words: string, more = 0) => Buffer.from(PDF.replace('Price list', words).replace('stream\n', `stream\n${'%'.repeat(more)}\n`));
const as = (name: string, buffer: Buffer | string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(buffer) });

test('documents are added beside pictures in one go, and each says what became of it', async () => {
  assert.deepEqual(await moved(owner, async () => { await filter(owner, 'Documents').click(); await owner.getByRole('heading', { name: 'No documents yet' }).waitFor(); }), []); await shot(owner, 'documents-none');
  await press(owner, 'Add media'); await owner.getByLabel('Files to add').setInputFiles([as('Price list.pdf', pdf('Price list')), as('Terms.docx', docx()), { name: 'Sea.png', mimeType: 'image/png', buffer: png(40, 30) }, as('Old.doc', Buffer.from('d0cf11e0a1b11ae1', 'hex')), as('Macros.docx', docx([['word/vbaProject.bin', 'x']])), as('Page.pdf', '<!doctype html><script>alert(1)</script>'), as('Large.pdf', pdf('Large', 400_000))]);
  await status(owner, '3 of 7 added. The rest say why.'); await shot(owner, 'documents-adding');
  for (const words of ['macros', '300 kB at most']) await owner.getByRole('alert').filter({ hasText: words }).waitFor(); assert.equal(await owner.getByRole('dialog').getByRole('alert').count(), 4);
  await press(owner, 'Close'); await shown(owner, '2 of 2 shown'); await filter(owner, 'Pictures').getByText('4', { exact: true }).waitFor(); await filter(owner, 'Documents').getByText('2', { exact: true }).waitFor(); assert.equal(await focused(owner), 'Add media');
  // Dropped on the pictures it finds its own place too.
  await filter(owner, 'Pictures').click(); await owner.locator('.wb-library .wb-shots a').first().waitFor(); await owner.locator('.wb-library .wb-shots-in').evaluate((box: any, data: number[]) => { const page: any = globalThis, d = new page.DataTransfer(); d.items.add(new File([new Uint8Array(data)], 'Programme.pdf')); box.dispatchEvent(new page.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); }, [...pdf('Programme')]);
  await status(owner, '1 of 1 added.'); await owner.getByRole('link', { name: 'Look at it Programme' }).click(); await owner.getByRole('heading', { name: 'Programme', level: 2 }).waitFor(); await owner.waitForFunction("document.activeElement === document.querySelector('.wb-one h2')"); assert.equal(await focused(owner), 'Programme'); await shown(owner, '3 of 3 shown');
});

test('one is named beside the others, found, and opened as it is', async () => {
  assert.deepEqual(await moved(owner, async () => { await row(owner, 'Price list').click(); await owner.getByRole('heading', { name: 'Price list', level: 2 }).waitFor(); }), []); await shot(owner, 'document');
  const name = owner.getByRole('textbox', { name: 'Name', exact: true }); await name.fill('Prices for 2027'); assert.deepEqual(await moved(owner, async () => { await name.blur(); await tells(owner, 'Saved'); }), []); await row(owner, 'Prices for 2027').waitFor();
  const open = owner.getByRole('link', { name: 'Open the PDF in a new tab' }), reply = await owner.evaluate(async (at: string) => { const r = await fetch(at); return [r.headers.get('content-type'), r.headers.get('content-disposition'), await r.text()]; }, await open.getAttribute('href'));
  assert.deepEqual([reply[0], reply[2]], ['application/pdf', String(pdf('Price list'))]); assert.match(reply[1], /^inline; filename="Prices for 2027\.pdf"/);
  await row(owner, 'Terms').click(); await owner.getByRole('heading', { name: 'Terms', level: 2 }).waitFor(); const [came] = await Promise.all([owner.waitForEvent('download'), owner.getByRole('link', { name: 'Download it' }).click()]); assert.equal(came.suggestedFilename(), 'Terms.docx');
  const search = owner.getByLabel('Search by name, kind or use'); await search.fill('word'); await shown(owner, '1 of 3 shown'); await search.fill('nothing like it'); await press(owner, 'Clear the search'); await shown(owner, '3 of 3 shown');
  // No answer: the words stay, also when they look at something else meanwhile.
  await owner.route('**/api/documents/*', (route: any) => route.request().method() === 'POST' ? route.abort() : route.continue()); await name.fill('House rules'); await name.press('Enter'); await tells(owner, 'Not saved');
  await owner.getByText('Your words may not be saved.').waitFor(); await row(owner, 'Programme').click(); await row(owner, 'Terms').getByText('New name not saved').waitFor(); await owner.unroute('**/api/documents/*');
  await row(owner, 'Terms').click(); await owner.getByRole('heading', { name: 'Terms', level: 2 }).waitFor(); await row(owner, 'House rules').waitFor(); await tells(owner, 'Saved'); assert.equal(await name.inputValue(), 'House rules'); // It is saved by itself on coming back.
  assert.deepEqual(problems, []);
});

test('one goes only after a question, and never while a draft uses it', async () => {
  await owner.route('**/api/documents/*/remove', (route: any) => route.fulfill({ json: { status: 'used', uses: [{ id: 'tides', collection: 'exhibition', field: 'cover', title: 'Tides' }], more: true } }));
  await press(owner, 'Remove from Media'); const dialog = owner.getByRole('dialog', { name: 'Remove House rules?' }); await dialog.getByText('This can’t be undone.').waitFor(); await shot(owner, 'document-remove'); assert.equal(await focused(owner), await dialog.getByRole('button').first().textContent());
  await dialog.getByRole('button', { name: 'Remove document' }).click(); await dialog.getByRole('alert').filter({ hasText: 'A draft uses it now: Tides, and one that you can’t see.' }).waitFor(); await owner.unroute('**/api/documents/*/remove'); await dialog.getByRole('button', { name: 'Close' }).click();
  await press(owner, 'Remove from Media'); await dialog.getByRole('button', { name: 'Remove document' }).click(); await dialog.waitFor({ state: 'hidden' }); await owner.getByText('House rules is out of Media.').waitFor(); await shown(owner, '2 of 2 shown'); await shot(owner, 'documents');
  // Used somewhere: it says where, and offers nothing.
  await owner.route('**/api/documents', async (route: any) => { if (route.request().method() !== 'GET') return route.continue(); const r = await route.fetch(), said = await r.json(); Object.assign(said.documents.find((d: any) => d.label === 'Programme'), { used: true, uses: [{ id: 'tides', collection: 'exhibition', field: 'cover', title: 'Tides' }] }); await route.fulfill({ json: said }); });
  await owner.evaluate("dispatchEvent(new Event('focus'))"); await row(owner, 'Programme').getByText('Used in Tides').waitFor(); await row(owner, 'Programme').click(); await owner.getByRole('heading', { name: 'Programme', level: 2 }).waitFor(); await owner.getByText('It can go once no draft uses it.').waitFor(); await shot(owner, 'document-used');
  assert.equal(await owner.getByRole('button', { name: 'Remove from Media' }).getAttribute('aria-disabled'), 'true'); await owner.unroute('**/api/documents'); assert.deepEqual(problems, []);
});

test('a colleague sees them, removes only their own, and all of it fits a phone', async () => {
  const phone = await enter(kit, 390); await filter(phone, 'Documents').click(); await shown(phone, '2 of 2 shown'); await shot(phone, 'documents-phone');
  await row(phone, 'Programme').click(); await phone.getByRole('heading', { name: 'Programme', level: 2 }).waitFor(); assert.equal(await phone.getByRole('button', { name: 'Remove from Media' }).count(), 0); await shot(phone, 'document-phone');
  assert.ok(await phone.evaluate('document.documentElement.scrollWidth <= innerWidth && document.querySelector(".wb-filters").clientHeight < 70')); await phone.getByRole('link', { name: 'Close Programme' }).click(); await rows(phone).first().waitFor();
  await press(phone, 'Add media'); await phone.getByLabel('Files to add').setInputFiles(as('Mine.pdf', pdf('Mine'))); await status(phone, '1 of 1 added.'); await phone.getByRole('link', { name: 'Look at it Mine' }).click(); await phone.getByRole('button', { name: 'Remove from Media' }).waitFor(); assert.deepEqual(problems, []);
});
