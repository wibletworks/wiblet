import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from './open.ts';
import { stand as project, type Stand } from './example-server.ts';
import { stand } from './first-launch-stand.ts';
import { moved } from './still.ts';

/** TRANSPORT DOUBLE. The first launch over first-launch-link.ts: each way to a site, by keyboard, and that a step’s sheet and buttons stay where they are. Then Home over example-server.ts, with a site that has just come in. No server, Git or key takes part. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, site: Awaited<ReturnType<typeof stand>>, inside: Stand;
before(async () => { [site, inside] = await Promise.all([stand(), project('quarry-steps')]); browser = await chromium.launch(); });
after(async () => { await browser?.close(); site?.stop(); inside?.stop(); });
const WIDE = { viewport: { width: 1280, height: 800 } }, PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

async function open(at: string, how: object = WIDE) {
  const context = await browser.newContext({ ...how, permissions: ['clipboard-read', 'clipboard-write'] }), page: Page = await context.newPage(), errors: string[] = []; page.setDefaultTimeout(5000);
  page.on('pageerror', (e: Error) => errors.push(e.message)); await page.goto(site.at(at)); await page.locator('h1').waitFor();
  const button = (name: string) => page.getByRole('button', { name, exact: true }), heading = (name: string | RegExp) => page.getByRole('heading', { level: 1, name }).waitFor();
  return { page, errors, button, heading, type: (label: string, words: string) => page.getByLabel(label, { exact: true }).fill(words), asked: () => page.evaluate('window.wbLink.asked.map(a => a.do)'), close: () => context.close(),
    /** Where the sheet is, and the button that goes on. */
    frame: () => page.evaluate("(() => { const s = document.querySelector('.wb-sheet-step').getBoundingClientRect(), b = document.querySelector('.wb-sheet-step footer [data-main]')?.getBoundingClientRect(); return [s.x, s.y, s.width, s.height, b && b.right, b && b.bottom].map(n => n && Math.round(n)); })()"),
    focused: () => page.evaluate("document.activeElement.localName + ' ' + document.activeElement.textContent") };
}

test('a private repository: a wrong step at a time, a key made for it, and the site comes in', async () => {
  const { page, errors, button, heading, type, asked, frame, focused, close } = await open('choose');
  await page.getByRole('link', { name: /^Bring one in from Git/ }).press('Enter'); await heading('Where is its repository?'); assert.equal(await focused(), 'h1 Where is its repository?');
  const at = await frame(); await type('Address', 'git@github.com:ninefold/yard.git'); await page.keyboard.press('Enter'); await heading('It needs a key'); assert.deepEqual(await frame(), at);
  assert.deepEqual(await moved(page, () => page.getByRole('radio', { name: 'Make a new key' }).check()), []); await button('Make a key').click(); await page.getByText(/^ssh-ed25519 /).waitFor(); assert.deepEqual(await frame(), at);
  assert.deepEqual(await moved(page, async () => { await button('Copy public half').click(); await page.getByText('Public half copied.').waitFor({ state: 'attached' }); }), []); assert.match(await page.evaluate('navigator.clipboard.readText()'), /^ssh-ed25519 /);
  await button('Try it').click(); await heading('This is Ninefold Yard'); assert.deepEqual(await frame(), at);
  assert.deepEqual(await asked(), ['connect', 'make-key', 'use-key', 'fetch'], 'one branch, so nothing was asked about it');
  assert.equal(await page.locator('.wb-first-page iframe').getAttribute('sandbox'), ''); await button('Bring it in').click(); await page.waitForFunction("document.title === 'open'"); assert.equal(await page.evaluate('location.hash'), '#/home', 'Home says the rest');
  await heading('This is Ninefold Yard'); assert.deepEqual(await frame(), at, 'the last step stays until the admin is there'); assert.deepEqual(errors, []); await close();
});

test('a key of their own is pasted or taken from its file, and nothing of it stays in the page or the browser', async () => {
  const { page, button, heading, type, close } = await open('key');
  assert.deepEqual(await page.locator('.wb-key-way').evaluateAll((all: any[]) => { const [a, b] = all.map(e => e.getBoundingClientRect()); return [a.width === b.width, a.height === b.height, a.top === b.top]; }), [true, true, true], 'both ways are the same size');
  // The first of them is chosen, a pasted key can be read, and its box ends where the fields beside it do.
  assert.equal(await page.getByRole('radio', { name: 'Add a key you have' }).isChecked(), true); const ends = await page.locator('.wb-keyfields :is(textarea, input:not([type=file]))').evaluateAll((all: any[]) => all.map(e => e.getBoundingClientRect()).map(r => [Math.round(r.height), Math.round(r.bottom)])); assert.ok(ends[0][0] >= 110); assert.equal(ends[0][1], ends[2][1]);
  await page.getByLabel('Choose its file').setInputFiles({ name: 'id_yard', mimeType: 'text/plain', buffer: Buffer.from('synthetic key, not a real one') }); await page.getByText('From id_yard').waitFor(); assert.equal(await page.getByLabel('Private key', { exact: true }).inputValue(), 'synthetic key, not a real one');
  await type('Passphrase', 'synthetic passphrase'); await button('Add it and try').click(); await heading('This is Ninefold Yard');
  assert.doesNotMatch(await page.evaluate('document.documentElement.outerHTML + JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + location.href'), /synthetic (key|passphrase)/); await close();
});

test('every step of Git can be skipped for a new site, and nothing typed there comes along', async () => {
  for (const how of [WIDE, PHONE]) for (const at of ['address', 'server', 'other-server', 'key', 'key-made', 'key-refused', 'key-here', 'part', 'getting', 'check', 'here']) {
    const { page, errors, button, heading, type, asked, frame, close } = await open(at, how), sheet = await frame();
    if (at === 'key') { await type('Private key', 'synthetic key, not a real one'); await type('Passphrase', 'synthetic passphrase'); }
    await button('Skip, start a new site').click(); await heading('What is it called?'); if (how === WIDE) assert.deepEqual((await frame()).slice(0, 4), sheet.slice(0, 4), at);
    assert.equal(await page.evaluate('location.hash'), '#/start/new'); assert.ok(!(await asked()).some((a: string) => a !== 'back'), at); assert.equal(await button('Skip, start a new site').count(), 0);
    assert.doesNotMatch(await page.evaluate('document.documentElement.outerHTML + JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + location.href'), /synthetic/);
    await type('Name', 'Ninefold Yard'); await button('Make it').click(); await heading('Its folder is ready'); assert.deepEqual(errors, []); await close();
  }
});
test('on a small screen every step grows with what is in it, and nothing lies over its buttons', async () => {
  // A phone, and the same width in a window whose scroll bar takes some of it.
  for (const how of [{ ...PHONE, viewport: { width: 320, height: 568 } }, { viewport: { width: 375, height: 667 } }, { viewport: { width: 390, height: 844 } }]) for (const at of ['choose', 'new', 'where', 'address', 'address-wrong', 'server', 'key', 'key-made', 'part', 'not-a-site', 'check', 'here-more']) {
    const { page, close } = await open(at, how), over = await page.evaluate(`(() => { const app = document.querySelector('.wb-launch'), foot = document.querySelector('.wb-sheet-step>footer'), seen = [];
      for (const top of [0, app.scrollHeight]) { app.scrollTop = top; for (const b of foot.querySelectorAll('button')) { const r = b.getBoundingClientRect(); if (r.bottom <= innerHeight + 1 && !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) seen.push(b.textContent + ' is covered'); } }
      app.scrollTop = app.scrollHeight; const inside = document.querySelector('.wb-step-in').getBoundingClientRect(), say = foot.previousElementSibling.getBoundingClientRect(); if (Math.max(inside.bottom, say.bottom) > foot.getBoundingClientRect().top + 1) seen.push('it goes on under the foot'); for (const e of document.querySelectorAll('.wb-step-what>*')) if (e.getBoundingClientRect().bottom > inside.bottom + 1) seen.push(e.className + ' is cut'); return seen; })()`);
    assert.deepEqual(over, [], `${at} at ${how.viewport.width}`); await close();
  }
});
test('the password is asked for again over the step, and then the step goes on by itself', async () => {
  const { page, heading, button, type, asked, close } = await open('key'); await page.getByRole('radio', { name: 'Make a new key' }).check(); await page.evaluate('window.wbLink.guarded = true'); await button('Make a key').click();
  const dialog = page.getByRole('dialog', { name: 'Your password, once more' }); await dialog.waitFor(); assert.equal(await page.locator('.wb-worker').count(), 0);
  await type('Password', 'wrong'); assert.deepEqual(await moved(page, async () => { await page.keyboard.press('Enter'); await dialog.getByText('That isn’t your password.').waitFor(); }), []);
  await type('Password', 'synthetic words for jo'); await page.keyboard.press('Enter'); await dialog.waitFor({ state: 'detached' }); await page.getByText(/^ssh-ed25519 /).waitFor(); await heading('It needs a key');
  assert.deepEqual(await asked(), ['make-key', 'password', 'password', 'make-key']); await close();
  { const first = await open('address'); assert.equal(await first.page.locator('.wb-worker:not([data-off])').count(), 1); await first.type('Address', 'git@github.com:ninefold/yard.git'); await first.page.evaluate('window.wbLink.guarded = true'); await first.button('Look for it').click(); await first.page.getByRole('dialog', { name: 'Your password, once more' }).waitFor(); assert.equal(await first.page.locator('.wb-worker:not([data-off])').count(), 0, 'no worker beside a password'); await first.close(); }
  // What went wrong before stays behind it, on the same step, also when they think better of it.
  const next = await open('address-wrong'); await next.heading('Where is its repository?'); await next.page.evaluate('window.wbLink.guarded = true'); await next.button('Look for it').click(); const again = next.page.getByRole('dialog', { name: 'Your password, once more' }); await again.waitFor();
  assert.equal(await next.page.locator('h1').innerText(), 'Where is its repository?'); assert.equal(await next.page.locator('.wb-worker:not([data-off])').count(), 0); await again.getByRole('button', { name: 'Cancel' }).click(); await again.waitFor({ state: 'detached' }); assert.equal(await next.page.locator('h1').innerText(), 'Where is its repository?'); await next.close();
});

for (const [look, how] of Object.entries({ computer: WIDE, phone: PHONE })) test(`${look}: nothing moves while a step waits, or when it is refused, and nothing is wider than the screen`, async () => {
  const taken = { code: 'taken', says: 'There is a folder called ninefold-yard already.', fix: 'Choose another name, or go back and use that folder.' };
  for (const [at, label, words, press, code] of [['new', 'Name', 'Ninefold Yard', 'Make it', 'new'], ['address', 'Address', 'git@github.com:ninefold/yard.git', 'Look for it', 'git']] as const) {
    const { page, button, type, close } = await open(at, how); await type(label, words);
    await page.evaluate(`window.wbLink.slow = 400; window.wbLink.next = [{ ...window.wbLink.state, way: ${JSON.stringify(code)}, trouble: ${JSON.stringify(code === 'new' ? taken : { code: 'unreachable', says: 'github.com didn’t answer.', fix: 'Check that this computer is on the internet, then look again.' })} }]`);
    assert.deepEqual(await moved(page, async () => { await button(press).click(); await page.locator('.wb-say strong').waitFor(); }), [], at); assert.equal(await page.locator('.wb-worker:not([data-off])').count(), 0);
    assert.deepEqual(await moved(page, async () => { await page.getByLabel(label, { exact: true }).press('End'); await page.keyboard.type('x'); await page.locator('.wb-say strong').waitFor({ state: 'detached' }); }), [], 'putting it right takes the words away and moves nothing'); await close();
  }
  for (const at of ['welcome', 'choose', 'folder-gone', 'server', 'other-server', 'key', 'key-made', 'key-here', 'which-site', 'getting', 'check', 'here-more', 'source']) {
    const { page, errors, close } = await open(at, how); assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), at); assert.deepEqual(errors, [], at);
    // What a sheet holds is reached by scrolling down, never sideways.
    assert.deepEqual(await page.locator('main, .wb-step-in').evaluateAll((all: any[]) => all.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className)), [], at); await close();
  }
});

test('Back always leads to the choice, a reload stays, and no answer says so and keeps what was typed', async () => {
  for (const at of ['new', 'address', 'key', 'server', 'part', 'check', 'here', 'where']) { const { button, heading, close } = await open(at); await button('Back').click(); await heading('Where does your site come from?'); await close(); }
  const { page, button, heading, type, close } = await open('address'); await page.reload(); await heading('Where is its repository?'); await page.goBack().catch(() => {}); await page.goto(site.at('address')); await heading('Where is its repository?');
  await type('Address', 'git@github.com:ninefold/yard.git'); await page.evaluate('window.wbLink.down = true'); await button('Look for it').click(); await page.getByText('The server didn’t answer').waitFor();
  assert.equal(await page.getByLabel('Address', { exact: true }).inputValue(), 'git@github.com:ninefold/yard.git'); await close();
});

test('nobody is left without a way on: a server with new keys, another branch, no folder, and the same fault again', async () => {
  { const { page, button, heading, asked, close } = await open('other-server'); await button('Forget this server').click(); await heading('Is this the right server?'); await page.getByText('SHA256:Nn1fold0Yard2Example3Only4Not5A6Real7Key8abcdefg').waitFor(); assert.deepEqual(await asked(), ['forget']); await close(); }
  { const { page, button, close } = await open('which-site');
    await page.evaluate("window.wbLink.state.repository.branches = ['main', 'redesign']; dispatchEvent(new Event('focus'))"); await page.getByLabel('Branch', { exact: true }).selectOption('redesign'); assert.equal(await page.getByLabel('Folder', { exact: true }).isDisabled(), true); await button('Get it').click();
    assert.deepEqual(await page.evaluate('window.wbLink.asked.at(-1)'), { do: 'fetch', address: 'git@github.com:ninefold/yard.git', branch: 'redesign' }, 'the folders were those of the other branch'); await close(); }
  { const { page, button, close } = await open('choose-nothing-here'); await page.getByRole('link', { name: /^Use a folder/ }).click(); assert.deepEqual(await moved(page, async () => { await button('Look again').click(); await page.getByText('There is still none.').waitFor(); }), []); await close(); }
  { const { page, button, close } = await open('check'); await page.evaluate('window.wbLink.next = [window.wbLink.state]'); assert.deepEqual(await moved(page, async () => { await button('Check again').click(); await page.getByText('Checked again, and this is still wrong.').waitFor(); }), []); await close(); }
  { const { page, button, asked, close } = await open('source'); await page.evaluate("Object.assign(window.wbLink.state.repository, { fingerprints: [{ kind: 'ED25519', sha256: 'made-up' }] }); dispatchEvent(new Event('focus'))");
    await page.getByText('SHA256:made-up').waitFor(); await page.evaluate("window.wbLink.next = [{ ...window.wbLink.state, repository: { ...window.wbLink.state.repository, fingerprints: undefined } }]"); await button('Yes, it’s the same').click(); await page.getByText('Visit has a new version').waitFor(); assert.deepEqual(await asked(), ['trust', 'look']); await close(); }
});

test('Source: a site whose folder Wiblet doesn’t know has two ways to look for changes, the short one first', async () => {
  for (const size of [WIDE, PHONE]) {
    const { page, button, errors, close } = await open('source', size); await page.evaluate("{ const { way, repository, keys, servers, ...rest } = window.wbLink.state; window.wbLink.state = { ...rest, keys: [], servers: [] }; dispatchEvent(new Event('focus')); }");
    await page.getByText('Wiblet doesn’t know which one').waitFor(); assert.equal(await button('Look for changes').count(), 0);
    const says = (await page.getByRole('main').innerText()).replace(/\s+/g, ' '); assert.match(says, /directly in projects\/, run wiblet update projects\/<its folder> once, and the line it ends with if it shows one\..*wiblet connect and its address/);
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true); assert.deepEqual(errors, []); await close();
  }
});

test('Source: what was there before can be had back, and changes that take long, or a password, are said to be in once they are', async () => {
  { const { page, button, asked, close } = await open('source'); await page.evaluate("window.wbLink.state.before = 'git@github.com:ninefold/yard.git, main'; dispatchEvent(new Event('focus'))"); await page.getByText('Nothing came in from there yet').waitFor(); await page.evaluate('delete window.wbLink.state.before; window.wbLink.next = [{ ...window.wbLink.state }]'); await button('Go back to that').click(); await page.getByText('Nothing came in from there yet').waitFor({ state: 'detached' }); assert.deepEqual(await asked(), ['back']); await close(); }
  const { page, button, type, close } = await open('source'); await button('Look for changes').click(); await page.getByText('Visit has a new version').waitFor(); await page.evaluate('window.wbLink.guarded = true'); await button('Bring them in').click(); await page.getByRole('dialog', { name: 'Your password, once more' }).waitFor(); assert.equal(await page.getByText('The changes are in.').count(), 0);
  await page.evaluate("{ const l = window.wbLink, { found, ...rest } = l.state; const go = l.after.bind(l); l.after = (what, s) => what.do === 'bring-in' ? { ...s, busy: 'bringing-in' } : go(what, s); window.finish = () => { const { found, busy, ...calm } = l.state; l.state = calm; }; }");
  await type('Password', 'synthetic words for jo'); await page.keyboard.press('Enter'); await button('Bringing them in…').waitFor().catch(() => {}); await page.waitForTimeout(1300); assert.equal(await page.getByText('The changes are in.').count(), 0, 'not before they are'); await page.evaluate('window.finish()'); await page.getByText('The changes are in.').waitFor(); await close();
});

test('Source: once changes are in, it leads on to the drafts, the review and what comes after, and no answer moves anything', async () => {
  for (const size of [WIDE, PHONE, ...[320, 360, 412, 440, 699, 700].map(width => ({ ...PHONE, viewport: { width, height: 1000 } }))]) {
    const { page, button, errors, close } = await open('source', size), way = page.getByRole('region', { name: 'On its way to visitors' }), leads = (name: string) => way.getByRole('link', { name, exact: true }).getAttribute('href'), again = () => page.evaluate("dispatchEvent(new Event('focus'))");
    await way.getByText('Test site has everything').waitFor(); assert.equal(await leads('Look at the pages in a new tab'), '#/draft/'); assert.equal(await leads('Open Test site in a new tab'), 'http://test.ninefold.example/');
    await button('Look for changes').click(); await page.getByText('Visit has a new version').waitFor(); await page.evaluate("window.wbLine.slow = 1500; dispatchEvent(new Event('focus')); setTimeout(() => Object.assign(window.wbLine, { design: true, differ: ['visit'] }))");
    // Nobody waits for the next look: that something came in is enough. What was true before it is gone at once. A comparison that was under way still says so when it ends, and doesn’t count.
    await button('Bring them in').click(); await page.getByText('The changes are in.').waitFor(); assert.equal(await way.getByText('Test site has everything').count(), 0); await way.getByText('Comparing the drafts with Test site…').waitFor({ timeout: 1000 });
    await way.evaluate((e: any) => { const w = globalThis as any; w.said = []; new w.MutationObserver(() => w.said.push(e.innerText)).observe(e, { subtree: true, childList: true, characterData: true }); });
    await way.getByText('The newest page design isn’t on Test site yet').waitFor({ timeout: 5000 }); assert.equal(await page.evaluate("window.said.some(s => s.includes('has everything'))"), false, 'an answer from before never shows'); await page.evaluate('window.wbLine.slow = 0');
    // Only what is in view counts as moved, so the small windows are tall enough for the whole card. Their widths differ because where a title breaks depends on the computer’s fonts.
    await way.getByRole('link', { name: 'Review and publish' }).evaluate((e: any) => e.scrollIntoView({ block: 'center' }));
    assert.equal(await leads('Review and publish'), '#/changes');
    for (const [now, says, to] of [["{ design: false }", 'Test site has the newest page design', '#/changes'], ["{ serving: 0 }", 'Nothing is on Test site yet', '#/changes'], ["{ design: true }", 'goes out with an earlier one', '#/changes'], ["{ serving: 3, design: false, down: true }", 'Can’t compare the drafts with Test site', '#/changes']] as const) {
      await page.evaluate(`Object.assign(window.wbLine, ${now})`); assert.deepEqual(await moved(page, async () => { await again(); await way.getByText(says).waitFor(); }), [], says); assert.equal(await leads('Review and publish'), to);
    }
    await page.evaluate("Object.assign(window.wbLine, { down: false, design: true }); window.wbLine.stages()");
    assert.deepEqual(await moved(page, async () => { await again(); await way.getByText('Releases shows how Production stands beside it').waitFor(); }), []); assert.equal(await leads('Review and publish'), '#/changes/to/test');
    // From the shortest button to the longest and back, which is where a row would wrap or not.
    for (const [now, says] of [["{ design: false, differ: [] }", 'Test site has everything'], ["{ design: true }", 'The newest page design isn’t on Test site yet'], ["{ design: false }", 'Test site has everything']] as const) {
      await page.evaluate(`Object.assign(window.wbLine, ${now})`); const at = () => way.locator('.wb-next .wb-control').evaluate((e: any) => { const b = e.getBoundingClientRect(); return [b.top, b.height]; }), was = await at();
      await again(); await way.getByText(says).waitFor(); assert.deepEqual(await at(), was, `${size.viewport.width}px: ${says}`);
    }
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true); assert.deepEqual(errors, []); await close();
  }
});

test('Source: with no answer to Bring them in they may be in, so it compares again', async () => {
  const { page, button, close } = await open('source'); await page.getByText('Test site has everything').waitFor(); await button('Look for changes').click(); await page.getByText('Visit has a new version').waitFor();
  await page.evaluate("window.wbLink.down = true; window.wbLine.design = true"); await button('Bring them in').click(); await page.getByText('The newest page design isn’t on Test site yet').waitFor({ timeout: 3000 }); assert.equal(await page.getByText('The changes are in.').count(), 0); await close();
});

test('Getting: a branch that has gone is looked for again, and nothing else is', async () => {
  for (const [code, does] of [['no-branch', 'connect'], ['too-long', 'look']] as const) { const { page, button, asked, close } = await open('getting'); await page.evaluate(`{ const { busy, ...s } = window.wbLink.state; window.wbLink.state = { ...s, trouble: { code: '${code}', says: 'Made up.' } }; }`); await button('Try again').waitFor(); await button('Try again').click(); assert.deepEqual((await asked()).slice(0, 1), [does]); await close(); }
});

test('the welcome: a wrong code leads back to its own field, and what was typed is kept', async () => {
  const { page, button, heading, type, close } = await open('welcome'), card = () => page.evaluate("(() => { const b = document.querySelector('.wb-welcome main'), g = document.querySelector('.wb-welcome footer [data-main]'); return [b, g].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }); })()");
  const at = await card(); await type('Code', 'AAAA-AAAA-AAAA'); await page.keyboard.press('Enter'); await heading('Make it yours'); assert.deepEqual(await card(), at);
  await type('Your name', 'Jo Example'); await type('Email', 'jo@example.test'); await type('Password', 'synthetic words for jo'); await button('Claim it').click(); await page.getByText('That code isn’t right').waitFor();
  assert.equal(await page.evaluate('document.activeElement.name'), 'code'); assert.deepEqual(await card(), at); await type('Code', 'K7QM-2WXR-9PLD'); await button('Go on').click(); assert.equal(await page.getByLabel('Your name', { exact: true }).inputValue(), 'Jo Example');
  await button('Claim it').click(); await page.waitForFunction("document.title === 'in'"); await close();
  for (const [size, drawing, wide] of [[WIDE, 'scenes/press-day', 480], [{ viewport: { width: 700, height: 900 } }, 'scenes/press-day', 480], [PHONE, 'crew/runner-day', 100]] as const) {
    const { page, close } = await open('welcome', size); const seen = await page.locator('.wb-press').evaluate(async (e: any) => { await e.decode(); return { src: e.currentSrc, wide: e.width, off: Math.abs(e.width / e.height - e.naturalWidth / e.naturalHeight) }; });
    assert.ok(seen.src.includes(drawing) && seen.wide >= wide && seen.off < .03, JSON.stringify(seen)); await close();
  }
});

test('Source: looking shows what would change, and it comes in only when someone says so', async () => {
  const { page, button, asked, errors, close } = await open('source');
  assert.equal(await button('Bring them in').getAttribute('aria-disabled'), 'true'); assert.deepEqual(await moved(page, async () => { await button('Look for changes').click(); await page.getByText('Visit has a new version').waitFor(); await button('Bring them in').click(); await page.getByText('The changes are in.').waitFor(); }), [], 'however long the list of changes is');
  await button('More for Old laptop').click(); await page.getByRole('button', { name: 'Remove', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Remove Old laptop?' }); await dialog.getByRole('button', { name: 'Remove the key' }).click(); await dialog.waitFor({ state: 'detached' }); await page.getByText('Old laptop was removed.').waitFor();
  await page.getByRole('heading', { name: 'Servers you agreed to' }).waitFor(); await page.getByText('In use', { exact: true }).waitFor();
  await button('More for ninefold/yard').click(); assert.equal(await button('Try it, and use it').isDisabled(), true, 'it is used already'); assert.equal(await page.getByRole('button', { name: 'Remove', exact: true }).isDisabled(), true, 'not the one it comes in with'); await page.keyboard.press('Escape');
  await button('Forget git.ninefold.example').click(); await page.getByText('git.ninefold.example is forgotten.').waitFor(); assert.deepEqual(await asked(), ['look', 'bring-in', 'remove-key', 'forget']); assert.deepEqual(errors, []); await close();
});

/** An owner’s first look at Home: the site came in, nobody publishes yet, and as after an import there is no exhibition. */
const arrive = async (how: object, name = 'Ninefold Yard') => {
  inside.begin(); Object.assign(inside, { name, owns: true, fresh: true }); for (const [id, e] of Object.entries(inside.content.entries)) if (e.collection === 'exhibition') delete inside.content.entries[id];
  const context = await browser.newContext(how), page: Page = await context.newPage(), errors: string[] = []; page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  return { page, card: page.locator('.wb-visit'), close: async () => { assert.deepEqual(errors, []); await context.close(); } };
};
for (const [look, how] of Object.entries({ computer: WIDE, phone: PHONE })) test(`${look}: Home says that the site is in and what comes next, until someone puts it away`, async () => {
  const { page, card, close } = await arrive(how); await page.goto(inside.url); await card.getByRole('heading', { name: 'Ninefold Yard is in' }).waitFor(); await page.getByRole('list', { name: /^Needs you/ }).waitFor();
  assert.deepEqual(await card.getByRole('link').evaluateAll((all: any[]) => all.map(a => a.getAttribute('href'))), ['#/pages', '#/people', '#/installation', '#/agents']); assert.equal(await page.getByText('Nothing needs you now.').count(), 0); assert.equal(await page.locator('.wb-worker').count(), 1);
  assert.equal(await card.getByText('Done').count(), 0); inside.content.entries.about!.revision = 2; inside.content.mark = '2'; await page.evaluate("location.hash = '#/in/pages/about'"); await page.getByRole('heading', { name: 'About the quarry', level: 1 }).waitFor(); await page.evaluate("location.hash = '#/home'"); await card.getByRole('link', { name: /^Edit a page.*Done$/ }).waitFor();
  await card.getByRole('button', { name: 'Hide this' }).press('Enter'); await card.waitFor({ state: 'detached' }); assert.equal(await page.evaluate('document.activeElement.id'), 'wb-main', 'the keyboard stays on the screen');
  await page.reload(); await page.getByRole('list', { name: /^Needs you/ }).waitFor(); assert.equal(await card.count(), 0, 'it stays away'); await close();
});

test('an owner who has been at Home for a while, and is then taken out of every stage, reads only what is known', async () => {
  const { page, card, close } = await arrive(WIDE); inside.fresh = false; await page.goto(`${inside.url}#/home`); await page.getByText('What visitors see').waitFor(); await page.waitForTimeout(3200);
  let tell = () => {}; inside.fresh = true; inside.held = { path: '/api/settings', until: new Promise<void>(ok => { tell = ok; }) }; await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByText('Reading what is published…').waitFor({ timeout: 2000 }); assert.equal(await page.getByText(/didn’t say|Can’t tell all/).count(), 0, 'nobody has waited long for that yet'); inside.held = null; tell(); await card.waitFor(); await close();
});

for (const [width, late] of [...[1920, 1280, 900, 768, 390, 320].map(w => [w, '/api/release/destinations'] as const), [1280, '/api/settings'] as const, [390, '/api/settings'] as const]) test(`${width}px: nothing moves when it is known late that nobody publishes yet (${late})`, async () => {
  const { page, card, close } = await arrive({ viewport: { width, height: 1400 } }); let tell = () => {}; inside.held = { path: late, until: new Promise<void>(ok => { tell = ok; }) };
  await page.goto(`${inside.url}#/home`); await page.getByText('The server didn’t say what is published.').waitFor(); await page.getByRole('list', { name: /^Needs you/ }).waitFor();
  const lists = () => page.locator('.wb-home > .wb-group').first().evaluate((e: any) => Math.round(e.getBoundingClientRect().y)), was = await lists();
  inside.held = null; tell(); await card.waitFor(); await page.waitForTimeout(200); assert.ok(Math.abs(await lists() - was) < 3, `${was} and ${await lists()}`);
  assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true); assert.deepEqual(await card.evaluate((c: any) => [...c.querySelectorAll('h2, p, .wb-row, img, button')].filter(e => { const a = e.getBoundingClientRect(), b = c.getBoundingClientRect(); return a.bottom > b.bottom + 1 || a.right > b.right + 1; }).map(e => e.textContent)), []); await close();
});
