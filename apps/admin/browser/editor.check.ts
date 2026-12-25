import { test } from 'node:test';
import assert from 'node:assert/strict';
import { example, more, open, says, shot, sign, state, stored } from './open.ts';
import { moved } from './still.ts';

const opens = (page: any) => page.getByRole('textbox', { name: 'Opens', exact: true });
const focused = (page: any) => page.evaluate(() => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') ?? document.activeElement?.tagName);

test('correct a date from the page with the keyboard only', async () => {
  const { page, frame, errors, close } = await open();
  const dates = frame.locator('[data-wb-occurrence^="dates:"]');
  await dates.focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await page.keyboard.type('12 feb');
  await page.getByRole('dialog', { name: 'Opens, Closes' }).getByText('Fri 12 Feb 2027. Enter to use it.').waitFor();
  await state(page, 'Not saved');
  await page.keyboard.press('Enter');
  await frame.getByText('12 February').waitFor();
  await state(page, 'Saved');
  await shot(page, 'page');
  // Its menu says where it stands, by keyboard too: it is the next stop after the field and its calendar.
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  await page.getByRole('group', { name: 'Opens', exact: true }).getByText('Test site has Fri 5 Feb 2027. Last changed by Jo. Undo puts back Fri 5 Feb 2027.', { exact: false }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Undo my change');
  await page.keyboard.press('Escape'); assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'More for Opens');
  await opens(page).focus();
  await page.keyboard.press('Escape');
  await frame.locator('[data-wb-occurrence^="dates:"] [data-wb-part=opens]:focus').waitFor();
  assert.equal((await stored()).at(-1)!.body.opens, '2027-02-12');
  assert.deepEqual(errors, []);
  await close();
});

test('clicking either end of a range opens that field, whichever order the page prints', async () => {
  const { page, frame, close } = await open();
  await frame.locator('[data-wb-occurrence^="dates:"] [data-wb-part=closes]').click();
  await page.waitForFunction(() => document.activeElement?.closest('[data-field=closes]'));
  await page.getByLabel('Page to show').selectOption('/exhibitions');
  // Banks prints the same opening date; only Tides is mapped to this record.
  await frame.locator('[data-wb-occurrence^="card-dates:tides"] [data-wb-part=opens]').click();
  await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await frame.locator('[data-wb-occurrence^="card-dates:tides"]').getByText('12 February').waitFor();
  assert.match(await frame.locator('li', { hasText: 'Banks' }).innerText(), /5 February/);
  await close();
});

test('selecting a page area works with the fields hidden', async () => {
  const { page, frame, close } = await open();
  await (await more(page, 'this exhibition')).getByRole('button', { name: 'Hide fields' }).click();
  assert.equal(await opens(page).isVisible(), false);
  await frame.locator('[data-wb-part=opens]').click();
  await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await close();
});

test('P toggles the fields but never while typing', async () => {
  const { page, close } = await open();
  const title = page.getByRole('textbox', { name: 'Title' });
  await title.click(); await page.keyboard.press('End'); await page.keyboard.type('p');
  assert.equal(await title.inputValue(), 'Tidesp');
  await page.getByRole('button', { name: 'More for this exhibition' }).focus();
  await page.keyboard.press('p');
  await title.waitFor({ state: 'hidden' });
  await page.keyboard.press('p');
  await title.waitFor();
  await close();
});

test('the key for the sidebar works from the page too, and never while typing', async () => {
  const { page, frame, close } = await open(), width = () => page.evaluate(() => Math.round(document.querySelector('.wb-side')!.getBoundingClientRect().width));
  await frame.locator('[data-wb-part=opens]').focus(); await page.keyboard.press('['); await page.waitForFunction(() => document.querySelector('.wb-app[data-icons]')); assert.equal(await width(), 52);
  await page.keyboard.press('['); await page.waitForFunction(() => !document.querySelector('.wb-app[data-icons]')); assert.equal(await width(), 232);
  const title = page.getByRole('textbox', { name: 'Title' }); await title.click(); await page.keyboard.press('End'); await page.keyboard.type('['); assert.equal(await title.inputValue(), 'Tides['); assert.equal(await width(), 232);
  await close();
});

test('the calendar works by keyboard and returns focus', async () => {
  const { page, close } = await open();
  await opens(page).click(); await page.keyboard.press('ArrowDown');
  const calendar = page.getByRole('dialog', { name: /Opens/ });
  await calendar.getByRole('button', { name: 'Friday 5 Feb 2027' }).waitFor();
  await shot(page, 'calendar');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('PageDown'); await page.keyboard.press('PageUp');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Friday 12 Feb 2027');
  await page.keyboard.press('Enter');
  assert.equal(await focused(page), 'opens');
  assert.equal(await opens(page).inputValue(), 'Fri 12 Feb 2027');
  await page.keyboard.press('ArrowDown'); await calendar.waitFor(); await page.keyboard.press('Escape');
  await calendar.waitFor({ state: 'detached' });
  assert.equal(await focused(page), 'opens');
  await close();
});

test('a date that makes no sense is not saved and says so', async () => {
  const { page, close } = await open();
  await opens(page).fill('31 feb'); await page.keyboard.press('Tab');
  await page.getByRole('alert').getByText(/There is no 31 February/).waitFor();
  await state(page, 'Not saved');
  assert.equal((await stored()).length, 2);
  await (await more(page, 'this exhibition')).getByRole('button', { name: 'Put the fields first' }).click();
  assert.equal(await opens(page).inputValue(), '31 feb');
  await opens(page).focus(); await page.keyboard.press('Escape');
  assert.equal(await opens(page).inputValue(), 'Fri 5 Feb 2027');
  await state(page, 'Saved');
  await close();
});

test('typing during a slow save is kept', async () => {
  const { page, close } = await open();
  await example('example/latency', { ms: 700 });
  const title = page.getByRole('textbox', { name: 'Title' });
  await title.fill('Tides one'); await page.waitForTimeout(650); // It is on its way, and has no answer yet.
  await state(page, 'Saving');
  await title.fill('Tides one and two');
  await state(page, 'Saved');
  assert.equal(await title.inputValue(), 'Tides one and two');
  assert.deepEqual((await stored()).slice(2).map(e => e.body.title), ['Tides one', 'Tides one and two']);
  await close();
});

test('a lost reply is settled without applying the edit twice', async () => {
  const { page, close } = await open();
  await example('example/fault', { fault: 'lose-reply' });
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await says(page, 'No answer from the server');
  await state(page, 'Saved');
  assert.equal((await stored()).length, 3);
  await close();
});

test('disconnected work survives a reload and is sent once', async () => {
  const { page, close } = await open();
  await example('example/offline', { on: true });
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await says(page, 'No answer from the server');
  await page.getByText(/may or may not have arrived/).waitFor();
  await shot(page, 'no-answer');
  page.on('dialog', (d: any) => d.accept());
  await page.reload();
  await says(page, 'Can’t open the draft');
  await page.getByRole('button', { name: 'Try again' }).click(); // Still nothing there. It then asks again by itself.
  await says(page, 'Can’t open the draft');
  await example('example/offline', { on: false });
  await state(page, 'Saved');
  assert.equal(await opens(page).inputValue(), 'Fri 12 Feb 2027');
  assert.equal((await stored()).length, 3);
  await close();
});

test('two values for one date stop for a choice', async () => {
  const { page, close } = await open();
  await opens(page).fill('12 feb');
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' });
  await page.keyboard.press('Enter');
  const choice = page.getByRole('group', { name: 'Two values for Opens' });
  await choice.waitFor();
  await says(page, 'Opens has two values.');
  await shot(page, 'two-values');
  assert.equal((await stored()).at(-1)!.body.opens, '2027-02-19');
  await choice.getByRole('button', { name: /Use yours/ }).focus(); await page.keyboard.press('Enter');
  await state(page, 'Saved');
  assert.equal((await stored()).at(-1)!.body.opens, '2027-02-12');
  assert.equal(await focused(page), 'opens', 'focus stays with the field');
  await close();
});

test('text being typed when a conflict appears is still there after choosing', async () => {
  const { page, close } = await open();
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' });
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await opens(page).fill('13 f');
  await page.getByRole('button', { name: /Use yours/ }).click();
  assert.equal(await opens(page).inputValue(), '13 f');
  await state(page, 'Not saved');
  await page.keyboard.press('Escape');
  await state(page, 'Saved');
  await close();
});

test('half-typed text survives leaving by a link and coming back', async () => {
  const { page, close } = await open();
  await opens(page).fill('31 feb'); await page.keyboard.press('Tab');
  await page.getByRole('navigation', { name: 'Where you are' }).getByRole('link').click();
  await page.getByRole('link', { name: /Tides/ }).click();
  await opens(page).waitFor();
  assert.equal(await opens(page).inputValue(), '31 feb');
  await state(page, 'Not saved');
  await close();
});

test('nothing is claimed about differences or the served site before it is known', async () => {
  const { page, close } = await open();
  await page.route('**/api/served', async (r: any) => { await new Promise(go => setTimeout(go, 1200)); await r.continue(); });
  await page.reload();
  await opens(page).click();
  await says(page, 'Reading what is served');
  assert.doesNotMatch(await page.locator('body').innerText(), /Can’t read what|differ from/);
  await says(page, 'serves t-1');
  await page.unroute('**/api/served');
  await example('example/offline', { on: true });
  await page.reload();
  await says(page, 'Can’t open the draft');
  await page.getByText('Any unsent work kept in this tab will come back').waitFor();
  await says(page, 'serves t-1');
  assert.doesNotMatch(await page.locator('body').innerText(), /differ from/);
  await close();
});

test('an unknown address in the example goes to the list', async () => {
  const { page, close } = await open();
  await page.evaluate(() => { location.hash = '#/exhibitions/constructor'; });
  await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  await close();
});

test('the way back to the list is big enough to hit', async () => {
  const { page, close } = await open();
  const box = await page.locator('.wb-bar nav a').boundingBox();
  assert.ok(box!.height >= 24, `the link is ${box!.height}px high`);
  await close();
});

test('the calendar stays with its field when the sheet scrolls', async () => {
  const { page, close } = await open({ width: 1440, height: 620 });
  await opens(page).click(); await page.keyboard.press('ArrowDown');
  const gap = () => page.evaluate(() => document.querySelector('.wb-calendar')!.getBoundingClientRect().top - document.querySelector('[data-field=opens] .wb-date')!.getBoundingClientRect().bottom);
  await page.getByRole('dialog', { name: /Opens/ }).waitFor();
  const before = await gap();
  await page.locator('.wb-scroll').evaluate((e: Element) => { e.scrollTop = 60; });
  await page.waitForTimeout(100);
  assert.equal(Math.round(await gap()), Math.round(before));
  await close();
});

test('losing access clears the draft from the screen and this tab', async () => {
  // The counts beside it must go too.
  const { page, close } = await open();
  await example('example/access', { access: 'none' });
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await says(page, 'No access');
  assert.doesNotMatch(await page.locator('body').innerText(), /Feb 2027|Forty drawings/);
  assert.doesNotMatch(await page.locator('body').innerText(), /differ from/);
  assert.equal(await page.locator('iframe').count(), 0);
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);
  await close();
});

test('the preview can’t reach the admin or the network, and an unknown session is ignored', async () => {
  const { page, frame, close } = await open();
  const inner = page.frames().find((f: any) => f !== page.mainFrame());
  assert.equal(await inner.evaluate(() => { try { return String(parent.document.title); } catch { return 'blocked'; } }), 'blocked');
  assert.equal(await inner.evaluate(() => fetch('https://example.invalid/').then(() => 'sent', () => 'blocked')), 'blocked');
  // A real choice, sent again from the same frame: first with only the session wrong, then as it was.
  await page.evaluate(() => addEventListener('message', e => { if (e.data.type === 'select') (window as any).real = e.data; }));
  await frame.locator('[data-wb-occurrence^="dates:"] [data-wb-part=opens]').click();
  const inOpens = () => page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await inOpens();
  const real = await page.evaluate(() => (window as any).real), title = page.getByRole('textbox', { name: 'Title' });
  await title.focus();
  await inner.evaluate((m: object) => parent.postMessage(m, '*'), { ...real, session: 'x' });
  await page.waitForTimeout(100);
  assert.equal(await title.evaluate((e: Element) => e === document.activeElement), true);
  await inner.evaluate((m: object) => parent.postMessage(m, '*'), real);
  await inOpens();
  await close();
});

test('a perfect copy of the preview’s message is refused from any other window', async () => {
  const { page, frame, close } = await open();
  const inner = page.frames().find((f: any) => f !== page.mainFrame());
  // Keep what the real frame says, so the copy has the right session, generation and occurrence.
  await page.evaluate(() => { (window as any).heard = []; addEventListener('message', e => (window as any).heard.push(e.data)); });
  await frame.locator('[data-wb-occurrence^="dates:"] [data-wb-part=opens]').click();
  await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  const real = (await page.evaluate(() => (window as any).heard)).find((m: any) => m.type === 'select');
  assert.equal(real.session, /nonce="([\w-]+)"/.exec(await page.locator('iframe').getAttribute('srcdoc'))![1]);
  const title = page.getByRole('textbox', { name: 'Title' });
  const fields = page.locator('.wb-fields');
  const key = { session: real.session, generation: real.generation, type: 'key', key: 'p' };

  await title.focus();
  const count = () => page.evaluate(() => (window as any).heard.length);
  const start = await count();
  await page.evaluate((all: object[]) => all.forEach(m => postMessage(m, '*')), [real, key]); // The admin’s own window.
  await page.evaluate((all: object[]) => new Promise<void>(done => { // Another sandboxed frame beside the preview.
    const other = document.createElement('iframe');
    other.setAttribute('sandbox', 'allow-scripts'); other.id = 'other';
    other.srcdoc = `<script>for (const m of ${JSON.stringify(all)}) parent.postMessage(m, '*')</script>`;
    other.onload = () => done(); document.body.append(other);
  }), [real, key]);
  await page.waitForFunction((n: number) => (window as any).heard.length >= n, start + 4);
  await page.waitForTimeout(100);
  assert.equal(await focused(page), 'title', 'neither copy chose a field');
  assert.equal(await fields.isVisible(), true, 'neither copy pressed P');

  // The same two messages from the preview itself work, so it was the window that was refused.
  await inner.evaluate((m: object) => parent.postMessage(m, '*'), real);
  await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await inner.evaluate((m: object) => parent.postMessage(m, '*'), key);
  await fields.waitFor({ state: 'hidden' });
  // The right window, with one thing wrong at a time.
  await inner.evaluate((m: object) => parent.postMessage(m, '*'), key);
  await title.focus();
  for (const wrong of [{ generation: real.generation - 1 }, { session: crypto.randomUUID() }, { occurrence: 'dates:nowhere' }]) {
    await inner.evaluate((m: object) => parent.postMessage(m, '*'), { ...real, ...wrong });
    await page.waitForTimeout(100);
    assert.equal(await focused(page), 'title', Object.keys(wrong)[0]);
  }
  await close();
});

const pixel = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

test('no kind of link can take the preview frame somewhere else', async () => {
  const { page, frame, close } = await open();
  const asked: string[] = [];
  await page.route('**/elsewhere*', (r: any) => { asked.push(r.request().url()); return r.fulfill({ contentType: 'text/html', body: 'gone' }); });
  await page.getByRole('button', { name: 'Browse' }).click();
  await (await more(page, 'this exhibition')).getByRole('button', { name: 'Fill the space' }).click();
  const inner = page.frames().find((f: any) => f !== page.mainFrame());
  // The site’s own HTML could contain any of these.
  await inner.evaluate(([href, src]: string[]) => {
    document.querySelector('main')!.insertAdjacentHTML('afterbegin', `<img id="t1" style="width:60px;height:60px" src="${src}" usemap="#m"><map name="m"><area shape="rect" coords="0,0,60,60" href="${href}?area"></map>`
      + `<a id="t2" href="${href}?a">link</a><svg width="60" height="30"><a href="${href}?svg"><rect id="t3" width="60" height="30"/></a></svg>`);
  }, [`${new URL(page.url()).origin}/elsewhere`, pixel]);
  for (const id of ['#t1', '#t2', '#t3']) await frame.locator(id).click({ force: true });
  await page.waitForTimeout(300);
  assert.deepEqual(asked, []);
  await frame.getByRole('heading', { name: 'Tides' }).waitFor();
  await close();
});

test('a page that replaces the preview receives nothing, and the preview comes back', async () => {
  const { page, frame, close } = await open();
  const told: string[] = [];
  let arrived = false;
  // The replacement listens at once but its load never finishes, which is when the admin hasn’t noticed yet.
  await page.route('**/elsewhere*', async (r: any) => {
    const url = new URL(r.request().url());
    if (url.searchParams.has('told')) { told.push(url.search); return r.fulfill({ body: '' }); }
    if (url.searchParams.has('slow')) { arrived = true; await new Promise(go => setTimeout(go, 1500)); return r.fulfill({ body: '' }).catch(() => {}); }
    return r.fulfill({ contentType: 'text/html', body: `<script>addEventListener('message',e=>{new Image().src='/elsewhere?told='+encodeURIComponent(JSON.stringify(e.data))})</script><img src="/elsewhere?slow">` });
  });
  await page.evaluate(() => { (document.querySelector('iframe') as HTMLIFrameElement).contentWindow!.location.href = '/elsewhere'; });
  for (let i = 0; i < 50 && !arrived; i++) await page.waitForTimeout(20);
  assert.ok(arrived, 'the frame really was replaced');
  await page.getByRole('textbox', { name: 'Title' }).fill('Tides changed');
  await frame.getByRole('heading', { name: 'Tides changed' }).waitFor();
  assert.deepEqual(told, []);
  await close();
});

test('page areas say which field they open', async () => {
  const { frame, close } = await open();
  const dates = frame.locator('[data-wb-occurrence^="dates:"]');
  assert.equal(await dates.getAttribute('aria-description'), 'Press Enter to edit Opens, Closes');
  await close();
});

test('browse follows links inside the preview and changes nothing', async () => {
  const { page, frame, close } = await open();
  await page.getByRole('button', { name: 'Browse' }).click();
  await frame.getByRole('link', { name: 'Exhibitions' }).click();
  await frame.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  assert.equal(await page.getByLabel('Page to show').inputValue(), '/exhibitions');
  await frame.getByRole('link', { name: /Banks/ }).click();
  await page.getByText(/isn’t part of this preview/).waitFor();
  assert.equal((await stored()).length, 2);
  await close();
});

test('the served version is shown as served, not as the draft', async () => {
  const { page, frame, close } = await open();
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await frame.getByText('12 February').waitFor();
  const said = page.locator('.wb-tools .wb-state'); assert.equal(await said.innerText(), 'Draft');
  await (await more(page, 'this exhibition')).getByRole('button', { name: 'Show what Test site serves' }).click();
  await frame.getByText('5 February').waitFor();
  assert.equal(await said.innerText(), 'Test site, t-1');
  assert.match(await frame.locator('.text').innerText(), /one for each day/);
  await close();
});

test('nothing moves while someone goes from field to field, types, saves, loses the server or is asked to choose', async () => {
  const { page, close } = await open(), title = page.getByRole('textbox', { name: 'Title', exact: true });
  // The word of state stands right after the title, so it goes along while the title itself is typed. Nothing else may.
  const still = async (what: string, act: () => Promise<unknown>) => assert.deepEqual((await moved(page, act)).filter(m => !m.startsWith('span.wb-state')), [], what);
  await still('going into a field', () => title.click());
  await still('typing and saving', async () => { await page.keyboard.press('End'); await page.keyboard.type(' again', { delay: 30 }); await state(page, 'Saved'); });
  await still('its menu', async () => { await more(page, 'Title'); await page.keyboard.press('Escape'); });
  await still('another field, by the button in it', async () => { await page.getByRole('button', { name: 'Choose Closes from a calendar' }).click(); await page.getByRole('dialog', { name: /Closes/ }).waitFor(); await page.keyboard.press('Escape'); });
  await still('a date that makes no sense', async () => { await opens(page).fill('31 feb'); await page.keyboard.press('Tab'); await sign(page, 'opens', /There is no 31 February/); });
  await opens(page).focus(); await page.keyboard.press('Escape');
  await still('no answer from the server', async () => { await example('example/offline', { on: true }); await title.fill('Tides offline'); await says(page, 'No answer from the server'); });
  await still('its answer', async () => { await example('example/offline', { on: false }); await page.getByRole('button', { name: 'Try now' }).click(); await state(page, 'Saved'); });
  await still('two values', async () => {
    await example('example/latency', { ms: 500 }); await title.fill('Mine'); await page.waitForTimeout(600); await example('example/latency', { ms: 0 });
    await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'title', value: 'Hers' }); await page.getByRole('group', { name: 'Two values for Title' }).waitFor();
  });
  await still('choosing one', async () => { await page.getByRole('button', { name: /Use yours/ }).click(); await state(page, 'Saved'); });
  await close();
});

test('the skip link shows only when focused', async () => {
  const { page, close } = await open();
  const top = () => page.locator('.wb-skip').evaluate((e: Element) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; });
  assert.equal(await top(), false);
  await page.locator('.wb-skip').focus();
  assert.equal(await top(), true);
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'wb-main');
  await close();
});

test('a short, zoomed window can still reach and correct the date', async () => {
  // 1440 by 900 at 200% zoom.
  const { page, frame, close } = await open({ width: 720, height: 450 }, { deviceScaleFactor: 2 });
  await frame.locator('[data-wb-occurrence^="dates:"]').focus(); await page.keyboard.press('Enter');
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await state(page, 'Saved');
  await shot(page, 'zoomed');
  assert.ok(await page.evaluate(() => { const d = document.documentElement; return d.scrollWidth <= innerWidth && d.scrollHeight <= innerHeight; }), 'the window itself never scrolls');
  await close();
});

for (const width of [390, 320]) {
  test(`at ${width}px a tap brings up only that group, with the page still in view`, async () => {
    const { page, frame, close } = await open({ width, height: 844 }, { hasTouch: true, isMobile: true });
    assert.equal(await opens(page).isVisible(), false);
    await frame.locator('[data-wb-occurrence^="dates:"]').tap();
    await opens(page).waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Title' }).isVisible(), false);
    await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
    await frame.getByText('12 February').waitFor();
    await state(page, 'Saved');
    assert.ok(await opens(page).evaluate((e: HTMLInputElement) => e.scrollWidth <= e.clientWidth), 'the whole date is readable');
    const [area, sheet, wide] = await Promise.all([
      frame.locator('[data-wb-occurrence^="dates:"]').boundingBox(), page.locator('.wb-fields').boundingBox(), page.evaluate(() => document.documentElement.scrollWidth)]);
    await shot(page, `phone-${width}`);
    assert.ok(area.y > 0 && area.y + area.height <= sheet.y, `the date (${area.y}) stays above the sheet (${sheet.y})`);
    assert.ok(wide <= width, `no sideways scroll, ${wide}`);
    await page.getByRole('button', { name: 'All fields' }).click();
    await page.getByRole('textbox', { name: 'Title' }).waitFor();
    await page.getByRole('button', { name: 'Done' }).click();
    await opens(page).waitFor({ state: 'hidden' });
    await close();
  });
}

test('a narrow desktop window keeps the chosen part beside its fields and keeps work', async () => {
  const { page, frame, close } = await open({ width: 1024, height: 768 });
  await page.getByRole('button', { name: 'Show fields' }).click(); await opens(page).click();
  await page.waitForFunction(() => document.querySelector('.wb-page')!.getBoundingClientRect().width < 400);
  await page.waitForTimeout(100);
  const [area, sheet] = await Promise.all([frame.locator('[data-wb-occurrence^="dates:"]').boundingBox(), page.locator('.wb-fields').boundingBox()]);
  assert.ok(area.x + area.width <= sheet.x && area.y > 0 && area.y < 768, 'the dates are not covered');
  await opens(page).fill('12 fe');
  await shot(page, 'narrow');
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await opens(page).inputValue(), '12 fe');
  await close();
});

test('dark appearance and the sheet view', async () => {
  const { page, close } = await open(undefined, { colorScheme: 'dark' });
  await (await more(page, 'this exhibition')).getByRole('button', { name: 'Put the fields first' }).click();
  await opens(page).click();
  await shot(page, 'sheet-dark');
  assert.equal(await page.locator('.wb-app').evaluate((e: Element) => getComputedStyle(e).backgroundColor), 'rgb(12, 12, 13)');
  await close();
});

const button = (page: any, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
/** Change what Jo may do, and let the page find out as it would on its own. */
const limit = async (page: any, limits: { hidden?: string[]; locked?: string[] }) => { await example('example/limits', { actor: 'Jo', ...limits }); await look(page); };
const look = (page: any) => page.evaluate(() => dispatchEvent(new Event('focus')));
const cell = (page: any, id: string) => page.locator(`[data-field="${id}"]`);
/** Everything a person, or whoever has this tab next, could read. */
const everything = async (page: any, frame: any) => [await page.locator('body').innerText(), await page.locator('body').innerHTML(), await frame.locator('html').innerHTML(), await page.evaluate(() => JSON.stringify({ ...sessionStorage }))].join('\n');
const saves = (page: any) => { const sent: any[] = []; page.on('request', (r: any) => { if (r.url().endsWith('/draft/save')) sent.push(r.postDataJSON()); }); return sent; };

test('narrower access shows at once: one field locks, another goes, and null is still a value', async () => {
  const { page, frame, errors, close } = await open();
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'artist', value: null });
  await look(page);
  await cell(page, 'artist').locator('select option:checked').getByText('Choose').waitFor({ state: 'attached' });
  await limit(page, { locked: ['opens'], hidden: ['summary'] });
  await cell(page, 'summary').getByText('Not available to you').waitFor();
  await page.locator('.wb-tools .wb-tip').getByText('Leaves out Description, which you can’t see').waitFor({ state: 'attached' });
  assert.doesNotMatch(await everything(page, frame), /Forty drawings|still being decided/);
  assert.equal(await cell(page, 'summary').locator('textarea').count(), 0, 'not an empty box');
  await frame.getByText('Not shown to you').waitFor();
  await opens(page).click();
  assert.equal(await opens(page).getAttribute('readonly'), '');
  await page.keyboard.type('12 feb'); await page.keyboard.press('Enter'); await page.keyboard.press('ArrowDown');
  assert.equal(await opens(page).inputValue(), 'Fri 5 Feb 2027');
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await page.getByRole('button', { name: /^Put back/ }).count(), 0);
  await sign(page, 'opens', 'Locked. You can read this but not change it.');
  await frame.getByText('Not shown to you').click();
  await cell(page, 'summary').locator(':focus').waitFor(); // The click arrives as a message from the frame.
  assert.equal(await page.getByRole('button', { name: 'More for Description' }).count(), 0, 'nor where it stands');
  // Null can be given a value, and the hidden field isn’t named when it goes.
  const sent = saves(page);
  await cell(page, 'artist').locator('select').selectOption('sam-ray');
  await state(page, 'Saved');
  assert.equal(sent.length, 1);
  assert.equal('summary' in sent[0].body, false);
  assert.match((await stored()).at(-1)!.body.summary, /still being decided/, 'and it is untouched');
  await limit(page, {});
  await cell(page, 'summary').locator('textarea').waitFor();
  assert.equal(await opens(page).getAttribute('readonly'), null);
  assert.deepEqual(errors, []);
  await close();
});

test('unsent text in a field that is hidden goes too, and the person is told', async () => {
  const { page, frame, close } = await open();
  await example('example/latency', { ms: 0 });
  const text = cell(page, 'summary').locator('textarea');
  await example('example/limits', { actor: 'Jo', hidden: ['summary'] });
  await text.fill('Forty drawings, and what I added.');
  await page.getByText(/unsaved change to Description was removed/).waitFor();
  assert.doesNotMatch(await everything(page, frame), /Forty drawings|what I added/);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Not available to you', 'the keyboard isn’t dropped');
  await button(page, 'OK').click();
  assert.equal(await page.getByText(/was removed/).count(), 0);
  await state(page, 'Saved');
  await close();
});

test('unsent work in a field that locks stays to copy, and goes only when the person says', async () => {
  const { page, close } = await open();
  const sent = saves(page);
  await opens(page).fill('12 f');
  await limit(page, { locked: ['opens'] });
  await page.getByRole('group', { name: 'Your change to Opens' }).getByText(/You can’t change this now/).waitFor();
  assert.equal(await opens(page).inputValue(), '12 f');
  await opens(page).press('Escape'); await opens(page).focus(); await opens(page).blur();
  assert.equal(await opens(page).inputValue(), '12 f');
  await button(page, 'Discard my change').click();
  assert.equal(await opens(page).inputValue(), 'Fri 5 Feb 2027');
  assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-field]')?.getAttribute('data-field')), 'opens');
  await state(page, 'Saved');

  await limit(page, {});
  await page.waitForFunction(() => !document.querySelector('[data-field=opens] input')!.hasAttribute('readonly'));
  // The lock lands before the page knows, so the save is refused.
  await example('example/limits', { actor: 'Jo', locked: ['opens'] });
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await says(page, 'Not all saved');
  await page.getByRole('group', { name: 'Your change to Opens' }).getByText(/The draft has Fri 5 Feb 2027/).waitFor();
  await limit(page, {});
  await button(page, 'Save again').waitFor();
  await page.waitForTimeout(700);
  assert.equal(sent.length, 1, 'being allowed again sends nothing');
  await button(page, 'Save again').click();
  await state(page, 'Saved');
  assert.equal(sent.length, 2);
  assert.notEqual(sent[1].operationId, sent[0].operationId);
  assert.equal((await stored()).at(-1)!.body.opens, '2027-02-12');
  await close();
});

test('a slow read can’t bring back a field that a later one hid', async () => {
  const { page, frame, close } = await open();
  const late: (() => Promise<void>)[] = [];
  await page.route('**/api/draft/read', async (r: any) => { const response = await r.fetch(); late.push(() => r.fulfill({ response }).catch(() => {})); });
  await look(page);
  while (late.length < 1) await page.waitForTimeout(20);
  await limit(page, { hidden: ['summary'] });
  while (late.length < 2) await page.waitForTimeout(20);
  await late[1]!();
  await cell(page, 'summary').getByText('Not available to you').waitFor();
  await late[0]!();
  await page.waitForTimeout(200);
  assert.doesNotMatch(await everything(page, frame), /Forty drawings/);
  await close();
});

test('a hidden title isn’t called untitled, and hidden fields aren’t counted as different', async () => {
  const { page, close } = await open();
  await page.getByText('2 fields differ from Test site').waitFor();
  await limit(page, { hidden: ['title', 'summary'] });
  await page.getByRole('heading', { level: 1, name: 'Exhibition' }).waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /Untitled/);
  await page.getByText('1 field differs from Test site').waitFor();
  await close();
});

test('when the server doesn’t say what may be changed, nothing can be', async () => {
  const { page, close } = await open();
  await page.route('**/api/draft/read', async (r: any) => { const response = await r.fetch(), body = await response.json(); delete body.draft.readOnly; await r.fulfill({ response, json: body }); });
  await look(page);
  await page.getByText(/didn’t say what you may change/).waitFor();
  assert.equal(await opens(page).getAttribute('readonly'), '');
  await page.unroute('**/api/draft/read');
  await button(page, 'Check again').click();
  await state(page, 'Saved');
  assert.equal(await opens(page).getAttribute('readonly'), null);
  await close();
});

test('the page stops showing a hidden field even if the site can’t draw it again', async () => {
  const { page, frame, close } = await open();
  await frame.getByText('still being decided').waitFor();
  // Coming back to the page once is what would make a new frame grab the keyboard.
  await opens(page).focus(); await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.tagName === 'IFRAME'); await page.waitForTimeout(200); // The frame settles its own focus too.
  for (const how of ['hang', 'fail'] as const) {
    await opens(page).focus();
    await page.route('**/api/records', (r: any) => how === 'fail' ? r.abort() : undefined);
    await limit(page, { hidden: ['summary'] });
    await cell(page, 'summary').getByText('Not available to you').waitFor();
    await page.waitForTimeout(200);
    assert.doesNotMatch((await Promise.all(page.frames().map((f: any) => f.content()))).join(), /still being decided/, how);
    assert.equal(await focused(page), 'opens');
    await page.unroute('**/api/records');
    await limit(page, {});
    await cell(page, 'summary').locator('textarea').waitFor();
    await frame.getByText('still being decided').waitFor();
    assert.equal(await focused(page), 'opens', 'the new page doesn’t take the keyboard');
  }
  await close();
});

test('a replaced image never keeps the last image’s description, and going back brings it back', async () => {
  const { page, frame, close } = await open();
  const cell = page.locator('[data-field=cover]'), pick = cell.locator('select'), alt = cell.getByLabel('Description for people who can’t see it');
  const first = await pick.inputValue(), words = await alt.inputValue();
  assert.ok(words);
  await pick.focus(); await pick.selectOption('river-banks');
  assert.equal(await alt.inputValue(), '');
  assert.equal(await cell.locator('.wb-tip').count(), 0, 'not while they are still in it');
  await page.getByRole('textbox', { name: 'Title', exact: true }).focus(); await sign(page, 'cover', /^Describe this image for people who can’t see it\./);
  await page.getByRole('button', { name: '1 to fix' }).click(); assert.equal(await alt.evaluate((e: Element) => e === document.activeElement), true, 'the count leads to what is missing');
  await alt.fill('A green bank.'); await frame.locator('img[alt="A green bank."]').waitFor();
  await pick.selectOption(first);
  assert.equal(await alt.inputValue(), words);
  await pick.selectOption('river-banks');
  assert.equal(await alt.inputValue(), 'A green bank.');
  await state(page, 'Saved'); await page.waitForTimeout(800); await state(page, 'Saved');
  assert.deepEqual((await stored()).at(-1)!.body.cover, { asset: 'river-banks', alt: 'A green bank.' });
  await close();
});
