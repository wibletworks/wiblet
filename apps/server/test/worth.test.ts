import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { load, worthALook } from '../src/project.ts';

// A small site as a developer would write it, and the mistakes that `check` once called sound. Each was made by someone building a site.
const MANIFEST = `{
  "format": 1, "id": "seed-swap", "name": "Seed Swap", "template": "site.ts", "fixtures": "fixtures.json",
  "schema": { "label": "Seed", "titleField": "title", "fields": [
    { "id": "title", "label": "Name", "type": "text" },
    { "id": "kind", "label": "Kind", "type": "choice", "records": "kinds" },
    { "id": "sow", "label": "Sow from", "type": "date" },
    { "id": "photo", "label": "Photo", "type": "image" },
    { "id": "notes", "label": "Growing notes", "type": "long-text" }
  ] },
  "records": { "kinds": [{ "id": "beans", "label": "Beans" }] },
  "parts": {
    "pages": {
      "fields": [{ "id": "lead", "label": "Opening words", "type": "text" }],
      "templates": [{ "id": "front", "label": "Front page", "fields": ["lead"] }],
      "start": [{ "id": "home", "path": "/", "title": "Seeds", "template": "front", "values": { "lead": "Take some, bring some." } }]
    },
    "menus": [{ "id": "main", "label": "Main menu", "start": [{ "label": "Seeds", "entry": "home" }] }],
    "details": { "fields": [{ "id": "phone", "label": "Phone", "type": "text" }], "start": { "phone": "01632 960 004" } },
    "design": { "fields": [{ "id": "accent", "label": "Accent colour", "type": "colour" }], "start": { "accent": "#335522" } }
  },
  "pictures": [{ "id": "pods", "label": "Bean pods", "file": "pods.svg" }]
}`;
const FIXTURES = `{
  "runner-bean": { "title": "Runner bean", "kind": "beans", "sow": "2027-05-01", "photo": { "asset": "pods", "alt": "A bean pod." }, "notes": "Needs a pole." },
  "bronze-fennel": { "title": "Bronze fennel", "kind": null, "sow": null, "photo": null, "notes": "" }
}`;
const TEMPLATE = `const text = value => String(value ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
export const pages = records => Object.keys(records).map(id => ({ path: '/seeds/' + id, label: 'Its own page' }));
export function render({ path, records, purpose, look, site, page }) {
  const occurrences = [];
  const at = (slot, id, ...fieldIds) => { occurrences.push({ id: slot + ':' + id, fieldIds }); return purpose === 'preview' ? ' data-wb-occurrence="' + slot + ':' + id + '"' : ''; };
  const part = (tag, slot, id, body, field, draw = text) => {
    const value = body[field];
    return '<' + tag + at(slot, id, field) + '>' + (value === undefined || value === null || value === '' ? '' : draw(value)) + '</' + tag + '>';
  };
  const named = value => text(look('kind', value).label);
  const picture = value => '<img src="' + text(look('photo', value.asset).src) + '" alt="' + text(value.alt) + '">';
  const own = Object.entries(records).find(([id]) => path === '/seeds/' + id);
  let title = 'Page not found', main = '<h1>Page not found</h1>';
  if (own) {
    const [id, body] = own;
    title = String(body.title || 'Seed');
    main = part('h1', 'title', id, body, 'title')
      + part('p', 'kind', id, body, 'kind', named)
      + part('p', 'sow', id, body, 'sow')
      + part('div', 'photo', id, body, 'photo', picture)
      + part('p', 'notes', id, body, 'notes');
  } else if (page) {
    title = page.title;
    main = part('h1', 'lead', page.id, page.values, 'lead')
      + '<ul>' + Object.entries(records).map(([id, body]) => '<li><a href="/seeds/' + id + '">' + part('b', 'card', id, body, 'title') + '</a></li>').join('') + '</ul>';
  }
  const links = (site.menus.main ?? []).map(l => '<a href="' + text(l.href) + '">' + text(l.label) + '</a>').join(' ');
  const phone = part('p', 'phone', 'site_details', site.details, 'phone');
  const accent = site.design.accent ?? '#000000';
  return { html: '<!doctype html><html lang="en"><head><title>' + text(title) + '</title><style>a{color:' + accent + '}</style></head><body><nav' + at('menu', 'menu_main', 'menu_items') + '>' + links + '</nav>' + main + phone + '</body></html>', occurrences };
}
`;
const line = (words: string, of = TEMPLATE) => of.split('\n').findIndex(l => l.includes(words)) + 1;

/** Makes the site with these changes, and gives what is worth a look as `file:line` and words. */
const FILES: { [file: string]: string } = { 'wiblet.json': MANIFEST, 'fixtures.json': FIXTURES, 'site.ts': TEMPLATE, 'pods.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><path d="M0 0h3v2z"/></svg>' };
async function said(t: TestContext, changes: { [file: string]: [string, string][] } = {}): Promise<{ where: string; says: string; fix: string }[]> {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-worth-'));
  t.after(() => rmSync(at, { recursive: true, force: true }));
  const files = { ...FILES };
  for (const [file, all] of Object.entries(changes)) for (const [from, to] of all) { assert.ok(files[file]!.includes(from), from); files[file] = files[file]!.replace(from, () => to); }
  for (const [file, words] of Object.entries(files)) writeFileSync(join(at, file), words);
  return look(at);
}
async function look(at: string) {
  return (await worthALook(await load(at))).map(({ file, line, says, fix }) => ({ where: `${file.slice(at.length + 1)}${line ? `:${line}` : ''}`, says, fix }));
}

test('a site with nothing wrong is left in peace, and so are both examples', async t => {
  assert.deepEqual(await said(t), []);
  for (const name of ['gallery', 'quarry-steps']) assert.deepEqual(await look(fileURLToPath(new URL(`../../../projects/${name}`, import.meta.url))), [], name);
});

test('an ID that isn’t there is named with its line, wherever it is asked for', async t => {
  for (const [from, to, id, near, what] of [
    ['body.title || ', 'body.titel || ', 'titel', 'title', /is no field of a seed/],
    [`id, body, 'notes')`, `id, body, 'note')`, 'note', 'notes', /is no field of a seed/],
    ['site.menus.main', 'site.menus.mian', 'mian', 'main', /is no menu of this site/],
    [`site.details, 'phone')`, `site.details, 'phnoe')`, 'phnoe', 'phone', /isn’t one of the site details/],
    ['site.design.accent', 'site.design.acent', 'acent', 'accent', /isn’t one of the design settings/],
    [`page.values, 'lead')`, `page.values, 'leed')`, 'leed', 'lead', /is no field of this site’s pages/],
    ['{ path: ', `{ year: records[id].year, path: `, 'year', '', /is no field of a seed/],
  ] as const) {
    const found = (await said(t, { 'site.ts': [[from, to]] })).filter(s => s.says.startsWith('The template asks for'));
    assert.equal(found.length, 1, id);
    assert.equal(found[0]!.where, `site.ts:${line(from)}`, id); assert.match(found[0]!.says, new RegExp(`asks for ${id}, `)); assert.match(found[0]!.says, what);
    assert.match(found[0]!.fix, near ? new RegExp(`^write ${near}, or add ${id} to wiblet\\.json`) : /^use one of title, kind, sow, photo, notes, or add year/);
  }
});

test('asking whether an ID is there counts too, and what JavaScript itself asks doesn’t', async t => {
  assert.match((await said(t, { 'site.ts': [['title = page.title;', `title = Object.hasOwn(page.values, 'leed') || 'leed' in page.values ? 'x' : page.title;`]] })).map(s => s.says).join(), /asks for leed/);
  assert.deepEqual(await said(t, { 'site.ts': [['title = page.title;', 'title = page.title; JSON.stringify(records); String(site.details); ({ ...page.values }); void Promise.resolve(site.menus);']] }), []);
});

test('a mistake that explains another is said once', async t => {
  assert.deepEqual((await said(t, { 'site.ts': [[`id, body, 'notes')`, `id, body, 'note')`]] })).filter(s => s.says.startsWith('No page shows')), []);
});

test('a field that no page shows is named where it is declared', async t => {
  const extra = '{ "id": "origin", "label": "Origin", "type": "text" },';
  const found = await said(t, { 'wiblet.json': [['{ "id": "sow"', `${extra}\n    { "id": "sow"`]], 'fixtures.json': [['"kind": "beans"', '"kind": "beans", "origin": "Peru"'], ['"kind": null', '"kind": null, "origin": null']] });
  assert.equal(found.length, 1); assert.equal(found[0]!.where, `wiblet.json:${line('"id": "sow"', MANIFEST)}`); assert.match(found[0]!.says, /^No page shows Origin \(origin\)/);
});

test('a field that only puts entries in order is shown', async t => {
  assert.deepEqual(await said(t, { 'site.ts': [[`      + part('p', 'sow', id, body, 'sow')\n`, ''], ['Object.entries(records).map(([id, body])', `Object.entries(records).sort(([a, x], [b, y]) => String(x.sow ?? a).localeCompare(String(y.sow ?? b))).map(([id, body])`]] }).then(all => all.filter(s => !s.says.includes('sow'))), []);
});

test('something that shows and can’t be pressed is named with its page', async t => {
  const title = await said(t, { 'site.ts': [[`main = part('h1', 'title', id, body, 'title')`, `main = '<h1>' + text(body.title) + '</h1>'`]] });
  assert.equal(title.length, 1); assert.match(title[0]!.says, /^Nobody can press Name \(title\) on \/seeds\/runner-bean to change it\. It is also read at line \d+\.$/); assert.equal(title[0]!.where, `site.ts:${line('body.title || ')}`);
  const menu = await said(t, { 'site.ts': [[`'<nav' + at('menu', 'menu_main', 'menu_items') + '>'`.slice(1), `<nav>'`]] });
  assert.equal(menu.length, 1); assert.match(menu[0]!.says, /^Nobody can press the menu main/); assert.equal(menu[0]!.where, `site.ts:${line('site.menus.main')}`);
});

test('words that go into the page as they are, between tags or inside one, are named', async t => {
  for (const [from, to, called] of [
    [`part('p', 'notes', id, body, 'notes')`, `part('p', 'notes', id, body, 'notes', String)`, 'Growing notes \\(notes\\)'],
    [`text(title) + '</title>`, `title + '</title>`, 'Name \\(title\\)'],
    [`part('p', 'sow', id, body, 'sow')`, `part('p', 'sow', id, body, 'sow') + '<i title="' + String(body.notes).replace(/</g, '') + '"></i>'`, 'Growing notes \\(notes\\)'],
    [`text(l.label)`, 'l.label', 'The menu main'],
  ] as const) {
    const found = (await said(t, { 'site.ts': [[from, to]] })).filter(s => s.says.includes('goes into'));
    assert.ok(found.some(s => new RegExp(`^${called} goes into /`).test(s.says)), `${called}: ${JSON.stringify(found)}`);
  }
});

test('a page for an unknown address that stops is named with its line', async t => {
  const found = await said(t, { 'site.ts': [['  const links = ', `  if (!own && !page) records.nobody.title;\n  const links = `]] });
  assert.equal(found.length, 1); assert.equal(found[0]!.where, `site.ts:${line('  const links = ')}`); assert.match(found[0]!.says, /isn’t there could not be drawn: .*Visitors get a plain one instead/);
});

test('a site without pages, menus and settings of its own, or without a picture to try, is no trouble', async t => {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-worth-')); t.after(() => rmSync(at, { recursive: true, force: true })); mkdirSync(at, { recursive: true });
  writeFileSync(join(at, 'wiblet.json'), '{ "format": 1, "id": "one", "name": "One", "template": "site.ts", "fixtures": "f.json", "schema": { "label": "Note", "titleField": "title", "fields": [{ "id": "title", "label": "Title", "type": "text" }, { "id": "photo", "label": "Photo", "type": "image" }] } }');
  writeFileSync(join(at, 'f.json'), '{ "a": { "title": "A", "photo": null } }');
  writeFileSync(join(at, 'site.ts'), `export const pages = r => Object.keys(r).map(id => ({ path: '/' + id, label: 'x' }));\nexport const render = ({ path, records }) => { const id = path.slice(1), b = records[id] ?? {}; return { html: '<!doctype html><html><head></head><body><h1>' + String(b.titel ?? b.title ?? '').replace(/[<"]/g, '') + '</h1></body></html>', occurrences: [{ id: 't:' + id, fieldIds: ['title'] }] }; };`);
  assert.deepEqual((await look(at)).map(s => s.where), ['site.ts:2']);
});

/** Another field of a seed, with these values for the two of them. */
const more = (field: string, a: string, b: string): { [file: string]: [string, string][] } => { const id = /"id": ("[^"]+")/.exec(field)![1]!; return { 'wiblet.json': [['{ "id": "notes"', `${field},\n    { "id": "notes"`]], 'fixtures.json': [['"notes": "Needs', `${id}: ${a}, "notes": "Needs`], ['"notes": ""', `${id}: ${b}, "notes": ""`]] }; };
const NOTES = `part('p', 'notes', id, body, 'notes')`;

test('a site that uses a field in a way of its own is left in peace', async t => {
  const sites: { [what: string]: { [file: string]: [string, string][] } } = {
    'a second date, said when it is another day': { ...more('{ "id": "until", "label": "Sow until", "type": "date" }', '"2027-06-01"', 'null'), 'site.ts': [[`part('p', 'sow', id, body, 'sow')`, `'<p' + at('sow', id, 'sow', 'until') + '>' + text(body.sow) + (body.until && body.until !== body.sow ? ' to ' + text(body.until) : '') + '</p>'`]] },
    'words that are an address': { ...more('{ "id": "link", "label": "More at", "type": "text" }', '"https://seeds.example.test/"', 'null'), 'site.ts': [[NOTES, `${NOTES} + (/^https:/.test(body.link) ? '<p' + at('link', id, 'link') + '><a href="' + text(body.link) + '">More</a></p>' : '')`]] },
    'words that stand in for others': { ...more('{ "id": "teaser", "label": "Teaser", "type": "text" }', '"Tall."', '"Feathery."'), 'site.ts': [[NOTES, `(body.notes ? ${NOTES} : part('p', 'teaser', id, body, 'teaser'))`]] },
    'words that switch something on': { ...more('{ "id": "gone", "label": "Gone", "type": "text" }', 'null', 'null'), 'site.ts': [[NOTES, `${NOTES} + (body.gone === 'yes' ? '<p' + at('gone', id, 'gone') + '>All taken</p>' : '')`]] },
    'a list in groups': { 'site.ts': [['Object.entries(records).map(([id, body])', `[...new Set(Object.values(records).map(r => r.kind))].map(k => k ? '<h2>' + named(k) + '</h2>' : '').join('') + Object.entries(records).filter(([, b]) => b.title).map(([id, body])`]] },
    'an ID of its own, put into each record': { 'site.ts': [['  const occurrences = [];', `  const occurrences = [];\n  for (const [id, body] of Object.entries(records)) body.key = id;`], [NOTES, `${NOTES} + '<i id="' + text(body.key) + '"></i>'`]] },
    'one card for a seed and a page': { 'site.ts': [[NOTES, `${NOTES} + (body.lead ? 'x' : '')`]] },
    'an attribute in single quotes': { 'site.ts': [[NOTES, `${NOTES} + "<i title='" + String(body.notes).replace(/[&<']/g, c => '&#' + c.charCodeAt(0) + ';') + "'></i>"`]] },
    'a choice that decides what is listed': { 'site.ts': [[`part('p', 'kind', id, body, 'kind', named)`, `'<ul>' + Object.entries(records).filter(([o, b]) => o !== id && b.kind === body.kind).map(([o]) => '<li>' + o + '</li>').join('') + '</ul>'`]] },
    'dates of the others, beside a date that is marked elsewhere': { 'site.ts': [[NOTES, `${NOTES} + Object.entries(records).filter(([o]) => o !== id).map(([, b]) => '<i>' + text(b.sow) + '</i>').join('')`]] },
    'names that a program put on lines of their own': { ...more('{ "id": "size", "label": "Size", "type": "text" }', '"small"', 'null'), 'site.ts': [[NOTES, `${NOTES} + (({\n  title,\n  size,\n}) => size === 'huge' ? '<b>!</b>' : '')(body)`]] },
    'a table of what to show': { ...more('{ "id": "rare", "label": "Rare", "type": "text" }', 'null', 'null'), 'site.ts': [[NOTES, `${NOTES} + Object.entries({ rare: 'Rare' }).filter(([f]) => body[f] === 'yes').map(([, l]) => l).join('')`]] },
    'one place and then another': { 'site.ts': [[NOTES, `${NOTES} + (body.phone ? '' : '')`]] },
    'a list of every page': { 'site.ts': [[`'<nav' + at('menu'`.slice(1), `' + Object.values(site.pages).map(k => '<i>' + text(k.title) + '</i>').join('') + '<nav' + at('menu'`.slice(0)]] },
  };
  for (const [what, changes] of Object.entries(sites)) assert.deepEqual(await said(t, changes), [], what);
});

test('one mistake isn’t told at the line of another', async t => {
  const found = await said(t, { 'site.ts': [['  const links = ', '  const wide = site.design.wide;\n  const links = '], [NOTES, `'<p>' + text(body.notes) + '</p>'`]] });
  assert.deepEqual(found.map(f => [f.says.slice(0, 30), f.where]), [['The template asks for wide, wh', `site.ts:${line('  const links = ')}`], ['Nobody can press Growing notes', `site.ts:${line(NOTES)}`]]);
  const [body] = await said(t, { ...more('{ "id": "body", "label": "Body", "type": "text" }', '"Tall."', 'null'), 'site.ts': [[NOTES, `${NOTES}\n      + part('p', 'body', id, body, 'body', String)`]] });
  assert.equal(body!.where, `site.ts:${line(NOTES) + 1}`, 'and not in the helper, which has a variable of that name');
});

test('the title of a page is told with its line', async t => {
  const [found] = await said(t, { 'site.ts': [['main = part(\'h1\', \'lead\'', 'main = \'<h1>\' + page.title + \'</h1>\' + part(\'h1\', \'lead\'']] }); assert.match(found!.says, /^The title of a page goes into \/ as it is/); assert.equal(found!.where, `site.ts:${line('title = page.title')}`);
});

test('what the whole site has, and what comes with a picture, is looked at too', async t => {
  const gone = await said(t, { 'site.ts': [['(site.menus.main ?? [])', '[]'], [`part('p', 'phone', 'site_details', site.details, 'phone')`, `''`]] });
  assert.deepEqual(gone.map(f => f.says.split('.')[0]), ['No page shows the menu main', 'No page shows Phone (phone)']);
  const [alt] = await said(t, { 'site.ts': [['text(value.alt)', 'value.alt']] }); assert.match(alt!.says, /^The description of Photo \(photo\) goes into/);
  const [bare] = await said(t, { 'site.ts': [[NOTES, `${NOTES} + '<i title=' + text(body.notes) + '></i>'`]] }); assert.match(bare!.says, /^Growing notes \(notes\) goes into/);
});

test('in the page’s code, a field is told where it is written', async t => {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-worth-')); t.after(() => rmSync(at, { recursive: true, force: true }));
  cpSync(fileURLToPath(new URL('../../../projects/quarry-steps', import.meta.url)), at, { recursive: true });
  const file = join(at, 'template/pages.ts'), code = readFileSync(file, 'utf8'); writeFileSync(file, code.replace('<h1>${title}</h1>', '<h1>${title}</h1>${longText(\'extra\', \'More words\').as(v => raw(`<p>${v}</p>`))}'));
  const found = await look(at); assert.equal(found.length, 1, JSON.stringify(found)); assert.match(found[0]!.says, /^Extra \(extra\) goes into \/visit as it is/); assert.equal(found[0]!.where, `template/pages.ts:${code.split('\n').findIndex(l => l.includes('<h1>${title}</h1>')) + 1}`);
});

test('a page that only this comes to never stops the check', async t => {
  assert.deepEqual((await said(t, { 'fixtures.json': [['"photo": { "asset": "pods", "alt": "A bean pod." }', '"photo": null']], 'site.ts': [[`part('div', 'photo', id, body, 'photo', picture)`, `(body.photo ? (occurrences.push({ id: 'photo:' + id }), '<div>' + picture(body.photo) + '</div>') : part('div', 'photo', id, body, 'photo', picture))`]] })).map(f => f.says.slice(0, 22)), ['Nobody can press Photo']);
});

test('the check lists them after what is sound, and ends well', () => {
  const at = mkdtempSync(join(tmpdir(), 'wiblet-worth-')), project = join(at, 'seeds'), run = () => execFileSync(process.execPath, [fileURLToPath(new URL('../src/wiblet.ts', import.meta.url)), 'check', project], { encoding: 'utf8' });
  try {
    for (const [name, text] of Object.entries(FILES)) { mkdirSync(join(project, name, '..'), { recursive: true }); writeFileSync(join(project, name), text); }
    assert.doesNotMatch(run(), /Worth a look/);
    writeFileSync(join(project, 'site.ts'), TEMPLATE.replace('body.title ||', 'body.titel ||'));
    assert.match(run(), /is sound\.[\s\S]*\nWorth a look\. .*\n.*site\.ts:\d+:\d+: The template asks for titel, which is no field of a seed, so it gets nothing\.\n.*\n {2}To fix it: write title, or add titel to wiblet\.json\.\n[\s\S]*Not checked: types/);
  } finally { rmSync(at, { recursive: true, force: true }); }
});

test('what the published site would refuse is told, as it looks right in the preview’s code', async t => {
  const odd = (html: string, more = '') => said(t, { 'site.ts': [["main = part('h1', 'lead'", `main = ${JSON.stringify(html)} + part('h1', 'lead'`], ['<style>a{', `${more}<style>a{`]] });
  for (const [html, says] of [
    ['<img src="https://pictures.example/a.jpg" alt="">', '/ has a picture from another site, https://pictures.example/a.jpg, and visitors wouldn’t see it.'],
    ['<p style="background:url(//pictures.example/b.png)">x</p>', '/ has a picture from another site, //pictures.example/b.png, and visitors wouldn’t see it.'],
    ['<form action="/send"><input name="a"></form>', '/ has a form, and sending it does nothing.'], ['<button onclick="go()">x</button>', '/ has onclick, and nothing would happen.'],
    ['<link rel="stylesheet" href="https://styles.example/a.css">', '/ asks for a style sheet, https://styles.example/a.css, and a browser wouldn’t load it.'],
  ] as const) { const all = await odd(html); assert.deepEqual(all.map(x => [x.where, x.says]), [[`site.ts:${line("main = part('h1', 'lead'")}`, says]]); assert.ok(all[0]!.fix); }
  // A form that looks something up works, if it goes to a page that shows results.
  const place = '<div data-wiblet-results></div>', box = (attributes: string) => `<form ${attributes}><input name="q"></form>`;
  for (const html of [box('action="/"'), box('action="/" method="GET"'), box('')]) assert.deepEqual(await odd(html + place), [], html);
  for (const html of [box('action="/"'), box('action="/" method="post"') + place, box('action="/elsewhere"') + place, box('action="https://search.example/"') + place]) assert.deepEqual((await odd(html)).map(x => x.says), ['/ has a form, and sending it does nothing.'], html);
  for (const [tag, fix] of [
    ['video', 'use a video field for a film on YouTube or Vimeo. For any other film, link to where it can be played.'],
    ['audio', 'link to where the sound can be played.'],
  ] as const) {
    const all = await odd(`<${tag} src="/sample.${tag === 'video' ? 'mp4' : 'mp3'}"></${tag}>`);
    assert.deepEqual(all.map(x => [x.where, x.says, x.fix]), [[`site.ts:${line("main = part('h1', 'lead'")}`, `/ has <${tag}>, and nothing would play.`, fix]]);
  }
  assert.deepEqual(await odd('<div onload-note="x" onclick[="x" onclickable="x">x</div>'), []);
  assert.deepEqual((await odd('<div onclick[="x" onpointerdown="go()">x</div><form></form>')).map(x => x.says).sort(),
    ['/ has a form, and sending it does nothing.', '/ has onpointerdown, and nothing would happen.']);
  for (const attribute of ['href', 'xlink:href']) {
    assert.deepEqual((await odd(`<svg><use ${attribute}="  https://example.invalid/d.svg#thing "/></svg>`)).map(x => x.says),
      ['/ has a picture from another site, https://example.invalid/d.svg#thing, and visitors wouldn’t see it.']);
  }
  assert.match((await odd('', '<style>@import "a.css";@font-face{font-family:x;src:url(https://fonts.example/x.woff2)}</style>')).map(x => x.says).join(), /asks for a style sheet, @import.*a font from another site, https:\/\/fonts\.example\/x\.woff2/s);
  assert.deepEqual((await odd('<a href="javascript:go()">x</a><svg><use href="https://pictures.example/s.svg#a"/></svg>')).map(x => x.says), ['/ has a picture from another site, https://pictures.example/s.svg#a, and visitors wouldn’t see it.', '/ has javascript:, and nothing would happen.'].sort().reverse());
  assert.match((await odd('', '<style>@import"a.css"</style>')).map(x => x.says).join(), /@import/);
  assert.deepEqual(await odd('<!-- <style>@import "x.css";</style> --><p one two>x</p>', '<style>@namespace svg url(http://www.w3.org/2000/svg);p::before{content:"write @import x"}</style>'), []);
  assert.equal((await said(t, { 'site.ts': [["  let title = 'Page not found'", "  // No <form> here.\n  let title = 'Page not found'"], ["main = part('h1', 'lead'", "main = '<form action=\"/x\"></form><img src=\"https://pictures.example/x.jpg?w=1&amp;h=2\" alt=\"\">' + part('h1', 'lead'"]] })).every(x => x.where === `site.ts:${line("main = part('h1', 'lead'") + 1}`), true);
  assert.deepEqual(await odd('<p>Write &lt;form&gt; or onclick= as words, and <a href="https://example.test/a.jpg">a link</a>.</p><!-- <form> -->'), []);
});

test('words that only the page for an unknown address shows are shown', async t => {
  assert.deepEqual(await said(t, { 'site.ts': [["  const phone = part('p', 'phone', 'site_details', site.details, 'phone');", "  const phone = own || page ? '' : part('p', 'phone', 'site_details', site.details, 'phone');"]] }), []);
});

test('what the code says is on purpose is left out, and nothing else with it', async t => {
  const from = `      + part('p', 'sow', id, body, 'sow')`, two = (end: string, above = '') => said(t, { 'site.ts': [[from, `${above}      + '<i>' + String(body.notes ?? '') + '</i>'${end}\n${from}`]] }).then(all => all.length);
  const all = await two(''); assert.ok(all > 0); assert.equal(await two(' // on purpose'), 0); assert.equal(await two(' /* On purpose: they are trusted. */'), 0); assert.equal(await two('', '      // on purpose\n'), 0); assert.equal(await two('', "      + `${/* on purpose */ ''}`\n"), all, 'only a comment that begins with it'); assert.equal(await two('', '      /* on purpose */\n'), 0); assert.equal(await two(' // not on purpose'), all);
});
