import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { shot } from './open.ts';
import { moved } from './still.ts';

/** The screens for a site with several stages. The same on a real server is in ../../server/browser/stages.check.ts. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, url = '', stop = () => {};
before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('stages-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const server = createServer((req, res) => {
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(ext ? out.outputFiles.find(f => f.path.endsWith(ext))!.contents : '<!doctype html><html lang="en"><title>Stages</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><link rel="icon" href="data:,"><style>html,body,#root{height:100%;margin:0}</style><div id="root"></div><script type="module" src="/a.js"></script>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`; stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });

const WIDTHS = [1280, 390, 320];
/** `first` runs in the page before anything is drawn, once `world` is there. */
async function open(hash: string, width = 1280, first = '') {
  const context = await browser.newContext({ viewport: { width, height: 900 } }), page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  if (first) await page.addInitScript(`let w; Object.defineProperty(window, 'world', { configurable: true, get: () => w, set: v => { w = v; const world = v; ${first} } })`);
  await page.goto(`${url}${hash}`);
  return { page, button: (name: string | RegExp) => page.getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) }), set: (change: string) => page.evaluate(change), get: (what: string) => page.evaluate(what),
    on: () => page.evaluate('document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent'),
    /** Nothing goes past the side. */
    fits: async () => assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main, .wb-body, .wb-scroll")].every(e => e.scrollWidth <= e.clientWidth)'), true, `at ${width}px`),
    asked: async (name: string) => (await page.evaluate('world.asked') as [string, any][]).filter(a => a[0] === name).map(a => a[1]),
    close: async () => { assert.deepEqual(errors, []); await context.close(); } };
}

for (const width of WIDTHS) test(`at ${width}px, where changes go is chosen at the top, and nothing moves`, async () => {
  const s = await open('#/changes', width), where = s.page.getByRole('group', { name: 'Where the changes go' }), to = (name: string) => where.getByRole('button', { name, exact: true });
  await s.button('Send 2 changes for approval on Test site').waitFor();
  assert.deepEqual(await where.getByRole('button').allTextContents(), ['Development', 'Test site', 'Production']);
  assert.equal(await to('Test site').getAttribute('aria-pressed'), 'true', 'until they choose');
  await s.fits(); await shot(s.page, `stages-changes-${width}`);
  await s.button('Show changes in Tides').click(); await s.page.getByRole('checkbox', { name: 'Closes', exact: true }).uncheck();
  await s.button('Send 1 change for approval on Test site').waitFor();

  await to('Production').focus();
  assert.deepEqual(await moved(s.page, async () => { await s.page.keyboard.press('Enter'); await s.button('Send 3 changes for approval on Production').waitFor(); }), []);
  assert.equal(await s.on(), 'Production', 'the keyboard is still on it');
  assert.equal(await s.get('location.hash'), '#/changes/to/production');
  await s.page.getByText('This starts from what Production serves now (p-11)').waitFor();
  // What was ticked for one waits there.
  await to('Test site').click(); await s.button('Send 1 change for approval on Test site').waitFor();
  await to('Production').click(); await s.button('Send 3 changes for approval on Production').click();
  await s.page.waitForFunction('location.hash === "#/releases/c-9"');
  const [sent] = await s.asked('freeze'); assert.deepEqual([sent.destinationId, sent.expectedGeneration, sent.changes.length], ['production', 11, 3]);
  // The last one chosen is where they begin next time.
  await s.set('location.hash = "#/changes"'); await s.button('Send 3 changes for approval on Production').waitFor();
  await s.close();
});

test('from an entry, each place has its own review of it, and an address that names no place they have says so', async () => {
  const s = await open('#/review/tides/closes');
  await s.button('Send 1 change for approval on Test site').waitFor();
  await s.button('Production').click(); await s.button('Send 1 change for approval on Production').waitFor(); assert.equal(await s.get('location.hash'), '#/review/to/production/tides/closes');
  await s.button('Test site').click(); await s.button('Send 1 change for approval on Test site').waitFor();
  await s.set('location.hash = "#/changes/to/nowhere"'); await s.page.getByText('You can’t prepare a release there').waitFor();
  await s.page.getByRole('link', { name: 'Choose another place' }).click(); await s.button('Send 2 changes for approval on Test site').waitFor();
  await s.close();
});

test('someone who takes part in one place isn’t asked, and no button says where', async () => {
  const s = await open('#/changes', 1280, 'world.places = world.places.filter(p => p.id === "production")');
  await s.button('Send 3 changes for approval').waitFor(); assert.equal(await s.page.getByRole('group', { name: 'Where the changes go' }).count(), 0);
  await s.close();
});

const card = (page: any, name: string) => page.getByRole('region', { name, exact: true });
for (const width of WIDTHS) test(`at ${width}px, each stage says what it serves and how it stands to the next, and no answer moves anything`, async () => {
  // Every first answer takes its time, so the empty screen is there to move.
  const s = await open('#/releases', width, 'world.slow = { releases: [700, 700, 700], between: [900] }');
  await s.page.getByText('Reading what it serves…').first().waitFor();
  assert.deepEqual(await moved(s.page, async () => { await card(s.page, 'Test site').getByText('Serves t-4', { exact: true }).waitFor(); await card(s.page, 'Test site').getByText('Comparing with Production…').waitFor(); await card(s.page, 'Test site').getByText(/^Test site has/).waitFor(); }), []);
  await card(s.page, 'Test site').getByText('Test site has 2 changes that Production doesn’t. 1 of them needs a choice. Production has corrections of its own.', { exact: true }).waitFor();
  await card(s.page, 'Test site').getByText(/^Kit published it, .*2026.*\. Its pages were checked\.$/).waitFor(); await card(s.page, 'Test site').getByText('1 copy is waiting.').waitFor();
  await card(s.page, 'Development').getByText('Nothing published yet').waitFor(); await card(s.page, 'Development').getByText('There is nothing here yet that Test site could get.').waitFor();
  assert.deepEqual(await s.asked('between'), ['test>production'], 'nothing is asked about a stage that serves nothing');
  // A private one is opened through Wiblet, which lets them in.
  for (const [name, href] of [['Development', '/open/dev'], ['Test site', '/open/test'], ['Production', 'http://production.example.test']]) assert.equal(await s.page.getByRole('link', { name: `Open ${name}`, exact: true }).getAttribute('href'), href);
  await card(s.page, 'Test site').getByText('Only for people who take part. This lets you in.').waitFor(); await card(s.page, 'Production').getByText('Anyone at its address can look.').waitFor();
  await s.fits(); await shot(s.page, `stages-${width}`);

  // Something newer goes live. What was said about the old one goes at once, and it is compared again.
  assert.deepEqual(await moved(s.page, async () => {
    await s.set('world.slow = { between: [700] }; world.between["test>production"] = undefined; world.history.production = [past("p", 12, { current: true, check: "not-checked" }), past("p", 11)]; dispatchEvent(new Event("focus"))');
    await card(s.page, 'Production').getByText('Serves p-12', { exact: true }).waitFor(); await card(s.page, 'Test site').getByText('The same as Production.', { exact: true }).waitFor();
  }), []);
  await card(s.page, 'Production').getByText(/Its pages haven’t been checked\.$/).waitFor();
  await s.close();
});

test('comparing is asked for rarely, one at a time, and a stage out of sight or without an answer says so', async () => {
  const s = await open('#/releases', 1280, 'world.history.dev = [past("d", 2, { current: true })]; world.slow = { between: [600, 600] }');
  await card(s.page, 'Development').getByText('The same as Test site.').waitFor();
  await card(s.page, 'Test site').getByText(/^Test site has 2 changes/).waitFor();
  await s.page.waitForTimeout(4500); assert.deepEqual(await s.asked('between'), ['dev>test', 'test>production'], 'reading again asks only what each serves'); assert.equal(await s.get('world.most.between'), 1); assert.ok((await s.asked('releases')).length > 3);

  assert.deepEqual(await moved(s.page, async () => { await s.set('world.down = ["releases dev", "between dev>test"]; dispatchEvent(new Event("focus"))'); await s.page.locator('.wb-notice').getByText('Can’t read what Development serves. What you see of it may be out of date.').waitFor(); await card(s.page, 'Development').getByText('The server didn’t answer.').waitFor(); }), []);
  await card(s.page, 'Development').getByText('Serves d-2', { exact: true }).waitFor(); // The rest stays.
  await s.button('Try again').focus(); await s.set('world.down = []; document.activeElement.click()'); await s.page.locator('.wb-notice').waitFor({ state: 'detached' }); assert.equal(await s.on(), 'Stages');
  await s.set('world.history.dev = null; dispatchEvent(new Event("focus"))');
  await card(s.page, 'Development').getByText('You can’t see what it serves').waitFor(); assert.equal(await s.page.getByText('d-2').count(), 0);
  await s.close();
});

test('the releases of one stage have a way back, and buttons that say which it is', async () => {
  const s = await open('#/releases');
  await s.page.getByRole('link', { name: 'Releases of Test site' }).press('Enter');
  await s.page.getByRole('heading', { name: 'Test site serves t-4' }).waitFor(); assert.equal(await s.get('location.hash'), '#/releases/at/test');
  await s.page.getByRole('link', { name: 'Open copy c-7' }).waitFor();
  await s.button('Bring back t-3 on Test site').click(); await s.page.getByRole('dialog').waitFor(); await s.button('Make a copy for Test site').waitFor(); await s.page.keyboard.press('Escape');
  await s.page.getByRole('navigation', { name: 'Where you are' }).getByRole('link', { name: 'Releases' }).click(); await s.page.getByRole('heading', { name: 'Stages' }).waitFor();
  await s.set('location.hash = "#/releases/at/nowhere"'); await s.page.getByText('You don’t take part there').waitFor();
  await s.close();
  // With one place there is one list, as before.
  const one = await open('#/releases', 1280, 'world.places = world.places.filter(p => p.id === "test")');
  await one.page.getByRole('heading', { name: 'Test site serves t-4' }).waitFor(); await one.button('Bring back t-3').waitFor();
  assert.equal(await one.page.getByRole('navigation', { name: 'Where you are' }).getByRole('link').count(), 0);
  await one.close();
});

const row = (page: any, name: string) => page.getByRole('row', { name: new RegExp(`^${name}`) });
for (const width of WIDTHS) test(`at ${width}px, bringing shows what goes, what stays and what needs a choice, and choosing moves nothing`, async () => {
  const s = await open('#/bring/test/production', width, 'world.slow = { between: [900] }'), make = s.button('Make a copy for Production'), pick = (value: string, stage: string) => s.page.getByRole('radio', { name: `Tides: Closes: ${value}, as ${stage} has it` });
  await s.page.getByText('Comparing Test site with Production…').first().waitFor();
  assert.deepEqual(await moved(s.page, async () => { await s.page.getByText('Test site serves t-4, and Production p-11. Both come from p-10.').waitFor(); }), []);
  // The date that was corrected live is kept, and says since when. The one that both changed waits.
  await row(s.page, 'Tides: Opens').getByText('Changed in p-11. In the copy.').waitFor(); await row(s.page, 'Tides: Title').getByText('In the copy.', { exact: true }).waitFor();
  await s.page.getByText('Choose one more first.').waitFor(); assert.equal(await make.getAttribute('aria-disabled'), 'true');
  await make.press('Enter'); assert.deepEqual(await s.asked('bring'), []);
  assert.equal(await s.page.getByRole('radio', { checked: true }).count(), 0, 'nothing is chosen for them');
  await s.page.getByRole('button', { name: 'Tides: Closes needs attention' }).waitFor();
  await s.fits(); await shot(s.page, `stages-bring-${width}`);

  await pick('Sun 11 Apr 2027', 'Test site').focus();
  await s.set('world.slow = { between: [500, 500] }');
  assert.deepEqual(await moved(s.page, async () => { await s.page.keyboard.press('Space'); await s.page.getByText('Comparing again with what you chose…').waitFor(); await s.page.getByText('This makes a fixed copy built on p-11, with 2 changes. Nothing is published.').waitFor(); }), []);
  assert.equal(await s.on(), 'Tides: Closes: Sun 11 Apr 2027, as Test site has it', 'the keyboard stays');
  // Any other line can be turned round too, from its menu.
  assert.deepEqual(await moved(s.page, async () => { await s.button('More for Tides: Opens').press('Enter'); await s.button('Use Test site’s instead').press('Enter'); await s.page.getByText('with 3 changes.').waitFor(); }), []);
  assert.equal(await s.on(), 'More for Tides: Opens');
  assert.deepEqual((await s.get('world.chosen') as any[]).at(-1), { choices: [{ recordId: 'tides', fieldId: 'closes', take: 'source' }, { recordId: 'tides', fieldId: 'opens', take: 'source' }] });

  await s.page.getByRole('textbox', { name: 'Note for the reviewer (optional)' }).fill('After the redesign');
  await make.click(); await s.page.waitForFunction('location.hash === "#/releases/c-9"');
  const [{ operationId, ...sent }] = await s.asked('bring'); assert.match(operationId, /.{30}/);
  assert.deepEqual(sent, { from: 'test', releaseId: 't-4', to: 'production', expectedGeneration: 11, choices: [{ recordId: 'tides', fieldId: 'closes', take: 'source' }, { recordId: 'tides', fieldId: 'opens', take: 'source' }], drops: [], removes: [], note: 'After the redesign' });
  await s.close();
});

const PARTS = `const page = (id, title) => ({ recordId: id, recordTitle: title }), menu = { recordId: "menu_main", recordTitle: "Main menu", kind: "Menu" }, many = ["Exhibitions", "Artists", "About the quarry", "Learning", "Shop", "Café", "Membership", "Newsletter", "Jobs", "Press"].map(label => ({ label, href: "/" + label })), to = entry => [{ label: "Visit", entry }, ...many];
  world.between["test>production"] = { base: ["p-10"], fields: [{ id: "page_path", label: "Address", type: "address" }, { id: "page_template", label: "Template", type: "option", of: [{ value: "words", label: "Words" }, { value: "front", label: "Front page" }] }, { id: "menu_items", label: "Items", type: "menu" }, { id: "accent", label: "Accent colour", type: "colour" }, { id: "phone", label: "Phone", type: "text" }],
    names: { menu_items: { "e-1": "Visit", "e-2": "Find us" } }, removes: [{ path: "/visit", label: "Visit" }], kept: [line("phone", "01632 960 118", "01632 960 119", "target", { ...page("site_details", "Site details"), since: "p-11" })],
    goes: [line("page_path", "/visit-us", "/visit", "source", page("e-1", "Visit")), line("page_template", "words", "front", "source", page("e-1", "Visit")), line(null, null, null, "source", { ...page("e-2", "Find us"), has: "source" }), line("accent", "#1d4ed8", null, "source", page("site_design", "Design"))], choose: [line("menu_items", to("e-2"), to("e-1"), null, { ...menu, since: "p-11" })] };`;
for (const width of WIDTHS) test(`at ${width}px, the site’s own pages, menus and settings are said in words, also a long menu`, async () => {
  const s = await open('#/bring/test/production', width, PARTS), menu = row(s.page, 'Menu: Main menu, Items'), says = (name: string, ...words: string[]) => Promise.all(words.map(w => row(s.page, name).getByText(w, { exact: true }).waitFor()));
  await menu.waitFor(); await s.fits(); await shot(s.page, `stages-bring-parts-${width}`);
  // Its words are the same on both. Where one of them goes isn’t.
  const rest = 'Exhibitions, Artists, About the quarry, Learning, Shop, Café, Membership, Newsletter, Jobs, Press';
  await says('Menu: Main menu, Items', `Visit (goes to Visit), ${rest}`, `Visit (goes to Find us), ${rest}`);
  await says('Visit: Address', '/visit', '/visit-us'); await says('Visit: Template', 'Front page', 'Words'); await says('Find us', 'Not there', 'All of it'); await says('Design: Accent colour', 'Empty', '#1d4ed8'); await says('Site details: Phone', '01632 960 118', '01632 960 119');
  assert.doesNotMatch(await s.page.locator('main').innerText(), /e-1|e-2|site_|menu_|page_|\{|\[/);
  await s.page.getByRole('radio', { name: /^Menu: Main menu, Items: .* as Test site has it$/ }).check(); await s.page.getByText('Agree to what is lost first. It is at the end.').waitFor();
  // The page is there afterwards too, at another address.
  const lost = card(s.page, 'What Production loses'); await lost.getByText('Stops working', { exact: true }).waitFor(); await lost.getByText('/visit-us', { exact: true }).waitFor();
  await s.page.getByRole('checkbox', { name: 'Let the old address stop working on Production' }).check(); await s.page.getByText('with 5 changes.').waitFor();
  await s.button('Make a copy for Production').click(); await s.page.waitForFunction('location.hash === "#/releases/c-9"');
  assert.deepEqual((await s.asked('bring')).map(b => [b.choices, b.removes]), [[[{ recordId: 'menu_main', fieldId: 'menu_items', take: 'source' }], ['/visit']]]);
  await s.close();
});

test('if a stage moves meanwhile, it is said and compared again, and a choice about what changed is asked again', async () => {
  const s = await open('#/bring/test/production');
  await s.page.getByRole('radio', { name: /as Production has it$/ }).check(); await s.page.getByText('with 1 change.').waitFor();
  // A correction somewhere else. What was chosen still stands, and nobody has to come back to the window for it.
  assert.deepEqual(await moved(s.page, async () => { await s.set('world.history.production = [past("p", 12, { current: true }), past("p", 11)]'); await s.page.locator('.wb-notice').getByText('Production went from p-11 to p-12 while you were looking, so they were compared again. What you chose still stands.').waitFor({ timeout: 9000 }); }), []);
  assert.equal(await s.page.getByRole('radio', { name: /as Production has it$/ }).isChecked(), true); await s.page.getByText('built on p-12, with 1 change.').waitFor();
  await s.button('OK').press('Enter'); await s.page.locator('.wb-notice').waitFor({ state: 'detached' }); assert.equal(await s.on(), 'What goes, and what stays');
  // One in the very date they chose about.
  await s.set('world.history.production = [past("p", 13, { current: true })]; world.between["test>production"].choose = [line("closes", "2027-04-11", "2027-04-25", null, { since: "p-13" })]; dispatchEvent(new Event("focus"))');
  await s.page.locator('.wb-notice').getByText('One choice was about something else than what is there now. Choose again.').waitFor();
  await s.page.getByRole('radio', { name: 'Tides: Closes: Sun 25 Apr 2027, as Production has it' }).waitFor(); assert.equal(await s.page.getByRole('radio', { checked: true }).count(), 0);
  await s.page.getByText('Choose one more first.').waitFor();
  // A right that ends takes all of it from the screen.
  await s.set('world.history.test = null; world.between["test>production"] = null'); await s.page.getByText('You can’t bring this now').waitFor({ timeout: 9000 });
  assert.doesNotMatch(await s.page.locator('main').innerText(), /Tides|25 Apr|t-4|p-13/);
  // And a comparison takes a moment, so it isn’t repeated every time.
  const asked = (await s.asked('between')).length; await s.page.waitForTimeout(4500); assert.equal((await s.asked('between')).length, asked);
  await s.close();
});

test('what is lost is agreed to as it stands, at the end, and a refusal is said', async () => {
  const s = await open('#/bring/test/production', 390, 'world.between["test>production"].choose = []; world.between["test>production"].removes = [{ path: "/exhibitions/banks", label: "Banks" }]; world.between["test>production"].drops = [{ fieldId: "summary", recordId: "tides", recordTitle: "Tides" }]');
  const make = s.button('Make a copy for Production'), tick = s.page.getByRole('checkbox', { name: 'Let Description stop showing, and take this page off Production' });
  await s.page.getByText('Agree to what is lost first. It is at the end.').waitFor(); assert.equal(await make.getAttribute('aria-disabled'), 'true');
  await s.page.getByText('As in Tides, where it isn’t empty. Nobody will see it there any more.').waitFor();
  await tick.check(); assert.equal(await make.getAttribute('aria-disabled'), 'false');
  // One page more is another question.
  await s.set('world.between["test>production"].removes.push({ path: "/about", label: "About" }); dispatchEvent(new Event("focus"))');
  await s.page.getByRole('checkbox', { name: 'Let Description stop showing, and take these 2 pages off Production' }).check();
  await s.fits(); await shot(s.page, 'stages-bring-loses');
  await s.set('world.answer = { status: "changed", message: "Test site now serves t-5. Look again before bringing it." }');
  assert.deepEqual(await moved(s.page, async () => { await make.click(); await s.page.locator('.wb-notice').getByText('Test site now serves t-5. Look again before bringing it.').waitFor(); }), []);
  const [sent] = await s.asked('bring'); assert.deepEqual([sent.drops, sent.removes], [['summary'], ['/exhibitions/banks', '/about']]);
  // A reason can repeat what is in an entry. So it goes when the right to see that ends, and one that comes later is never shown.
  const shut = s.page.getByText('You can’t bring this now'), plain = s.page.locator('.wb-notice').getByText('The copy wasn’t made. You can try again.');
  await s.set('window.both = world.between["test>production"]; world.between["test>production"] = null; dispatchEvent(new Event("focus"))');
  await shut.waitFor(); await plain.waitFor(); assert.doesNotMatch(await s.page.locator('main').innerText(), /t-5/);
  await s.button('OK').click(); await s.set('world.between["test>production"] = both; dispatchEvent(new Event("focus"))');
  await s.page.getByRole('checkbox', { name: /^Let Description stop showing/ }).check(); await s.page.getByText('Nothing is published.').waitFor();
  await s.set('world.slow = { between: [200], bring: [900] }; world.between["test>production"] = null; dispatchEvent(new Event("focus")); document.querySelector(".wb-bar [data-main]").click()');
  await shut.waitFor(); await plain.waitFor(); assert.equal((await s.asked('bring')).length, 2); assert.doesNotMatch(await s.page.locator('main').innerText(), /t-5/);
  await s.close();
});

test('a lost reply is looked up and never sent again, also after leaving', async () => {
  const s = await open('#/bring/test/production', 1280, 'world.answer = "lost"; world.between["test>production"].choose = []'), make = s.button('Make a copy for Production');
  await s.page.getByText('Nothing is published.').waitFor(); await s.page.getByRole('textbox', { name: /^Note/ }).fill('Dates');
  assert.deepEqual(await moved(s.page, async () => { await make.click(); await s.page.getByText('may or may not have been made').waitFor(); }), []);
  assert.equal(await make.getAttribute('aria-disabled'), 'true'); await s.page.getByText('Nothing else can be made until we know about the last copy.').waitFor();
  await s.set('location.hash = "#/releases"'); await s.page.getByRole('heading', { name: 'Stages' }).waitFor(); await s.set('location.hash = "#/bring/test/production"');
  await s.page.getByText('may or may not have been made').waitFor();
  await s.set('world.operation = { status: "not-applied" }'); await s.button('Find out').press('Enter');
  await s.page.locator('.wb-notice').getByText('The copy wasn’t made. You can try again.').waitFor(); assert.equal(await s.on(), 'What goes, and what stays');
  await s.set('world.operation = { status: "applied", candidateId: "c-9" }'); await make.click();
  await s.page.waitForFunction('location.hash === "#/releases/c-9"');
  const sent = await s.asked('bring'); assert.equal(sent.length, 2); assert.notEqual(sent[0].operationId, sent[1].operationId);
  await s.close();
});

test('a page design, nothing to bring, no answer, a reason against it and hundreds of lines each have their words', async () => {
  const s = await open('#/bring/test/production', 390, 'world.between["test>production"] = { goes: Array.from({ length: 300 }, (_, n) => line(null, null, null, "source", { recordId: `e-${n}`, recordTitle: `An exhibition with a very long name that goes on and on ${n}`, has: "source" })), design: { source: "d2", target: "d1", verdict: "choose", take: null }, base: [] }');
  await s.page.getByText('They have nothing in common yet.').waitFor(); await s.page.getByText('Both changed it, so choose one.').waitFor();
  assert.equal(await s.page.getByText('All of it').count(), 30); await s.fits(); await shot(s.page, 'stages-bring-many');
  await s.button('Show 270 more, Goes').click(); assert.equal(await s.page.getByText('All of it').count(), 300);
  await s.page.getByRole('radio', { name: 'Page design: the one Test site has' }).check(); await s.page.getByText('with 301 changes.').waitFor(); assert.deepEqual((await s.get('world.chosen') as any[]).at(-1), { choices: [], design: 'source' });
  await s.set('world.between["test>production"].wrong = ["Banks needs Opens before it can go out."]; dispatchEvent(new Event("focus"))');
  await s.page.locator('.wb-notice').getByText('Banks needs Opens before it can go out.').waitFor(); await s.page.getByText('Why is written at the foot.').waitFor();
  await s.set('world.between["test>production"] = undefined; dispatchEvent(new Event("focus"))'); await s.page.getByText('Production has everything that Test site has').waitFor(); await s.page.getByText('There is nothing to bring.').waitFor();
  await s.close();

  const none = await open('#/bring/test/production', 1280, 'world.down = ["between"]');
  await none.page.locator('.wb-notice').getByText('Can’t compare Test site with Production now.').waitFor();
  await none.button('Try again').focus(); await none.set('world.down = []; document.activeElement.click()'); await none.page.getByText('Choose one more first.').waitFor(); assert.equal(await none.on(), 'What goes, and what stays');
  for (const [hash, words] of [['#/bring/test/nowhere', 'You don’t take part there'], ['#/bring/test/test', 'You don’t take part there']]) { await none.set(`location.hash = "${hash}"`); await none.page.getByText(words!).waitFor(); }
  await none.close();
  const reader = await open('#/bring/test/production', 1280, 'world.places.find(p => p.id === "production").may = ["approve"]');
  await reader.page.getByText('You can’t prepare a release for Production').waitFor(); await reader.set('location.hash = "#/releases"');
  await reader.page.getByRole('heading', { name: 'Stages' }).waitFor(); assert.equal(await reader.page.getByRole('link', { name: 'Bring Test site to Production' }).count(), 0); await reader.page.getByRole('link', { name: 'Bring Development to Test site' }).waitFor();
  await reader.close();
});

test('a copy that came from another stage says so, and starts again from there', async () => {
  const s = await open('#/releases/c-9', 390, 'world.copy = copy("production", { brings: { from: { ...place("test"), ...serving("test") }, base: ["p-10"], exact: false, kept: [line("opens", "2027-02-05", "2027-02-12", "target", { since: "p-11" })], drops: ["summary"] } })');
  await s.page.getByText('This was brought from Test site, which served t-4.').waitFor(); await s.page.getByRole('table', { name: 'Kept on Production' }).getByText('Fri 12 Feb 2027').waitFor(); await s.page.getByRole('region', { name: 'Stops showing on Production' }).getByText('Description').waitFor();
  await s.fits(); await shot(s.page, 'stages-brought');
  assert.deepEqual(await moved(s.page, async () => { await s.set('world.copy.serving = { releaseId: "p-12", generation: 12 }; dispatchEvent(new Event("focus"))'); await s.page.getByRole('heading', { name: 'Out of date' }).waitFor(); }), []);
  await s.page.getByText('Bring it from Test site again.').waitFor(); await s.page.getByRole('link', { name: 'Bring Test site to Production' }).click();
  await s.page.getByRole('heading', { name: 'What goes, and what stays' }).waitFor(); assert.equal(await s.get('location.hash'), '#/bring/test/production');
  await s.close();
});

test('a copy for a stage that this page doesn’t know yet isn’t taken for the usual one’s', async () => {
  const s = await open('#/releases/c-9', 1280, 'world.copy = copy("production", { serving: { releaseId: "p-12", generation: 12 }, included: [{ recordId: "tides", recordTitle: "Tides", fieldId: "opens", before: "2027-02-05", after: "2027-02-12", differsFromDraft: false }] }); world.all = world.places; world.places = world.places.filter(p => p.id === "test")');
  await s.page.getByRole('heading', { name: 'Out of date' }).waitFor(); assert.equal(await s.button('Start again from p-12').count(), 0);
  await s.set('world.places = world.all; again()'); await s.button('Start again from p-12').click();
  await s.button('Send 1 change for approval on Production').waitFor(); assert.equal(await s.get('location.hash'), '#/review/to/production/tides');
  await s.close();
});

const twin = '{ id: "c-10", digest: "sha256:9", destination: place("production"), base: serving("production"), policyVersion: "p3", changes: 2, note: "After the redesign" }';
for (const width of WIDTHS) test(`at ${width}px, one approval can cover the same pages for Production too, only when someone ticks it`, async () => {
  const s = await open('#/releases/c-9', width, `world.copy = copy("test", { together: ${twin} })`), tick = s.page.getByRole('checkbox', { name: 'Also approve copy c-10 for Production' });
  await s.page.getByText('Tick to approve copy c-10 too. There it replaces p-11, with 2 changes. “After the redesign”').waitFor(); assert.equal(await tick.isChecked(), false);
  assert.equal(await s.page.getByRole('link', { name: 'Look at copy c-10' }).getAttribute('href'), '#/releases/c-10');
  await s.button('Approve this copy for Test site').waitFor(); await s.fits();
  assert.deepEqual(await moved(s.page, async () => { await tick.focus(); await s.page.keyboard.press('Space'); await s.button('Approve for Test site and Production').waitFor(); }), []);
  // A phone has room for one word, and the name says the rest. It has to be there to see, not only to be read out.
  await s.page.getByText(width > 700 ? 'Approve both' : 'Approve', { exact: true }).filter({ visible: true }).first().waitFor();
  await shot(s.page, `stages-both-${width}`);
  // Another copy, or the same one on top of something newer, isn’t what was ticked.
  assert.deepEqual(await moved(s.page, async () => { await s.set('world.copy.together.base = { releaseId: "p-12", generation: 12 }; dispatchEvent(new Event("focus"))'); await s.button('Approve this copy for Test site').waitFor(); }), []);
  await tick.check(); await s.set('world.slow = { approve: [400] }');
  assert.deepEqual(await moved(s.page, async () => { await s.button('Approve for Test site and Production').press('Enter'); await s.page.getByText('Copy c-10 was approved in the same act. It is published by itself, on its own screen.').waitFor(); }), []);
  const [sent] = await s.asked('approve'); assert.deepEqual([sent.candidateId, sent.destinationId, sent.also.candidateId, sent.also.destinationId, sent.also.expectedGeneration], ['c-9', 'test', 'c-10', 'production', 12]);
  await s.button('Publish to Test site').waitFor(); assert.equal(await s.page.getByRole('link', { name: 'Open copy c-10 for Production' }).getAttribute('href'), '#/releases/c-10');
  await s.close();
});

test('without such a copy its place says so, and a stage that can’t have one says nothing', async () => {
  const s = await open('#/releases/c-9', 1280, 'world.copy = copy("test")');
  await s.page.getByText('There is no copy for it that you could approve together with this one.').waitFor();
  // One that somebody makes meanwhile moves nothing.
  assert.deepEqual(await moved(s.page, async () => { await s.set(`world.copy.together = ${twin}; dispatchEvent(new Event("focus"))`); await s.page.getByRole('checkbox', { name: 'Also approve copy c-10 for Production' }).waitFor(); }), []);
  await s.button('Approve this copy for Test site').click(); await s.page.getByRole('heading', { name: 'Approved, not published' }).waitFor(); assert.equal('also' in (await s.asked('approve'))[0], false);
  await s.close();
  const dev = await open('#/releases/c-9', 1280, 'world.copy = copy("dev")');
  await dev.button('Approve this copy for Development').waitFor(); assert.equal(await dev.page.getByText(/^The same pages for/).count(), 0);
  await dev.close();
});
