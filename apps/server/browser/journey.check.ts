import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { adminPool, identityPool } from '../src/database.ts';
import { SITE } from '../src/fixture.ts';
import { addPerson } from '../src/identity.ts';
import { compose, fixtureLogin, localState } from '../src/local.ts';

// No doubles: the documented commands, the real server, Better Auth, PostgreSQL and the Workbench.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url));
const command = join(root, 'apps/server/src/local.ts');
const env = { ...process.env, WIBLET_LOCAL_COPY: '1' };
const said: string[] = [];
let server: ChildProcess | undefined, browser: any;

async function start(port: string, ...options: string[]): Promise<string> {
  server = spawn('node', [...options, command, 'start'], { cwd: root, env: { ...env, PORT: port } });
  let now = ''; // From this process only, so an earlier address never counts as this start.
  server.stderr!.on('data', d => said.push(String(d)));
  return new Promise((ok, no) => {
    server!.once('close', code => no(new Error(`the server ended with ${code}: ${said.join('')}`)));
    server!.stdout!.on('data', d => { said.push(String(d)); now += d; const url = /Local Workbench: (http:\/\/\S+)\n/.exec(now); if (url) ok(url[1]!); });
  });
}
async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const closed = once(server, 'close');
  server.kill('SIGINT'); server.kill('SIGCONT'); // A failed check may have left it paused.
  await closed;
}
after(async () => { await browser?.close(); await stop(); compose(await localState(join(root, '.wiblet-local/journey/')), 'stop', 'db'); }); // A server that was killed didn’t stop it.
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };

const local = async (what: string) => said.push((await promisify(execFile)('node', [command, what], { cwd: root, env })).stdout);
const dir = join(root, '.wiblet-local/journey/');
const asOwner = async (statement: string, values: unknown[]) => { const admin = adminPool((await localState(dir)).database); try { return await admin.query(statement, values); } finally { await admin.end(); } };
/** Starts from the documented commands. A copy kept from before some of these existed needs them all. */
async function begin(): Promise<string> {
  await stop();
  await local('fixture'); await local('allow-create'); await local('add-choices'); await local('make-owner');
  const url = await start('0');
  // What earlier runs lent, so each starts with one person who may use the example's own.
  await asOwner(`DELETE FROM link_grants WHERE id LIKE 'journey-%' OR actor IN (SELECT id FROM identity."user" WHERE email LIKE 'kit-%@example.test')`, []);
  browser ??= await chromium.launch();
  return url;
}
/** Someone new, with a real account and no access yet. */
const newColleague = async (stamp: number) => {
  const kit = { name: 'Kit Example', email: `kit-${stamp}@example.test`, password: randomBytes(24).toString('base64url') };
  const state = await localState(dir), accounts = identityPool(state.database);
  try { return { ...kit, id: await addPerson(accounts, state.secret, kit) }; } finally { await accounts.end(); }
};
/** Playwright’s own message about a failed `fill` quotes what was typed. */
const signIn = async (p: any, who: { email: string; password: string }) => { await p.getByLabel('Email').fill(who.email); await p.getByLabel('Password').fill(who.password).catch(() => { throw new Error('the password could not be typed'); }); await p.getByRole('button', { name: 'Sign in' }).click(); };

test('create two exhibitions, edit both through an outage, start again and find each as it was left', { timeout: 200_000 }, async () => {
  const url = await begin(), login = fixtureLogin(dir), stamp = Date.now(), hidden = `hidden-${stamp}`;
  // On this site, but nobody has access to it.
  await asOwner("SELECT create_draft($1, $2, '{title}'::text[])", [SITE, hidden]);

  const problems: string[] = [];
  const visit = async (width: number, height: number) => {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e: Error) => problems.push(e.message));
    page.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
    await page.goto(url);
    return page;
  };
  const stored = (p: any, id: string) => p.evaluate((id: string) => fetch(`/api/exhibitions/${id}/draft`).then(async r => ({ status: r.status, draft: (await r.json() as any).draft })), id);
  const page = await visit(1440, 900);
  const preview = page.frameLocator('iframe'), status = page.locator('.wb-status'), about = page.getByRole('textbox', { name: 'Description', exact: true });
  const cover = page.locator('[data-field=cover]'), artist = page.locator('[data-field=artist]'), alt = cover.getByLabel('Description for people who can’t see it');
  const date = (name: string) => page.getByRole('textbox', { name, exact: true });
  const nav = (name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
  /** To an exhibition through its list, or straight to its address, as a link from elsewhere does. */
  const pick = async (title: string) => { await nav('Exhibitions').click(); await page.locator('.wb-list').getByRole('link', { name: title }).click(); };
  const straight = (id: string) => page.evaluate((id: string) => { (globalThis as any).location.hash = `#/exhibitions/${id}`; }, id);
  const opened = (title: string) => page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
  const shows = async (frame: any, x: { title: string; artist: string; alt: string; printed: readonly string[] }, words: string) => {
    for (const text of [x.title, x.artist, ...x.printed, words]) await frame.getByText(text, { exact: true }).first().waitFor();
    const image = frame.getByRole('img', { name: x.alt, exact: true });
    await image.waitFor();
    assert.ok(await image.evaluate((i: any) => i.complete && i.naturalWidth > 0), 'the picture itself is drawn');
    return await image.getAttribute('src') as string;
  };

  await signIn(page, { ...login, password: 'not the password at all' });
  await page.getByText('That email and password don’t match an account.').waitFor();
  assert.equal((await stored(page, 'tides')).status, 401);
  await signIn(page, login);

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
  await nav('Exhibitions').click();
  await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  const before = await stored(page, low.id);
  assert.deepEqual([before.draft.body.opens, before.draft.body.closes], ['2027-02-12', '2027-04-11']);
  assert.deepEqual([before.draft.body.summary, before.draft.body.artist, before.draft.body.cover], ['Forty drawings of one shore.', 'alex-lee', low.cover]);
  const high = await make(`High water ${stamp}`, 'Sam Ray', 'river-banks', 'Two dark lines above a green bank.', 'Clay from three rivers.',
    { typed: ['3 may 2027', '30 may 2027'], printed: ['3 May', '30 May 2027'] });
  assert.notEqual(high.id, low.id); assert.notEqual(high.src, low.src);
  await pick(low.title); await opened(low.title);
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
  // It was sent and nobody answered, so it may be stored. Saying it isn’t would be a guess.
  const held = page.getByRole('alert').getByText(`Description in ${low.title} may not be saved.`);
  await straight(high.id); await held.waitFor();
  assert.equal(await page.getByRole('alert').getByText('isn’t saved').count(), 0);
  await shot(page, 'connected-held');
  await page.getByRole('button', { name: 'Stay here' }).click();
  await held.waitFor({ state: 'detached' }); await opened(low.title);
  assert.equal(await about.inputValue(), 'Changed during the outage.');
  await straight(high.id); await held.waitFor();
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
  await pick(low.title); await opened(low.title);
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
  const taken = async (asset: string) => (await asOwner('DELETE FROM link_grants WHERE site = $1 AND id = $2', [SITE, asset])).rowCount;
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
  assert.equal((await asOwner("DELETE FROM draft_grants WHERE site = $1 AND name = $2 AND field = 'closes'", [SITE, low.id])).rowCount, 2);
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
  await signIn(phone, login);
  for (const [x, words] of [[low, 'Saved without seeing when it closes.'], [high, 'Clay from three rivers.']] as const) {
    await phone.locator('.wb-list').getByRole('link', { name: x.title }).click();
    assert.equal(await shows(phone.frameLocator('iframe'), x, words), x.src, 'each with its own cover');
    await shot(phone, `connected-phone-${x.artist === 'Alex Lee' ? 'low' : 'high'}`);
    await phone.getByRole('button', { name: 'Menu' }).click();
    await phone.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Exhibitions', exact: true }).click();
  }
  assert.deepEqual([await stored(phone, low.id), await stored(phone, high.id)], [after, other]);

  // An exhibition this person may not open looks exactly like one that was never there.
  const refused = async (id: string) => {
    await page.evaluate((id: string) => { (globalThis as any).location.hash = `#/exhibitions/${id}`; }, id);
    await page.locator('.wb-strip').getByText('No access').waitFor();
    const seen: string = await page.locator('body').innerText();
    assert.ok(!seen.includes(id));
    await nav('Exhibitions').click(); await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
    assert.ok(!(await page.locator('body').innerText()).includes(id), 'and it is not listed');
    return { seen, answer: await page.evaluate((id: string) => fetch(`/api/exhibitions/${id}/draft`).then(async r => [r.status, await r.text()]), id) };
  };
  assert.deepEqual(await refused(hidden), await refused(`never-${stamp}`));

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor(); await page.getByText('This is the local example, with invented people and content. It can’t be claimed.').waitFor();
  assert.deepEqual([(await stored(page, low.id)).status, (await stored(page, high.id)).status], [401, 401]);
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);
  assert.equal((await stored(phone, low.id)).status, 200, 'signing out ends this session, not the other one');
  assert.deepEqual(problems, []);
  assert.ok(!said.join('').includes(login.password), 'sign-in details are never printed');
});

test('an artist withdrawn during a conflict is refused or hidden, and the work goes on', { timeout: 150_000 }, async () => {
  const url = await begin(), jo = fixtureLogin(dir), stamp = Date.now(), title = `Slack water ${stamp}`;
  const kit = await newColleague(stamp), kitId = kit.id;
  const joId = (await asOwner('SELECT id FROM identity."user" WHERE email = $1', [jo.email])).rows[0].id;
  // Kit may use them all: nobody can replace an artist they can’t see. Jo is lent Mia later, and is never given Noor.
  const alex = { id: 'alex-lee', name: 'Alex Lee' }, sam = { id: 'sam-ray', name: 'Sam Ray' }, mia = { id: `journey-mia-${stamp}`, name: `Mia Cole ${stamp}` }, never = { id: `journey-noor-${stamp}`, name: `Noor Vale ${stamp}` };
  for (const a of [mia, never]) await asOwner("INSERT INTO link_targets VALUES ($1, 'artist', $2, $3, NULL)", [SITE, a.id, a.name]);
  const lend = (who: string, ...ids: string[]) => asOwner("INSERT INTO link_grants SELECT $1, 'artist', id, $2 FROM unnest($3::text[]) id ON CONFLICT DO NOTHING", [SITE, who, ids]);
  const withdraw = async (...ids: string[]) => assert.equal((await asOwner("DELETE FROM link_grants WHERE site = $1 AND kind = 'artist' AND actor = $2 AND id = ANY($3)", [SITE, joId, ids])).rowCount, ids.length);
  await lend(kitId, alex.id, sam.id, mia.id, never.id);

  const problems: string[] = [];
  // Every answer the real server gives Jo, in any browser, is read on its way in and passed on as it was, with when it was asked for.
  const heard: { asked: number; path: string; text: string }[] = [], sent: any[] = [];
  /** Answers to what was asked after a moment. One asked for earlier may rightly hold what was still allowed. */
  const since = (moment: number) => heard.filter(h => h.asked > moment).map(h => h.text).join('\n');
  let blind = false, held: Promise<void> | null = null;
  const listen = (p: any) => p.route('**/api/**', async (route: any) => {
    const q = route.request(), path = new URL(q.url()).pathname, saving = q.method() === 'POST' && path.endsWith('/draft');
    if (saving) { sent.push(JSON.parse(q.postData()).body.artist); await held; }
    if (blind && path.includes('/choices/')) return route.abort();
    const asked = performance.now();
    try { const r = await route.fetch(); heard.push({ asked, path, text: await r.text() }); await route.fulfill({ response: r }); } catch { await route.abort().catch(() => {}); } // The server is down, or the page was left.
  });
  const visit = async (who: typeof jo, width: number, height: number) => {
    const p = await (await browser.newContext({ viewport: { width, height } })).newPage();
    p.setDefaultTimeout(12_000); p.on('pageerror', (e: Error) => problems.push(e.message)); if (who === jo) await listen(p);
    await p.goto(url); await signIn(p, who); await p.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
    return p;
  };
  const page = await visit(jo, 1440, 900), other = await visit(kit, 1024, 768);
  page.on('dialog', (d: any) => d.accept().catch(() => {}));

  const status = page.locator('.wb-status'), strip = page.locator('.wb-strip[role=alert]'), preview = page.frameLocator('iframe');
  const cell = page.locator('[data-field=artist]'), artist = page.getByRole('combobox', { name: 'Artist' }), both = page.getByRole('group', { name: 'Two values for Artist' });
  const about = page.getByRole('textbox', { name: 'Description', exact: true }), saved = () => status.getByText('Saved to draft').first().waitFor();
  /** Everything on screen or offered to a screen reader, here and in the page it previews. Not the markup. */
  const shown = async () => await page.locator('body').ariaSnapshot() + await page.locator('body').innerText() + await preview.locator('body').innerText();
  const markup = async () => await page.evaluate(() => (globalThis as any).document.body.innerHTML) + await preview.locator('body').innerHTML();
  const kept = () => page.evaluate(() => JSON.stringify({ ...sessionStorage })) as Promise<string>;
  const none = (text: string, ...gone: { id: string; name: string }[]) => { for (const a of gone) for (const x of [a.id, a.name]) assert.ok(!text.includes(x), x); };
  const tabTo = async (name: string) => {
    for (let i = 0; i < 60; i++) { if (await page.evaluate(() => (globalThis as any).document.activeElement.innerText?.replace(/\s+/g, ' ')) === name) return; await page.keyboard.press('Tab'); }
    assert.fail(`${name} was never reached`);
  };

  await page.getByLabel('Title of the new exhibition').fill(title); await page.getByRole('button', { name: 'Create exhibition' }).click();
  await page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
  const id: string = new URL(page.url()).hash.split('/').at(-1)!;
  await about.fill('Before.'); await saved();
  await asOwner("INSERT INTO draft_grants SELECT $1, $2, $3, action, field FROM unnest('{read,save}'::text[]) action, unnest('{title,artist,summary}'::text[]) field", [SITE, id, kitId]);
  /** Coming back to the window is what asks for a list again when it was read without trouble. */
  const comeBack = () => page.evaluate(() => { (globalThis as any).dispatchEvent(new Event('focus')); });
  /** What PostgreSQL holds, whoever may see it. */
  const stored = async () => (await asOwner('SELECT e.actor, e.body, e.revision::int AS revision FROM edits e JOIN site_drafts d ON d.draft = e.draft WHERE d.site = $1 AND d.name = $2 ORDER BY e.revision DESC LIMIT 1', [SITE, id])).rows[0];
  let n = 0;
  const kitChooses = async (value: string) => assert.equal((await other.evaluate(async ([id, operationId, value]: string[]) => {
    const at = `/api/exhibitions/${id}/draft`, { draft } = await (await fetch(at)).json() as any;
    return (await fetch(at, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draftId: id, operationId, baseRevision: draft.revision, body: { ...draft.body, artist: value } }) })).json();
  }, [id, `kit-${++n}`, value])).status, 'saved');
  /** Jo picks one by keyboard, and Kit’s is stored before Jo’s arrives. */
  const race = async (key: string, mine: string, theirs: string) => {
    let release!: () => void; const out = sent.length; held = new Promise(r => { release = r; });
    await artist.focus(); await page.keyboard.press(key); assert.equal(await artist.inputValue(), mine);
    for (let i = 0; sent.length === out; i++) { assert.ok(i < 100, 'nothing was sent'); await delay(50); }
    await kitChooses(theirs); held = null; release();
  };
  /** The page is loaded again while the lists can’t be read, so nothing can name either. */
  const unname = async () => { blind = true; await page.reload(); await both.getByText(/^Can’t show either of these now\./).waitFor(); none(await shown() + await markup(), alex, sam); };

  // 1. Jo’s own choice is withdrawn before Jo settles the conflict with it.
  await race('a', alex.id, sam.id); await both.waitFor(); await unname();
  await withdraw(alex.id); let mark = performance.now(); sent.length = 0;
  const base = await stored(); assert.deepEqual([base.actor, base.body.artist], [kitId, sam.id]);
  await tabTo('A choice we can’t show Use yours');
  await page.evaluate(() => { // Every status there is from now on, however briefly.
    const { document, MutationObserver } = globalThis as any, words: string[] = (globalThis as any).statuses = [];
    new MutationObserver(() => { words.push(document.querySelector('.wb-status')?.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.keyboard.press('Enter'); await both.waitFor({ state: 'detached' });
  await strip.getByText(/Not saved\. The server refused this value/).waitFor(); await cell.getByText('This isn’t available to you. Choose another.').first().waitFor();
  assert.ok(heard.some(h => h.asked > mark && h.text === '{"status":"invalid","issues":{"artist":"This isn’t available to you. Choose another."}}'), 'the real server refused it');
  assert.deepEqual([sent, await stored()], [[alex.id], base], 'nothing was stored');
  blind = false; await artist.locator('option', { hasText: sam.name }).waitFor({ state: 'attached' });
  assert.ok(!(await shown() + await markup()).includes(alex.name)); await shot(page, 'connected-artist-refused');
  // Jo’s browser still knows the ID Jo chose: it is Jo’s unsaved work. The server never repeats it, and it is not shown.
  const words: string[] = await page.evaluate(() => (globalThis as any).statuses);
  assert.match(words.join(' | '), /Not saved/); assert.doesNotMatch(words.join(' | '), /Saved to draft/, 'a refused choice is never called saved');
  assert.ok((await kept()).includes(alex.id)); assert.ok((await markup()).includes(alex.id)); assert.ok(!(await shown()).includes(alex.id)); none(since(mark), alex);
  // Opened again, it is still unsaved work, still refused and still nameless.
  await page.reload(); await strip.getByText(/Not saved\. The server refused this value/).waitFor(); await artist.locator('option', { hasText: sam.name }).waitFor({ state: 'attached' });
  none(since(mark), alex); assert.ok(!(await shown() + await markup()).includes(alex.name)); assert.deepEqual(await stored(), base);
  // Given back, the same choice goes through.
  await local('add-choices'); await comeBack(); await artist.locator('option', { hasText: alex.name }).waitFor({ state: 'attached' });
  await strip.getByRole('button', { name: 'Try again' }).click(); await saved(); await strip.waitFor({ state: 'detached' });
  await preview.getByText(alex.name, { exact: true }).first().waitFor();
  const back = await stored(); assert.deepEqual([back.actor, back.body.artist, back.body.summary], [joId, alex.id, 'Before.']);

  // 2. On a narrow screen, both are withdrawn during another conflict.
  await page.setViewportSize({ width: 390, height: 844 });
  const show = page.getByRole('button', { name: /Show fields/ });
  if (await show.isVisible()) await show.click();
  await kitChooses(never.id); await cell.getByText('Not available to you').waitFor(); // First, one Jo was never given.
  none(await shown() + await markup() + await kept(), alex, never);
  await kitChooses(sam.id); await artist.waitFor(); assert.equal(await artist.inputValue(), sam.id);
  await kitChooses(alex.id); await page.waitForFunction(() => (globalThis as any).document.querySelector('[data-field=artist] select')?.value === 'alex-lee');
  await lend(joId, mia.id);
  await comeBack(); await artist.locator('option', { hasText: mia.name }).waitFor({ state: 'attached' });
  await race('M', mia.id, sam.id); await both.waitFor(); blind = true; await page.reload();
  await strip.getByText(/Two values, choose one/).waitFor(); if (await show.isVisible()) await show.click();
  await both.getByText(/^Can’t show either of these now\./).waitFor(); none(await shown() + await markup(), mia, sam);
  const during = await stored(); sent.length = 0;
  await withdraw(mia.id, sam.id); mark = performance.now(); blind = false;
  await cell.getByText('Not available to you').waitFor(); await both.waitFor({ state: 'detached' }); await page.locator('.wb-strip').getByText('You can no longer see Artist.').waitFor();
  none(await shown() + await markup() + await kept(), mia, sam); await shot(page, 'connected-artists-withdrawn');
  const reads = () => heard.filter(h => h.asked > mark && h.path.endsWith(`/${id}/draft`)).length;
  for (const until = Date.now() + 15_000; reads() < 3; await delay(200)) assert.ok(Date.now() < until, 'the page kept asking');
  none(since(mark), mia, sam);
  assert.deepEqual([sent, await stored()], [[], during], 'nothing was sent, and Kit’s stays in the draft');
  // Other words still save, around a value Jo can’t see.
  await about.fill('Written beside a hidden artist.'); await saved();
  let last = await stored();
  for (const until = Date.now() + 10_000; last.body.summary !== 'Written beside a hidden artist.' && Date.now() < until; await delay(200)) last = await stored();
  assert.deepEqual([last.actor, last.body], [joId, { ...during.body, summary: 'Written beside a hidden artist.' }]);
  assert.deepEqual(sent.filter(a => a !== undefined), [], 'and it was never sent');

  // 3. The server and PostgreSQL restart. Opened again it is still hidden, here and in a browser that never knew it.
  await stop(); assert.equal(await start(new URL(url).port), url);
  await page.reload(); await page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
  await preview.getByText('Written beside a hidden artist.').waitFor();
  none(await shown() + await markup() + await kept() + since(mark), mia, sam);
  const fresh = await visit(jo, 1440, 900), raw = await fresh.evaluate((id: string) => Promise.all(['', `/${id}/draft`, `/${id}/choices/artist`].map(p => fetch(`/api/exhibitions${p}`).then(r => r.text()))), id);
  none(raw.join(), mia, sam); assert.ok(!('artist' in JSON.parse(raw[1]).draft.body));
  assert.deepEqual(JSON.parse(raw[2]), { status: 'denied' }, 'nor what could take its place');
  none(since(mark), mia, sam); // Not once since they were withdrawn, in either browser.
  assert.deepEqual(await stored(), last);
  // Given back, it is there as Kit left it.
  await lend(joId, sam.id); await fresh.getByRole('link', { name: title }).first().click();
  await fresh.frameLocator('iframe').getByText(sam.name, { exact: true }).first().waitFor();
  none(since(0), never); // The server never told Jo, in either browser, of one Jo was never given.
  assert.deepEqual(problems, []); assert.ok(![jo.password, kit.password].some(p => said.join('').includes(p)));
});

/** Loaded into the server on trial, and asleep until SIGUSR2. Then the process dies as it is about to answer a save, which it has committed. */
const DIES = `--import=data:text/javascript,${encodeURIComponent(`import { ServerResponse } from 'node:http';
const { writeHead } = ServerResponse.prototype; let armed = false;
process.on('SIGUSR2', () => { armed = true; console.log('armed'); });
ServerResponse.prototype.writeHead = function (...all) {
  if (armed && this.req.method === 'POST' && this.req.url.endsWith('/draft')) process.kill(process.pid, 'SIGKILL');
  return writeHead.apply(this, all);
};`)}`;

test('two people choose covers at once, and a save cut off by a crash is stored once or not at all, and said so', { timeout: 240_000 }, async () => {
  await begin(); await stop(); const url = await start('0', DIES);
  const jo = fixtureLogin(dir), stamp = Date.now(), title = `Neap tide ${stamp}`, kit = await newColleague(stamp);
  const joId: string = (await asOwner('SELECT id FROM identity."user" WHERE email = $1', [jo.email])).rows[0].id;
  // What to type in the list for each, and what it is called.
  const lines = { id: 'tide-lines', name: 'tide-lines.svg' }, red = { id: 'tide-lines-red', name: 'tide-lines-red.svg' }, river = { id: 'river-banks', name: 'river-banks.svg' };
  await asOwner("INSERT INTO link_grants SELECT $1, 'asset', id, $2 FROM unnest($3::text[]) id", [SITE, kit.id, [lines.id, red.id, river.id]]);

  const problems: string[] = [];
  /** A person at the real Workbench. Nothing sent or answered is changed on the way, only noted. */
  const arrive = async (who: { email: string; password: string }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await context.newPage();
    const sent: { at: number; request: any; answer?: { at: number; said: any } }[] = [], statuses: { at: number; text: string }[] = [];
    await context.exposeBinding('noteStatus', (_: unknown, text: string) => { statuses.push({ at: performance.now(), text }); });
    await context.addInitScript(() => { // Every status there is, however briefly.
      const w = globalThis as any; if (w.top !== w) return; let last = '';
      new w.MutationObserver(() => { const text = w.document.querySelector('.wb-status')?.textContent ?? ''; if (text !== last) { last = text; if (text) w.noteStatus(text); } }).observe(w.document, { subtree: true, childList: true, characterData: true });
    });
    const saving = new Map<unknown, (typeof sent)[number]>();
    page.on('request', (q: any) => { if (q.method() === 'POST' && q.url().endsWith('/draft')) { const s = { at: performance.now(), request: JSON.parse(q.postData()) }; sent.push(s); saving.set(q, s); } });
    page.on('response', (r: any) => { const s = saving.get(r.request()), at = performance.now(); if (s) void r.json().then((said: any) => { s.answer = { at, said }; }, () => {}); });
    page.setDefaultTimeout(20_000); page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('dialog', (d: any) => d.accept().catch(() => {}));
    await page.goto(url); await signIn(page, who); await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
    const list = page.locator('[data-field=cover] select');
    return {
      page, sent, statuses, list, both: page.getByRole('group', { name: 'Two values for Cover image' }), says: (text: string) => page.locator('.wb-status').getByText(text).first().waitFor(),
      /** By keyboard, as someone searches a list. Gives the moment it was chosen. */
      async choose(cover: { id: string; name: string }) { await list.locator('option', { hasText: cover.name }).waitFor({ state: 'attached' }); await list.focus(); const at = performance.now(); await page.keyboard.type(cover.name); assert.equal(await list.inputValue(), cover.id); return at; },
      async shows(cover: { id: string }) {
        for (const until = Date.now() + 20_000; ; await delay(100)) { if (await list.count() && await list.inputValue() === cover.id) break; assert.ok(Date.now() < until, `${cover.id} never came`); }
        await page.locator('.wb-status').getByText('Saved to draft').first().waitFor(); await page.frameLocator('iframe').locator('img').first().waitFor();
        return page.frameLocator('iframe').locator('img').first().getAttribute('src');
      },
    };
  };
  const a = await arrive(jo), b = await arrive(kit);
  await a.page.getByLabel('Title of the new exhibition').fill(title); await a.page.getByRole('button', { name: 'Create exhibition' }).click();
  await a.page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
  const id: string = new URL(a.page.url()).hash.split('/').at(-1)!, address = `${url}#/exhibitions/${id}`;
  await a.choose(lines); await a.shows(lines);
  await asOwner(`INSERT INTO draft_grants SELECT $1, $2, $3, action, field FROM unnest('{read,save}'::text[]) action, unnest('{title,opens,closes,artist,cover,summary}'::text[]) field`, [SITE, id, kit.id]);
  await b.page.goto(address); await b.page.reload(); await b.shows(lines);

  /** Every edit PostgreSQL holds for this exhibition, oldest first. */
  const edits = async (): Promise<{ actor: string; operation: string; cover: any; revision: number }[]> =>
    (await asOwner("SELECT e.actor, e.operation, e.body -> 'cover' AS cover, e.revision::int AS revision FROM edits e JOIN site_drafts d ON d.draft = e.draft WHERE d.site = $1 AND d.name = $2 ORDER BY e.revision", [SITE, id])).rows;
  /** Runs `during` while no save of this draft can go on. Saves queue in the order they came. */
  const admin = adminPool((await localState(dir)).database);
  const saves = async (state: string) => (await admin.query(`SELECT pid FROM pg_stat_activity WHERE usename = 'wiblet_drafts' AND query LIKE '%save_draft%' AND ${state}`)).rows.map(r => r.pid as number);
  const until = async (what: string, done: () => Promise<boolean> | boolean, ms = 20_000) => { for (const end = Date.now() + ms; !await done(); await delay(20)) assert.ok(Date.now() < end, `never: ${what}`); };
  const waiting = "wait_event_type = 'Lock'";
  const whileLocked = async (during: (release: () => Promise<unknown>) => Promise<void>) => {
    const holder = await admin.connect();
    try {
      await holder.query('BEGIN'); await holder.query('SELECT FROM drafts WHERE id = (SELECT draft FROM site_drafts WHERE site = $1 AND name = $2) FOR UPDATE', [SITE, id]);
      await during(() => holder.query('COMMIT'));
    } finally { await holder.query('ROLLBACK').catch(() => {}); holder.release(); }
  };
  const gone = async () => { const { signalCode } = server!; if (!signalCode) await once(server!, 'close'); assert.equal(server!.signalCode, 'SIGKILL'); };
  /** The server dies after PostgreSQL has done the save and before it is told to commit it. */
  const dieBeforeCommit = async (choose: () => Promise<number>) => {
    let at = 0;
    await whileLocked(async release => {
      at = await choose(); await until('a save waiting', async () => (await saves(waiting)).length === 1);
      const [pid] = await saves(waiting);
      server!.kill('SIGSTOP'); await release();
      await until('the save done but not committed', async () => (await saves("state = 'idle in transaction' AND backend_xid IS NOT NULL")).includes(pid!), 3000);
      server!.kill('SIGKILL'); await gone();
      await until('that transaction over', async () => !(await saves('true')).includes(pid!));
    });
    return at;
  };
  /** The server dies after PostgreSQL has committed the save and before anyone is told. */
  const dieBeforeAnswer = async (choose: () => Promise<number>) => {
    const from = said.length; server!.kill('SIGUSR2'); await until('armed', () => said.slice(from).join('').includes('armed'));
    const at = await choose(); await gone(); return at;
  };
  const again = async () => assert.equal(await start(new URL(url).port, DIES), url);
  /** From a choice on, one request was made, repeated exactly until answered, and nothing said saved before that answer. */
  const oneRequest = async (who: typeof a, since: number, answer: string) => {
    await until('an answer', () => who.sent.some(s => s.at > since && s.answer), 40_000); // The page waits up to 30 seconds between tries.
    const tries = who.sent.filter(s => s.at > since), answered = tries.find(s => s.answer)!;
    assert.ok(tries.length > 1, 'it was sent again'); for (const s of tries) assert.deepEqual(s.request, tries[0]!.request, 'the same operation, base and body');
    assert.equal(answered, tries.at(-1), 'and not after an answer'); assert.equal(answered.answer!.said.status, answer);
    const words = who.statuses.filter(s => s.at > since && s.at < answered.answer!.at).map(s => s.text);
    assert.ok(words.length); assert.doesNotMatch(words.join(' | '), /Saved to draft/, 'nothing said saved before the answer');
    if (answer === 'saved') await until('it says so after', () => who.statuses.some(s => s.at > answered.answer!.at && /Saved to draft/.test(s.text)));
    return { operation: tries[0]!.request.operationId as string, cover: tries[0]!.request.body.cover, said: answered.answer!.said, words: words.join(' | ') };
  };
  /** What each person sees is what is stored. */
  const pictures = Object.fromEntries((await asOwner("SELECT id, src FROM link_targets WHERE site = $1 AND kind = 'asset'", [SITE])).rows.map(r => [r.id, r.src]));
  const agree = async (cover: { id: string }) => { assert.deepEqual([await a.shows(cover), await b.shows(cover)], [pictures[cover.id], pictures[cover.id]], 'both pages draw that picture'); assert.equal((await edits()).at(-1)!.cover.asset, cover.id); };
  const settle = async (tabs: number) => { assert.equal(await a.both.evaluate((e: any) => e === e.ownerDocument.activeElement || e.contains(e.ownerDocument.activeElement)), true, 'the keyboard is on the two values'); for (let i = 0; i < tabs; i++) await a.page.keyboard.press('Tab'); await a.page.keyboard.press('Enter'); await a.both.waitFor({ state: 'detached' }); };

  // 1. Both choose at once. Kit’s is stored first. Jo is shown both, and nothing replaces Kit’s until Jo says so.
  let had = await edits(), at = 0;
  await whileLocked(async release => {
    await b.choose(river); await until('Kit’s save waiting', async () => (await saves(waiting)).length === 1);
    at = await a.choose(red); await until('both waiting', async () => (await saves(waiting)).length === 2);
    await release();
  });
  await a.both.waitFor(); await a.says('Two values, choose one'); await b.says('Saved to draft');
  let now = await edits();
  assert.deepEqual(now.slice(had.length).map(e => [e.actor, e.cover.asset]), [[kit.id, river.id]]);
  const told = await a.both.ariaSnapshot(); assert.match(told, /river-banks\.svg/); assert.match(told, /tide-lines-red\.svg/);
  assert.doesNotMatch(a.statuses.filter(s => s.at > at).map(s => s.text).join(' | '), /Saved to draft/); await shot(a.page, 'connected-covers-conflict');
  await settle(1); await agree(red);
  now = await edits(); assert.deepEqual(now.slice(had.length).map(e => [e.actor, e.cover.asset]), [[kit.id, river.id], [joId, red.id]]);
  const [first, second, ...more] = a.sent.filter(s => s.at > at);
  assert.deepEqual([first!.answer!.said, second!.answer!.said, more], [{ status: 'stale' }, { status: 'saved', revision: now.at(-1)!.revision }, []]);
  assert.notEqual(first!.request.operationId, second!.request.operationId, 'a new decision is a new operation');

  // 2. Cut off before the commit, with the page left open. Nothing was stored, and the same request stores it once.
  had = now; at = await dieBeforeCommit(() => a.choose(lines));
  await a.says('No answer from the server'); assert.deepEqual(await edits(), had, 'nothing was stored');
  assert.match(await a.page.locator('.wb-strip[role=alert]').innerText(), /may or may not have arrived.*kept in this tab/s); assert.equal(await a.list.inputValue(), lines.id);
  await shot(a.page, 'connected-cover-unanswered');
  await again(); let one = await oneRequest(a, at, 'saved'); await agree(lines);
  now = await edits(); assert.deepEqual(now, [...had, { actor: joId, operation: one.operation, cover: one.cover, revision: one.said.revision }]); assert.match(one.words, /No answer/);

  // 3. Cut off after the commit. It is stored already, the page doesn’t claim to know, and asking again adds nothing.
  at = await dieBeforeAnswer(() => a.choose(river)); had = now; now = await edits();
  assert.deepEqual(now.slice(had.length).map(e => [e.actor, e.cover.asset]), [[joId, river.id]], 'it was stored');
  await a.says('No answer from the server'); await shot(a.page, 'connected-cover-stored-unanswered'); await again(); one = await oneRequest(a, at, 'saved'); await agree(river);
  assert.deepEqual([one.operation, one.said.revision], [now.at(-1)!.operation, now.at(-1)!.revision], 'the receipt is for that edit'); assert.match(one.words, /No answer/);
  assert.deepEqual(await edits(), now, 'and there is no second one');

  // 4. Cut off before the commit, and Jo leaves the page, in the same tab. Kit chooses before Jo opens it again: Jo’s wasn’t stored and isn’t lost, and Kit’s isn’t replaced.
  at = await dieBeforeCommit(() => a.choose(red)); await a.says('No answer from the server'); await a.page.goto('about:blank');
  assert.deepEqual(await edits(), now); await again(); await b.shows(river); await b.choose(lines); await b.shows(lines);
  await a.page.goto(address); await a.both.waitFor(); await a.says('Two values, choose one');
  one = await oneRequest(a, at, 'stale'); had = now; now = await edits();
  assert.deepEqual(now.slice(had.length).map(e => [e.actor, e.cover.asset]), [[kit.id, lines.id]]);
  assert.match(await a.both.ariaSnapshot(), /tide-lines-red\.svg/, 'Jo’s own choice came back'); await a.both.focus(); /* Nobody was in the field: the page was just opened. */ await settle(2); await agree(lines);
  await delay(1500); // Well past the half second a change waits before it is sent.
  assert.equal(a.sent.filter(s => s.at > at).filter((s, _, all) => s.request.operationId !== all[0]!.request.operationId || s.answer).length, 1, 'keeping Kit’s sends nothing'); assert.deepEqual(await edits(), now);

  // 5. Cut off after the commit, and Jo leaves the page, in the same tab. Kit sees Jo’s and replaces it. Opened again, Jo’s old request gets its receipt and changes nothing.
  at = await dieBeforeAnswer(() => a.choose(red)); await a.says('No answer from the server'); await a.page.goto('about:blank');
  await again(); await b.shows(red); await b.choose(river); await b.shows(river); had = now; now = await edits();
  assert.deepEqual(now.slice(had.length).map(e => [e.actor, e.cover.asset]), [[joId, red.id], [kit.id, river.id]]);
  await a.page.goto(address); one = await oneRequest(a, at, 'saved'); await agree(river);
  assert.deepEqual([one.operation, one.said.revision], [now.at(-2)!.operation, now.at(-2)!.revision]);
  assert.equal(await a.both.count(), 0); assert.deepEqual(await edits(), now, 'Kit’s later choice stands, and nothing was added');

  // 6. The server and PostgreSQL restart. Nothing is kept in Jo’s tab any more, and a new browser shows the same.
  assert.ok(!(await a.page.evaluate(() => JSON.stringify({ ...sessionStorage }))).includes(id)); await admin.end();
  await stop(); await again(); await a.page.reload(); await agree(river);
  const fresh = await arrive(jo); await fresh.page.goto(address); assert.equal(await fresh.shows(river), await b.shows(river));
  assert.deepEqual(await edits(), now); assert.equal(fresh.sent.length, 0, 'looking saves nothing');
  assert.equal(new Set(now.map(e => e.operation)).size, now.length); assert.deepEqual(now.map(e => e.revision), now.map((_, i) => i + 1));
  assert.deepEqual(problems, []); assert.ok(![jo.password, kit.password].some(p => said.join('').includes(p)));
});

test('signing out leaves nothing of a refused artist choice in the tab, or for whoever signs in next', { timeout: 180_000 }, async () => {
  const url = await begin(), jo = fixtureLogin(dir), stamp = Date.now(), title = `Spring tide ${stamp}`, stranger = await newColleague(stamp);
  const joId: string = (await asOwner('SELECT id FROM identity."user" WHERE email = $1', [jo.email])).rows[0].id;
  const alex = { id: 'alex-lee', name: 'Alex Lee' }, sam = { id: 'sam-ray', name: 'Sam Ray' }, typed = `Never stored ${stamp}`, secrets = [alex.id, alex.name, typed];
  const problems: string[] = [], signedIn: number[] = [];
  const enter = async (page: any, who: { email: string; password: string }) => {
    // After three tries the server wants ten seconds without one.
    if (signedIn.length && signedIn.length % 3 === 0) await delay(Math.max(0, signedIn.at(-1)! + 11_000 - Date.now()));
    signedIn.push(Date.now()); await signIn(page, who);
  };
  /** One browser tab, with everything it asks and is told noted and nothing changed. */
  const open = async (keepsEverything = false) => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    if (keepsEverything) await page.addInitScript(() => { (globalThis as any).Storage.prototype.removeItem = () => {}; });
    page.setDefaultTimeout(12_000); page.on('pageerror', (e: Error) => problems.push(e.message));
    const calls: { at: number; path: string; save: boolean; text: Promise<string | Error> }[] = [];
    // Every answer is read here and passed on as it came. Chromium drops one the page doesn't read, or stops waiting for.
    await page.route('**/api/**', async (route: any) => {
      const q = route.request(), path = new URL(q.url()).pathname, r = route.fetch();
      calls.push({ at: performance.now(), path, save: q.method() === 'POST' && path.endsWith('/draft'), text: r.then(async (r: any) => JSON.stringify(r.headersArray()) + await r.text()).catch((e: Error) => e) });
      await r.then((response: any) => route.fulfill({ response }), () => route.abort()).catch(() => {}); // The page has gone, or stopped waiting.
    });
    await page.goto(url);
    return { page, calls, artist: page.getByRole('combobox', { name: 'Artist' }), about: page.getByRole('textbox', { name: 'Description', exact: true }), strip: page.locator('.wb-strip[role=alert]'), status: page.locator('.wb-status') };
  };
  type Tab = Awaited<ReturnType<typeof open>>;
  /** Which of these words the tab still holds, and where: every frame’s markup, what its controls hold, and all its storage. */
  const holds = async ({ page }: Tab, words: string[]) => {
    const markup = (await Promise.all(page.frames().map((f: any) => f.content()))).join('\n') + (await page.locator('input, textarea, select').evaluateAll((all: any[]) => all.map(e => e.value))).join('\n');
    const storage: string = await page.evaluate(async () => { const w = globalThis as any; return JSON.stringify([{ ...w.sessionStorage }, { ...w.localStorage }, await w.indexedDB.databases(), await w.caches.keys(), w.history.state]); });
    return words.flatMap(word => [...(markup.includes(word) ? [`${word} in the markup`] : []), ...(storage.includes(word) ? [`${word} in storage`] : [])]);
  };
  const told = async ({ calls }: Tab, since: number, words: string[]) => { const all: string[] = [];
    for (const c of calls.filter(c => c.at >= since)) { const text = await Promise.race([c.text, delay(5000).then(() => new Error('its body never finished'))]); if (typeof text !== 'string') assert.fail(`${c.path} could not be read: ${text.message.split('\n')[0]}`); all.push(text); }
    assert.ok(all.length, 'the server was asked'); return words.filter(word => all.some(text => text.includes(word))); };

  const first = await open(); await enter(first.page, jo);
  await first.page.getByLabel('Title of the new exhibition').fill(title); await first.page.getByRole('button', { name: 'Create exhibition' }).click();
  await first.page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
  const id: string = new URL(first.page.url()).hash.split('/').at(-1)!;
  const edits = async () => (await asOwner('SELECT e.actor, e.operation, e.body FROM edits e JOIN site_drafts d ON d.draft = e.draft WHERE d.site = $1 AND d.name = $2 ORDER BY e.revision', [SITE, id])).rows;
  const holdsStored = async (tab: Tab) => { await tab.page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor(); await tab.status.getByText('Saved to draft').first().waitFor(); assert.deepEqual([await tab.artist.inputValue(), await tab.about.inputValue()], [sam.id, 'Before.']); };
  await first.artist.locator('option', { hasText: sam.name }).waitFor({ state: 'attached' }); await first.artist.selectOption(sam.id); await first.about.fill('Before.');
  for (const until = Date.now() + 10_000; ; await delay(100)) { const { body } = (await edits()).at(-1); if (body.artist === sam.id && body.summary === 'Before.') break; assert.ok(Date.now() < until, 'never stored'); }
  await holdsStored(first); const stored = await edits();

  /** Jo picks Alex just after losing access to Alex, and types something too. Both are refused, and only this tab has them. */
  const refuse = async (tab: Tab) => {
    await local('add-choices'); await tab.page.evaluate(() => { (globalThis as any).dispatchEvent(new Event('focus')); });
    await tab.artist.locator('option', { hasText: alex.name }).waitFor({ state: 'attached' });
    assert.equal((await asOwner("DELETE FROM link_grants WHERE site = $1 AND kind = 'artist' AND id = $2 AND actor = $3", [SITE, alex.id, joId])).rowCount, 1);
    const since = performance.now();
    await tab.artist.selectOption(alex.id); await tab.strip.getByText(/Not saved\. The server refused this value/).waitFor();
    const again = tab.page.waitForResponse((r: any) => r.request().method() === 'POST' && r.url().endsWith(`${id}/draft`)); await tab.about.fill(typed);
    assert.equal((await (await again).json()).status, 'invalid'); await tab.strip.getByText(/Not saved\. The server refused this value/).waitFor();
    await tab.page.evaluate(() => { (globalThis as any).dispatchEvent(new Event('focus')); }); await tab.artist.locator('option', { hasText: alex.name }).waitFor({ state: 'detached' });
    // The ID and the words are Jo’s own unsaved work, so they are here. The name has gone.
    assert.deepEqual(await holds(tab, secrets), [`${alex.id} in the markup`, `${alex.id} in storage`, `${typed} in the markup`, `${typed} in storage`]);
    assert.deepEqual(await edits(), stored);
    return since;
  };
  const signOut = async (tab: Tab, sure = true) => {
    const asked = tab.page.waitForEvent('dialog').then(async (d: any) => { const words = d.message(); await (sure ? d.accept() : d.dismiss()); return words; });
    await tab.page.getByRole('button', { name: 'Sign out' }).click(); assert.equal(await asked, 'Some changes aren’t saved yet. Sign out and lose them?');
    if (sure) await tab.page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();
  };

  // A browser that quietly keeps what it is told to remove shows that these checks can fail.
  const faulty = await open(true); await faulty.page.goto(`${url}#/exhibitions/${id}`); await enter(faulty.page, jo); await holdsStored(faulty);
  await refuse(faulty); await signOut(faulty);
  assert.deepEqual(await holds(faulty, secrets), [`${alex.id} in storage`, `${typed} in storage`], 'what was kept is found');
  await enter(faulty.page, jo); await faulty.strip.getByText(/Not saved\. The server refused this value/).waitFor();
  assert.deepEqual(await holds(faulty, secrets), [`${alex.id} in the markup`, `${alex.id} in storage`, `${typed} in the markup`, `${typed} in storage`], 'and so is its return to the screen');
  await faulty.page.context().close(); assert.deepEqual(await edits(), stored);

  // The real thing. Changing one’s mind about signing out loses nothing.
  let since = await refuse(first); await signOut(first, false); assert.equal((await holds(first, secrets)).length, 4);
  await signOut(first);
  // From the request to sign out on. Until then the page may still ask, and be told, as Jo.
  let left = first.calls.findLast(c => c.path === '/api/auth/sign-out')!.at;
  const all = [...secrets, sam.id, sam.name, title, 'Before.'];
  assert.deepEqual(await holds(first, all), [], 'nothing of the exhibition is left'); assert.equal(await first.page.evaluate(() => sessionStorage.length + localStorage.length), 0);
  // Read to the end: Chromium never finishes an answer nobody reads, and `told` reads this one too.
  assert.equal(await first.page.evaluate((id: string) => fetch(`/api/exhibitions/${id}/draft`).then(async r => { await r.text(); return r.status; }), id), 401); await shot(first.page, 'connected-signed-out');

  // Someone else signs in, in the same tab, at the same address. They have no access to this exhibition.
  await enter(first.page, stranger); await first.strip.getByText('No access').waitFor(); await delay(1500); // Longer than a kept change would wait before it is sent.
  assert.deepEqual([await holds(first, all), await told(first, left, all)], [[], []], 'nothing of Jo’s reaches the next person');
  await first.page.getByRole('button', { name: 'Sign out' }).click(); await first.page.getByRole('heading', { name: 'Sign in to Wiblet' }).waitFor();

  // Jo signs in again. The refused work is gone, the draft is as it was stored, and the server says nothing of Alex.
  await enter(first.page, jo); await holdsStored(first); await delay(1500);
  assert.deepEqual([await holds(first, secrets), await told(first, since, secrets), await first.strip.count()], [[], [], 0]);
  assert.deepEqual([first.calls.filter(c => c.save && c.at > left).length, await edits()], [0, stored], 'nothing was sent after signing out');
  // Alex given back is a name in the list again, not Jo’s old choice.
  await local('add-choices'); await first.page.evaluate(() => { (globalThis as any).dispatchEvent(new Event('focus')); });
  await first.artist.locator('option', { hasText: alex.name }).waitFor({ state: 'attached' }); await delay(1000); await holdsStored(first); assert.deepEqual(await edits(), stored);
  assert.deepEqual(problems, []); assert.ok(![jo.password, stranger.password].some(p => said.join('').includes(p)));
});
