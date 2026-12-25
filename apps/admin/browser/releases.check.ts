import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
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
    set: (change: string) => page.evaluate(change), get: (what: string) => page.evaluate(what), focus: () => page.evaluate('document.activeElement.textContent') };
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

test('a copy that takes a page away is made only once someone agrees to exactly that page', async () => {
  const s = await open('?review'), send = s.button('Send 1 change for approval'), dialog = s.page.getByRole('dialog', { name: 'Take this page off Test site?' });
  await s.page.getByRole('checkbox', { name: 'Use the new page design' }).check();
  await s.set('world.answer = { status: "changed", message: "This takes /about off Test site. Look again and agree to that first.", removes: [{ path: "/about", label: "About" }] }');
  assert.deepEqual(await moved(s.page, async () => { await send.press('Enter'); await dialog.getByText('/about').waitFor(); }), []);
  assert.equal(await s.focus(), 'Cancel', 'pressing again by mistake takes nothing away');
  await s.page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' }); assert.match(await s.focus(), /Send 1$/, 'where it was opened from');
  assert.deepEqual(await s.get('world.sent.map(r => "removes" in r)'), [false]); assert.equal(await s.page.getByRole('alert').count(), 0);
  await send.click(); await s.set('world.answer = { status: "frozen", candidateId: "c-9" }');
  await dialog.getByRole('button', { name: 'Send without it' }).click(); await s.page.waitForFunction('world.went === "c-9"');
  const [, before, agreed] = await s.get('world.sent') as { removes?: string[]; operationId: string }[]; assert.deepEqual(agreed!.removes, ['/about']); assert.notEqual(agreed!.operationId, before!.operationId, 'it is another request');
  await s.close();
  const one = await open('?review-alone'), both = one.page.getByRole('dialog', { name: 'Take 2 pages off Test site?' });
  await one.page.getByRole('checkbox', { name: 'Use the new page design' }).check();
  await one.set('world.answer = { status: "changed", message: "", removes: [{ path: "/about", label: "About" }, { path: "/visit", label: "Visit" }] }');
  await one.button('Publish 1 change to Test site').click(); await both.getByRole('button', { name: 'Publish without them' }).click(); await both.waitFor(); // The same answer again asks again.
  await one.set('world.answer.removes.pop()'); await both.getByRole('button', { name: 'Publish without them' }).click();
  await one.page.getByRole('dialog', { name: 'Take this page off Test site?' }).getByRole('button', { name: 'Publish without it' }).waitFor();
  await one.close();
});

test('a link to someone who isn’t out yet asks for the name too, in the site’s own words', async () => {
  const s = await open('?linked'), maker = s.page.getByRole('region', { name: 'Maker: Iris Calloway' });
  assert.equal(await s.page.getByRole('region', { name: 'Tides' }).getByRole('checkbox', { name: 'Made by' }).isChecked(), true, 'a field the screen’s own schema doesn’t have');
  await s.page.getByText('Tides: Iris Calloway isn’t on Test site yet. Tick that name too, or leave Made by out.', { exact: true }).waitFor(); // In words, and which entry it is about.
  await s.page.getByRole('region', { name: 'Tides' }).getByText('Look at Made by first', { exact: true }).waitFor();
  assert.equal(await s.button('Send 1 change for approval').getAttribute('aria-disabled'), 'true');
  assert.equal(await maker.getByText('Every page that shows this name changes with it.').count(), 0, 'no page has it yet');
  // One press, or the tick on the name itself.
  await s.button('Include Maker: Iris Calloway too').press('Enter');
  assert.equal(await s.page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Send for approval', 'the button has gone, and the keyboard is beside Send');
  await s.button('Show changes in Maker: Iris Calloway').click();
  assert.equal(await maker.getByRole('checkbox', { name: 'Full name' }).isChecked(), true);
  await maker.getByRole('checkbox', { name: 'Full name' }).uncheck(); await s.button('Include Maker: Iris Calloway too').waitFor();
  await maker.getByRole('checkbox', { name: 'Full name' }).check();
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
  assert.equal(await s.page.getByRole('link', { name: 'Open copy c-7' }).getAttribute('href'), '#/releases/c-7');
  await s.page.getByText(/^Jo made it, .*2 changes\. “Please look”$/).waitFor();
  assert.equal(await s.page.getByText('Served now', { exact: true }).count(), 1);
  assert.equal(await s.page.getByRole('button', { name: /Bring back/ }).count(), 0, 'someone who can’t prepare isn’t offered it');
  await s.close();
});

test('going back is chosen by keyboard, and pages it takes away have to be agreed to', async () => {
  const s = await open();
  await s.button('Bring back t-1').press('Enter');
  await s.page.getByRole('dialog', { name: 'Bring back t-1' }).waitFor(); assert.equal(await s.get('!!document.activeElement.closest("dialog")'), true, 'the keyboard moves to what opened');
  const make = s.button('Make a fixed copy for approval');
  await s.page.getByText('/exhibitions/banks').waitFor();
  assert.equal(await make.getAttribute('aria-disabled'), 'true');
  await make.press('Enter'); assert.equal(await s.get('world.sent.length'), 0);
  await s.page.getByRole('checkbox', { name: 'Take this page off Test site' }).check();
  await make.click();
  await s.page.waitForFunction('world.went === "c-9"');
  const { operationId, ...sent } = await s.get('world.sent[0]');
  assert.deepEqual(sent, { destinationId: 'test', expectedGeneration: 3, releaseId: 't-1', part: 'all', removes: ['/exhibitions/banks'], note: '' });
  assert.match(operationId, /.{30}/);
  await s.button('Cancel').click();
  assert.equal(await s.get('document.activeElement.getAttribute("aria-label")'), 'Bring back t-1', 'and back to what opened it');
  await s.button('More for t-2').click(); await s.button('Use only the page design of t-2').click();
  assert.equal(await s.page.getByRole('checkbox').count(), 0, 'today’s pages all stay');
  await s.close();
});

test('if something else goes live meanwhile, the choice closes and says why', async () => {
  const s = await open();
  await s.button('Bring back t-2').click();
  await s.set('world.releases = [past(4, { current: true }), past(3), past(2, { otherDesign: true, note: "Second" })]; dispatchEvent(new Event("focus"))');
  await s.page.locator('.wb-notice').getByText('Test site has changed since you chose. Look again.').waitFor();
  assert.equal(await s.button('Make a fixed copy for approval').count(), 0);
  assert.equal(await s.get('document.activeElement.getAttribute("aria-label")'), 'Bring back t-2'); await s.button('OK').click(); assert.equal(await s.focus(), 'Test site serves t-4');
  await s.close();
});

test('a lost answer is looked up and never sent again', async () => {
  const s = await open();
  await s.set('world.answer = "lost"; world.operation = { status: "unknown" }');
  await s.button('Bring back t-2').click(); await s.button('Make a fixed copy for approval').click();
  await s.page.getByText('may or may not have been made').waitFor();
  assert.equal(await s.page.getByRole('dialog').count(), 0); assert.equal(await s.button('Bring back t-2').isDisabled(), true, 'not a second one meanwhile'); assert.equal(await s.focus(), 'Test site serves t-3');
  await s.set('world.operation = { status: "applied", candidateId: "c-9" }');
  await s.button('Find out').click();
  await s.page.waitForFunction('world.went === "c-9"');
  assert.equal(await s.get('world.sent.length'), 1);
  await s.close();
});

test('a notice that a lost answer takes away hands the keyboard on', async () => {
  const s = await open();
  await s.set('world.until = new Promise(ok => { window.answerNow = ok; }); world.answer = "lost"; world.operation = { status: "unknown" }');
  await s.button('Bring back t-2').click(); await s.button('Make a fixed copy for approval').click();
  await s.set('world.releases = [past(4, { current: true }), past(3), past(2), past(1)]; dispatchEvent(new Event("focus"))');
  await s.button('OK').focus(); assert.equal(await s.focus(), 'OK', 'what they chose has changed, before the answer is in');
  await s.set('answerNow()');
  await s.page.getByText('may or may not have been made').waitFor();
  assert.equal(await s.button('OK').count(), 0); assert.equal(await s.focus(), 'Test site serves t-4');
  await s.close();
});

test('losing access removes the list, and a phone shows all of it', async () => {
  const s = await open('', { width: 390, height: 844 });
  await s.button('Bring back t-1').click();
  assert.equal(await s.get('document.documentElement.scrollWidth <= innerWidth'), true);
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

test('once it is known that no copy was made, the window is back with the note, and closing it leaves the keyboard at the heading', async () => {
  const s = await open(), note = s.page.getByRole('textbox', { name: 'Note for the reviewer (optional)' }), box = s.page.getByRole('dialog', { name: 'Bring back t-2' });
  await s.set('world.answer = "lost"; world.operation = { status: "unknown" }');
  await s.button('Bring back t-2').click(); await note.fill('The dates were right'); await s.button('Make a fixed copy for approval').click();
  await s.page.getByText('may or may not have been made').waitFor(); assert.equal(await box.count(), 0, 'nothing covers the question');
  await s.set('world.operation = { status: "not-applied" }');
  await s.button('Find out').press('Enter');
  await box.getByText('The copy wasn’t made.').waitFor();
  assert.equal(await note.inputValue(), 'The dates were right');
  await s.page.keyboard.press('Escape'); await box.waitFor({ state: 'detached' });
  assert.equal(await s.focus(), 'Test site serves t-3');
  await s.close();
});

test('something else going live while a reply is missing leaves only the question, and then its answer', async () => {
  const s = await open();
  await s.set('world.answer = "slow"; world.operation = { status: "unknown" }');
  await s.button('Bring back t-2').click(); await s.button('Make a fixed copy for approval').click();
  await s.page.getByText('may or may not have been made').waitFor();
  await s.set('world.releases = [past(4, { current: true }), past(3), past(2, { otherDesign: true, note: "Second" })]; dispatchEvent(new Event("focus"))');
  await s.page.getByRole('heading', { name: 'Test site serves t-4' }).waitFor();
  assert.equal(await s.page.getByText('has changed since you chose').count(), 0);
  await s.set('world.operation = { status: "not-applied" }'); await s.button('Find out').press('Enter');
  await s.page.getByText('The copy wasn’t made, because it took too long. Try again.').waitFor();
  assert.equal(await s.page.getByRole('dialog').count(), 0, 'the choice was about t-3'); assert.equal(await s.focus(), 'Test site serves t-4');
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
  await s.page.locator('.wb-notice').getByText('Can’t read what Test site has served. What you see may be out of date.').waitFor({ timeout: 3000 });
  await s.close();
});

/** Both dates of Tides, each given a value of its own to type. */
async function dates(size?: { width: number; height: number }) {
  const s = await open('?rows', size), row = '{ recordId: "tides", recordTitle: "Tides", fieldId: "title", live: "Tide", draft: "Tides", by: ["Ana"] }';
  await s.button('Show changes in Tides').click();
  const other = async (label: string) => { await s.button(`More for ${label}`).click(); await s.button('Send a different date, and keep the draft’s').click(); };
  return { ...s, other, box: (label: string) => s.page.getByRole('textbox', { name: `${label} to send out` }), above: () => s.set(`world.rows = [${row}, ...world.rows]; again()`), send: (words: string | RegExp) => s.page.getByRole('button', { name: words }) };
}

test('a date being typed never becomes another field’s when its row goes', async () => {
  const s = await dates();
  await s.other('Closes'); await s.other('Opens');
  await s.box('Opens').fill('3 mar');
  await s.set('world.rows = world.rows.slice(1); again()');
  await s.box('Opens').waitFor({ state: 'detached' });
  assert.equal(await s.box('Closes').inputValue(), 'Sun 11 Apr 2027');
  await s.button('OK').click(); // Opens is named as taken out.
  await s.button('Send 1 change for approval').click();
  await s.page.waitForFunction('world.went === "c-9"');
  assert.deepEqual(await s.get('world.sent[0].changes'), [{ recordId: 'tides', fieldId: 'closes', value: '2027-04-11' }]);
  await s.close();
});

test('a change that arrives above leaves the typing, the keyboard and an open menu where they were', async () => {
  const s = await dates();
  await s.other('Opens'); await s.box('Opens').fill('3 ma');
  await s.above(); await s.page.getByRole('checkbox', { name: 'Title', exact: true }).waitFor();
  assert.equal(await s.box('Opens').inputValue(), '3 ma');
  assert.equal(await s.get('document.activeElement.value'), '3 ma');
  await s.box('Opens').fill('3 mar'); await s.page.keyboard.press('Enter');
  await s.close();

  const t = await dates();
  await t.page.getByRole('checkbox', { name: 'Opens', exact: true }).focus();
  await t.above(); await t.page.getByRole('checkbox', { name: 'Title', exact: true }).waitFor();
  assert.equal(await t.get('document.activeElement.getAttribute("aria-label")'), 'Opens');
  await t.close();

  const u = await dates();
  await u.button('More for Opens').click(); await u.above(); await u.page.getByRole('checkbox', { name: 'Title', exact: true }).waitFor();
  assert.equal(await u.button('More for Opens').getAttribute('aria-expanded'), 'true');
  assert.equal(await u.button('More for Closes').getAttribute('aria-expanded'), 'false');
  await u.close();
});

test('half a date holds nothing up once its tick is off, whoever took it off', async () => {
  const s = await dates(), whole = s.page.getByRole('checkbox', { name: 'Everything in Tides' });
  await s.other('Opens'); await s.box('Opens').fill('3 ma');
  await s.page.getByText('Finish the date you’re typing first.').waitFor();
  await whole.click(); if (await whole.isChecked()) await whole.click();
  await s.button('Send 0 changes for approval').waitFor();
  await whole.click();
  assert.equal(await s.button('Send 2 changes for approval').getAttribute('aria-disabled'), 'false');
  assert.equal(await s.box('Opens').count(), 0, 'and it is the draft’s date again');
  await s.close();
});

for (const width of [1280, 390, 320]) test(`at ${width}px, reading the changes again moves none of them`, async () => {
  const s = await dates({ width, height: 844 });
  assert.deepEqual((await moved(s.page, async () => {
    await s.set('world.slow = [400]; again()'); await s.button('Compare again').waitFor(); await s.button('Compare again').waitFor({ state: 'detached' });
  })).filter(m => /^(section|div|input|h2|tr|td|th)/.test(m)), []);
  await s.close();
});

test('trying again to read the releases hands the keyboard to the heading once it works', async () => {
  const s = await open();
  await s.page.getByRole('heading', { name: 'Test site serves t-3' }).waitFor();
  await s.set('world.slow = [-1]; dispatchEvent(new Event("focus"))');
  await s.button('Try again').press('Enter');
  await s.button('Try again').waitFor({ state: 'detached' });
  assert.equal(await s.focus(), 'Test site serves t-3');
  await s.close();
});

test('a step whose reply was lost isn’t said to be undone, and a page that goes says what came back', async () => {
  const s = await open('?copy');
  const step = (name: string) => s.page.locator('.wb-setting').filter({ has: s.page.getByText(name, { exact: true }) });
  await s.set('world.copy.serving = world.copy.base; world.copy.approval = { by: "Kit", at: "2026-12-24T11:00:00Z" }; world.copy.removes = [{ path: "/exhibitions/banks", label: "Banks" }]; world.kept = JSON.stringify({ what: "publish", operationId: "o-1" }); world.operation = { status: "unknown" }; copy.open()');
  await step('Publishing to Test site').getByText('Not known', { exact: true }).waitFor();
  await step('Approval').getByText('Done', { exact: true }).waitFor();
  await s.set('world.copy.activation = { releaseId: "t-3", generation: 3, by: "Kit", at: "2026-12-24T12:00:00Z", check: { state: "failed", at: "2026-12-24T12:00:01Z", pages: [{ path: "/exhibitions/banks", result: "different" }, { path: "/media/a.webp", result: "unreachable" }] } }; world.operation = { status: "applied", candidateId: "c-7" }; copy.open()');
  await step('Banks').getByText('Different', { exact: true }).waitFor();
  const others = s.page.getByRole('region', { name: 'Other addresses that don’t match' });
  await others.getByText('/media/a.webp').waitFor(); assert.equal(await others.getByText('/exhibitions/banks').count(), 0);
  await s.close();
});
