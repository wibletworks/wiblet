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
async function open(way = 'plain', size: object = wide) {
  const context = await browser.newContext({ ...size, permissions: ['clipboard-read', 'clipboard-write'] }), page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.addInitScript(() => {
    const w = window as any;
    // Once `late` is a list, what the page says waits there, as it would for a busy admin, until `release`.
    addEventListener('message', e => { if (w.late) { w.late.push(e); e.stopImmediatePropagation(); } });
    w.release = () => { const all: MessageEvent[] = w.late; w.late = null; for (const e of all) dispatchEvent(new MessageEvent('message', { data: e.data, source: e.source, ports: [...e.ports] })); };
  });
  await page.goto(`${url}?way=${way}`);
  const frame = page.frameLocator('iframe'), title = frame.locator('[data-wb-occurrence^="title:"]'), line = frame.locator('.line');
  await title.waitFor(); await line.waitFor();
  const inner = page.frames().find((f: any) => f !== page.mainFrame());
  const stored = (field = 'title') => page.evaluate((f: string) => (window as any).drafts.current('tides').body[f], field);
  return {
    page, frame, title, line, inner, errors, stored, close: async () => { assert.deepEqual(errors, []); await context.close(); },
    typed: frame.locator('[contenteditable]'),
    side: (name: string) => page.getByRole('textbox', { name, exact: true }),
    kit: (field: string, value: unknown) => page.evaluate(([f, v]: any) => (window as any).kit(f, v), [field, value]),
    /** Once the field at the side says this, the admin has heard of what was typed. */
    beside: (value: string) => page.waitForFunction((v: string) => (document.querySelector('[data-field=title] [data-focus]') as HTMLInputElement).value === v, value),
    slow: (ms: number) => page.evaluate((ms: number) => (window as any).slow(ms), ms),
    until: (value: unknown, field = 'title') => page.waitForFunction(([f, v]: any) => (window as any).drafts.current('tides').body[f] === v, [field, value]),
    /** Which side field has the keyboard, or IFRAME while the page has it. */
    keyboard: () => page.evaluate(() => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') ?? document.activeElement?.tagName),
    /** The text being typed, with its caret or selection drawn in. */
    reads: () => inner.evaluate(() => {
      const e = document.querySelector('[contenteditable]'), s = getSelection()!;
      if (!e || !s.rangeCount) return null;
      const r = s.getRangeAt(0), upTo = (n: Node, o: number) => { const x = document.createRange(); x.selectNodeContents(e); x.setEnd(n, o); return x.toString().length; };
      const t = e.textContent!, [a, b] = [upTo(r.startContainer, r.startOffset), upTo(r.endContainer, r.endOffset)];
      return a === b ? `${t.slice(0, a)}|${t.slice(a)}` : `${t.slice(0, a)}[${t.slice(a, b)}]${t.slice(b)}`;
    }),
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
const settle = (page: any) => page.waitForTimeout(700);
/** From the menu at the top. */
const menu = async (page: any, item: string) => { await page.getByRole('button', { name: 'More for this show', exact: true }).click(); await page.getByRole('button', { name: item, exact: true }).click(); };

test('one click puts the caret in the title, and what is typed is on the page, at the side and in the draft', async () => {
  const { page, title, typed, beside, reads, places, keyboard, until, frame, close } = await open();
  const before = await places(), box = await title.boundingBox();
  assert.deepEqual(await moved(page, async () => { await page.mouse.click(box.x + 4, box.y + box.height / 2); await typed.waitFor(); }), []);
  assert.equal(await reads(), '|Tides', 'the caret is where the click was'); assert.deepEqual(await places(), before, 'nothing moved');
  assert.equal(await keyboard(), 'IFRAME'); await page.locator('[data-field=title][data-current]').waitFor(); // Its field is marked.
  assert.deepEqual(await Promise.all(['role', 'aria-label', 'contenteditable'].map(a => typed.getAttribute(a))), ['textbox', 'Title', 'plaintext-only']);
  await frame.locator('#wb-tag').getByText('Title, also on 1 other page', { exact: true }).waitFor();
  await page.keyboard.type('Low t'); await page.keyboard.press('Delete');
  assert.equal(await reads(), 'Low t|ides'); await beside('Low tides');
  await shot(page, 'typing-title');
  await until('Low tides'); await frame.locator('footer').getByText('Low tides').waitFor();
  assert.equal(await reads(), 'Low t|ides', 'saving and drawing the page again left it alone');
  await page.keyboard.press('Enter'); await typed.waitFor({ state: 'detached' });
  await frame.locator('h1:focus').getByText('Low tides', { exact: true }).waitFor();
  assert.equal(await title.getAttribute('aria-description'), 'Press Enter to edit Title here'); assert.equal(await title.getAttribute('role'), null); assert.equal(await title.getAttribute('style'), null);
  assert.deepEqual(await places(), before, 'nor did the end');
  await page.getByRole('button', { name: 'More for Title', exact: true }).click(); await page.getByRole('button', { name: 'Undo my change' }).click(); await until('Tides'); await title.getByText('Tides', { exact: true }).waitFor();
  await close();
});

test('by keyboard: Enter begins at the end, Escape keeps what was typed, and Tab goes on to the next area', async () => {
  const { page, title, frame, typed, reads, until, close } = await open();
  await title.focus(); await page.keyboard.press('Enter'); assert.equal(await reads(), 'Tides|');
  await page.keyboard.type(' out'); await page.keyboard.press('Escape'); await typed.waitFor({ state: 'detached' });
  await frame.locator('h1:focus').getByText('Tides out').waitFor(); await until('Tides out');
  await page.keyboard.press('Enter'); await page.keyboard.type('p'); await page.keyboard.press('Tab');
  await frame.locator('.line:focus').waitFor(); assert.equal(await typed.count(), 0, 'the next one waits for Enter'); await until('Tides outp');
  assert.equal(await page.locator('.wb-fields').isVisible(), true, 'a P that is typed hides nothing');
  await page.keyboard.press('Shift+Tab'); await frame.locator('h1:focus').waitFor();
  await close();
});

test('on a phone a tap begins typing, and the fields don’t come up over it', async () => {
  const { page, title, typed, side, until, places, close } = await open('plain', phone);
  const before = await places(); await title.tap(); await typed.waitFor(); assert.deepEqual(await places(), before);
  await page.keyboard.press('End'); await page.keyboard.type(' out'); await until('Tides out'); assert.equal(await side('Title').isVisible(), false);
  await shot(page, 'typing-phone');
  await page.keyboard.press('Enter'); await page.getByRole('button', { name: /Show fields/ }).click(); assert.equal(await side('Title').inputValue(), 'Tides out');
  await close();
});

test('an empty text keeps its line and its words until something is typed, and gets them back', async () => {
  const { page, line, typed, reads, places, until, side, close } = await open();
  await line.getByText('No line yet').waitFor(); const before = await places();
  await line.click(); await typed.waitFor(); assert.equal(await reads(), '|'); assert.deepEqual(await places(), before);
  await shot(page, 'typing-empty');
  assert.equal(await line.evaluate((e: Element) => getComputedStyle(e, '::before').content), '"No line yet"');
  await page.keyboard.type('Low water'); await until('Low water', 'line'); assert.equal(await side('Line under the title').inputValue(), 'Low water');
  await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); await until('', 'line'); assert.equal(await reads(), '|');
  assert.equal(await line.evaluate((e: Element) => getComputedStyle(e, '::before').content), '"No line yet"'); assert.deepEqual(await places(), before);
  await page.keyboard.press('Escape'); await line.getByText('No line yet').waitFor(); assert.deepEqual(await places(), before);
  await line.click(); assert.equal(await reads(), '|'); await page.keyboard.press('Escape');
  await close();
});

for (const way of ['part', 'linked', 'inline', 'shouted']) test(`a title printed as it is can be typed in where the template puts it (${way})`, async () => {
  const { page, frame, title, typed, places, until, reads, close } = await open(way);
  const at = way === 'part' ? frame.locator('[data-wb-part=title]') : title, before = await places();
  await at.click(); await typed.waitFor(); assert.deepEqual(await places(), before);
  await page.keyboard.press('End'); await page.keyboard.type(' and  banks '); await until('Tides and  banks '); assert.equal(await reads(), 'Tides and  banks |');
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
  const { page, title, typed, inner, reads, kit, slow, until, frame, close } = await open();
  await title.click(); await typed.waitFor(); await inner.evaluate(() => { (document.querySelector('[contenteditable]') as any).same = true; });
  await caret(inner, 2); await slow(120); await page.keyboard.type('xyz', { delay: 40 });
  await kit('opens', '2027-03-01'); await frame.getByText('2027-03-01').waitFor(); assert.equal(await reads(), 'Tixyz|des');
  await page.keyboard.press('End'); await page.keyboard.type(' in a much longer title', { delay: 15 }); await until('Tixyzdes in a much longer title');
  await frame.locator('main.long').waitFor(); // The template changed something the words are inside.
  assert.equal(await reads(), 'Tixyzdes in a much longer title|'); assert.equal(await inner.evaluate(() => (document.querySelector('[contenteditable]') as any).same), true);
  await page.keyboard.type('!'); await page.keyboard.press('Enter'); await until('Tixyzdes in a much longer title!'); await settle(page);
  assert.equal(await title.innerText(), 'Tixyzdes in a much longer title!');
  await close();
});

test('letters typed faster than the page is drawn are all kept, right up to leaving', async () => {
  const { page, title, typed, slow, side, until, close } = await open();
  await slow(200); await title.focus(); await page.keyboard.press('Enter'); await page.keyboard.type(' that come and go twice a day'); await page.keyboard.press('Tab');
  await typed.waitFor({ state: 'detached' }); await until('Tides that come and go twice a day'); await settle(page);
  assert.equal(await title.innerText(), 'Tides that come and go twice a day'); assert.equal(await side('Title').inputValue(), 'Tides that come and go twice a day');
  await close();
});

test('what is typed while a newer page is on its way to the frame counts, though it was typed on the older one', async () => {
  const { page, title, typed, kit, until, line, side, reads, close } = await open();
  // A busy frame: what the admin sends waits, and what the frame says is about the page it still has.
  const hold = () => page.evaluate(() => { const w = window as any, post = MessagePort.prototype.postMessage; w.held = []; MessagePort.prototype.postMessage = function (m: any) { w.held.push(() => post.call(this, m)); }; w.free = () => { MessagePort.prototype.postMessage = post; w.held.forEach((go: () => void) => go()); }; });
  await hold(); await kit('opens', '2027-03-01'); await settle(page);
  await title.click(); await page.keyboard.press('End'); await page.keyboard.type(' out'); await line.click(); await typed.waitFor(); await page.keyboard.type('Low'); await until('Tides out'); await until('Low', 'line'); assert.equal(await reads(), 'Low|');
  await page.evaluate(() => (window as any).free()); await settle(page); assert.equal(await reads(), 'Low|'); await page.keyboard.type(' water'); await until('Low water', 'line');
  await page.keyboard.press('Escape'); await settle(page); assert.equal(await title.innerText(), 'Tides out'); assert.equal(await side('Title').inputValue(), 'Tides out');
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
  const { page, frame, inner, reads, close } = await open();
  const foot = frame.locator('[data-wb-occurrence^="foot:"]'); await foot.scrollIntoViewIfNeeded(); await foot.click(); await page.keyboard.press('End'); await page.keyboard.type('!');
  await page.setViewportSize({ width: 1440, height: 640 }); await settle(page); assert.equal(await reads(), 'Tides!|');
  assert.ok(await inner.evaluate(() => { const r = document.querySelector('[contenteditable]')!.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
  await close();
});

test('one click goes from one text to another, and from a text to a date, with nothing lost', async () => {
  const { page, title, line, typed, until, reads, keyboard, frame, close } = await open();
  await title.click(); await page.keyboard.press('End'); await page.keyboard.type(' out'); await line.click();
  await frame.locator('.line[contenteditable]').waitFor(); assert.equal(await typed.count(), 1); assert.equal(await reads(), '|');
  await page.keyboard.type('Low'); await frame.locator('[data-wb-occurrence^="date:"]').click(); await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await until('Tides out'); await until('Low', 'line'); assert.equal(await typed.count(), 0); assert.equal(await keyboard(), 'opens');
  await close();
});

test('going to the field at the side ends typing on the page, and both go on from the same words', async () => {
  const { page, title, typed, side, until, reads, close } = await open();
  await title.click(); await page.keyboard.press('End'); await page.keyboard.type(' out'); await side('Title').click(); await typed.waitFor({ state: 'detached' });
  await page.keyboard.press('End'); await page.keyboard.type(' again'); await until('Tides out again'); await title.getByText('Tides out again').waitFor();
  await title.click(); await page.keyboard.press('End'); assert.equal(await reads(), 'Tides out again|');
  await close();
});

test('a pasted text is plain and stays on one line, and the browser’s undo works', async () => {
  const { page, title, reads, until, inner, close } = await open();
  await title.click(); await page.keyboard.press('End');
  await inner.evaluate(() => { const d = new DataTransfer(); d.setData('text/html', '<b>bold</b><img src=x>'); d.setData('text/plain', ' <b>one</b>\n\n  two\t'); document.querySelector('[contenteditable]')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  assert.equal(await reads(), 'Tides <b>one</b> two |'); assert.equal(await inner.evaluate(() => document.querySelector('[contenteditable]')!.childElementCount), 0); await until('Tides <b>one</b> two ');
  await page.keyboard.press('Control+z'); assert.equal(await reads(), 'Tides|'); await until('Tides');
  await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); assert.equal(await reads(), '|'); await page.keyboard.press('Control+z'); assert.match((await reads())!, /^\[?Tides[\]|]$/); await until('Tides');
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
  const { page, title, reads, kit, beside, close } = await open();
  await title.click(); await page.keyboard.press('End');
  const keys = await page.context().newCDPSession(page).catch(() => null); assert.ok(keys);
  await keys.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await beside('Tidesに'); await kit('opens', '2027-03-01'); await kit('title', 'Low tides'); assert.equal(await reads(), 'Tidesに|');
  await keys.send('Input.insertText', { text: '日本' }); assert.equal(await reads(), 'Tides日本|');
  await page.getByRole('group', { name: 'Two values for Title' }).waitFor(); assert.equal(await reads(), 'Tides日本|', 'both changed it, so it asks at the side');
  await close();
});

test('someone else’s title comes in where it is being typed, and if both changed it the page keeps mine and the draft theirs', async () => {
  const { page, title, reads, kit, stored, keyboard, until, beside, close } = await open();
  await title.click(); await page.keyboard.press('End'); await kit('title', 'Tides and banks');
  await settle(page); assert.equal(await reads(), 'Tides| and banks'); // The caret stays by its word.
  await page.keyboard.type(','); await until('Tides, and banks');
  await page.keyboard.type(' high'); await beside('Tides, high and banks'); await kit('title', 'Low tides'); const both = page.getByRole('group', { name: 'Two values for Title' }); await both.waitFor();
  assert.equal(await reads(), 'Tides, high| and banks'); assert.equal(await keyboard(), 'IFRAME', 'the question doesn’t take the keyboard'); assert.equal(await stored(), 'Low tides');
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
  const { page, title, typed, close } = await open();
  await title.click(); await typed.waitFor(); await page.getByRole('button', { name: 'Browse' }).click(); await typed.waitFor({ state: 'detached' });
  await title.click(); await settle(page); assert.equal(await typed.count(), 0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click(); await menu(page, 'Show what Test site serves'); await title.getByText('Served tides').waitFor();
  await title.click(); await settle(page); assert.equal(await typed.count(), 0);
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
  const { page, title, reads, close } = await open();
  const box = await title.boundingBox(); await page.mouse.move(box.x + 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + 600, box.y + box.height / 2, { steps: 5 }); await page.mouse.up();
  assert.equal(await reads(), '[Tides]'); await page.keyboard.type('Banks'); assert.equal(await reads(), 'Banks|');
  await close();
});
