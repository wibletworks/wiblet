import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from './open.ts';
import { stand, type Stand } from './example-server.ts';
import { moved } from './still.ts';
import { owned } from './structure-world.ts';

/** TRANSPORT DOUBLE. What Collections and fields shows, asks and keeps, over example-server.ts. What a server allows is checked in apps/server. */
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
let browser: any, site: Stand;
before(async () => { site = await stand('quarry-steps'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); site?.stop(); });
beforeEach(() => { site.begin(); owned(site); });

const WIDE = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 };
async function open(at = '', size = WIDE) {
  const context = await browser.newContext({ viewport: size, ...(size === PHONE ? { hasTouch: true, isMobile: true } : {}) }), page: Page = await context.newPage(), errors: string[] = [];
  page.setDefaultTimeout(5000); page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(`${site.url}#/structure${at}`); await page.locator('h1').first().waitFor();
  const about = page.getByRole('complementary', { name: 'The chosen field' }), press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  return { page, about, press, dialog: page.getByRole('dialog'), row: (name: string) => page.locator('.wb-rows').getByRole('link', { name: new RegExp(`^${name}`) }),
    said: (words: string) => page.locator('.wb-notices').getByRole('status').getByText(words).waitFor(), notice: (words: string) => page.locator('.wb-notice').filter({ hasText: words }),
    focus: (): Promise<string> => page.evaluate('document.activeElement.getAttribute("aria-label") || document.activeElement.textContent'),
    whole: async (what: string) => { assert.deepEqual(await page.evaluate('["html",".wb-body",".wb-kindin",".wb-kindlist",".wb-beside",".wb-field",".wb-dialog"].filter(s => [...document.querySelectorAll(s)].some(e => e.scrollWidth > e.clientWidth))'), [], what); },
    close: async () => { assert.deepEqual(errors, []); await context.close(); } };
}
const shot = async (page: Page, name: string) => { if (process.env.WIBLET_SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); } };
const rows = (page: Page): Promise<string[]> => page.locator('.wb-rows li').evaluateAll((all: any[]) => all.map(li => [...li.querySelectorAll('b, small, .wb-slot')].map((e: any) => e.textContent.trim()).filter(Boolean).join(' | ')));
/** Whether each field there says if the site shows it. Before the list is there, none does. */
const told = async (page: Page) => { const all = await rows(page); return all.length > 0 && all.every(r => / site$/.test(r)); };
const until = async (is: () => boolean | Promise<boolean>, what: string) => { for (let n = 0; !await is(); n++) { assert.ok(n < 50, what); await new Promise(ok => setTimeout(ok, 100)); } };
const asked = () => site.posts.filter(p => p.path === '/api/schema').map(p => p.body as { operationId: string; change: any });
const kind = (id: string) => site.collections.find(c => c.id === id)!;

test('the list has every collection, with what visitors have of it, and a collection has its own screen', async () => {
  const { page, close, row, whole } = await open();
  await row('Publications').getByText('Not on the site').or(page.locator('.wb-rows').getByText('Not on the site')).first().waitFor();
  assert.deepEqual(await rows(page), ['Exhibitions | 8 fields, 3 entries | Has pages', 'Artists | 4 fields, 14 entries | In exhibitions', 'Publications | 4 fields, 3 entries | Not on the site']);
  await shot(page, 'structure-list'); await whole('the list');
  await row('Exhibitions').click(); await page.getByRole('heading', { name: 'Exhibitions', level: 1 }).waitFor();
  await until(() => told(page), 'every field says whether the site shows it');
  assert.deepEqual(await rows(page), ['Title | One line of text | On the site', 'Opens | A date | On the site', 'Closes | A date | On the site', 'Cover image | A picture | On the site', 'Description | Longer text | On the site',
    'Artist | A link to artists | On the site', 'Lender | One line of text | Not on the site', 'Notes for the hang | Longer text | Not on the site']);
  assert.equal(await page.getByRole('button', { name: 'More for Title' }).count(), 0, 'the project’s own fields can’t be changed here');
  const about = page.getByRole('complementary', { name: 'About exhibitions' }); assert.deepEqual((await about.locator('section').first().locator('dl>div').allInnerTexts()).map((t: string) => t.replace(/\s*\n\s*/g, ' | ')), ['Template | The site’s own, for exhibitions', 'Address | /exhibitions/…']);
  await shot(page, 'structure-collection');
  await page.getByRole('link', { name: 'Collections and fields' }).first().click(); await row('Artists').waitFor();
  await page.goto(`${site.url}#/structure/gone`); await page.getByText('There is no such collection here.').waitFor(); await page.getByRole('link', { name: 'See them all' }).click(); await row('Artists').click();
  await page.getByRole('complementary', { name: 'About artists' }).getByRole('link', { name: 'Open artists' }).click(); await page.getByRole('heading', { name: 'Artists', level: 1 }).waitFor(); assert.match(page.url(), /#\/artist$|#\/collections\/artist$|artist/);
  await close();
});

for (const size of [WIDE, PHONE]) test(`at ${size.width}px, a field says what it is and where it shows, and nothing moves for it`, async () => {
  const { page, about, close, row, focus, whole } = await open('/exhibition', size);
  await until(() => told(page), 'the fields are known');
  assert.deepEqual(await moved(page, async () => { await row('Title').click(); await about.getByRole('heading', { name: 'Title' }).waitFor(); }), [], 'opening a field moves nothing');
  await until(async () => await focus() === 'Title', 'the keyboard is at the field’s details'); await about.getByText('It came with the site’s project').waitFor();
  await page.goto(`${site.url}#/structure/exhibition/lender`); await about.getByRole('heading', { name: 'Lender' }).waitFor();
  assert.deepEqual((await about.locator('dl>div').allInnerTexts()).map((t: string) => t.replace(/\s*\n\s*/g, ' | ')), ['What it holds | One line of text | A name, place or price. It can’t be changed.', 'What visitors see | Nothing. No page of the site seems to show it. A developer can make the site’s template do that.',
    'Who gets it | Everyone who can see an exhibition', 'Line of help | Who lent the work, for the loan form.', 'Filled in | 1 of 3 exhibitions', 'ID in code | lender']);
  await shot(page, `structure-field${size === PHONE ? '-phone' : ''}`); await whole(`a field at ${size.width}px`);
  for (const how of ['from the list', 'by its address']) { // By its address, its details come after it has opened.
    if (how === 'by its address') { await page.reload(); await about.getByText('1 of 3 exhibitions').waitFor(); await page.waitForTimeout(200); }
    const [line, over] = await Promise.all([row('Lender'), about].map(at => at.boundingBox()));
    assert.ok(size === PHONE ? line.y + line.height <= over.y + 1 : line.x + line.width <= over.x, `${how}, its row is in sight beside or above it`);
  }
  if (size === PHONE) { await page.setViewportSize({ width: 320, height: 640 }); await whole('a field at 320px'); await page.setViewportSize(size); }
  await about.getByRole('link', { name: 'Close Lender' }).click(); await about.waitFor({ state: 'detached' }); await until(async () => /^Lender/.test(await focus()), 'the keyboard is back at its row');
  await page.goto(`${site.url}#/structure/exhibition/none`); await about.getByText('There is no such field here.').waitFor(); await about.getByRole('link', { name: 'Close' }).click();
  await close();
});

test('adding a field says what each kind is for and what stays for good, and a refusal or a lost answer costs nothing', async () => {
  const { page, close, press, dialog, said, notice, focus, whole } = await open('/artist');
  await press('Add a field'); await dialog.getByText('A field can’t be removed yet.').waitFor();
  assert.deepEqual(await dialog.getByRole('radio').evaluateAll((all: any[]) => all.map(r => [r.getAttribute('aria-label'), document.getElementById(r.getAttribute('aria-describedby'))!.textContent])),
    [['One line of text', 'A name, place or price.'], ['Longer text', 'Sentences and paragraphs.'], ['A date', 'One day, from a calendar.'], ['A link', 'An entry of a collection.']]);
  await dialog.getByText('Visitors won’t see it. Only an artist’s name goes to the site, where exhibitions link to it.').waitFor();
  // Refused twice, for no name and for one that is taken. The words have their own room.
  assert.deepEqual(await moved(page, async () => { await press('Add the field'); await dialog.getByRole('alert').getByText('Give this a name.').waitFor(); }), []);
  await dialog.getByLabel('Name of the field').fill('Website'); await press('Add the field'); await dialog.getByText('Something here has that name already.').waitFor();
  assert.equal(await dialog.getByLabel('Name of the field').getAttribute('aria-invalid'), 'true');
  // A window that was closed has kept everything.
  await dialog.getByLabel('Name of the field').fill('First shown'); await dialog.getByRole('radio', { name: 'A date' }).check(); await dialog.getByLabel('Who gets it').selectOption('owners'); await dialog.getByLabel('A line of help').fill('The first time here.');
  await press('Cancel'); await until(async () => await focus() === 'Add a field', 'the keyboard is back at the button'); await press('Add a field');
  assert.deepEqual([await dialog.getByLabel('Name of the field').inputValue(), await dialog.getByRole('radio', { name: 'A date' }).isChecked(), await dialog.getByLabel('Who gets it').inputValue()], ['First shown', true, 'owners']);
  await shot(page, 'structure-add'); await whole('the window');
  // Done, but the answer is lost. Closing the window doesn’t hide that, and asking again can’t do it twice.
  site.says['POST /api/schema'] = 'done, then lost'; await press('Add the field'); await dialog.getByText('may or may not have been done').waitFor(); await press('Cancel');
  delete site.says['POST /api/schema']; await notice('“Add a field to artists” may or may not have been done').getByRole('button', { name: 'Open it again' }).click();
  await dialog.getByRole('button', { name: 'Try again' }).click(); await said('First shown is now a field of artists.');
  const [one, two] = asked().slice(-2); assert.deepEqual(two, one, 'the same request');
  assert.deepEqual(one!.change, { make: 'field', collection: 'artist', base: 4, label: 'First shown', help: 'The first time here.', type: 'date', shared: false });
  assert.deepEqual(kind('artist').fields.map(f => f.id), ['name', 'born-in', 'biography', 'website', 'first-shown']); await until(async () => await focus() === 'Add a field', 'and the keyboard there again');
  await close();
});

test('a collection that nothing leads to says how to mend that, and the field for it is ready to be added', async () => {
  const { page, close, press, dialog, row } = await open('/publication'), about = page.getByRole('complementary', { name: 'About publications' });
  await about.getByText('Not on the site').waitFor(); await about.getByText('None', { exact: true }).waitFor(); await about.getByText('Everyone who can see an exhibition').waitFor(); assert.equal(await about.getByText('Only owners').count(), 1);
  await press('Link to them from exhibitions'); await page.getByRole('dialog', { name: 'Add a field to exhibitions' }).waitFor();
  assert.equal(await dialog.getByRole('radio', { name: 'A link' }).isChecked(), true); assert.equal(await dialog.getByLabel('What it links to').inputValue(), 'publication');
  await dialog.getByText('The page design has no place for this, so visitors won’t see it.').waitFor();
  await dialog.getByLabel('Name of the field').fill('Catalogue'); await press('Add the field'); await dialog.waitFor({ state: 'detached' });
  assert.equal(asked()[0]!.change.target, 'publication');
  await page.goto(`${site.url}#/structure/exhibition`); await row('Catalogue').waitFor(); await page.getByText('A link to publications').waitFor();
  await close();
});

test('fields go up and down at once, by the menu or beside the details, and end in the order that was asked for', async () => {
  const { page, about, close, press, focus } = await open('/artist'), names = async () => (await rows(page)).map(r => r.split(' | ')[0]);
  await page.getByText('Biography').waitFor();
  await press('More for Name'); assert.equal(await page.getByRole('button', { name: 'Move down' }).count(), 0, 'the name comes first'); await page.keyboard.press('Escape');
  await press('More for Website'); await press('Move up'); await until(async () => (await names()).join() === 'Name,Born in,Website,Biography', 'it shows at once');
  await until(async () => await focus() === 'More for Website', 'the keyboard stays with the field'); await page.locator('.wb-bar .wb-state').getByText('Saved', { exact: true }).waitFor();
  assert.deepEqual(kind('artist').fields.map(f => f.id), ['name', 'born-in', 'website', 'biography']);
  // Several quick presses are one wish, and at the end of the list there is nowhere to go.
  await page.goto(`${site.url}#/structure/artist/born-in`); const down = about.getByRole('button', { name: 'Move Born in down' });
  await down.click(); await down.click(); await page.getByText('Born in is now 4 of 4.').waitFor({ state: 'attached' }); assert.equal(await down.getAttribute('aria-disabled'), 'true');
  await until(() => kind('artist').fields.map(f => f.id).join() === 'name,website,biography,born-in', 'both are kept'); assert.equal(await focus(), 'Move Born in down');
  await close();
});

test('an order that may not be saved says so, and one that a colleague overtook isn’t forced on them', async () => {
  const { page, close, press, notice } = await open('/artist'), names = async () => (await rows(page)).map(r => r.split(' | ')[0]);
  await page.getByText('Biography').waitFor();
  site.says['POST /api/schema'] = 'done, then lost'; await press('More for Website'); await press('Move up'); await notice('The new order may not be saved.').waitFor();
  await page.locator('.wb-bar .wb-state').getByText('Not saved', { exact: true }).waitFor(); assert.deepEqual(await names(), ['Name', 'Born in', 'Website', 'Biography'], 'what was wanted still shows');
  delete site.says['POST /api/schema']; await press('Try again'); await notice('The new order may not be saved.').waitFor({ state: 'detached' });
  const [one, two] = asked().slice(-2); assert.equal(two!.operationId, one!.operationId, 'the same request');
  // A colleague renames something: the order still means what it did, so it is asked for again by itself.
  kind('artist').revision!++; await press('More for Biography'); await press('Move up'); await until(() => kind('artist').fields[2]!.id === 'biography', 'it went through');
  // A colleague adds a field: now it doesn’t.
  site.change!({ make: 'field', collection: 'artist', base: kind('artist').revision, label: 'Studio', type: 'text', shared: true }, 'theirs');
  await press('More for Website'); await press('Move up'); await notice('The order wasn’t saved.').getByText('These fields changed meanwhile.').waitFor(); await page.getByText('Studio').waitFor();
  assert.deepEqual(await names(), ['Name', 'Born in', 'Biography', 'Website', 'Studio']); await notice('The order wasn’t saved.').getByRole('button', { name: 'Close' }).click(); await notice('The order').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.wb-bar .wb-state').textContent(), '');
  // Also when theirs has been read already, while this person’s own had no clear answer.
  site.says['POST /api/schema'] = 'lost'; await press('More for Studio'); await press('Move up'); await notice('The new order may not be saved.').waitFor(); delete site.says['POST /api/schema'];
  site.change!({ make: 'order', collection: 'artist', base: kind('artist').revision, fields: ['website', 'studio', 'biography', 'born-in'] }, 'moved'); await page.waitForTimeout(4600);
  await press('More for Biography'); await press('Move up'); await notice('The order wasn’t saved.').waitFor(); assert.deepEqual(kind('artist').fields.map(f => f.id), ['name', 'website', 'studio', 'biography', 'born-in']);
  await until(async () => (await names()).join() === 'Name,Website,Studio,Biography,Born in', 'theirs shows'); await notice('The order wasn’t saved.').getByRole('button', { name: 'Close' }).click();
  // A colleague puts them in another order, or this person did and came back before that was read: neither is undone by the next move.
  const order = (...fields: string[]) => site.change!({ make: 'order', collection: 'artist', base: kind('artist').revision, fields }, crypto.randomUUID());
  order('studio', 'website', 'born-in', 'biography'); await press('More for Born in'); await press('Move up'); await notice('The order wasn’t saved.').waitFor(); assert.equal(kind('artist').fields[1]!.id, 'studio');
  await until(async () => (await names()).join() === 'Name,Studio,Website,Born in,Biography', 'theirs shows'); await notice('The order wasn’t saved.').getByRole('button', { name: 'Close' }).click();
  site.says['GET /api/schema'] = 500; await press('More for Website'); await press('Move up'); await until(() => kind('artist').fields[1]!.id === 'website', 'saved');
  await page.goto(`${site.url}#/structure`); await page.goto(`${site.url}#/structure/artist`); await page.getByText('Studio').waitFor(); await press('More for Biography'); await press('Move up');
  await page.waitForTimeout(500); delete site.says['GET /api/schema']; await notice('The order wasn’t saved.').waitFor({ timeout: 9000 }); assert.equal(kind('artist').fields[1]!.id, 'website', 'the first move is kept');
  await close();
});

test('an order that was saved stays on screen when reading it again fails, and the next move builds on it', async () => {
  const { page, close, press } = await open('/artist'), names = async () => (await rows(page)).map(r => r.split(' | ')[0]).join();
  await page.getByText('Biography').waitFor();
  site.says['GET /api/schema'] = 500; await press('More for Website'); await press('Move up'); await page.locator('.wb-bar .wb-state').getByText('Saved', { exact: true }).waitFor(); await page.waitForTimeout(400);
  assert.equal(await names(), 'Name,Born in,Website,Biography'); await press('More for Website'); await press('Move up');
  await until(() => kind('artist').fields.map(f => f.id).join() === 'name,website,born-in,biography', 'both moves are kept'); assert.equal(await names(), 'Name,Website,Born in,Biography');
  delete site.says['GET /api/schema']; await page.waitForTimeout(4500); assert.equal(await names(), 'Name,Website,Born in,Biography', 'and so it stays once it is read');
  await close();
});

test('someone’s new words never go over a colleague’s without a word, and what they didn’t touch isn’t sent', async () => {
  const { page, about, close, press, dialog, said } = await open('/artist/biography'), theirs = (more: object) => site.change!({ make: 'label', collection: 'artist', base: kind('artist').revision, field: 'biography', label: 'Biography', ...more }, crypto.randomUUID());
  const window = () => about.getByRole('button', { name: 'Change its name or help' }).click(), name = dialog.getByLabel('Name of the field'), help = dialog.getByLabel('A line of help');
  // Changed while the window was closed: what is there now is in it.
  await window(); await press('Cancel'); theirs({ help: 'Theirs, one.' }); await about.getByText('Theirs, one.').waitFor(); await window(); assert.equal(await help.inputValue(), 'Theirs, one.');
  // Changed while only the name is typed over: the help isn’t sent.
  await name.fill('About them'); theirs({ help: 'Theirs, two.' }); await until(async () => await help.inputValue() === 'Theirs, two.', 'it follows'); await press('Save the words'); await said('Biography is now called About them.');
  assert.equal('help' in asked().at(-1)!.change, false); assert.equal(kind('artist').fields[2]!.help, 'Theirs, two.');
  // The very words that someone types over: refused once, with what they are now.
  await window(); await help.fill('Mine.'); theirs({ label: 'About them', help: 'Theirs, three.' }); await about.getByText('Theirs, three.').waitFor(); await press('Save the words');
  await dialog.getByRole('alert').getByText('It says “Theirs, three.” now. Save again to put your words in its place.').waitFor(); assert.equal(kind('artist').fields[2]!.help, 'Theirs, three.'); assert.equal(await help.inputValue(), 'Mine.');
  // Typing goes on while it is asked, and is refused, once more.
  theirs({ label: 'About them', help: 'Theirs, four.' }); let go = () => {}; site.held = { path: '/api/schema', until: new Promise(ok => { go = ok; }) }; await press('Save the words'); await name.fill('About'); site.held = null; go();
  await dialog.getByRole('alert').getByText('It says “Theirs, four.” now.').waitFor(); assert.equal(await name.inputValue(), 'About'); await name.fill('About them');
  await press('Save the words'); await said('The help of About them is saved.'); assert.equal(kind('artist').fields[2]!.help, 'Mine.');
  await close();
});

test('what comes late pushes nothing, and making a collection never pulls someone back', async () => {
  const hold = (path: string) => { let go = () => {}; site.held = { path, until: new Promise(ok => { go = ok; }) }; return () => { site.held = null; go(); }; };
  for (const at of ['/publication', '/exhibition/lender']) {
    const go = hold('/api/site'), { page, close } = await open(at); await page.locator('.wb-rows li').first().waitFor({ timeout: 8000 }); const late = page.locator(at === '/publication' ? '.wb-beside' : '.wb-field').getByText('That can’t be told now.').first(); await late.waitFor();
    assert.deepEqual(await moved(page, async () => { go(); await late.waitFor({ state: 'detached' }); }), [], at); await close();
  }
  const { page, close, press, dialog, row } = await open(); await press('New collection'); await dialog.getByLabel('What one is called').fill('Venue');
  await row('Artists').getByText('Artists').waitFor(); const go = hold('/api/collections/'); await press('Make the collection'); await dialog.waitFor({ state: 'detached' });
  await row('Artists').click(); await page.getByRole('heading', { name: 'Artists', level: 1 }).waitFor(); go(); await page.waitForTimeout(500);
  assert.match(page.url(), /#\/structure\/artist$/); await page.goto(`${site.url}#/structure`); await row('Venues').waitFor();
  await close();
});

test('when the site’s template stops, nothing is said of what visitors see', async () => {
  const context = await browser.newContext({ viewport: WIDE }), page: Page = await context.newPage(); page.setDefaultTimeout(5000);
  await page.route('**/workbench/site/example.js*', (route: any) => route.fulfill({ contentType: 'text/plain', body: 'export const pages = () => { throw new Error("stopped"); }, render = pages;' }));
  await page.goto(`${site.url}#/structure`); await page.locator('.wb-rows li').first().waitFor({ timeout: 8000 }); await page.waitForTimeout(400);
  assert.deepEqual(await rows(page), ['Exhibitions | 8 fields, 3 entries', 'Artists | 4 fields, 14 entries', 'Publications | 4 fields, 3 entries']);
  await page.goto(`${site.url}#/structure/exhibition/lender`); await page.getByRole('complementary', { name: 'The chosen field' }).getByText('That can’t be told now.').waitFor();
  await page.goto(`${site.url}#/structure/artist`); await page.getByText('Biography').waitFor(); assert.equal(await page.getByText('Not on the site').count(), 0);
  await page.goto(`${site.url}#/structure/exhibition`); await page.getByText('The site’s template stopped while it was listing its pages', { exact: false }).waitFor(); assert.equal(await page.getByText('Not on the site').count(), 0);
  await context.close();
});

test('names and help can be put right, and a new collection opens on its own screen', async () => {
  const { page, about, close, press, dialog, said, row } = await open('/artist/biography');
  await about.getByRole('button', { name: 'Change its name or help' }).click(); await dialog.getByLabel('Name of the field').fill('About them'); await dialog.getByLabel('A line of help').fill(''); await press('Save the words');
  await said('Biography is now called About them.'); await about.getByRole('heading', { name: 'About them' }).waitFor(); assert.equal(kind('artist').fields[2]!.help, undefined);
  await about.getByRole('link', { name: /^Close/ }).click(); await press('Rename'); await dialog.getByLabel('What several are called').fill('Makers'); await press('Save the names'); await said('Artists are now called Makers.'); await page.getByRole('heading', { name: 'Makers', level: 1 }).waitFor();
  await page.goto(`${site.url}#/structure`); await press('New collection');
  await dialog.getByText('They get no pages of their own.', { exact: false }).waitFor(); await dialog.getByLabel('What one is called').fill('Venue'); assert.equal(await dialog.getByLabel('What several are called').inputValue(), 'Venues');
  await dialog.getByLabel('Who can see and choose them').selectOption('owners'); assert.deepEqual([await dialog.getByLabel('Who can add and correct them').inputValue(), await dialog.getByLabel('Who can add and correct them').isDisabled()], ['owners', true]);
  await press('Make the collection'); await page.getByRole('heading', { name: 'Venues', level: 1 }).waitFor(); await said('Venues is made'); await page.getByText('Each venue has only a name so far.').waitFor();
  await page.goto(`${site.url}#/structure`); await row('Venues').waitFor();
  await close();
});

test('on a phone everything fits, also with long names and a window open', async () => {
  const long = 'Conservation and restoration notes for the travelling exhibition';
  Object.assign(kind('artist'), { plural: long }); kind('artist').fields[1]!.label = long;
  const { page, close, press, whole } = await open('', PHONE);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    for (const at of ['', '/exhibition', '/artist', '/artist/born-in', '/publication']) { await page.goto(`${site.url}#/structure${at}`); await page.locator('.wb-rows li').first().waitFor(); await page.waitForTimeout(200); await whole(`${at || 'the list'} at ${width}px`); }
    await page.goto(`${site.url}#/structure/exhibition`); await press('Add a field'); await whole(`the window at ${width}px`); await shot(page, `structure-add-${width}`);
    const [foot, box] = await Promise.all([page.getByRole('button', { name: 'Add the field' }), page.getByRole('dialog')].map(at => at.boundingBox())); assert.ok(foot.y + foot.height <= box.y + box.height, 'its button is in sight');
    await press('Cancel');
  }
  await close();
});

test('while what is on the site can’t be read, the screen works and claims nothing about visitors', async () => {
  site.says['GET /api/site'] = 500;
  const { page, close, row } = await open(); await row('Artists').waitFor(); await page.waitForTimeout(300);
  assert.deepEqual(await rows(page), ['Exhibitions | 8 fields, 3 entries', 'Artists | 4 fields, 14 entries', 'Publications | 4 fields, 3 entries']);
  await row('Artists').click(); await page.getByRole('button', { name: 'Add a field' }).waitFor(); await page.getByText('Biography').waitFor();
  await page.getByRole('complementary', { name: 'About artists' }).getByText('That can’t be told now.').waitFor(); assert.equal(await page.locator('.wb-rows').getByText('On the site', { exact: true }).count(), 0);
  await close();
});
