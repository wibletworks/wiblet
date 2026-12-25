import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { shot } from './open.ts';
import { moved } from './still.ts';

/** Typing on the page itself. The page, the field at the side and the stored draft hold the same words, nothing moves, and only a listed text that this person may change can be typed in. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('writing-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? file(ext) : '<!doctype html><html lang="en"><title>Typing</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

const wide = { viewport: { width: 1440, height: 900 } }, phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
async function open(way = 'plain', size: object = wide, more = '') {
  const context = await browser.newContext({ ...size, permissions: ['clipboard-read', 'clipboard-write'] }), page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.addInitScript(() => {
    const w = window as any;
    // Once `late` is a list, what the page says waits there, as it would for a busy admin, until `release`.
    addEventListener('message', e => { if (w.late) { w.late.push(e); return e.stopImmediatePropagation(); } if (e.data?.type === 'write') w.typed = e.data; });
    w.release = () => { const all: MessageEvent[] = w.late; w.late = null; for (const e of all) dispatchEvent(new MessageEvent('message', { data: e.data, source: e.source, ports: [...e.ports] })); };
  });
  await page.goto(`${url}?way=${way}${more}`);
  const frame = page.frameLocator('iframe'), title = frame.locator('[data-wb-occurrence^="title:"]'), text = frame.locator('.text'), line = frame.locator('.line');
  await title.waitFor(); await line.waitFor();
  const inner = page.frames().find((f: any) => f !== page.mainFrame());
  const stored = (field = 'title') => page.evaluate((f: string) => (window as any).drafts.current('tides').body[f], field);
  /** The text being typed as the frame last told it, with its caret or selection drawn in. */
  const reads = async (): Promise<string | null> => {
    const m = await page.evaluate(() => (window as any).typed);
    if (!m || !await inner.evaluate(() => document.querySelector('[contenteditable]') !== null)) return null;
    return m.from === m.to ? `${m.text.slice(0, m.from)}|${m.text.slice(m.from)}` : `${m.text.slice(0, m.from)}[${m.text.slice(m.from, m.to)}]${m.text.slice(m.to)}`;
  };
  return {
    page, frame, title, line, text, inner, errors, stored, close: async () => { assert.deepEqual(errors, []); await context.close(); },
    typed: frame.locator('[contenteditable]'),
    side: (name: string) => page.getByRole('textbox', { name, exact: true }),
    kit: (field: string, value: unknown) => page.evaluate(([f, v]: any) => (window as any).kit(f, v), [field, value]),
    /** Once the field at the side says this, the admin has heard of what was typed. */
    beside: (value: string) => page.waitForFunction((v: string) => (document.querySelector('[data-field=title] [data-focus]') as HTMLInputElement).value === v, value),
    slow: (ms: number) => page.evaluate((ms: number) => (window as any).slow(ms), ms),
    until: (value: unknown, field = 'title') => page.waitForFunction(([f, v]: any) => (window as any).drafts.current('tides').body[f] === v, [field, value]),
    /** Which side field has the keyboard, or IFRAME while the page has it. */
    keyboard: () => page.evaluate(() => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') ?? document.activeElement?.tagName),
    /** Waits until that is so. */
    is: async (expected: string, why = '') => { let now: string | null = ''; for (let i = 0; i < 60; i++) { now = await reads(); if (now === expected) return; await page.waitForTimeout(50); } assert.equal(now, expected, why); },
    /** Where everything on the page and beside it is, but for a copy of the title at its foot and the name at the top, which are as wide as its words. */
    places: async () => [
      await inner.evaluate(() => [...document.querySelectorAll('main, main *:not([data-wb-occurrence^=foot])')].map(e => { const r = e.getBoundingClientRect(); return `${e.tagName}.${(e as HTMLElement).dataset.wbOccurrence ?? ''} ${[r.x, r.y, r.width, r.height].map(Math.round)}`; }).concat(`${scrollX} ${scrollY}`)),
      await page.evaluate(() => [...document.querySelectorAll('iframe, .wb-tools > *, .wb-bar > .wb-act, .wb-fields')].map(e => { const r = e.getBoundingClientRect(); return `${e.className || e.tagName} ${[r.x, r.y, r.width, r.height].map(Math.round)}`; })),
    ],
    messages: () => page.evaluate(() => { const w = window as any; w.heard = []; addEventListener('message', e => w.heard.push(e.data)); }),
    heard: (type: string) => page.evaluate((type: string) => (window as any).heard.filter((m: any) => m.type === type), type),
  };
}
const caret = async (inner: any, place: number) => inner.evaluate((place: number) => { const t = document.querySelector('[contenteditable]')!.firstChild!; getSelection()!.collapse(t, place); }, place);
/** Puts the caret behind these words, wherever they are printed. */
const behind = (inner: any, words: string) => inner.evaluate((words: string) => {
  const all = document.createTreeWalker(document.querySelector('[contenteditable]')!, NodeFilter.SHOW_TEXT);
  for (let t = all.nextNode() as Text | null; t; t = all.nextNode() as Text | null) { const at = t.data.indexOf(words); if (at >= 0) return getSelection()!.collapse(t, at + words.length); }
  throw new Error(words);
}, words);
const settle = (page: any) => page.waitForTimeout(700);
/** From the menu at the top. */
const menu = async (page: any, item: string) => { await page.getByRole('button', { name: 'More for this show', exact: true }).click(); await page.getByRole('button', { name: item, exact: true }).click(); };

test('one click puts the caret in the title, and what is typed is on the page, at the side and in the draft', async () => {
  const { page, title, typed, beside, is, places, keyboard, until, frame, close } = await open();
  const before = await places(), box = await title.boundingBox();
  assert.deepEqual(await moved(page, async () => { await page.mouse.click(box.x + 4, box.y + box.height / 2); await typed.waitFor(); }), []);
  await is('|Tides', 'the caret is where the click was'); assert.deepEqual(await places(), before, 'nothing moved');
  assert.equal(await keyboard(), 'IFRAME'); await page.locator('[data-field=title][data-current]').waitFor(); // Its field is marked.
  assert.deepEqual(await Promise.all(['role', 'aria-label', 'contenteditable'].map(a => typed.getAttribute(a))), ['textbox', 'Title', 'plaintext-only']);
  await frame.locator('#wb-tag').getByText('Title, also on 1 other page', { exact: true }).waitFor();
  await page.keyboard.type('Low t'); await page.keyboard.press('Delete');
  await is('Low t|ides'); await beside('Low tides');
  await shot(page, 'typing-title');
  await until('Low tides'); await frame.locator('footer').getByText('Low tides').waitFor();
  await is('Low t|ides', 'saving and drawing the page again left it alone');
  await page.keyboard.press('Enter'); await typed.waitFor({ state: 'detached' });
  await frame.locator('h1:focus').getByText('Low tides', { exact: true }).waitFor();
  assert.equal(await title.getAttribute('aria-description'), 'Press Enter to edit Title here'); assert.equal(await title.getAttribute('role'), null); assert.equal(await title.getAttribute('style'), null);
  assert.deepEqual(await places(), before, 'nor did the end');
  await page.getByRole('button', { name: 'More for Title', exact: true }).click(); await page.getByRole('button', { name: 'Undo my change' }).click(); await until('Tides'); await title.getByText('Tides', { exact: true }).waitFor();
  await close();
});

test('the name over the page covers no words, however close the lines are, and stays in sight', async () => {
  const lies = (inner: any) => inner.evaluate(async () => {
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const tag = document.querySelector('#wb-tag')!, t = tag.getBoundingClientRect(), r = document.querySelector('[data-wb-occurrence^="title:"]')!.getBoundingClientRect(), covers: string[] = [], range = document.createRange();
    for (const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); walk.nextNode();) { const n = walk.currentNode; if (tag.contains(n) || !n.textContent!.trim()) continue; range.selectNodeContents(n); if ([...range.getClientRects()].some(s => s.width && s.left < t.right && s.right > t.left && s.top < t.bottom && s.bottom > t.top)) covers.push(n.textContent!); }
    return [covers.join(), t.bottom <= r.top ? `over ${Math.round(r.top - t.bottom)}` : t.top >= r.bottom ? `under ${Math.round(t.top - r.bottom)}` : 'beside', t.top >= 0 && t.bottom <= innerHeight];
  });
  for (const [way, where] of [['plain', 'over 4'], ['close', 'over 4'], ['crowded', 'under 4']]) for (const phone of way === 'crowded' ? [false] : [false, true]) {
    const { page, title, typed, frame, inner, places, close } = await open(way), before = await places();
    if (phone) await page.getByRole('button', { name: 'Phone', exact: true }).click();
    await title.click(); await typed.waitFor(); await frame.locator('#wb-tag').waitFor(); assert.deepEqual(await lies(inner), ['', where, true], `${way} ${phone}`);
    if (!phone) assert.deepEqual(await places(), before, 'nothing moved');
    await page.evaluate(() => (window as any).slow(5000)); await page.keyboard.type(' in the long room and out in the yard, until the end of the summer'); // It wraps, and the page isn’t drawn again yet.
    assert.deepEqual(await lies(inner), ['', where, true], `${way} ${phone}, grown`); await close();
  }
  const { title, typed, frame, inner, close } = await open(); // With the start of the title at the top of the window, there is no room to see it over that.
  await inner.evaluate(() => scrollTo(0, scrollY + document.querySelector('h1')!.getBoundingClientRect().top - 10)); await title.click(); await typed.waitFor(); await frame.locator('#wb-tag').waitFor();
  assert.deepEqual(await lies(inner), ['', 'under 4', true]); await close();
});

test('by keyboard: Enter begins at the end, Escape keeps what was typed, and Tab goes on to the next area', async () => {
  const { page, title, frame, typed, is, until, close } = await open();
  await title.focus(); await page.keyboard.press('Enter'); await is('Tides|');
  await page.keyboard.type(' out'); await page.keyboard.press('Escape'); await typed.waitFor({ state: 'detached' });
  await frame.locator('h1:focus').getByText('Tides out').waitFor(); await until('Tides out');
  await page.keyboard.press('Enter'); await page.keyboard.type('p'); await page.keyboard.press('Tab');
  await frame.locator('.line:focus').waitFor(); assert.equal(await typed.count(), 0, 'the next one waits for Enter'); await until('Tides outp');
  assert.equal(await page.locator('.wb-fields').isVisible(), true, 'a P that is typed hides nothing');
  await page.keyboard.press('Shift+Tab'); await frame.locator('h1:focus').waitFor();
  await close();
});

test('on a phone a tap begins typing, and the fields don’t come up over it', async () => {
  const { page, title, line, typed, side, until, places, frame, close } = await open('plain', phone);
  const before = await places(); await title.tap(); await typed.waitFor(); assert.deepEqual(await places(), before);
  await page.keyboard.press('End'); await page.keyboard.type(' out'); await until('Tides out'); assert.equal(await side('Title').isVisible(), false);
  await shot(page, 'typing-phone');
  // The next tap ends that and chooses something else, though the page is drawn again as the typing ends.
  for (const n of [1, 2, 3]) { await line.tap(); await frame.locator('.line[contenteditable]').waitFor(); await page.keyboard.type(String(n)); await title.tap(); await typed.waitFor(); await page.keyboard.press('End'); }
  await page.keyboard.press('Enter'); await page.getByRole('button', { name: /Show fields/ }).click(); assert.equal(await side('Title').inputValue(), 'Tides out');
  await close();
});

test('an empty text keeps its line and its words until something is typed, and gets them back', async () => {
  const { page, line, typed, is, places, until, side, close } = await open();
  await line.getByText('No line yet').waitFor(); const before = await places();
  await line.click(); await typed.waitFor(); await is('|'); assert.deepEqual(await places(), before);
  await shot(page, 'typing-empty');
  assert.equal(await line.evaluate((e: Element) => getComputedStyle(e, '::before').content), '"No line yet"');
  await page.keyboard.type('Low water'); await until('Low water', 'line'); assert.equal(await side('Line under the title').inputValue(), 'Low water');
  await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); await until('', 'line'); await is('|');
  assert.equal(await line.evaluate((e: Element) => getComputedStyle(e, '::before').content), '"No line yet"'); assert.deepEqual(await places(), before);
  await page.keyboard.press('Escape'); await line.getByText('No line yet').waitFor(); assert.deepEqual(await places(), before);
  await line.click(); await is('|'); await page.keyboard.press('Escape');
  await close();
});

for (const way of ['part', 'linked', 'inline', 'shouted']) test(`a title printed as it is can be typed in where the template puts it (${way})`, async () => {
  const { page, frame, title, typed, places, until, is, close } = await open(way);
  const at = way === 'part' ? frame.locator('[data-wb-part=title]') : title, before = await places();
  await at.click(); await typed.waitFor(); assert.deepEqual(await places(), before);
  await page.keyboard.press('End'); await page.keyboard.type(' and  banks '); await until('Tides and  banks '); await is('Tides and  banks |');
  await page.keyboard.press('Backspace'); await until('Tides and  banks');
  await page.keyboard.press('Enter'); await typed.waitFor({ state: 'detached' }); assert.match(await title.innerText(), /tides and +banks/i);
  if (way === 'part') { assert.match(await title.innerText(), /^The show “Tides and banks”$/); assert.equal(await at.getAttribute('tabindex'), null); }
  assert.match(page.url(), /way=/, 'a link around it isn’t followed');
  await close();
});

for (const way of ['prefixed', 'upper', 'short', 'cut', 'button', 'twice', 'drawing', 'box']) test(`a title the page prints another way (${way}) still opens its field at the side`, async () => {
  const { page, title, typed, keyboard, close } = await open(way);
  assert.equal(await title.getAttribute('data-wb-type'), null);
  await title.click({ force: true }); await page.waitForFunction(() => document.activeElement?.closest('[data-field=title]'));
  assert.equal(await typed.count(), 0); assert.equal(await keyboard(), 'title');
  await close();
});

test('the page is drawn again around the words, so a slow or changed page never moves the caret', async () => {
  const { page, title, typed, inner, is, kit, slow, until, frame, close } = await open();
  await title.click(); await typed.waitFor(); await inner.evaluate(() => { (document.querySelector('[contenteditable]') as any).same = true; });
  await caret(inner, 2); await slow(120); await page.keyboard.type('xyz', { delay: 40 });
  await kit('opens', '2027-03-01'); await frame.getByText('2027-03-01').waitFor(); await is('Tixyz|des');
  await page.keyboard.press('End'); await page.keyboard.type(' in a much longer title', { delay: 15 }); await until('Tixyzdes in a much longer title');
  await frame.locator('main.long').waitFor(); // The template changed something the words are inside.
  await is('Tixyzdes in a much longer title|'); assert.equal(await inner.evaluate(() => (document.querySelector('[contenteditable]') as any).same), true);
  await page.keyboard.type('!'); await page.keyboard.press('Enter'); await until('Tixyzdes in a much longer title!'); await settle(page);
  assert.equal(await title.innerText(), 'Tixyzdes in a much longer title!');
  await close();
});

test('typing in an opened part of the page, or beside one, closes neither', async () => {
  const { title, typed, page, frame, until, close } = await open('folded'), kept = frame.getByText('Kept open'); // The page itself says that the first is closed again, once the title is another.
  await frame.getByText('Second').click(); await kept.waitFor(); await title.click(); await typed.waitFor(); await page.keyboard.press('End'); await page.keyboard.type(' out'); await until('Tides out'); await settle(page); assert.ok(await kept.isVisible()); assert.ok(await title.isVisible());
  await page.keyboard.type(' now'); await until('Tides out now'); await page.keyboard.press('Escape'); await typed.waitFor({ state: 'detached' }); await settle(page); assert.ok(await kept.isVisible()); assert.ok(await title.isVisible());
  await close();
});

test('letters typed faster than the page is drawn are all kept, right up to leaving', async () => {
  const { page, title, typed, slow, side, until, close } = await open();
  await slow(200); await title.focus(); await page.keyboard.press('Enter'); await page.keyboard.type(' that come and go twice a day'); await page.keyboard.press('Tab');
  await typed.waitFor({ state: 'detached' }); await until('Tides that come and go twice a day'); await settle(page);
  assert.equal(await title.innerText(), 'Tides that come and go twice a day'); assert.equal(await side('Title').inputValue(), 'Tides that come and go twice a day');
  await close();
});

test('a hundred letters that arrive at once, after the admin was busy, don’t stop the editor', async () => {
  const { page, title, side, until, errors, close } = await open(), text = 'Tides that come and go twice a day, '.repeat(4);
  await side('Title').click(); await settle(page);
  await page.evaluate((text: string) => { const { port1, port2 } = new MessageChannel(); port2.onmessage = e => (window as any).session.edit('title', text.slice(0, e.data)); for (let i = 1; i < 121; i++) port1.postMessage(i); }, text);
  await settle(page); assert.deepEqual(errors, []); await until(text.slice(0, 120)); await title.getByText(text.slice(0, 120), { exact: true }).waitFor(); await close();
});

test('what is typed while a newer page is on its way to the frame counts, though it was typed on the older one', async () => {
  const { page, title, typed, kit, until, line, side, is, close } = await open();
  // A busy frame: what the admin sends waits, and what the frame says is about the page it still has.
  const hold = () => page.evaluate(() => { const w = window as any, post = MessagePort.prototype.postMessage; w.held = []; MessagePort.prototype.postMessage = function (m: any) { w.held.push(() => post.call(this, m)); }; w.free = () => { MessagePort.prototype.postMessage = post; w.held.forEach((go: () => void) => go()); }; });
  await hold(); await kit('opens', '2027-03-01'); await settle(page);
  await title.click(); await page.keyboard.press('End'); await page.keyboard.type(' out'); await line.click(); await typed.waitFor(); await page.keyboard.type('Low'); await until('Tides out'); await until('Low', 'line'); await is('Low|');
  await page.evaluate(() => (window as any).free()); await settle(page); await is('Low|'); await page.keyboard.type(' water'); await until('Low water', 'line');
  await page.keyboard.press('Escape'); await settle(page);
  // The title they begin on has just been replaced by someone else’s.
  await hold(); await kit('title', 'High tides out'); await settle(page); await title.click(); await page.keyboard.press('End'); await page.keyboard.type('!'); await page.evaluate(() => (window as any).free());
  await page.getByRole('group', { name: 'Two values for Title' }).waitFor(); await page.getByRole('group', { name: 'Values for Title' }).getByRole('button').first().click(); await until('Tides out!');
  await page.keyboard.press('Escape'); await settle(page); assert.equal(await title.innerText(), 'Tides out!'); assert.equal(await side('Title').inputValue(), 'Tides out!');
  await close();
});

test('the last letters are kept when someone goes straight on to something else in the admin', async () => {
  for (const go of ['Browse', 'More for this show']) {
    const { page, title, until, close } = await open();
    await title.click(); await page.keyboard.press('End'); await page.keyboard.type(' out and in again'); await page.getByRole('button', { name: go, exact: true }).click(); await until('Tides out and in again');
    if (go === 'Browse') { await settle(page); assert.equal(await title.innerText(), 'Tides out and in again'); }
    await close();
  }
});

test('the keyboard goes back to the page after Escape, unless the person has gone on to another field', async () => {
  const { page, frame, side, keyboard, close } = await open();
  await frame.locator('[data-wb-occurrence^="date:"]').click(); await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await page.keyboard.press('Escape'); await frame.locator('[data-wb-occurrence^="date:"]:focus').waitFor();
  await side('Opens').focus();
  await page.evaluate(async () => { // Both before the frame has heard of the first.
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await new Promise(ok => requestAnimationFrame(ok));
    document.querySelector<HTMLElement>('[data-field=summary] [data-focus]')!.focus();
  });
  await settle(page); assert.equal(await keyboard(), 'summary'); await page.keyboard.type('x'); assert.match(await side('Description').inputValue(), /x/);
  await close();
});

test('making the window smaller leaves what is being typed in sight', async () => {
  const { page, frame, inner, is, close } = await open();
  const foot = frame.locator('[data-wb-occurrence^="foot:"]'); await foot.scrollIntoViewIfNeeded(); await foot.click(); await page.keyboard.press('End'); await page.keyboard.type('!');
  await page.setViewportSize({ width: 1440, height: 640 }); await settle(page); await is('Tides!|');
  assert.ok(await inner.evaluate(() => { const r = document.querySelector('[contenteditable]')!.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
  await close();
});

test('one click goes from one text to another, and from a text to a date, with nothing lost', async () => {
  const { page, title, line, typed, until, is, keyboard, frame, close } = await open();
  await title.click(); await page.keyboard.press('End'); await page.keyboard.type(' out'); await line.click();
  await frame.locator('.line[contenteditable]').waitFor(); assert.equal(await typed.count(), 1); await is('|');
  await page.keyboard.type('Low'); await frame.locator('[data-wb-occurrence^="date:"]').click(); await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await until('Tides out'); await until('Low', 'line'); assert.equal(await typed.count(), 0); assert.equal(await keyboard(), 'opens');
  await close();
});

test('going to the field at the side ends typing on the page, and both go on from the same words', async () => {
  const { page, title, typed, side, until, is, close } = await open();
  await title.click(); await page.keyboard.press('End'); await page.keyboard.type(' out'); await side('Title').click(); await typed.waitFor({ state: 'detached' });
  await page.keyboard.press('End'); await page.keyboard.type(' again'); await until('Tides out again'); await title.getByText('Tides out again').waitFor();
  await title.click(); await page.keyboard.press('End'); await is('Tides out again|');
  await close();
});

test('a pasted text is plain and stays on one line, and the browser’s undo works', async () => {
  const { page, title, is, until, inner, close } = await open();
  await title.click(); await page.keyboard.press('End');
  await inner.evaluate(() => { const d = new DataTransfer(); d.setData('text/html', '<b>bold</b><img src=x>'); d.setData('text/plain', ' <b>one</b>\n\n  two\t'); document.querySelector('[contenteditable]')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  await is('Tides <b>one</b> two |'); assert.equal(await inner.evaluate(() => document.querySelector('[contenteditable]')!.childElementCount), 0); await until('Tides <b>one</b> two ');
  await page.keyboard.press('Control+z'); await is('Tides|'); await until('Tides');
  await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); await is('|'); await page.keyboard.press('Control+z'); await page.waitForFunction(() => (window as any).typed.text === 'Tides'); await until('Tides');
  await page.keyboard.press('Control+b'); assert.equal(await inner.evaluate(() => document.querySelector('[contenteditable]')!.childElementCount), 0);
  await close();
});

test('markup that is typed stays words', async () => {
  const { page, title, frame, until, close } = await open();
  await title.click(); await page.keyboard.press('Control+a'); await page.keyboard.type('<img src=x onerror=alert(1)>'); await until('<img src=x onerror=alert(1)>'); await page.keyboard.press('Enter');
  await frame.locator('footer').getByText('<img src=x onerror=alert(1)>').waitFor(); assert.equal(await frame.locator('img').count(), 0);
  await close();
});

test('a character being composed is left alone until it is finished', async () => {
  const { page, title, is, kit, beside, close } = await open();
  await title.click(); await page.keyboard.press('End');
  const keys = await page.context().newCDPSession(page).catch(() => null); assert.ok(keys);
  await keys.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await beside('Tidesに'); await kit('opens', '2027-03-01'); await kit('title', 'Low tides'); await is('Tidesに|');
  await keys.send('Input.insertText', { text: '日本' }); await is('Tides日本|');
  await page.getByRole('group', { name: 'Two values for Title' }).waitFor(); await is('Tides日本|', 'both changed it, so it asks at the side');
  await close();
});

test('someone else’s title comes in where it is being typed, and if both changed it the page keeps mine and the draft theirs', async () => {
  const { page, title, is, kit, stored, keyboard, until, beside, close } = await open();
  await title.click(); await page.keyboard.press('End'); await kit('title', 'Tides and banks');
  await settle(page); await is('Tides| and banks'); // The caret stays by its word.
  await page.keyboard.type(','); await until('Tides, and banks');
  await page.keyboard.type(' high'); await beside('Tides, high and banks'); await kit('title', 'Low tides'); const both = page.getByRole('group', { name: 'Two values for Title' }); await both.waitFor();
  await is('Tides, high| and banks'); assert.equal(await keyboard(), 'IFRAME', 'the question doesn’t take the keyboard'); assert.equal(await stored(), 'Low tides');
  await both.getByRole('button', { name: /Keep Kit’s/ }).click(); await title.getByText('Low tides', { exact: true }).waitFor(); assert.equal(await stored(), 'Low tides');
  await close();
});

test('losing the right to change it ends typing, and unsaved words stay at the side', async () => {
  const { page, title, typed, side, stored, beside, close } = await open();
  await title.click(); await page.keyboard.press('End'); await page.evaluate(() => { (window as any).drafts.limits.set('Jo', { locked: ['title'] }); }); await page.keyboard.type(' mine'); await beside('Tides mine');
  await page.evaluate(() => (window as any).look()); await typed.waitFor({ state: 'detached' });
  assert.equal(await side('Title').inputValue(), 'Tides mine'); assert.equal(await stored(), 'Tides'); assert.equal(await title.getAttribute('data-wb-type'), null);
  await title.click(); await settle(page); assert.equal(await typed.count(), 0);
  await close();
});

test('nothing can be typed while browsing or on a page that a destination serves', async () => {
  const { page, title, text, typed, close } = await open();
  await title.click(); await typed.waitFor(); await page.getByRole('button', { name: 'Browse' }).click(); await typed.waitFor({ state: 'detached' });
  await title.click(); await settle(page); assert.equal(await typed.count(), 0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click(); await menu(page, 'Show what Test site serves'); await title.getByText('Served tides').waitFor();
  await title.click(); await settle(page); assert.equal(await typed.count(), 0);
  // Back on the draft, everything can be typed again, a text with lines too.
  await menu(page, 'Show the draft'); await title.getByText('Served tides').waitFor({ state: 'detached' }); await settle(page); await text.click(); await typed.waitFor();
  await close();
});

test('changing the page ends typing, and the same title can be typed on the other one', async () => {
  const { page, frame, title, typed, until, close } = await open();
  await title.click(); await page.keyboard.press('End'); await page.keyboard.type(' out'); await page.getByLabel('Page to show').selectOption('/list');
  const card = frame.locator('h2'); await card.getByText('Tides out').waitFor(); assert.equal(await typed.count(), 0); await until('Tides out');
  await card.click(); await typed.waitFor(); await page.keyboard.press('End'); await page.keyboard.type('!'); await until('Tides out!'); assert.equal(await page.getByLabel('Page to show').inputValue(), '/list');
  await close();
});

test('words typed just before leaving are kept, however late the admin hears of them', async () => {
  for (const [name, leave, back] of [
    ['another page', (page: any) => page.getByLabel('Page to show').selectOption('/list'), false],
    ['Browse', (page: any) => page.getByRole('button', { name: 'Browse' }).click(), false],
    ['a served version', (page: any) => menu(page, 'Show what Test site serves'), true],
  ] as const) {
    const { page, frame, title, typed, until, close } = await open();
    await page.evaluate(() => { (window as any).late = []; });
    await title.click(); await typed.waitFor(); await page.keyboard.press('End'); await page.keyboard.type(' out'); assert.equal(await typed.textContent(), 'Tides out');
    await leave(page); await typed.waitFor({ state: 'detached' }); await settle(page);
    await page.evaluate(() => (window as any).release()); await until('Tides out');
    if (back) await menu(page, 'Show the draft');
    await frame.getByText('Tides out', { exact: true }).first().waitFor(); assert.equal(await typed.count(), 0, name);
    await close();
  }
});

test('nothing typed for one entry reaches another, and a served page isn’t typed on while the draft is on its way', async () => {
  const one = await open(); await one.page.evaluate(() => { (window as any).late = []; });
  await one.title.click(); await one.typed.waitFor(); await one.page.keyboard.press('End'); await one.page.keyboard.type(' out');
  await one.page.evaluate(() => (window as any).go('banks')); await settle(one.page); await one.page.evaluate(() => (window as any).release()); await settle(one.page);
  assert.equal(await one.page.evaluate(() => (window as any).drafts.current('banks').body.title), 'Tides'); assert.equal(await one.typed.count(), 0); await one.close();
  const two = await open(); await two.kit('title', 'Served tides'); await menu(two.page, 'Show what Test site serves'); await settle(two.page);
  await two.slow(900); await menu(two.page, 'Show the draft'); await two.title.click(); await two.page.waitForTimeout(200); assert.equal(await two.typed.count(), 0);
  await settle(two.page); await settle(two.page); await two.title.click(); await two.typed.waitFor(); await two.close();
});

test('a message can’t type into another field, an older page, an ended text, or from another window', async () => {
  const { page, title, inner, stored, until, messages, heard, close } = await open();
  await messages(); await title.click(); await page.keyboard.press('End'); await page.keyboard.type('!'); await until('Tides!');
  const real = (await heard('write')).at(-1), say = (m: object) => inner.evaluate((m: object) => parent.postMessage(m, '*'), { ...real, ...m });
  assert.equal(real.text, 'Tides!');
  await say({ occurrence: 'line:tides', text: 'forged', to: 6, from: 6 }); await say({ occurrence: 'summary:tides', text: 'forged', from: 6, to: 6 }); await say({ part: 'summary', text: 'forged', from: 6, to: 6 });
  await say({ session: 'x', text: 'forged', from: 6, to: 6 }); await say({ n: real.n + 50, occurrence: 'date:tides', drawn: '2027-02-05', text: 'forged', from: 6, to: 6 });
  await say({ n: real.n + 51, generation: 1, text: 'forged', from: 6, to: 6 }); await say({ n: real.n + 52, occurrence: 'nowhere:tides', text: 'forged', from: 6, to: 6 });
  const forged = { ...real, n: real.n + 60, generation: (await heard('drawn')).at(-1).generation, drawn: 'Tides!', text: 'forged', from: 6, to: 6 };
  await page.evaluate((m: object) => postMessage(m, '*'), forged); // The admin’s own window.
  await page.evaluate((m: object) => new Promise<void>(done => { const other = document.createElement('iframe'); other.setAttribute('sandbox', 'allow-scripts'); other.srcdoc = `<script>parent.postMessage(${JSON.stringify(m)}, '*')</script>`; other.onload = () => done(); document.body.append(other); }), forged);
  await settle(page);
  assert.deepEqual(await Promise.all(['title', 'line', 'opens', 'summary'].map(f => stored(f))), ['Tides!', '', '2027-02-05', 'Pencil on card. Forty sheets.']);
  // From the preview itself, for the page as it is, the same message is what typing is.
  await inner.evaluate((m: object) => parent.postMessage(m, '*'), forged); await until('forged');
  await close();
});

test('it isn’t begun by dragging something in, and a selection made by dragging is kept', async () => {
  const { page, title, is, close } = await open();
  const box = await title.boundingBox(); await page.mouse.move(box.x + 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + 600, box.y + box.height / 2, { steps: 5 }); await page.mouse.up();
  await is('[Tides]'); await page.keyboard.type('Banks'); await is('Banks|');
  await close();
});

const said = (...lines: string[]) => lines.join('\n');
const long = (way: string, summary = 'Pencil on card.||Forty sheets.') => open('plain', wide, `&text=${way}&summary=${encodeURIComponent(summary)}`);

for (const way of ['kept', 'breaks', 'paragraphs', 'both']) test(`a description is typed where the page prints it, with its lines, and nothing moves (${way})`, async () => {
  const { page, text, inner, typed, is, places, until, side, close } = await long(way);
  const before = await places(); await text.click({ position: { x: 2, y: 8 } }); await typed.waitFor(); await is(said('|Pencil on card.', '', 'Forty sheets.')); assert.deepEqual(await places(), before);
  assert.equal(await typed.getAttribute('aria-multiline'), 'true');
  await behind(inner, 'on'); await page.keyboard.type(' blue'); await is(said('Pencil on blue| card.', '', 'Forty sheets.')); await until(said('Pencil on blue card.', '', 'Forty sheets.'), 'summary');
  assert.equal(await side('Description').inputValue(), said('Pencil on blue card.', '', 'Forty sheets.'));
  await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); if (way === 'kept' || way === 'breaks') await page.keyboard.press('Enter'); await page.keyboard.type('Framed.');
  await is(said('Pencil on blue card.', '', 'Forty sheets.', '', 'Framed.|')); await until(said('Pencil on blue card.', '', 'Forty sheets.', '', 'Framed.'), 'summary');
  await page.keyboard.press('Shift+Enter'); await page.keyboard.type('In oak.'); await is(said('Pencil on blue card.', '', 'Forty sheets.', '', way === 'paragraphs' ? 'Framed.In oak.|' : said('Framed.', 'In oak.|')));
  const looks = () => text.locator('p').evaluateAll((all: Element[]) => all.map(e => e.className)); if (way === 'paragraphs') assert.deepEqual(await looks(), ['first', 'next', 'next']);
  await shot(page, `typing-long-${way}`);
  const now = await places(); await settle(page); await page.keyboard.press('Escape'); await typed.waitFor({ state: 'detached' }); await settle(page); assert.deepEqual(await places(), now, 'the page prints it as it was typed');
  if (way === 'paragraphs') assert.deepEqual(await looks(), ['first', 'next', 'next']);
  await close();
});

test('lines are joined, split, and taken out across paragraphs, and all of it can be undone', async () => {
  for (const way of ['kept', 'breaks', 'paragraphs', 'both']) {
    const { page, text, inner, is, typed, until, close } = await long(way, 'One.||Two.||Three.');
    const all = said('One.', '', 'Two.', '', 'Three.'), blank = way === 'kept' || way === 'breaks'; // A blank line is a place of its own there. Between paragraphs it isn’t.
    await text.click(); await typed.waitFor(); await behind(inner, 'One.'); await page.keyboard.press('ArrowRight'); if (blank) await page.keyboard.press('ArrowRight');
    await is(said('One.', '', '|Two.', '', 'Three.')); await page.keyboard.press('Backspace'); if (blank) { await is(said('One.', '|Two.', '', 'Three.')); await page.keyboard.press('Backspace'); }
    await is(said('One.|Two.', '', 'Three.')); await until(said('One.Two.', '', 'Three.'), 'summary'); await page.keyboard.press('Control+z'); await until(all, 'summary');
    await page.keyboard.press('Control+a'); await is(said('[One.', '', 'Two.', '', 'Three.]')); await page.keyboard.type('All'); await is('All|'); await page.keyboard.press('Control+z'); await is(said('[One.', '', 'Two.', '', 'Three.]'));
    await page.keyboard.press('Control+Shift+z'); await is('All|'); await until('All', 'summary');
    await page.keyboard.press('Enter'); await page.keyboard.type('more'); await is(blank ? said('All', 'more|') : said('All', '', 'more|'), way); await page.keyboard.press('Escape'); await settle(page); assert.match(await text.innerText(), /^All\s+more$/, way);
    await close();
  }
});

test('Shift+Enter keeps to its paragraph, and a start changes nothing even in a text of spaces', async () => {
  const one = await long('both', 'One.||Two.'); await one.text.click(); await one.typed.waitFor(); await behind(one.inner, 'One.');
  await one.page.keyboard.press('Shift+Enter'); await one.page.keyboard.type('z'); await one.is(said('One.', 'z|', '', 'Two.')); await one.until(said('One.', 'z', '', 'Two.'), 'summary');
  await behind(one.inner, 'z'); await one.page.keyboard.press('Enter'); await one.page.keyboard.type('y'); await one.is(said('One.', 'z', '', 'y|', '', 'Two.')); await one.close();
  for (const way of ['breaks', 'both']) { // Back on an empty first line, undo leaves the caret there.
    const top = await long(way, 'One.'); await top.text.click(); await top.typed.waitFor(); await top.page.keyboard.press('Home'); await top.page.keyboard.press('Enter'); await top.page.keyboard.press('ArrowUp'); const gap = way === 'both' ? '\n\n' : '\n';
    await top.is(`|${gap}One.`, way); await top.page.keyboard.type('a'); await top.is(`a|${gap}One.`, way); await top.page.keyboard.press('Control+z'); await top.is(`|${gap}One.`, way); await top.page.keyboard.type('b'); await top.is(`b|${gap}One.`, way); await top.close();
  }
  const two = await long('kept', ' |'); await two.text.click(); await two.typed.waitFor(); await settle(two.page); assert.deepEqual(await two.page.evaluate(() => (window as any).session.get().unsaved), []); assert.equal(await two.stored('summary'), ' \n');
  await two.page.keyboard.type('One'); await two.until('One', 'summary'); await two.close();
});

test('a pasted text keeps the lines that the page can show', async () => {
  for (const [way, want] of [['kept', said('One', 'two', '', '', 'three')], ['both', said('One', 'two', '', '', 'three')], ['paragraphs', said('One two', '', 'three')]] as const) {
    const { page, text, is, inner, typed, close } = await long(way, 'Here:');
    await text.click(); await typed.waitFor(); await page.keyboard.press('Control+a');
    await inner.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', 'One\r\ntwo\r\n\r\n\r\nthree'); document.querySelector('[contenteditable]')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
    await is(`${want}|`); await close();
  }
});

for (const way of ['joined', 'filtered', 'first']) test(`lines that the page doesn’t show can’t be typed over there (${way})`, async () => {
  const { page, text, typed, close } = await long(way);
  await text.click(); await page.waitForFunction(() => document.activeElement?.closest('[data-field=summary]')); assert.equal(await typed.count(), 0); await close();
  if (way !== 'joined') return;
  const one = await long(way, 'All on one line.'); await one.text.click(); await one.typed.waitFor(); await one.page.keyboard.press('End'); await one.page.keyboard.press('Enter'); await one.page.keyboard.type(' Still.');
  await one.is('All on one line. Still.|', 'Enter does nothing where a line wouldn’t show'); await one.close();
});

for (const way of ['kept', 'paragraphs']) test(`an empty description can be begun on the page (${way})`, async () => {
  const { page, text, typed, is, places, until, close } = await long(way, '');
  const before = await places(); await text.click(); await typed.waitFor(); await is('|'); assert.deepEqual(await places(), before);
  await page.keyboard.type('One.'); await page.keyboard.press('Enter'); if (way === 'kept') await page.keyboard.press('Enter'); await page.keyboard.type('Two.'); await until(said('One.', '', 'Two.'), 'summary');
  await page.keyboard.press('Escape'); await settle(page); assert.match(await text.innerText(), /One\.\s+Two\./); await close();
});

for (const way of ['kept', 'paragraphs']) test(`a colleague’s words join a description being typed on the page, the caret stays, and undo says why it is off (${way})`, async () => {
  const { page, text, typed, inner, is, kit, until, close } = await long(way);
  await text.click(); await typed.waitFor(); await behind(inner, 'Pencil'); await page.keyboard.type(' and ink'); await page.waitForFunction(() => (document.querySelector('[data-field=summary] textarea') as HTMLTextAreaElement).value.includes('and ink'));
  await kit('summary', said('New work.', '', 'Pencil on card.', '', 'Forty sheets.')); await is(said('New work.', '', 'Pencil and ink| on card.', '', 'Forty sheets.')); await until(said('New work.', '', 'Pencil and ink on card.', '', 'Forty sheets.'), 'summary');
  await page.keyboard.press('Control+z'); await page.locator('.wb-notice').getByText('Nothing was undone. Description may include someone else’s words.').waitFor();
  await is(said('New work.', '', 'Pencil and ink| on card.', '', 'Forty sheets.')); await shot(page, `typing-joined-${way}`);
  await page.keyboard.type(' wash'); await until(said('New work.', '', 'Pencil and ink wash on card.', '', 'Forty sheets.'), 'summary');
  // The sign waits until they are done, as it does for someone in the field itself.
  const read = page.locator('[data-field=summary] .wb-tip').getByText('Read it through.'); assert.equal(await read.count(), 0); await page.keyboard.press('Escape'); await read.waitFor({ state: 'attached' });
  // Nor does it come while they go on in the field itself.
  await text.click(); await typed.waitFor(); await kit('summary', said('Older work.', '', 'New work.')); await settle(page); await page.keyboard.type('x'); await kit('summary', said('Oldest work.', '', 'New work.')); await settle(page); const box = page.locator('[data-field=summary] textarea'); await box.click(); await typed.waitFor({ state: 'detached' }); await settle(page); assert.equal(await read.count(), 0); await close();
});

test('on a phone, a colleague’s words are announced over the page while a description is typed', async () => {
  const { page, text, typed, kit, close } = await open('plain', phone, '&text=kept');
  await text.tap(); await typed.waitFor(); await kit('summary', 'New work. Pencil on card. Forty sheets.'); await page.locator('.wb-page [role=status]').getByText('Kit changed this. The text here was updated.').waitFor(); await shot(page, 'typing-news-phone'); await close();
});

test('a character is composed in a paragraph without disturbing the others', async () => {
  const { page, text, typed, inner, is, until, close } = await long('paragraphs');
  await text.click(); await typed.waitFor(); await behind(inner, 'Pencil'); const keys = await page.context().newCDPSession(page);
  await keys.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await is(said('Pencilに| on card.', '', 'Forty sheets.')); await keys.send('Input.insertText', { text: '日本' });
  await until(said('Pencil日本 on card.', '', 'Forty sheets.'), 'summary'); await page.keyboard.press('Control+z'); await until(said('Pencil on card.', '', 'Forty sheets.'), 'summary'); await close();
});

test('while editing, all that can be changed has an outline, the pointer brings up its name, and nothing moves for it', async () => {
  const { page, frame, title, line, text, inner, places, close } = await open(), hint = frame.locator('#wb-hint'), ring = (l: any) => l.evaluate((e: Element) => { const s = getComputedStyle(e); return `${s.outlineStyle} ${s.outlineWidth}`; });
  const before = await places(); for (const area of [title, line, text]) assert.equal(await ring(area), 'dashed 1px'); assert.match(await ring(frame.locator('main')), /^none/, 'what isn’t an area has none');
  await shot(page, 'marks'); await title.hover(); await hint.getByText('Edit Title', { exact: true }).waitFor(); assert.equal(await ring(title), 'solid 2px'); await shot(page, 'marks-hover'); await line.hover(); await hint.getByText('Edit Line under the title', { exact: true }).waitFor(); assert.deepEqual(await places(), before);
  // It covers no words, and goes once that is being typed in, or chosen.
  const [a, words] = await inner.evaluate(() => { const box = (e: Element | Range) => { const { x, y, width, height } = e.getBoundingClientRect(); return [x, y, width, height]; }; return [box(document.querySelector('#wb-hint')!), [...document.querySelectorAll('h1,p,footer')].map(e => { const r = document.createRange(); r.selectNodeContents(e); return box(r); })] as [number[], number[][]]; });
  assert.ok(words.every(b => a[0]! >= b[0]! + b[2]! || a[0]! + a[2]! <= b[0]! || a[1]! >= b[1]! + b[3]! || a[1]! + a[3]! <= b[1]!), JSON.stringify([a, words]));
  await line.click(); await hint.waitFor({ state: 'detached' }); await page.keyboard.press('Escape'); await page.mouse.move(5, 5); await title.hover(); await hint.waitFor(); await page.mouse.move(5, 5); await hint.waitFor({ state: 'detached' });
  const date = frame.locator('[data-wb-occurrence^="date:"]'); await date.hover(); await hint.getByText('Edit Opens').waitFor(); await date.click(); await page.locator('.wb-above').waitFor(); await hint.waitFor({ state: 'detached' }); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Browse' }).click(); await page.waitForTimeout(200); assert.match(await ring(title), /^none/); await title.hover(); await page.waitForTimeout(200); assert.equal(await hint.count(), 0); await close();
});

test('a click on words that no field prints says where they come from, and one beside any words says nothing', async () => {
  const { page, frame, text, close } = await open(), why = page.getByText('This part isn’t set up to be changed here.', { exact: false });
  await frame.locator('main').click({ position: { x: 600, y: 700 } }); await page.waitForTimeout(200); assert.equal(await why.count(), 0);
  await frame.locator('footer').click({ position: { x: 10, y: 10 } }); await why.waitFor(); await shot(page, 'in-the-code'); await page.getByRole('button', { name: 'Close' }).click(); await why.waitFor({ state: 'detached' });
  await frame.locator('footer').click({ position: { x: 10, y: 10 } }); await why.waitFor(); await text.click(); await why.waitFor({ state: 'detached' }); await close();
});
