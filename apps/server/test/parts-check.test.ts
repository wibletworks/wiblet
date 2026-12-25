import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { MENU, PAGE } from '../../admin/src/site.ts';
import { Broken, publicPages, sound } from '../src/project.ts';
import { project, remove, TEMPLATE, type Manifest } from './parts-project.ts';

// What a project may say of its pages, menus, details and design settings, with no database: only folders made here.
const at = (t: TestContext, given: Parameters<typeof project>[0] = {}) => { const folder = project(given); t.after(() => remove(folder)); return folder; };
/** What is wrong with it, one line each. */
async function wrong(t: TestContext, given: Parameters<typeof project>[0]): Promise<string[]> {
  try { await sound(at(t, given)); } catch (error) { if (error instanceof Broken) return error.problems.map(p => p.says); throw error; }
  return [];
}

test('a project’s pages are drawn with its records’, with the menus and settings it starts with', async t => {
  const p = await sound(at(t)), drawn = Object.fromEntries((await publicPages(p)).map(({ path, label, html }) => [path, { label, html }]));
  assert.deepEqual(Object.entries(drawn).map(([path, { label }]) => [path, label]), [['/', 'Tonight'], ['/about', 'About'], ['/walks/dusk', 'Dusk'], ['/walks/dawn', 'Dawn']]);
  assert.match(drawn['/']!.html, /<a href="\/" aria-current="page">Tonight<\/a><a href="\/about">About<\/a><a href="mailto:hello@example.test">Write<\/a>/);
  assert.match(drawn['/']!.html, /<h1>Tonight<\/h1><p>Bring a coat\.<\/p><img src="data:image\/svg\+xml;base64,[^"]+" alt="A paper lamp"><ul><li><a href="\/walks\/dusk">Dusk/);
  for (const { html } of Object.values(drawn)) assert.match(html, /--accent:#1d2526;--corners:0.*<p>01 234<\/p>/s);
  assert.deepEqual(p.kept.about, { [PAGE.title]: 'About', [PAGE.path]: '/about', [PAGE.template]: 'plain', lead: null, words: null, poster: null });
  assert.deepEqual(p.kept.menu_foot, { [MENU.name]: 'Foot of the page', [MENU.items]: [] });
  assert.deepEqual(p.schema.fields.map(f => f.id), ['title', 'starts', 'cover'], 'the records have none of them');
});

test('the digest stands for the parts too', async t => {
  const digest = async (change?: (m: Manifest) => void) => (await sound(at(t, change ? { change } : {}))).digest, first = await digest();
  assert.equal(await digest(), first);
  assert.notEqual(await digest(m => { m.parts.details.start.phone = '56 789'; }), first);
  assert.notEqual(await digest(m => { m.parts.pages.templates[1]!.label = 'Long words'; }), first);
});

const page = (m: Manifest, n: number) => m.parts.pages.start[n]!, menu = (m: Manifest) => m.parts.menus[0]!;
for (const [what, change, says] of [
  ['no part at all', m => { (m as any).parts = {}; }, /^"parts" must have at least one part\.$/],
  ['a part nobody knows', m => { (m.parts as any).footer = {}; }, /^"parts" can’t have “footer”\.$/],
  ['a field of Wiblet’s own', m => { m.parts.pages.fields[0]!.id = 'page_title'; }, /^page_title is a field of Wiblet’s own\.$/],
  ['a collection of Wiblet’s own', m => { m.parts.details.fields[0]!.id = 'site_design'; }, /^site_design is a field of Wiblet’s own\.$/],
  ['a record’s field with such an ID', m => { m.schema.fields[1]!.id = 'menu_items'; }, /^menu_items is a field of Wiblet’s own\.$/],
  ['an ID used twice', m => { m.parts.design.fields[0]!.id = 'title'; }, /^Two fields have the ID title\.$/],
  ['a label on two lines', m => { m.parts.details.fields[0]!.label = 'Phone\nnumber'; }, /^Every field needs an "id" and a "label"\.$/],
  ['a type nobody knows', m => { m.parts.pages.fields[0]!.type = 'address'; }, /^The field lead has no type Wiblet knows\.$/],
  ['a colour in a record', m => { m.schema.fields[1]!.type = 'colour'; }, /^The field starts has no type Wiblet knows\.$/],
  ['an option with none', m => { m.parts.design.fields[1]!.of = []; }, /^The field corners needs a list of its options, each once\.$/],
  ['the same option twice', m => { (m.parts.design.fields[1]!.of as any[])[1].value = 'round'; }, /^The field corners needs a list of its options, each once\.$/],
  ['no template', m => { m.parts.pages.templates = []; m.parts.pages.start = []; m.parts.menus = []; }, /^Pages need at least one template\.$/],
  ['two templates with one ID', m => { m.parts.pages.templates[1]!.id = 'front'; page(m, 1).template = 'front'; }, /^Two templates have the ID front\.$/],
  ['a template that shows no such field', m => { m.parts.pages.templates[1]!.fields.push('phone'); }, /^The template plain shows phone, which isn’t a field of pages\.$/],
  ['a page of a template that isn’t there', m => { page(m, 1).template = 'wide'; }, /^The page about uses a template that isn’t there\.$/],
  ['two pages with one address', m => { page(m, 1).path = '/'; }, /^home and about have the same address, \/\.$/],
  ['two pages with one ID', m => { page(m, 1).id = 'home'; menu(m).start = []; }, /^Two pages have the ID home\.$/],
  ['an address that isn’t one', m => { page(m, 1).path = 'about/'; }, /^The page about has no address\.$/],
  ['a value its template doesn’t show', m => { page(m, 1).values = { poster: null }; }, /^The page about has a value for poster, which it doesn’t show\.$/],
  ['a picture that isn’t the project’s', m => { (page(m, 0).values as any).poster.asset = 'moon'; }, /^The page home names moon, which isn’t among this project’s pictures\.$/],
  ['a menu that goes nowhere', m => { (menu(m).start as any[])[1].entry = 'dusk'; }, /^The menu main goes to dusk, which isn’t a page in "start"\.$/],
  ['a menu that goes to a script', m => { (menu(m).start as any[])[2].href = 'javascript:alert(1)'; }, /^The menu main goes to javascript:alert\(1\), which isn’t an address a link can have\.$/],
  ['a menu’s item with both', m => { (menu(m).start as any[])[0].href = '/'; }, /^An item of the menu main needs a "label", and one of "entry" and "href"\.$/],
  ['two menus with one ID', m => { m.parts.menus[1]!.id = 'main'; }, /^Two menus have the ID main\.$/],
  ['a colour that isn’t one', m => { m.parts.design.start.accent = 'red'; }, /^The accent of the design isn’t a colour\.$/],
  ['an address of Wiblet’s own', m => { page(m, 1).path = '/-/about'; }, /^The page about has no address\.$/],
  ['a menu’s address that is too long', m => { m.parts.menus[1]!.start = [{ label: 'Far', href: `https://example.test/${'a'.repeat(1000)}` }]; }, /^The menu foot goes to https:.{94}, which isn’t an address a link can have\.$/],
  ['a field to come with a name of Wiblet’s own', m => { (m.schema as { ready?: object[] }).ready = [{ id: 'page_path', label: 'Way', type: 'text', sample: 'x' }]; }, /^page_path is a field of Wiblet’s own\.$/],
  ['an option that isn’t there', m => { m.parts.design.start.corners = 'oval'; }, /^The corners of the design isn’t one of its options\.$/],
  ['a detail nobody declared', m => { m.parts.details.start.fax = '1'; }, /^The details has a value for fax, which it doesn’t show\.$/],
  ['details with no fields', m => { m.parts.details = { fields: [], start: {} }; }, /^The part "details" has no fields\.$/],
] as [string, (m: Manifest) => void, RegExp][]) test(`parts are refused for ${what}`, async t => {
  assert.match((await wrong(t, { change }))[0] ?? 'nothing', says); // What follows from it can come after.
});

test('a message about the parts says which line, and what to do', async t => {
  const folder = at(t, { change: m => { page(m, 1).path = '/'; } });
  await assert.rejects(sound(folder), (e: Error) => e instanceof Broken && /wiblet\.json:\d+: home and about have the same address, \/\.\n    "id": "about",\n  To fix it: give each its own\./.test(e.message));
});

test('a template is tried with every template, with empty parts, with hidden ones and with none', async t => {
  const swap = (from: string, to: string) => { assert.ok(TEMPLATE.includes(from), from); return TEMPLATE.replace(from, to); };
  for (const [template, says] of [
    [swap('const { menus = {}, details = {}, design = {} } = site ?? {};', 'const { menus, details, design } = site;').replace('(menus[id] ?? [])', 'menus[id]'), /^The list of pages could not be made|could not be drawn for an editor without the site’s own menus and settings: /],
    [swap("picture('poster', page.values.poster)", "(page.template === 'front' && page.values.poster.asset ? picture('poster', page.values.poster) : '')"), /could not be drawn for an editor (while it is empty|when its fields are hidden)/],
    [swap('text(page.id, \'words\', page.values.words)', '\'\''), /^The template plain doesn’t show words, which wiblet\.json says it does\.$/],
    [swap("mark('main', 'menu_main', 'menu_items')", "mark('main', 'main', 'menu_items')"), /has a part of main, which isn’t an entry here\./],
    [swap("mark('main', 'menu_main', 'menu_items')", "mark('main', 'menu_main', 'items')"), /has a part that leads to no field in the schema\./],
    [swap("path: '/walks/' + id, label", "path: id === 'dusk' ? '/about' : '/walks/' + id, label"), /^Two pages have the same address, \/about\.$/],
    [swap("page.template === 'front' ? '<ul>'", "page.template === 'front' ? '<a href=\"/tickets\">Tickets</a><ul>'"), /^\/ links to \/tickets, which isn’t a page\. It is written at .*site\.ts:\d+\.$/],
  ] as const) assert.match((await wrong(t, { template }))[0] ?? 'nothing', says);
  // An option that changes nothing when it is the usual one is shown all the same. One that never does isn’t.
  const layout = (m: Manifest) => { m.parts.pages.fields.push({ id: 'layout', label: 'Layout', type: 'option', of: [{ value: 'usual', label: 'Usual' }, { value: 'wide', label: 'Wide' }] }); m.parts.pages.templates[1]!.fields.push('layout'); };
  assert.deepEqual(await wrong(t, { template: swap("'</nav><main>'", "(page?.values.layout === 'wide' ? '</nav><main class=\"wide\">' : '</nav><main>')"), change: layout }), []);
  assert.deepEqual(await wrong(t, { change: layout }), ['The template plain doesn’t show layout, which wiblet.json says it does.']);
  // A template that no page starts with is drawn all the same.
  const broken = swap("const main = page ?", "if (page?.template === 'spare') throw new Error('spare'); const main = page ?");
  assert.match((await wrong(t, { template: broken, change: m => { m.parts.pages.templates.push({ id: 'spare', label: 'Spare', fields: [] }); } }))[0]!, /^\/page-from-spare could not be drawn for an editor: spare\./);
  // And one record can't pass for a page.
  assert.deepEqual(await wrong(t, { fixtures: { about: { title: 'About', starts: null, cover: null } } }), ['about is a page that the site starts with.']);
});

test('a project can have any of the parts without the others', async t => {
  assert.deepEqual(await wrong(t, { change: m => { const { pages } = m.parts; (m as any).parts = { pages }; } }), []);
  assert.match((await wrong(t, { change: m => { const { design } = m.parts; (m as any).parts = { design }; } })).join(), /^$/);
});
