import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { adminPool } from '../src/database.ts';
import { SITE } from '../src/fixture.ts';
import { fixtureLogin, localState } from '../src/local.ts';

// No doubles: the documented commands, the real server, Better Auth, PostgreSQL and the Workbench.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url));
const command = join(root, 'apps/server/src/local.ts');
const env = { ...process.env, WIBLET_LOCAL_COPY: '1' };
const said: string[] = [];
let server: ChildProcess | undefined, browser: any;

async function start(port: string): Promise<string> {
  server = spawn('node', [command, 'start'], { cwd: root, env: { ...env, PORT: port } });
  let now = ''; // From this process only, so an earlier address never counts as this start.
  server.stderr!.on('data', d => said.push(String(d)));
  return new Promise((ok, no) => {
    server!.once('close', code => no(new Error(`the server ended with ${code}: ${said.join('')}`)));
    server!.stdout!.on('data', d => { said.push(String(d)); now += d; const url = /Local Workbench: (http:\/\/\S+)\n/.exec(now); if (url) ok(url[1]!); });
  });
}
async function stop() {
  if (!server || server.exitCode !== null) return;
  const closed = once(server, 'close');
  server.kill('SIGINT');
  await closed;
}
after(async () => { await browser?.close(); await stop(); });
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };

test('create two exhibitions, edit both through an outage, start again and find each as it was left', { timeout: 200_000 }, async () => {
  const local = async (what: string) => said.push((await promisify(execFile)('node', [command, what], { cwd: root, env })).stdout);
  await local('fixture');
  // A copy kept from before these existed needs them.
  await local('allow-create'); await local('add-choices'); await local('make-owner');
  const dir = join(root, '.wiblet-local/journey/'), login = fixtureLogin(dir), stamp = Date.now();
  const url = await start('0'), hidden = `hidden-${stamp}`;
  const settings = (await localState(dir)).database;
  const asOwner = async (statement: string, values: string[]) => { const admin = adminPool(settings); try { return (await admin.query(statement, values)).rowCount; } finally { await admin.end(); } };
  // On this site, but nobody has access to it.
  await asOwner("SELECT create_draft($1, $2, '{title}'::text[])", [SITE, hidden]);

  browser = await chromium.launch();
  const problems: string[] = [];
  const visit = async (width: number, height: number) => {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e: Error) => problems.push(e.message));
    page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
    await page.goto(url);
    return page;
  };
  const signIn = async (p: any, password: string) => {
    await p.getByLabel('Email').fill(login.email);
    await p.getByLabel('Password').fill(password);
    await p.getByRole('button', { name: 'Sign in' }).click();
  };
  const stored = (p: any, id: string) => p.evaluate((id: string) => fetch(`/api/exhibitions/${id}/draft`).then(async r => ({ status: r.status, draft: (await r.json() as any).draft })), id);
  const page = await visit(1440, 900);
  const preview = page.frameLocator('iframe'), status = page.locator('.wb-status'), about = page.getByRole('textbox', { name: 'Description', exact: true });
  const cover = page.locator('[data-field=cover]'), artist = page.locator('[data-field=artist]'), alt = cover.getByLabel('Description for people who can’t see it');
  const date = (name: string) => page.getByRole('textbox', { name, exact: true });
  const nav = (name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
  const opened = (title: string) => page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
  const shows = async (frame: any, x: { title: string; artist: string; alt: string; printed: readonly string[] }, words: string) => {
    for (const text of [x.title, x.artist, ...x.printed, words]) await frame.getByText(text, { exact: true }).first().waitFor();
    const image = frame.getByRole('img', { name: x.alt, exact: true });
    await image.waitFor();
    assert.ok(await image.evaluate((i: any) => i.complete && i.naturalWidth > 0), 'the picture itself is drawn');
    return await image.getAttribute('src') as string;
  };

  await signIn(page, 'not the password at all');
  await page.getByText('That email and password don’t match an account.').waitFor();
  assert.equal((await stored(page, 'tides')).status, 401);
  await signIn(page, login.password);

  // Two exhibitions, each with its own words.
  const make = async (title: string, artist: string, asset: string, described: string, words: string, dates: { typed: readonly string[]; printed: readonly string[] }) => {
    await page.getByLabel('Title of the new exhibition').fill(title);
    await page.getByRole('button', { name: 'Create exhibition' }).click();
    await opened(title);
    const id: string = new URL(page.url()).hash.split('/').at(-1)!;
    // One date straight after the other, by keyboard, without waiting for the first to be saved.
    await date('Opens').focus(); await page.keyboard.type(dates.typed[0]!); await page.keyboard.press('Enter');
    await date('Closes').focus(); await page.keyboard.type(dates.typed[1]!); await page.keyboard.press('Enter');
    await delay(100); // Longer than a frame, in which the first box could take the keyboard back.
    assert.equal(await date('Closes').evaluate((e: any) => e === e.ownerDocument.activeElement), true);
    assert.deepEqual([await date('Opens').inputValue(), await date('Closes').inputValue()].map(d => d.slice(4).toLowerCase()), dates.typed); // After the weekday it adds.
    await about.fill(words);
    await page.getByRole('combobox', { name: 'Artist' }).selectOption({ label: artist });
    await alt.fill(described); // Before there is a picture. It goes with the first one chosen.
    await cover.locator('select').selectOption(asset);
    assert.equal(await alt.inputValue(), described);
    const src = await shows(preview, { title, artist, alt: described, printed: dates.printed }, words);
    assert.equal(await page.getByText('built-in examples').count(), 0, 'the choices are the server’s');
    return { id, title, artist, alt: described, printed: dates.printed, src, cover: { asset, alt: described } };
  };
  const low = await make(`Low water ${stamp}`, 'Alex Lee', 'tide-lines', 'Two dark lines above a blue sea.', 'Forty drawings of one shore.',
    { typed: ['12 feb 2027', '11 apr 2027'], printed: ['12 February', '11 April 2027'] });
  // Leaving at once: the switch waits for the save, then happens by itself.
  await nav('All exhibitions').click();
  await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  const before = await stored(page, low.id);
  assert.deepEqual([before.draft.body.opens, before.draft.body.closes], ['2027-02-12', '2027-04-11']);
  assert.deepEqual([before.draft.body.summary, before.draft.body.artist, before.draft.body.cover], ['Forty drawings of one shore.', 'alex-lee', low.cover]);
  const high = await make(`High water ${stamp}`, 'Sam Ray', 'river-banks', 'Two dark lines above a green bank.', 'Clay from three rivers.',
    { typed: ['3 may 2027', '30 may 2027'], printed: ['3 May', '30 May 2027'] });
  assert.notEqual(high.id, low.id); assert.notEqual(high.src, low.src);
  await nav(low.title).click(); await opened(low.title);
  await shows(preview, low, 'Forty drawings of one shore.');
  const other = await stored(page, high.id);
  assert.deepEqual([other.draft.body.opens, other.draft.body.closes], ['2027-05-03', '2027-05-30']);
  assert.deepEqual([other.draft.body.title, other.draft.body.summary, other.draft.body.artist, other.draft.body.cover], [high.title, 'Clay from three rivers.', 'sam-ray', high.cover]);
  assert.deepEqual(await stored(page, low.id), before, 'editing one leaves the other alone');
  await shot(page, 'connected-saved');

  // The server and PostgreSQL both stop with a change on screen. It can’t be saved, so a switch is held until the person chooses.
  await stop();
  await about.fill('Changed during the outage.');
  await status.getByText('No answer from the server').first().waitFor();
  const held = page.getByRole('alert').getByText(`Description in ${low.title} isn’t saved.`);
  await nav(high.title).click(); await held.waitFor();
  await shot(page, 'connected-held');
  await page.getByRole('button', { name: 'Stay here' }).click();
  await held.waitFor({ state: 'detached' }); await opened(low.title);
  assert.equal(await about.inputValue(), 'Changed during the outage.');
  await nav(high.title).click(); await held.waitFor();
  await page.getByRole('button', { name: 'Leave anyway' }).click();
  await page.locator('.wb-strip').getByText('Can’t open the draft').waitFor();

  assert.equal(await start(new URL(url).port), url);
  // Nothing is pressed: the draft, both lists and the page come back by themselves.
  await opened(high.title); await shows(preview, high, 'Clay from three rivers.');
  for (const [cell, names] of [[cover, ['river-banks.svg', 'tide-lines-red.svg', 'tide-lines.svg']], [artist, ['Alex Lee', 'Sam Ray']]] as const) {
    assert.deepEqual((await cell.locator('option').allTextContents()).sort(), [...names], 'the whole list is back');
    assert.equal(await cell.getByRole('button', { name: 'Try again' }).count(), 0);
  }
  assert.equal(await about.inputValue(), 'Clay from three rivers.', 'the kept change does not follow into the other exhibition');
  assert.deepEqual([await stored(page, high.id), await stored(page, low.id)], [other, before], 'both came through the restart, and the kept change is not sent from here');
  await nav(low.title).click(); await opened(low.title);
  await shows(preview, low, 'Changed during the outage.');
  let after = before;
  for (const until = Date.now() + 10_000; after.draft.revision === before.draft.revision && Date.now() < until; await delay(200)) after = await stored(page, low.id);
  assert.deepEqual(after.draft, { ...before.draft, revision: before.draft.revision + 1, body: { ...before.draft.body, summary: 'Changed during the outage.' } }, 'saved once, and nothing else changed');
  await status.getByText('Saved to draft').first().waitFor();
  await page.reload(); await opened(low.title);
  await shows(preview, low, 'Changed during the outage.');

  // An outage with an exhibition open. Coming back to the window asks for both lists, which fail, and then return unasked.
  await stop();
  await page.evaluate(() => { (globalThis as any).dispatchEvent(new Event('focus')); });
  for (const cell of [cover, artist]) await cell.getByText('This list may be out of date.').waitFor();
  await shot(page, 'connected-lists-out');
  assert.equal(await start(new URL(url).port), url);
  for (const cell of [cover, artist]) await cell.getByText('This list may be out of date.').waitFor({ state: 'detached' });
  await shows(preview, low, 'Changed during the outage.');
  assert.deepEqual(await stored(page, low.id), after);
  await shot(page, 'connected-lists-back');

  // A picture taken away after it was offered is refused beside its field, and nothing in that save is stored.
  const taken = (asset: string) => asOwner('DELETE FROM link_grants WHERE site = $1 AND id = $2', [SITE, asset]);
  assert.equal(await taken('tide-lines-red'), 1);
  await cover.locator('select').selectOption('tide-lines-red');
  await cover.getByText('This isn’t available to you. Choose another.').waitFor();
  const answered = page.waitForResponse((r: any) => r.request().method() === 'POST' && r.url().endsWith(`${low.id}/draft`));
  await about.fill('Typed beside a refused cover.'); // Sent with the refused cover, so it is refused too.
  assert.deepEqual(await (await answered).json(), { status: 'invalid', issues: { cover: 'This isn’t available to you. Choose another.' } });
  await preview.getByText('This cover image isn’t available to you').waitFor();
  await shot(page, 'connected-refused');
  assert.deepEqual(await stored(page, low.id), after, 'nothing in either save was stored');
  await cover.locator('select').selectOption('tide-lines');
  await shows(preview, low, 'Typed beside a refused cover.');
  const settled = async (id: string, words: string) => {
    for (const until = Date.now() + 10_000; Date.now() < until; await delay(200)) { const s = await stored(page, id); if (s.draft.body.summary === words) return s; }
    return assert.fail(`“${words}” was never stored`);
  };
  assert.deepEqual((await settled(low.id, 'Typed beside a refused cover.')).draft.body.cover, low.cover, 'with the description it had');

  // Access to the cover in use ends. It goes from the answer and the screen, and other words still save.
  assert.equal(await taken('tide-lines'), 1);
  await cover.getByText('Not available to you').waitFor(); await preview.locator('img').waitFor({ state: 'detached' });
  assert.doesNotMatch(JSON.stringify(await stored(page, low.id)) + await page.locator('body').innerText() + await preview.locator('body').innerHTML() + await page.evaluate(() => JSON.stringify({ ...sessionStorage })), /tide-lines|dark lines above a blue sea/);
  await about.fill('Saved without seeing the cover.');
  assert.ok(!('cover' in (await settled(low.id, 'Saved without seeing the cover.')).draft.body));
  await shot(page, 'connected-withheld');
  await local('add-choices'); // Given back, it is there as it was.
  await shows(preview, low, 'Saved without seeing the cover.');
  after = await stored(page, low.id);
  assert.deepEqual(after.draft.body, { ...before.draft.body, summary: 'Saved without seeing the cover.' });

  // The right to see one date ends. The date leaves the answer and the screen, the other end and other words still save, and nothing is lost.
  assert.equal(await asOwner("DELETE FROM draft_grants WHERE site = $1 AND name = $2 AND field = 'closes'", [SITE, low.id]), 2);
  await preview.locator('.when').getByText('Not shown to you').waitFor(); await date('Closes').waitFor({ state: 'detached' });
  assert.doesNotMatch(JSON.stringify(await stored(page, low.id)) + await page.locator('body').innerText() + await preview.locator('body').innerHTML() + await page.evaluate(() => JSON.stringify({ ...sessionStorage }))
    + (await page.locator('input').evaluateAll((all: any[]) => all.map(i => i.value))).join(), /2027-04-11|11 apr/i);
  await date('Opens').fill('14 feb 2027'); await page.keyboard.press('Enter');
  await about.fill('Saved without seeing when it closes.');
  const partial = (await settled(low.id, 'Saved without seeing when it closes.')).draft;
  assert.deepEqual([partial.body.opens, 'closes' in partial.body], ['2027-02-14', false]);
  await shot(page, 'connected-hidden-date');
  await asOwner(`INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, $2, id, action, 'closes' FROM identity."user", unnest('{read,save}'::text[]) action WHERE email = $3`, [SITE, low.id, login.email]);
  low.printed = ['14 February', '11 April 2027'];
  await shows(preview, low, 'Saved without seeing when it closes.');
  after = await stored(page, low.id);
  assert.deepEqual(after.draft.body, { ...before.draft.body, opens: '2027-02-14', summary: 'Saved without seeing when it closes.' });

  // Another browser has nothing kept locally, so what it shows came from the database.
  const phone = await visit(390, 844);
  await signIn(phone, login.password);
  for (const [x, words] of [[low, 'Saved without seeing when it closes.'], [high, 'Clay from three rivers.']] as const) {
    await phone.locator('.wb-list').getByRole('link', { name: x.title }).click();
    assert.equal(await shows(phone.frameLocator('iframe'), x, words), x.src, 'each with its own cover');
    await shot(phone, `connected-phone-${x.artist === 'Alex Lee' ? 'low' : 'high'}`);
    await phone.getByRole('button', { name: 'Menu' }).click();
    await phone.getByRole('link', { name: 'All exhibitions' }).click();
  }
  assert.deepEqual([await stored(phone, low.id), await stored(phone, high.id)], [after, other]);

  // An exhibition this person may not open looks exactly like one that was never there.
  const refused = async (id: string) => {
    await page.evaluate((id: string) => { (globalThis as any).location.hash = `#/exhibitions/${id}`; }, id);
    await page.locator('.wb-strip').getByText('No access').waitFor();
    const seen: string = await page.locator('body').innerText();
    assert.ok(!seen.includes(id));
    await nav('All exhibitions').click(); await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
    assert.ok(!(await page.locator('body').innerText()).includes(id), 'and it is not listed');
    return { seen, answer: await page.evaluate((id: string) => fetch(`/api/exhibitions/${id}/draft`).then(async r => [r.status, await r.text()]), id) };
  };
  assert.deepEqual(await refused(hidden), await refused(`never-${stamp}`));

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();
  assert.deepEqual([(await stored(page, low.id)).status, (await stored(page, high.id)).status], [401, 401]);
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);
  assert.equal((await stored(phone, low.id)).status, 200, 'signing out ends this session, not the other one');
  assert.deepEqual(problems, []);
  assert.ok(!said.join('').includes(login.password), 'sign-in details are never printed');
});
