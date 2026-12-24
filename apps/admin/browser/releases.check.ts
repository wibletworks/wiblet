import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { shot } from './open.ts';
import { moved } from './still.ts';

/** Including a new page design, and going back to an earlier release. The rest of a release is in release.check.ts. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('releases-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? file(ext) : '<!doctype html><html lang="en"><title>Releases</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script></html>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

async function open(which = '', size = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport: size }), page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url + which);
  return { page, button: (name: string) => page.getByRole('button', { name, exact: true }), close: async () => { assert.deepEqual(errors, []); await context.close(); },
    set: (change: string) => page.evaluate(change), get: (what: string) => page.evaluate(what), focus: () => page.evaluate('document.activeElement.innerText'), window: (name: string) => page.getByRole('dialog', { name, exact: true }) };
}

test('a new page design is offered unticked, can go out by itself, and a still newer one isn’t covered by that tick', async () => {
  const s = await open('?review'), box = s.page.getByRole('checkbox', { name: 'Use the new page design' });
  assert.equal(await box.isChecked(), false);
  assert.equal(await s.button('Send 0 changes for approval').getAttribute('aria-disabled'), 'true');
  await s.page.getByText('Choose at least one change.', { exact: true }).waitFor();
  await box.focus(); await s.page.keyboard.press('Space');
  await s.page.getByText('This makes a fixed copy built on t-3. Nothing is published.').waitFor();
  await s.button('Send 1 change for approval').waitFor();
  await s.set('world.design = "d3"; again()');
  await s.button('Send 0 changes for approval').waitFor();
  assert.equal(await box.isChecked(), false);
  await box.check(); await s.button('Send 1 change for approval').click();
  await s.page.waitForFunction('world.went === "c-9"');
  assert.deepEqual(await s.get('(({ design, changes }) => ({ design, changes }))(world.sent[0])'), { design: 'd3', changes: [] });
  await s.close();
});

test('a link to someone who isn’t out yet asks for the name too, in the site’s own words', async () => {
  const s = await open('?linked'), maker = s.page.getByRole('region', { name: 'Maker: Iris Calloway' });
  assert.equal(await s.page.getByRole('region', { name: 'Tides' }).getByRole('checkbox', { name: 'Made by' }).isChecked(), true, 'a field the screen’s own schema doesn’t have');
  await s.page.getByText('Iris Calloway isn’t on Test site yet. Tick that name too, or leave Made by out.').first().waitFor();
  assert.equal(await s.button('Send 1 change for approval').getAttribute('aria-disabled'), 'true');
  assert.equal(await maker.getByText('Every page that shows this name changes with it.').count(), 0, 'no page has it yet');
  // One press, or the tick on the name itself.
  await s.button('Include Maker: Iris Calloway too').press('Enter');
  assert.equal(await s.page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Send for approval', 'the button has gone, and the keyboard is beside Send');
  await s.button('Show changes in Maker: Iris Calloway').click();
  assert.equal(await maker.getByRole('checkbox', { name: 'Full name' }).isChecked(), true);
  await maker.getByRole('checkbox', { name: 'Full name' }).uncheck(); await s.button('Include Maker: Iris Calloway too').waitFor();
  await maker.getByRole('checkbox', { name: 'Full name' }).check();
  await s.page.getByText('Maker: Iris Calloway, Full name', { exact: true }).waitFor();
  await s.button('Send 2 changes for approval').click();
  await s.page.waitForFunction('world.went === "c-9"');
  assert.deepEqual((await s.get('world.sent[0].changes') as { recordId: string }[]).map(c => c.recordId).sort(), ['e-1', 'tides']);
  await s.close();
});

test('a corrected name says that it changes on every page', async () => {
  const s = await open('?renamed');
  await s.page.getByRole('region', { name: 'Maker: Iris Calloway' }).getByText('Every page that shows this name changes with it.').waitFor();
  await s.close();
});

test('copies waiting to go out are listed, so a reviewer needs no address', async () => {
  const s = await open('?reader');
  assert.equal(await s.page.getByRole('link', { name: 'Copy c-7' }).getAttribute('href'), '#/releases/c-7');
  await s.page.getByText('2 changes').waitFor(); await s.page.getByText('Waiting for approval', { exact: true }).waitFor();
  assert.equal(await s.page.getByRole('button', { name: /Bring back|More/ }).count(), 0, 'someone who can’t prepare isn’t offered it');
  // The first one to arrive takes the place of the words that said there was none.
  await s.set('world.held = world.copies; world.copies = []; dispatchEvent(new Event("focus"))'); await s.page.getByText('Nothing is waiting.').waitFor();
  assert.deepEqual(await moved(s.page, async () => { await s.set('world.copies = world.held.map(c => ({ ...c, note: "" })); dispatchEvent(new Event("focus"))'); await s.page.getByRole('link', { name: 'Copy c-7' }).waitFor(); }), []);
  await s.close();
});

test('going back is chosen by keyboard, and pages it takes away have to be agreed to', async () => {
  const s = await open();
  assert.deepEqual(await moved(s.page, async () => { await s.button('Bring back t-1').press('Enter'); await s.window('Bring back t-1').waitFor(); }), []);
  assert.equal(await s.get('document.activeElement.type'), 'checkbox', 'the keyboard moves to what opened');
  const make = s.button('Make a fixed copy for approval'), box = s.page.getByRole('checkbox', { name: 'Take this page off Test site' });
  await s.page.getByText('/exhibitions/banks').waitFor(); await shot(s.page, 'history-back');
  assert.deepEqual(await moved(s.page, async () => { await make.press('Enter'); await s.page.getByRole('alert').getByText('Agree to taking the page off first.').waitFor(); }), []);
  assert.equal(await s.get('world.sent.length'), 0);
  await box.check(); assert.equal(await s.page.getByText('Agree to taking').count(), 0);
  await make.click();
  await s.page.waitForFunction('world.went === "c-9"');
  const { operationId, ...sent } = await s.get('world.sent[0]');
  assert.deepEqual(sent, { destinationId: 'test', expectedGeneration: 3, releaseId: 't-1', part: 'all', removes: ['/exhibitions/banks'], note: '' });
  assert.match(operationId, /.{30}/);
  await s.button('Cancel').click();
  assert.equal(await s.focus(), 'Bring back t-1', 'and back to what opened it');
  await s.button('More for t-2').press('Enter'); await s.button('Use only the page design of t-2').press('Enter');
  await s.window('Use the page design of t-2').waitFor();
  assert.equal(await s.page.getByRole('checkbox').count(), 0, 'today’s pages all stay');
  await s.close();
});

test('if something else goes live meanwhile, the choice closes and says why', async () => {
  const s = await open();
  await s.button('Bring back t-2').click();
  await s.set('world.releases = [past(4, { current: true }), past(3), past(2, { otherDesign: true, note: "Second" })]; dispatchEvent(new Event("focus"))');
  await s.page.getByRole('alert').getByText('Test site has changed since you chose. Look again.').waitFor();
  assert.equal(await s.button('Make a fixed copy for approval').count(), 0);
  assert.equal(await s.focus(), 'Bring back t-2', 'which is still there to look at again');
  await s.button('Close').click(); assert.equal(await s.page.getByText('has changed since you chose').count(), 0);
  assert.equal(await s.focus(), 'Test site serves t-4', 'the button that was pressed has gone');
  await s.close();
});

test('a lost answer is looked up and never sent again', async () => {
  const s = await open();
  await s.set('world.answer = "lost"; world.operation = { status: "unknown" }');
  await s.button('Bring back t-2').click(); await s.button('Make a fixed copy for approval').click();
  await s.page.getByText('may or may not have been made').waitFor();
  assert.equal(await s.button('Make a fixed copy for approval').count(), 0);
  for (const name of ['Bring back t-2', 'Bring back t-1']) assert.equal(await s.button(name).getAttribute('aria-disabled'), 'true');
  await s.button('Bring back t-1').press('Enter'); assert.equal(await s.window('Bring back t-1').count(), 0, 'one question at a time');
  await s.set('world.operation = { status: "applied", candidateId: "c-9" }');
  await s.button('Find out').click();
  await s.page.waitForFunction('world.went === "c-9"');
  assert.equal(await s.get('world.sent.length'), 1);
  await s.close();
});

test('losing access removes the list, and a phone shows all of it', async () => {
  const s = await open('', { width: 390, height: 844 });
  const fits = async () => assert.equal(await s.get('document.documentElement.scrollWidth <= innerWidth && document.querySelector(".wb-body").scrollWidth <= innerWidth'), true);
  await s.page.getByText('Second').waitFor(); await fits(); await shot(s.page, 'history-phone');
  await s.button('Bring back t-1').click(); await fits();
  await s.set('world.releases = null; dispatchEvent(new Event("focus"))');
  await s.page.getByText('You can’t see the releases of Test site.').waitFor();
  assert.equal(await s.page.getByText('Second').count(), 0);
  assert.equal(await s.page.getByText('Please look').count(), 0);
  await s.close();
});

test('a list that takes longer than the pause between two readings still arrives, and an older one never replaces it', async () => {
  const s = await open();
  await s.page.getByRole('heading', { name: 'Test site serves t-3' }).waitFor();
  // The first answer is asked for first, comes last and says less.
  await s.set('world.slow = [1200, 300]; const all = world.releases; world.releases = [past(9, { current: true })]; dispatchEvent(new Event("focus")); world.releases = [past(5, { current: true }), ...all.map(r => ({ ...r, current: false }))]; dispatchEvent(new Event("focus"))');
  await s.page.getByRole('heading', { name: 'Test site serves t-5' }).waitFor();
  await s.page.waitForTimeout(1300);
  assert.equal(await s.page.getByRole('heading', { name: 'Test site serves t-9' }).count(), 0);
  // Asked every quarter second, answered after a second. Waiting for the last one to answer would never end.
  await s.set('world.slow = Array(40).fill(1000); world.releases = [past(6, { current: true })]; window.every = setInterval(() => dispatchEvent(new Event("focus")), 250)');
  await s.page.getByRole('heading', { name: 'Test site serves t-6' }).waitFor({ timeout: 3000 });
  await s.set('clearInterval(every)');
  await s.close();
});

test('once it is known that no copy was made, the window is back with what they wrote, and Cancel leaves the keyboard somewhere', async () => {
  const s = await open(), note = s.page.getByRole('textbox', { name: 'Note for the reviewer (optional)' });
  await s.set('world.answer = "lost"; world.operation = { status: "unknown" }');
  await s.button('Bring back t-2').click(); await note.fill('The dates were right'); await s.button('Make a fixed copy for approval').click();
  await s.page.getByText('may or may not have been made').waitFor(); await shot(s.page, 'history-lost');
  await s.set('world.operation = { status: "not-applied" }');
  await s.button('Find out').press('Enter');
  await s.window('Bring back t-2').getByRole('alert').getByText('The copy wasn’t made.').waitFor();
  assert.equal(await note.inputValue(), 'The dates were right');
  await s.page.keyboard.press('Escape'); await s.window('Bring back t-2').waitFor({ state: 'detached' });
  assert.equal(await s.focus(), 'Test site serves t-3', 'Find out has gone');
  await s.close();
});

test('starting again keeps the values and the page design, and is offered only to someone who can', async () => {
  let s = await open('?copy');
  await s.button('Start again from t-3').click();
  assert.deepEqual(await s.get('world.again'), { changes: [{ recordId: 'tides', fieldId: 'opens', value: '2027-02-12' }], design: 'd2' });
  await s.set('world.copy.included = []; copy.refresh()');
  await s.page.getByText('tick the new page design').waitFor(); // Nothing to carry over, so it says where to go.
  await s.close();
  s = await open('?copy-reader');
  await s.page.getByText('Someone who prepares releases can make one.').waitFor();
  assert.equal(await s.button('Start again from t-3').count(), 0);
  await s.close();

  s = await open('?again');
  const box = s.page.getByRole('checkbox', { name: 'Use the new page design' });
  await s.button('Send 2 changes for approval').waitFor();
  assert.equal(await box.isChecked(), true);
  await s.page.getByText('Closes has a change that isn’t saved to the draft yet').waitFor();
  await s.set('world.design = "d3"; again()'); // Not the one that copy had.
  await s.button('Send 1 change for approval').waitFor();
  assert.equal(await box.isChecked(), false);
  await s.page.getByText('It has changed again since the copy you started from.').waitFor();
  await s.close();
});

test('a lost answer is asked about again by itself, without taking the keyboard', async () => {
  const s = await open('?copy');
  await s.set('world.copy.serving = world.copy.base; world.kept = JSON.stringify({ what: "approve", operationId: "o-1" }); world.operation = { status: "unknown" }; copy.open()');
  const ask = s.button('Find out'); await ask.focus();
  const before = await s.get('world.asked');
  await s.set('copy.look()'); await s.page.waitForFunction(`world.asked > ${before}`);
  assert.equal(await s.focus(), 'Find out');
  await s.set('world.copy.approval = { by: "Kit", at: "2026-12-24T11:00:00Z" }; world.operation = { status: "applied", candidateId: "c-7" }; copy.look()');
  await s.page.getByRole('heading', { name: 'Approved, not published' }).waitFor();
  assert.equal(await s.get('world.sent.length'), 0);
  await s.close();
});

test('answers that never come are said to be missing, although newer ones have been asked for', async () => {
  const s = await open();
  await s.page.getByRole('heading', { name: 'Test site serves t-3' }).waitFor();
  // The first fails at about 900 ms. Newer ones are still out then, and would say so at 5400 ms at the earliest.
  await s.set('world.slow = [-700, -5000, -5000, -5000]; let n = 0; const every = setInterval(() => { dispatchEvent(new Event("focus")); if (++n === 4) clearInterval(every); }, 200)');
  await s.page.getByRole('alert').getByText('Can’t read what Test site has served. What you see may be out of date.').waitFor({ timeout: 3000 });
  await s.close();
});
