import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choose, example, justThis, open, shot, sign, state, stored, visit, unfold } from './open.ts';

/** Framing one use of a picture, by keyboard only. The picture, its description and its other uses stay as they were. */
const phone = { width: 390, height: 844 };
async function framing(size?: { width: number; height: number }) {
  const at = await open(size), { page, frame } = at;
  const cell = page.locator('[data-field=cover]'), group = page.getByRole('group', { name: 'Framing here' });
  const slider = (name: string) => group.getByRole('slider', { name, exact: true }), reset = group.getByRole('button', { name: 'Reset framing' });
  const on = (what: any) => what.evaluate((e: Element) => e === document.activeElement);
  const tabTo = async (what: any) => { for (let i = 0; i < 60; i++) { if (await on(what)) return; await page.keyboard.press('Tab'); } assert.fail('never reached by Tab'); };
  const press = async (key: string, times = 1) => { for (let i = 0; i < times; i++) await page.keyboard.press(key); };
  const cover = async () => (await stored()).at(-1)!.body.cover;
  const settles = async (crop: object | undefined) => { for (let i = 0; ; i++) { const c = await cover(); try { return assert.deepEqual(c.crop, crop); } catch (e) { if (i > 40) throw e; await page.waitForTimeout(100); } } };
  /** The boxes of the picture’s frame, or of the whole picture when it has none, and how it is framed. */
  const drawn = (img: any) => img.evaluate((i: HTMLElement) => {
    const box = (i.closest('.frame') ?? i).getBoundingClientRect(), s = getComputedStyle(i);
    return { w: Math.round(box.width), h: Math.round(box.height), at: s.objectPosition, scale: s.transform === 'none' ? 1 : new DOMMatrix(s.transform).a, origin: i.style.transformOrigin, cut: getComputedStyle(i.parentElement!).overflow };
  });
  if (size) { await page.getByRole('button', { name: /Show fields/ }).focus(); await press('Enter'); }
  await cell.locator('select').focus();
  return { ...at, cell, group, slider, reset, on, tabTo, press, cover, settles, drawn, page1: frame.locator('article img'), thumb: cell.locator('img') };
}

for (const size of [undefined, phone]) test(`a picture is framed, and set back, by keyboard at ${size?.width ?? 1440}px`, async () => {
  const { page, frame, group, slider, reset, on, tabTo, press, cover, settles, drawn, page1, thumb, errors, close } = await framing(size);
  const before = await cover(), whole = await drawn(page1), saves = (await stored()).length;
  assert.ok(!('crop' in before)); assert.equal(await reset.getAttribute('aria-disabled'), 'true');
  assert.deepEqual(await Promise.all(['Zoom', 'Horizontal', 'Vertical'].map(n => slider(n).getAttribute('aria-valuetext'))), ['100%', '50%', '50%']);
  assert.match(await group.innerText(), /The page’s own framing\. The picture stays as it is everywhere else\./);

  await tabTo(slider('Zoom')); await press('PageUp', 2); await press('ArrowRight', 4);
  const zoom = Number(await slider('Zoom').inputValue()); assert.ok(zoom > 110 && zoom < 400, String(zoom));
  await press('Tab'); assert.equal(await on(slider('Horizontal')), true); await press('ArrowLeft', 20);
  await press('Tab'); assert.equal(await on(slider('Vertical')), true); await press('Home');
  const crop = { x: 30, y: 0, zoom };
  await settles(crop); assert.deepEqual(await cover(), { ...before, crop }, 'the picture and its description are as they were');
  assert.ok((await stored()).length - saves <= 4, 'a run of keys is not a run of saves');
  assert.deepEqual(await group.locator('div > span').allInnerTexts(), [`${zoom}%`, '30%', '0%']);
  assert.match(await group.innerText(), /Set for this use only\./);
  const near = (d: any) => ({ ...d, scale: Math.round(d.scale * 100) });
  for (const img of [page1, thumb]) { const d = near(await drawn(img)); assert.deepEqual([d.at, d.scale, d.origin, d.cut], ['30% 0%', zoom, '30% 0%', 'hidden']); }
  const now = await drawn(page1); assert.deepEqual([now.w, now.h], [whole.w, whole.h], 'the frame has the size the whole picture had');
  await group.scrollIntoViewIfNeeded(); await shot(page, `crop-${size?.width ?? 1440}`);
  if (size) for (const n of ['Zoom', 'Horizontal', 'Vertical']) { const r = await slider(n).boundingBox(); assert.ok(r.height >= 44 && r.width >= 100 && r.x >= 0 && r.x + r.width <= size.width, JSON.stringify(r)); }

  // It can still be chosen on the page, and Escape goes back to it.
  await press('Escape'); await frame.locator('.frame[data-wb-occurrence]:focus').waitFor(); assert.equal(await frame.locator('.frame').getAttribute('aria-description'), 'Press Enter to edit Cover image');
  await press('Enter'); await page.waitForFunction(() => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') === 'cover');

  await tabTo(reset); await press('Enter');
  await settles(undefined); assert.deepEqual(await cover(), before); assert.equal(await on(reset), true, 'the keyboard keeps its place');
  assert.deepEqual([await drawn(page1), await frame.locator('.frame').count()], [whole, 0]);
  const settled = (await stored()).length; await press('Enter'); await page.waitForTimeout(700); assert.equal((await stored()).length, settled, 'and a second press has nothing to change');
  assert.deepEqual(errors, []);
  await close();
});

test('the frame on the list card and the page keeps its shape at both widths', async () => {
  const { page, frame, slider, press, tabTo, drawn, settles, close } = await framing();
  await tabTo(slider('Zoom')); await press('End'); await settles({ x: 50, y: 50, zoom: 400 });
  for (const path of ['/exhibitions/tides', '/exhibitions']) {
    await page.getByLabel('Page to show').selectOption(path);
    if (path === '/exhibitions') await frame.getByRole('heading', { name: 'Banks' }).waitFor();
    for (const [fit, width] of [['desktop', 1280], ['phone', 390]] as const) {
      await page.getByRole('group', { name: 'Page size' }).getByRole('button', { name: fit === 'desktop' ? 'Desktop' : 'Phone' }).click(); await page.waitForTimeout(200);
      assert.equal(await frame.locator('html').evaluate((h: Element) => h.ownerDocument.defaultView!.innerWidth), width);
      const d = await drawn(frame.locator('.frame img')); assert.ok(Math.abs(d.w * 5 / 4 - d.h) <= 1, JSON.stringify(d));
      assert.equal(await frame.locator('html').evaluate((h: Element) => h.scrollWidth > h.clientWidth), false, 'nothing spills out');
      if (path === '/exhibitions') { const other = await drawn(frame.locator('li', { hasText: 'Banks' }).locator('img')); assert.deepEqual([d.w, d.h, other.scale], [other.w, other.h, 1], 'the same size as the card beside it, which isn’t framed'); }
      await shot(page, `crop-${path.length > 13 ? 'page' : 'list'}-${fit}`);
    }
  }
  await close();
});

test('framing stays with its own picture, and is there again when that picture is', async () => {
  const { page, cell, slider, press, tabTo, cover, settles, close } = await framing();
  const pick = cell.locator('select'), first = await cover();
  await tabTo(slider('Zoom')); await press('End'); await settles({ x: 50, y: 50, zoom: 400 });
  await pick.selectOption('river-banks'); assert.equal(await slider('Zoom').inputValue(), '100');
  await settles(undefined); assert.deepEqual(await cover(), { asset: 'river-banks' });
  await pick.selectOption(first.asset); assert.equal(await slider('Zoom').inputValue(), '400');
  await settles({ x: 50, y: 50, zoom: 400 }); assert.deepEqual(await cover(), { ...first, crop: { x: 50, y: 50, zoom: 400 } });
  await cell.getByLabel('Description for people who can’t see it').fill('Red water.'); await page.waitForTimeout(800);
  assert.deepEqual(await cover(), { asset: first.asset, alt: 'Red water.', crop: { x: 50, y: 50, zoom: 400 } }, 'and a new description leaves it alone');
  await close();
});

test('the keyboard stays in the field when someone else clears the picture being framed', async () => {
  const { page, cell, slider, tabTo, on, close } = await framing();
  await tabTo(slider('Horizontal'));
  await example('example/edit', { actor: 'Kit', draftId: 'tides', fieldId: 'cover', value: null });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await slider('Horizontal').waitFor({ state: 'detached' });
  assert.equal(await on(cell.locator('select')), true);
  await close();
});

test('framing someone may read but not change is shown and can’t be moved', async () => {
  const { page, slider, reset, press, tabTo, settles, cover, close } = await framing();
  await tabTo(slider('Zoom')); await press('End'); await settles({ x: 50, y: 50, zoom: 400 });
  await example('example/limits', { actor: 'Jo', locked: ['cover'] });
  try {
    await page.reload(); await sign(page, 'cover', /^Locked\./);
    for (const n of ['Zoom', 'Horizontal', 'Vertical']) assert.equal(await slider(n).isDisabled(), true, n);
    assert.deepEqual([await slider('Zoom').inputValue(), await reset.count()], ['400', 0]);
    assert.deepEqual((await cover()).crop, { x: 50, y: 50, zoom: 400 });
  } finally { await example('example/limits', { actor: 'Jo' }); }
  await close();
});

test('two values that differ only in framing are told apart, and settled by keyboard', async () => {
  const { page, slider, press, tabTo, cover, settles, close } = await framing();
  const { asset, alt } = await cover(), both = page.getByRole('group', { name: 'Two values for Cover image' });
  await example('example/latency', { ms: 700 });
  await tabTo(slider('Zoom')); await press('End'); await page.waitForTimeout(600);
  await example('example/latency', { ms: 0 });
  await example('example/edit', { actor: 'Kit', draftId: 'tides', fieldId: 'cover', value: { asset, alt, crop: { x: 10, y: 20, zoom: 150 } } });
  await both.waitFor();
  const words = `tide-lines-red.svg, described as “${alt}”, framed`, tree = await both.ariaSnapshot();
  assert.ok(tree.includes(`${words} 50% across and 50% down at 400% zoom Use yours`), tree);
  assert.ok(tree.includes(`${words} 10% across and 20% down at 150% zoom Keep Kit’s`), tree);
  assert.doesNotMatch(tree, /Nothing here tells/); await shot(page, 'crop-conflict');
  await choose(page, 'Cover image'); await press('Tab'); await press('Enter'); await both.waitFor({ state: 'detached' });
  await settles({ x: 50, y: 50, zoom: 400 }); assert.deepEqual(await cover(), { asset, alt, crop: { x: 50, y: 50, zoom: 400 } });
  await close();
});

test('a visitor gets the framing the preview showed once it is released, and nothing else changes', async () => {
  // Banks, because the example keeps a question open about the cover of Tides.
  const { page, frame, press, tabTo, slider, close } = await framing(), other = await visit('/exhibitions/tides');
  const button = (name: string) => page.getByRole('button', { name, exact: true }), status = (text: string) => page.getByRole('heading', { level: 2, name: text }).waitFor();
  await page.getByRole('link', { name: 'Exhibitions' }).first().click(); await page.getByRole('link', { name: /^Banks/ }).click();
  await frame.locator('img[alt="Two dark lines above a green bank."]').waitFor();
  await tabTo(slider('Zoom')); await press('End'); await tabTo(slider('Vertical')); await press('Home');
  await state(page, 'Saved');
  const style = 'object-position:50% 0%;transform:scale(4);transform-origin:50% 0%';
  assert.ok(!(await visit('/exhibitions/banks')).includes('class="frame"'), 'a draft is not a release');
  await justThis(page, 'Cover image'); await unfold(page);
  await page.getByText(/framed 50% across and 0% down at 400% zoom/).first().waitFor();
  await button('Send 1 change for approval').press('Enter'); await status('Waiting for approval');
  await example('example/actor', { name: 'Kit' }); await page.reload();
  assert.equal(await frame.locator('.frame img').getAttribute('style'), style, 'the reviewer sees it');
  await button('Approve this copy for Test site').press('Enter'); await status('Approved, not published');
  await button('Publish to Test site').press('Enter'); await status('Published and checked');
  assert.ok((await visit('/exhibitions/banks')).includes(`<span class="frame"><img style="${style}"`));
  assert.equal(await visit('/exhibitions/tides'), other);
  await close();
});
