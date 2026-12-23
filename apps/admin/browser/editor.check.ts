import { test } from 'node:test';
import assert from 'node:assert/strict';
import { example, open, says, shot, stored } from './open.ts';

const opens = (page: any) => page.getByRole('textbox', { name: 'Opens', exact: true });
const focused = (page: any) => page.evaluate(() => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') ?? document.activeElement?.tagName);

test('correct a date from the page with the keyboard only', async () => {
  const { page, frame, errors, close } = await open();
  const dates = frame.locator('[data-wb-occurrence^="dates:"]');
  await dates.focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await page.keyboard.type('12 feb');
  await page.getByText('Fri 12 Feb 2027. Enter to use it.').waitFor();
  await says(page, 'Not saved yet');
  await page.keyboard.press('Enter');
  await frame.getByText('12 February').waitFor();
  await says(page, /Saved to draft, r3/);
  await shot(page, 'page');
  const row = (name: string) => page.locator('.wb-standing tr').filter({ has: page.getByRole('rowheader', { name }) }).innerText();
  assert.match(await row('Draft'), /Fri 12 Feb 2027/);
  assert.match(await row('Test site'), /Fri 5 Feb 2027/);
  await page.keyboard.press('Escape');
  await frame.locator('[data-wb-occurrence^="dates:"]:focus').waitFor();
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
  assert.match(await frame.locator('[data-wb-occurrence^="card-dates:banks"]').innerText(), /5 February/);
  await close();
});

test('selecting a page area works with the fields hidden', async () => {
  const { page, frame, close } = await open();
  await page.getByRole('button', { name: /Hide fields/ }).click();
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
  await page.getByRole('button', { name: /Hide fields/ }).focus();
  await page.keyboard.press('p');
  await title.waitFor({ state: 'hidden' });
  await page.keyboard.press('p');
  await title.waitFor();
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
  await says(page, 'Not saved yet');
  assert.equal((await stored()).length, 2);
  await page.getByRole('button', { name: 'Sheet' }).click();
  assert.equal(await opens(page).inputValue(), '31 feb');
  await opens(page).focus(); await page.keyboard.press('Escape');
  assert.equal(await opens(page).inputValue(), 'Fri 5 Feb 2027');
  await says(page, /Saved to draft/);
  await close();
});

test('typing during a slow save is kept', async () => {
  const { page, close } = await open();
  await example('example/latency', { ms: 700 });
  const title = page.getByRole('textbox', { name: 'Title' });
  await title.fill('Tides one'); await says(page, 'Saving to draft');
  await title.fill('Tides one and two');
  await says(page, /Saved to draft, r4/);
  assert.equal(await title.inputValue(), 'Tides one and two');
  assert.deepEqual((await stored()).slice(2).map(e => e.body.title), ['Tides one', 'Tides one and two']);
  await close();
});

test('a lost reply is settled without applying the edit twice', async () => {
  const { page, close } = await open();
  await example('example/fault', { fault: 'lose-reply' });
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await says(page, 'No answer from the server');
  await says(page, /Saved to draft, r3/);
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
  await example('example/offline', { on: false });
  await page.getByRole('button', { name: 'Try again' }).click();
  await says(page, /Saved to draft, r3/);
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
  await says(page, 'Two values, choose one');
  await shot(page, 'two-values');
  assert.equal((await stored()).at(-1)!.body.opens, '2027-02-19');
  await choice.getByRole('button', { name: /Use yours/ }).focus(); await page.keyboard.press('Enter');
  await says(page, /Saved to draft, r4/);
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
  await says(page, 'Not saved yet');
  await page.keyboard.press('Escape');
  await says(page, /Saved to draft/);
  await close();
});

test('half-typed text survives leaving by a link and coming back', async () => {
  const { page, close } = await open();
  await opens(page).fill('31 feb'); await page.keyboard.press('Tab');
  await page.getByRole('navigation', { name: 'Where you are' }).getByRole('link').click();
  await page.getByRole('link', { name: /Tides/ }).click();
  await opens(page).waitFor();
  assert.equal(await opens(page).inputValue(), '31 feb');
  await says(page, 'Not saved yet');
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
  const { page, close } = await open();
  const inner = page.frames().find((f: any) => f !== page.mainFrame());
  assert.equal(await inner.evaluate(() => { try { return String(parent.document.title); } catch { return 'blocked'; } }), 'blocked');
  assert.equal(await inner.evaluate(() => fetch('https://example.invalid/').then(() => 'sent', () => 'blocked')), 'blocked');
  await page.evaluate(() => postMessage({ session: 'x', generation: 1, type: 'select', occurrence: 'dates:tides:3', part: null }, '*'));
  await page.waitForTimeout(100);
  assert.equal(await focused(page), 'BODY');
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
  const fields = page.getByRole('button', { name: /Hide fields|Show fields/ });
  const before = await fields.innerText();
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
  assert.equal(await fields.innerText(), before, 'neither copy pressed P');

  // The same two messages from the preview itself work, so it was the window that was refused.
  await inner.evaluate((m: object) => parent.postMessage(m, '*'), real);
  await page.waitForFunction(() => document.activeElement?.closest('[data-field=opens]'));
  await inner.evaluate((m: object) => parent.postMessage(m, '*'), key);
  await page.waitForFunction((was: string) => ![...document.querySelectorAll('button')].some(b => b.innerText === was), before);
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
  await page.getByLabel('Page size').selectOption('fill');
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
  await page.getByLabel('Version to show').selectOption('test');
  await frame.getByText('5 February').waitFor();
  await page.getByText('What Test site serves now, t-1').waitFor();
  assert.match(await frame.locator('.text').innerText(), /one for each day/);
  await close();
});

test('opening one field’s detail never moves the button being pressed', async () => {
  const { page, close } = await open();
  await page.getByRole('textbox', { name: 'Title' }).click();
  await page.locator('.wb-standing').waitFor();
  await page.getByRole('button', { name: 'Choose Closes from a calendar' }).click();
  await page.getByRole('dialog', { name: /Closes/ }).waitFor();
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
  await says(page, /Saved to draft, r3/);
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
    await says(page, /Saved to draft/);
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
  await frame.locator('[data-wb-part=opens]').click();
  await opens(page).waitFor();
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
  await page.getByRole('button', { name: 'Sheet' }).click();
  await opens(page).click();
  await shot(page, 'sheet-dark');
  assert.equal(await page.locator('.wb-app').evaluate((e: Element) => getComputedStyle(e).backgroundColor), 'rgb(18, 18, 19)');
  await close();
});
