import { test } from 'node:test';
import assert from 'node:assert/strict';
import { example, open as openExample, shot, sign, state, stored, type Page } from './open.ts';
import { moved } from './still.ts';

/** A date, a choice or a picture isn’t printed as it is stored. Its own field comes up beside it, above the page, and nothing moves. */
async function open(size?: { width: number; height: number }, more?: object) {
  const at = await openExample(size, more), { page, frame } = at;
  const dates = frame.locator('[data-wb-occurrence^="dates:"]'), panel = page.locator('.wb-above');
  const box = async (l: any) => { const b = await l.boundingBox(); return { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height }; };
  return {
    ...at, dates, panel, box, artist: frame.locator('[data-wb-occurrence^="artist:"]'), cover: frame.locator('[data-wb-occurrence^="cover:"]'), end: (id: string) => dates.locator(`[data-wb-part=${id}]`),
    into: (id: string) => page.waitForFunction((id: string) => (globalThis as any).document.activeElement?.closest(`.wb-above [data-field=${id}]`), id),
    side: (id: string) => page.locator(`.wb-fields [data-field=${id}]`),
    apart: async (one: any, other: any) => { const a = await box(one), b = await box(other); return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top; },
    close: async () => { assert.deepEqual(at.errors, []); await at.close(); },
  };
}
const said = async (page: Page, name: string) => page.getByRole('textbox', { name, exact: true }).count();

test('a click on a date brings up both ends of its range beside it, starting at the one clicked, and nothing moves', async () => {
  const { page, frame, dates, panel, end, into, side, box, apart, close } = await open();
  assert.deepEqual(await moved(page, async () => { await end('closes').click(); await into('closes'); }), []);
  assert.equal(await panel.getAttribute('role'), 'dialog'); assert.equal(await panel.getAttribute('aria-label'), 'Opens, Closes');
  assert.deepEqual(await panel.locator('[data-field]').evaluateAll((all: any[]) => all.map(e => e.dataset.field)), ['opens', 'closes']);
  assert.ok(await apart(panel, dates), 'it doesn’t cover the dates'); assert.equal(await said(page, 'Closes'), 1, 'the one at the side isn’t read out as well');
  await shot(page, 'above-dates');
  const edge = (await box(panel)); await page.mouse.click(edge.left + 4, edge.top + 4); await panel.and(page.locator(':focus')).waitFor(); await end('closes').click(); await into('closes'); // A press on an empty spot in it doesn’t close it.
  await page.keyboard.type('11 apr 2027'); await page.keyboard.press('Enter'); await dates.getByText('11 April 2027').waitFor(); await state(page, 'Saved');
  assert.equal(await side('closes').locator('input').inputValue(), 'Sun 11 Apr 2027'); assert.equal((await stored()).at(-1)!.body.closes, '2027-04-11');
  await page.keyboard.press('Shift+Tab'); // From the box to what is before it: the other date.
  await into('opens'); await page.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' });
  await end('opens').and(frame.locator(':focus')).waitFor(); assert.equal(await said(page, 'Closes'), 1);
  await close();
});

test('its calendar opens over it, and choosing a day there keeps the rest', async () => {
  const { page, panel, dates, end, into, close } = await open();
  await end('opens').click(); await into('opens'); await panel.getByRole('button', { name: 'Choose Opens from a calendar' }).click();
  await page.getByRole('dialog', { name: /^Opens: / }).getByRole('button', { name: /12 Feb/ }).click(); await dates.getByText('12 February').waitFor(); await into('opens');
  await page.getByRole('button', { name: 'Choose Opens from a calendar' }).click(); await page.keyboard.press('Escape'); assert.equal(await panel.count(), 1, 'Escape closes the calendar first');
  await page.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' }); await close();
});

test('a half-typed date goes with the person, from the side to the page and back', async () => {
  const { page, panel, end, into, side, frame, dates, close } = await open();
  await side('opens').locator('input').fill('12 f'); await end('opens').click(); await into('opens'); assert.equal(await panel.locator('[data-field=opens] input').inputValue(), '12 f');
  await page.keyboard.press('End'); await page.keyboard.type('eb'); assert.equal(await side('opens').locator('input').inputValue(), '12 feb');
  await page.getByRole('heading', { name: 'Tides', level: 1 }).click(); await panel.waitFor({ state: 'detached' }); // A press elsewhere uses a date that is one.
  await dates.getByText('12 February').waitFor(); assert.equal(await side('opens').locator('input').inputValue(), 'Fri 12 Feb 2027');
  await end('opens').click(); await into('opens'); await page.keyboard.type('12 fxb'); await frame.locator('h1').click(); await panel.waitFor({ state: 'detached' });
  await frame.locator('h1[contenteditable]').waitFor(); // One click, even while something is open beside another part.
  assert.equal(await side('opens').locator('input').inputValue(), '12 fxb', 'one that isn’t a date stays to be put right'); await sign(page, 'opens', /^Not saved\./);
  await close();
  const small = await open({ width: 1024, height: 768 }); await small.end('opens').click(); await small.into('opens'); await small.page.keyboard.type('12 fe'); await small.page.setViewportSize({ width: 1440, height: 900 });
  await small.panel.waitFor({ state: 'detached' }); assert.equal(await small.side('opens').locator('input').inputValue(), '12 fe', 'nor does a window of another size lose it'); await small.close();
});

test('a choice is made beside where the page prints it', async () => {
  const { page, artist, panel, into, apart, side, frame, close } = await open();
  await artist.click(); await into('artist'); assert.ok(await apart(panel, artist)); assert.equal(await page.getByRole('combobox', { name: 'Artist' }).count(), 1);
  await panel.getByRole('combobox', { name: 'Artist' }).selectOption('sam-ray'); await artist.getByText('Sam Ray').waitFor(); assert.equal(await side('artist').locator('select').inputValue(), 'sam-ray');
  await shot(page, 'above-choice');
  await side('title').locator('input').click(); await panel.waitFor({ state: 'detached' }); assert.equal(await page.evaluate('document.activeElement.closest("[data-field]").dataset.field'), 'title');
  await artist.press('Enter'); await into('artist'); await frame.locator('body').click({ position: { x: 5, y: 5 } }); await panel.waitFor({ state: 'detached' });
  await close();
});

test('a picture is framed with the page in sight', async () => {
  const { page, cover, panel, into, apart, frame, close } = await open();
  await cover.click(); await into('cover'); assert.ok(await apart(panel, cover), 'the picture isn’t covered');
  const place = async () => JSON.stringify(await panel.boundingBox()), was = await place();
  await panel.getByRole('slider', { name: 'Zoom' }).focus(); await page.keyboard.press('PageUp'); await page.keyboard.press('PageUp');
  await page.waitForFunction(() => Number((globalThis as any).document.querySelector('.wb-fields [data-field=cover] input[type=range]').value) > 100);
  await frame.locator('[data-wb-occurrence^="cover:"] img[style*="scale"], [data-wb-occurrence^="cover:"][style*="scale"], [data-wb-occurrence^="cover:"] [style*="scale"]').first().waitFor(); assert.equal(await place(), was, 'and it stays put meanwhile');
  await shot(page, 'above-cover'); await page.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' }); await close();
});

test('it stays beside its part of the page while the page scrolls, and inside the window when that part has gone', async () => {
  const { page, panel, dates, into, end, box, close } = await open({ width: 1100, height: 520 });
  await end('opens').click(); await into('opens'); const gap = async () => { const p = await box(panel), d = await box(dates); return [Math.round(p.left - d.left), Math.round(p.top - d.top)]; };
  const before = await gap(), at = await box(dates); await page.mouse.move(at.left + 5, at.top + 5); await page.mouse.wheel(0, 20); await page.waitForTimeout(300);
  assert.notDeepEqual(await box(dates), at, 'it scrolled'); assert.deepEqual(await gap(), before);
  await page.mouse.wheel(0, 3000); await page.waitForTimeout(300); const p = await box(panel);
  assert.ok(p.left >= 0 && p.top >= 0 && p.right <= 1100 && p.bottom <= 520, JSON.stringify(p)); await close();
});

test('one press goes straight to the same date at the side, to its calendar, or to another part of the page, and Tab goes on from either end', async () => {
  const { page, panel, dates, end, into, artist, side, close } = await open(), beside = (id: string) => page.waitForFunction((id: string) => (globalThis as any).document.activeElement?.closest(`.wb-fields [data-field=${id}]`), id);
  await end('opens').click(); await into('opens'); await side('opens').locator('input').click(); await panel.waitFor({ state: 'detached' }); await beside('opens');
  await end('opens').click(); await into('opens'); await page.keyboard.type('12 feb'); await side('opens').locator('button[aria-haspopup]').click(); await page.getByRole('dialog', { name: /^Opens: February 2027/ }).waitFor(); await dates.getByText('12 February').waitFor();
  assert.equal(await side('opens').locator('input').inputValue(), 'Fri 12 Feb 2027'); await page.keyboard.press('Escape');
  await end('opens').click(); await into('opens'); await artist.click(); await into('artist'); assert.equal(await panel.locator('[data-field]').count(), 1);
  await panel.locator('button').last().focus(); await page.keyboard.press('Tab'); await panel.waitFor({ state: 'detached' }); assert.ok(await page.evaluate('!!document.activeElement.closest(".wb-page, .wb-fields") && document.activeElement !== document.body'));
  await close();
});

test('a picture’s description and framing come back with it, wherever each was chosen', async () => {
  const { page, cover, panel, into, side, close } = await open(), alt = 'Description for people who can’t see it';
  const list = side('cover').locator('select'), first = await list.inputValue(), other = await list.locator('option').evaluateAll((all: any[], first: string) => all.map(o => o.value).find(v => v && v !== first), first);
  await cover.click(); await into('cover'); await panel.getByLabel(alt).fill('Lines I described here.'); await panel.locator('select').selectOption(other); await page.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' });
  await list.selectOption(first); assert.equal(await side('cover').getByLabel(alt).inputValue(), 'Lines I described here.');
  await list.selectOption(other); await cover.click(); await into('cover'); await panel.locator('select').selectOption(first); assert.equal(await panel.getByLabel(alt).inputValue(), 'Lines I described here.');
  await close();
});

test('its menu works from there, and the keyboard has a place when something else on screen changes', async () => {
  const { page, panel, dates, end, into, close } = await open(), beside = (id: string) => page.waitForFunction((id: string) => (globalThis as any).document.activeElement?.closest(`.wb-fields [data-field=${id}]`), id);
  await end('opens').click(); await into('opens'); await page.keyboard.type('12 feb'); await page.keyboard.press('Enter'); await dates.getByText('12 February').waitFor(); await state(page, 'Saved');
  await panel.getByRole('button', { name: 'More for Opens' }).click(); await page.getByRole('button', { name: 'Undo my change' }).click(); await dates.getByText('5 February').waitFor(); await into('opens');
  await panel.getByRole('button', { name: 'More for Opens' }).click(); await page.getByRole('button', { name: /^Show it on / }).first().click(); await panel.waitFor({ state: 'detached' }); await beside('opens');
  await page.getByLabel('Page to show').selectOption('/exhibitions/tides'); await end('opens').click(); await into('opens'); await page.setViewportSize({ width: 1024, height: 768 }); await panel.waitFor({ state: 'detached' });
  await page.waitForFunction(() => (globalThis as any).document.activeElement !== (globalThis as any).document.body); await close();
});

test('a change of access or by someone else arrives there as at the side', async () => {
  const { page, panel, end, into, close } = await open();
  await end('opens').click(); await into('opens'); await example('example/access', { access: 'read' }); await panel.locator('[data-field=opens][data-locked]').waitFor({ timeout: 15_000 });
  assert.ok(await page.evaluate('!!document.activeElement.closest(".wb-above")'), 'the keyboard stays there'); await page.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' }); await close();
});

test('at actual size it follows the page sideways, and an open calendar goes along', async () => {
  const { page, panel, end, into, box, close } = await open({ width: 1100, height: 620 });
  await page.getByRole('button', { name: 'More for this exhibition' }).click(); await page.getByRole('button', { name: 'Show at actual size' }).click(); await page.waitForTimeout(400);
  await end('opens').click(); await into('opens'); await panel.getByRole('button', { name: 'Choose Opens from a calendar' }).click(); const days = page.locator('.wb-calendar'); await days.waitFor();
  const one = await box(panel); await page.locator('.wb-preview').evaluate((e: any) => e.scrollBy(300, 0)); await page.waitForTimeout(300); assert.notEqual((await box(panel)).left, one.left, 'it moved');
  assert.ok(Math.abs((await box(days)).left - (await box(panel.locator('[data-field=opens] .wb-date'))).left) < 2, 'the calendar is under its date'); await close();
});

test('what is chosen on the page stays chosen at phone width and back', async () => {
  const { page, panel, dates, end, into, close } = await open(), on = async () => { await page.waitForTimeout(400); return [await dates.getAttribute('data-wb-on'), await end('closes').getAttribute('data-wb-on')]; };
  await end('closes').click(); await into('closes'); await page.getByRole('button', { name: 'Phone', exact: true }).click(); await panel.waitFor({ state: 'detached' }); assert.deepEqual(await on(), ['', '']);
  await page.getByRole('button', { name: 'Desktop', exact: true }).click(); assert.deepEqual(await on(), ['', '']);
  await end('opens').click(); await into('opens'); await close();
});

test('on a phone, for someone who may only look, and on a served page it is as it was', async () => {
  const small = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  await small.end('opens').tap(); await small.page.getByRole('button', { name: 'Done' }).waitFor(); assert.equal(await small.panel.count(), 0); await small.page.waitForFunction(() => (globalThis as any).document.activeElement?.closest('.wb-fields [data-field=opens]')); await small.close();
  const served = await open(); await served.page.getByRole('button', { name: 'More for this exhibition' }).click(); await served.page.getByRole('button', { name: /^Show what .* serves$/ }).click(); await served.page.locator('.wb-tools .wb-state').getByText(/, /).waitFor();
  await served.end('opens').click(); await served.page.waitForFunction(() => (globalThis as any).document.activeElement?.closest('.wb-fields [data-field=opens]')); assert.equal(await served.panel.count(), 0); await served.close();
  const looking = await open(); await example('example/access', { access: 'read' }); await looking.page.waitForFunction(() => (globalThis as any).document.querySelector('.wb-fields [data-field=opens][data-locked]'), null, { timeout: 15_000 });
  await looking.end('opens').click(); await looking.into('opens'); assert.equal(await looking.panel.locator('input').first().getAttribute('readonly'), ''); await looking.close();
});
