import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { more, shot, sign, state } from './open.ts';

/** Someone else’s words arrive in a text while a person is in it. Storage is this page’s memory; the real server has its own check in apps/server/browser. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('text-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? file(ext) : '<!doctype html><html lang="en"><title>Text</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

async function open(size = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport: size }), page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url); await page.getByRole('heading', { name: 'Tides', level: 1 }).waitFor();
  const show = page.getByRole('button', { name: /Show fields/ }); if (await show.isVisible()) await show.click();
  const about = page.getByRole('textbox', { name: 'Description', exact: true }), news = page.locator('[data-field=summary] [role=status]');
  await page.evaluate(() => { // Everything the text says for itself, each time it changes.
    const w = window as any, at = document.querySelector('[data-field=summary] [role=status]')!; w.heard = [];
    new MutationObserver(() => { if (at.textContent) w.heard.push(at.textContent); }).observe(at, { childList: true, characterData: true, subtree: true });
  });
  return {
    page, about, news, errors, close: () => context.close(),
    kit: (field: string, value: unknown, look = true) => page.evaluate(([f, v, l]: any) => (window as any).kit(f, v, l), [field, value, look]),
    /** The text with its caret or selection drawn in, if the keyboard is in it. */
    reads: () => about.evaluate((e: HTMLTextAreaElement) => document.activeElement !== e ? e.value : e.selectionStart === e.selectionEnd ? `${e.value.slice(0, e.selectionStart)}|${e.value.slice(e.selectionStart)}`
      : `${e.value.slice(0, e.selectionStart)}[${e.value.slice(e.selectionStart, e.selectionEnd)}]${e.value.slice(e.selectionEnd)}`) as Promise<string>,
    heard: () => page.evaluate(() => (window as any).heard) as Promise<string[]>,
    saved: () => page.waitForFunction(() => { const d = (window as any).drafts.current('tides').body.summary; return d === (document.querySelector('[data-field=summary] textarea') as HTMLTextAreaElement)?.value; }),
    /** Who stored what, in order. */
    edits: () => page.evaluate(() => (window as any).drafts.edits.get('tides').map((e: any) => [e.actor, e.body.summary])) as Promise<[string, string][]>,
  };
}
const caretAfter = (about: any, words: string) => about.evaluate((e: HTMLTextAreaElement, words: string) => { e.focus(); const at = e.value.indexOf(words) + words.length; e.setSelectionRange(at, at); }, words);
const OFF = 'Undo is off here, because this text may include someone else’s words. Change it by hand instead.';

for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) test(`someone else’s words join a text being typed, and the caret stays by the same words, at ${size.width}px`, async () => {
  const { page, about, news, kit, reads, heard, saved, edits, errors, close } = await open(size);
  assert.equal(await page.getByText(OFF).count(), 0); assert.equal(await news.innerText(), '');
  await caretAfter(about, 'Pencil'); await page.keyboard.type(' and ink');
  await kit('summary', 'New work. Pencil on card. Forty sheets.');
  assert.equal(await reads(), 'New work. Pencil and ink| on card. Forty sheets.');
  await news.getByText('Kit also changed this. Both edits were put together here.').waitFor();
  assert.match(await page.locator('.wb-bar .wb-state').innerText(), /^(Saving|Saved)$/); // It says they are together, not that they are stored.
  await sign(page, 'summary', /^Kit also changed this\. Both edits were put together here\./);
  await page.keyboard.type(' wash'); assert.equal(await reads(), 'New work. Pencil and ink wash| on card. Forty sheets.');
  await saved(); await shot(page, `text-joined-${size.width}`);
  // Kit goes on. Nothing is said again.
  await kit('summary', 'New work. Pencil and ink wash on card. Forty sheets. Framed.'); await kit('summary', 'New work. Pencil and ink wash on card. Forty sheets. Framed in oak.');
  assert.equal(await reads(), 'New work. Pencil and ink wash| on card. Forty sheets. Framed in oak.');
  assert.deepEqual(await heard(), ['Kit also changed this. Both edits were put together here.']);
  assert.deepEqual((await edits()).map(e => e[0]), ['Kit', 'Jo', 'Kit', 'Kit']);
  // Marked until they come back to it, because nobody but the person can tell whether the two agree.
  await page.getByRole('textbox', { name: 'Title', exact: true }).focus(); await page.locator('[data-field=summary] .wb-caution[data-tone=caution]').waitFor();
  await about.focus(); await page.locator('[data-field=summary] .wb-caution[data-tone=help]').waitFor();
  assert.deepEqual(errors, []); await close();
});

test('a selection keeps the same words, and what arrives beside it stays out of it', async () => {
  const { page, about, kit, reads, news, close } = await open();
  await about.evaluate((e: HTMLTextAreaElement) => { e.focus(); e.setSelectionRange(10, 14, 'backward'); });
  assert.equal(await reads(), 'Pencil on [card]. Forty sheets.');
  await kit('summary', 'Pencil on blue card. Forty sheets.');
  assert.equal(await reads(), 'Pencil on blue [card]. Forty sheets.');
  assert.equal(await about.evaluate((e: HTMLTextAreaElement) => e.selectionDirection), 'backward');
  await news.getByText('Kit changed this. The text here was updated.').waitFor();
  await page.keyboard.type('paper'); assert.equal(await reads(), 'Pencil on blue paper|. Forty sheets.');
  await close();
});

test('words that arrive while the person is in another field take nothing from them, and are not announced', async () => {
  const { page, about, kit, heard, close } = await open();
  const title = page.getByRole('textbox', { name: 'Title', exact: true }); await title.focus(); await page.keyboard.press('End');
  await kit('summary', 'New work.'); assert.equal(await about.inputValue(), 'New work.');
  await page.keyboard.type(' again'); assert.equal(await title.inputValue(), 'Tides again');
  assert.deepEqual(await heard(), []); await sign(page, 'summary', `Kit changed this while you had it open. ${OFF}`);
  await close();
});

test('undo works on the person’s own typing, and is off with a reason once someone else’s words may be there', async () => {
  const { page, about, kit, reads, news, saved, close } = await open();
  await caretAfter(about, 'sheets.'); await page.keyboard.type(' Mine.');
  await page.keyboard.press('Control+z'); assert.equal(await reads(), 'Pencil on card. Forty sheets. Mine|', 'the browser’s own undo');
  await page.keyboard.type('.'); await saved();
  await kit('summary', 'New work. Pencil on card. Forty sheets. Mine.');
  await sign(page, 'summary', `Kit changed this while you had it open. ${OFF}`);
  assert.ok((await about.getAttribute('aria-describedby')).split(' ').includes(await page.locator('[data-field=summary] .wb-tip').getAttribute('id')), 'the reason belongs to the control');
  await page.keyboard.type(' More.'); const now = await reads(); assert.equal(now, 'New work. Pencil on card. Forty sheets. Mine. More.|');
  for (const keys of ['Control+z', 'Control+Shift+z', 'Control+y']) { await page.keyboard.press(keys); assert.equal(await reads(), now, keys); }
  await page.evaluate(() => { document.execCommand('undo'); }); assert.equal(await reads(), now, 'also where it can’t be stopped before it happens');
  await page.locator('.wb-notice').getByText('Nothing was undone. Description may include someone else’s words. Change it by hand instead.').waitFor(); assert.equal(await about.evaluate((e: Element) => e === document.activeElement), true, 'said without taking the keyboard');
  await shot(page, 'text-undo-off');
  await page.getByRole('textbox', { name: 'Title', exact: true }).focus(); await page.locator('.wb-notice').getByText('Nothing was undone').waitFor({ state: 'detached' });
  await saved(); await close();
});

test('the same words changed by both ask in the field, by keyboard, and undo stays off after that', async () => {
  const { page, about, kit, reads, edits, saved, errors, close } = await open();
  await about.focus(); await about.evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(0, 6)); await page.keyboard.type('Ink');
  await kit('summary', 'Charcoal on card. Forty sheets.');
  const both = page.getByRole('group', { name: 'Two values for Description' }); await both.waitFor();
  assert.equal(await about.evaluate((e: Element) => e === document.activeElement), true, 'nothing takes the keyboard from someone who is writing');
  await (await more(page, 'Description')).getByRole('button', { name: 'Choose between the two values' }).press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Two values for Description');
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await both.waitFor({ state: 'detached' });
  assert.equal((await reads()).replace('|', ''), 'Ink on card. Forty sheets.'); assert.equal(await about.evaluate((e: Element) => e === document.activeElement), true);
  await sign(page, 'summary', OFF); await saved();
  assert.deepEqual(await edits(), [['Kit', 'Charcoal on card. Forty sheets.'], ['Jo', 'Ink on card. Forty sheets.']]);
  assert.deepEqual(errors, []); await close();
});

test('words beside a text that can’t be saved any more are not said to be in it', async () => {
  const { page, about, kit, reads, heard, close } = await open();
  await caretAfter(about, 'Pencil'); await page.keyboard.type(' and ink'); await page.evaluate(() => { (window as any).drafts.limits.set('Jo', { locked: ['summary'] }); });
  await page.locator('.wb-notice').getByText(/your value isn’t saved: Pencil and ink on card/).waitFor();
  await kit('summary', 'New work.'); await page.getByText('The draft has New work.').waitFor();
  assert.equal((await reads()).replace('|', ''), 'Pencil and ink on card. Forty sheets.'); assert.deepEqual(await heard(), []); await close();
});

test('words wait until a character being composed is finished', async () => {
  const { page, about, kit, reads, saved, close } = await open();
  await caretAfter(about, 'sheets.');
  const keys = await page.context().newCDPSession(page); // As an input method does it.
  await keys.send('Input.imeSetComposition', { text: ' に', selectionStart: 2, selectionEnd: 2 });
  await kit('summary', 'New work. Pencil on card. Forty sheets.');
  assert.equal(await reads(), 'Pencil on card. Forty sheets. に|');
  await keys.send('Input.imeSetComposition', { text: ' にほ', selectionStart: 3, selectionEnd: 3 });
  await keys.send('Input.insertText', { text: ' 日本' });
  await page.waitForFunction(() => (document.querySelector('[data-field=summary] textarea') as HTMLTextAreaElement).value.startsWith('New'));
  assert.equal(await reads(), 'New work. Pencil on card. Forty sheets. 日本|'); await saved(); await close();
});

for (const known of [true, false]) test(`undoing a date after a colleague changed it, ${known ? 'seen here already' : 'not heard of yet'}, keeps theirs and asks, by keyboard`, async () => {
  const { page, kit, errors, close } = await open();
  const opens = page.getByRole('textbox', { name: 'Opens', exact: true }), offers = async () => { const n = await (await more(page, 'Opens')).getByRole('button', { name: 'Undo my change' }).count(); await page.keyboard.press('Escape'); return n; };
  /** Only by keyboard: along from the field to its menu, and Enter on what has the keyboard there. */
  const undoes = async () => { await reach('More for Opens'); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.activeElement?.textContent === 'Undo my change'); await page.keyboard.press('Enter'); };
  const dates = () => page.evaluate(() => (window as any).drafts.edits.get('tides').map((e: any) => [e.actor, e.body.opens]));
  const saved = (day: string) => page.waitForFunction((day: string) => (window as any).drafts.current('tides').body.opens === day, day);
  const reach = async (name: string) => { for (let i = 0; i < 20; i++) { if (await page.evaluate(() => document.activeElement!.getAttribute('aria-label') ?? (document.activeElement as HTMLElement).innerText?.replace(/\s+/g, ' ')) === name) return; await page.keyboard.press('Tab'); } assert.fail(`${name} was never reached`); };
  await opens.focus(); await page.keyboard.type('12 feb'); await page.keyboard.press('Enter'); await saved('2027-02-12');
  await (await more(page, 'Opens')).getByText(/Undo puts back Fri 5 Feb 2027\./).waitFor(); await page.keyboard.press('Escape');
  // First with nobody else there.
  await undoes(); await saved('2027-02-05');
  assert.equal(await opens.evaluate((e: Element) => e === document.activeElement), true, 'the keyboard is back in the field'); assert.equal(await offers(), 0); await opens.focus();
  await page.keyboard.type('13 feb'); await page.keyboard.press('Enter'); await saved('2027-02-13'); assert.equal(await offers(), 1); await opens.focus();
  await kit('opens', '2027-02-19', known);
  if (known) { await (await more(page, 'Opens')).getByText(/Kit has changed this since you did\. Undo shows you both values first\./).waitFor(); await page.keyboard.press('Escape'); await opens.focus(); }
  await undoes();
  const both = page.getByRole('group', { name: 'Two values for Opens' }); await both.waitFor();
  // Straight to the choice if it was known to be one. Otherwise it comes once the server has said so, and leaves the keyboard where it is.
  assert.equal(await both.evaluate((e: Element) => e === document.activeElement), known); assert.equal(await opens.evaluate((e: Element) => e === document.activeElement), !known);
  await both.getByText('Kit changed this after you, so nothing was undone. The draft has Kit’s value until you choose.').waitFor(); await state(page, 'Not saved');
  await shot(page, `undo-asks-${known ? 'known' : 'new'}`);
  assert.deepEqual((await dates()).at(-1), ['Kit', '2027-02-19']);
  // Someone still in the field goes there from its three dots, which is nearer than Tab all the way round.
  if (!known) { await reach('More for Opens'); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.activeElement?.textContent === 'Choose between the two values'); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Two values for Opens'); }
  await reach('Fri 19 Feb 2027 Keep Kit’s, already in the draft'); await page.keyboard.press('Enter');
  await opens.waitFor(); assert.equal(await opens.inputValue(), 'Fri 19 Feb 2027'); assert.equal(await opens.evaluate((e: Element) => e === document.activeElement), true);
  assert.deepEqual((await dates()).slice(-2), [['Jo', '2027-02-13'], ['Kit', '2027-02-19']]); assert.equal(await offers(), 0);
  assert.deepEqual(errors, []); await close();
});

test('a title typed in stages goes back whole, and a description never offers it', async () => {
  const { page, about, saved, close } = await open();
  const title = page.getByRole('textbox', { name: 'Title', exact: true }), stored = (t: string) => page.waitForFunction((t: string) => (window as any).drafts.current('tides').body.title === t, t);
  await title.focus(); await page.keyboard.press('End'); await page.keyboard.type(' and'); await stored('Tides and'); await page.keyboard.type(' banks'); await stored('Tides and banks');
  const menu = await more(page, 'Title'); await menu.getByText(/Undo puts back Tides\./).waitFor(); await menu.getByRole('button', { name: 'Undo my change' }).click(); await stored('Tides');
  assert.equal(await title.inputValue(), 'Tides');
  await caretAfter(about, 'Pencil'); await page.keyboard.type(' and ink'); await saved();
  assert.equal(await (await more(page, 'Description')).getByRole('button', { name: 'Undo my change' }).count(), 0);
  await close();
});
