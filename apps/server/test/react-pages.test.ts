import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { withEntries, type HeldEntries } from '../../admin/src/entry-pages.ts';
import { PAGE, wholeSite } from '../../admin/src/site.ts';
import type { Template } from '../src/checking.ts';
import { checked, usedBy } from '../src/checked.ts';
import { bundled } from '../src/bundle.ts';
import { Broken, load as loaded, pagesAs, publicPages, sound as whole, worthALook, type Problem, type Project } from '../src/project.ts';
import { withFilm } from '../src/releases/drawing.ts';
import { playersIn } from '../../../internal/publishing/players.ts';
import { templateOf } from './template-kit.ts';
import { project, remove } from './parts-project.ts';
import { reactSite } from './react-project.ts';

// A site written in React, with no database: docs/architecture/01e-pages-in-react.md.
const site = (t: TestContext, ...how: Parameters<typeof reactSite>): string => { const at = reactSite(...how); t.after(() => remove(at)); return at; };
const templates = new WeakMap<Project, Template>();
/** With its template beside it, so that a test can draw one page with anything in it. */
const beside = async <P extends Project>(p: P): Promise<P> => { templates.set(p, await templateOf(p)); return p; };
const sound = async (at: string) => beside(await whole(at)), load = async (at: string) => beside(await loaded(at));
const draw = (p: Project, path = '/', purpose: 'preview' | 'public' = 'public', change: { [fieldId: string]: unknown } = {}, { records = p.fixtures, site = {} } = {}) => {
  const home = Object.entries(p.kept).find(([, body]) => body[PAGE.path] === path), { [PAGE.path]: _, [PAGE.title]: title, [PAGE.template]: template, ...values } = { ...home?.[1], ...change } as { [id: string]: any };
  return templates.get(p)!.render({ path, records, purpose, look: (f, v) => v === 'lamp' ? { label: 'Lamp', src: 'data:image/svg+xml,lamp' } : `This ${f} isn’t available to you`, page: home ? { id: home[0], path, title, template, values } : null, site: { pages: {}, menus: { main: [{ label: 'Tonight', href: '/', here: path === '/' }] }, details: p.kept.site_details ?? {}, design: p.kept.site_design ?? {}, ...site } as any });
};
const main = ({ html }: { html: string }) => /<main>(.*)<\/main>/s.exec(html)![1]!;
test('React does not guess an extension through a linked folder', async t => {
  const at = site(t, [], "import './linked/child/fixture';"), other = site(t);
  mkdirSync(join(other, 'child'));
  writeFileSync(join(other, 'child/fixture.tsx'), 'export const example = 1;');
  symlinkSync(other, join(at, 'linked'), 'dir');
  const problems = await wrong(at);
  assert.match(problems[0]!.says, /outside this project/);
  assert.doesNotMatch(JSON.stringify(problems), /fixture\.tsx/);
});

async function wrong(at: string): Promise<Problem[]> { try { await sound(at); } catch (error) { if (error instanceof Broken) return error.problems; throw error; } return []; }
/** The one thing that is wrong, with the line it is on. */
async function only(at: string): Promise<{ says: string; fix: string; on: string | undefined }> { const all = await wrong(at); assert.equal(all.length, 1, all.map(p => p.says).join('\n') || 'nothing is wrong'); return { says: all[0]!.says, fix: all[0]!.fix, on: all[0]!.source?.trim() }; }

test('a field written in a component is found, printed and can be pressed', async t => {
  const p = await sound(site(t)), seen = draw(p, '/', 'preview');
  assert.match(main(seen), /^<h1 data-wb-occurrence="page-title:home">Tonight<\/h1><p class="lead" data-wb-occurrence="lead:home">Bring a coat.<\/p><img [^>]*data-wb-occurrence="poster:home"\/><ul>/);
  assert.deepEqual(seen.occurrences.find(o => o.id === 'lead:home'), { id: 'lead:home', fieldIds: ['lead'] });
  assert.ok(seen.occurrences.some(o => o.id === 'title:dusk'), 'and so is one of an entry');
  assert.doesNotMatch(draw(p).html, /data-wb|No lead yet/);
  assert.equal(seen.html.replace(/ data-wb-occurrence="[^"]*"/g, ''), draw(p).html, 'the page is the same for both');
  assert.deepEqual([...await publicPages(p)].map(g => g.path).sort(), ['/', '/about', '/walks/dawn', '/walks/dusk']);
  assert.match(draw(p, '/walks/dusk').html, /<title>Dusk \| 01 234<\/title>.*<h1>Dusk<\/h1><p>From <span>2027-02-01<\/span><\/p>/s);
  assert.match(main(draw(p, '/nowhere')), /There is nothing here/);
});

test('Wiblet can’t tell it from the same site with its parts in wiblet.json', async t => {
  const plain = await sound(project({ change: m => { m.parts.menus.pop(); } })), p = await sound(site(t));
  const order = (s: Project) => { const { pages, details, design, menus } = s.schema.parts!, by = <T extends { id: string }>(all: T[]) => [...all].sort((a, b) => a.id < b.id ? -1 : 1); return { menus, pages: { fields: by(pages!.fields), templates: by(pages!.templates.map(t => ({ ...t, fields: [...t.fields].sort() }))), start: by(pages!.start) }, details, design: { ...design!, fields: by(design!.fields) } }; };
  assert.deepEqual(order(p), order(plain)); assert.deepEqual(p.kept, plain.kept);
  assert.equal(JSON.stringify(p.schema).includes('where'), false);
  const deep = join(site(t), 'in/a/folder/of/its/own'); cpSync(site(t), deep, { recursive: true }); assert.equal((await load(deep)).digest, p.digest, 'a project has the same digest in any folder'); assert.doesNotMatch(p.code, /node_modules/);
});

test('an empty field says so to an editor, and visitors get nothing round it', async t => {
  const p = await sound(site(t));
  assert.match(main(draw(p, '/', 'preview', { lead: null })), /<p class="lead" data-wb-occurrence="lead:home">No opening line yet<\/p>/);
  assert.doesNotMatch(main(draw(p, '/', 'public', { lead: null })), /class="lead"/);
  const { lead: _, ...hidden } = p.kept.home!, unseen = templates.get(p)!.render({ path: '/', records: {}, purpose: 'preview', look: () => '', page: { id: 'home', path: '/', title: 'Tonight', template: 'front', values: hidden as any }, site: { pages: {}, menus: {}, details: {}, design: {} } });
  assert.doesNotMatch(unseen.html, /lead/, 'nor does an editor who may not see it');
});

test('what someone types stays words', async t => {
  const p = await sound(site(t)), nasty = '</title></style><script>alert(1)</script>"&';
  const { html } = draw(p, '/', 'public', { lead: nasty }, { site: { details: { phone: nasty }, design: { accent: 'red}body{display:none', corners: 'round' } } });
  assert.doesNotMatch(html, /<script|<\/title><\/style>|display:none/); assert.match(html, /--accent:#1d2526;--corners:9px/, 'a style goes on with what the site came with');
  assert.match(main(draw(p, '/about', 'public', { words: 'One\nTwo & <b>three</b>' })), /<div>One<br\/>Two &amp; &lt;b&gt;three&lt;\/b&gt;<\/div>/);
  const link = await sound(site(t, [['{details.text(\'phone\', \'01 234\')}</p>', '<a href={String(details.text(\'web\', \'https://example.test\'))}>{details.text(\'phone\', \'01 234\')}</a></p>']]));
  assert.doesNotMatch(draw(link, '/', 'public', {}, { site: { details: { web: ' java\nscript:alert(1)', phone: 'x' } } }).html, /href=" ?java\s*script:alert/);
});

test('conditions, props, context and lists work as in React', async t => {
  const p = await sound(site(t, [
    ['{lead.filled && <p className="lead">{lead}</p>}', '<Loud.Provider value="loud"><Panel words={lead} note={text(\'note\', \'Dogs welcome\')} /></Loud.Provider>{useEntries().length ? <b>{useEntries().length} walks</b> : <i>{text(\'none\', \'No walks yet\')}</i>}'],
    ['<h1>{title}</h1>', '<h1 data-long={String(lead).length > 5}>{title}</h1>'],
  ], `
import { createContext, useContext, memo } from 'react';
const Loud = createContext('quiet');
const Panel = memo(({ words, note }: { words: Field; note: Field }) => <section className={useContext(Loud)}><h2>{words}</h2>{[words, note].map(f => <p key={f.id}>{f}!</p>)}{note.as(n => <em>{n}</em>)}</section>);
`));
  assert.match(main(draw(p)), /<section class="loud"><h2>Bring a coat.<\/h2><p><span>Bring a coat.<\/span>!<\/p><p><span>Dogs welcome<\/span>!<\/p><em>Dogs welcome<\/em><\/section><b>2 walks<\/b>/);
  assert.match(main(draw(p, '/', 'preview')), /<h2 data-wb-occurrence="lead:home">.*data-wb-occurrence="lead-2:home"/s);
  assert.match(main(draw(p, '/', 'public', {}, { records: {} })), /<i>No walks yet<\/i>/, 'a field that shows only without entries is found too');
});

test('a page can print what the whole site has, and it stays the site’s', async t => {
  const p = await sound(site(t, [["const Words = () => <article>", "const Words = () => <article><b>{details.text('phone', '01 234')}</b>"]]));
  assert.deepEqual(p.schema.parts!.pages!.templates.find(t => t.id === 'plain')!.fields, ['lead', 'words']); assert.match(main(draw(p, '/about', 'preview')), /<b data-wb-occurrence="phone:site_details">01 234<\/b>/);
});

test('what a developer who knows React would trip over is told, with its line', async t => {
  const says = async (from: string, to: string, expect: RegExp, fix: RegExp, more = '') => { const p = await only(site(t, [[from, to]], more)); assert.match(p.says, expect); assert.match(p.fix, fix); return p.on; };
  const h1 = '<h1>{entry.title}</h1>';
  assert.match((await says(h1, '<h1 onClick={() => {}}>{entry.title}</h1>', /<h1> has onClick, which needs a script/, /<details>/))!, /onClick/);
  await says(h1, '<form action={() => {}} />', /<form> has a function as its action/, /take it out/);
  await says(h1, '<Count />', /useState needs a script/, /drawn once/, "\nimport { useState } from 'react';\nconst Count = () => <b>{useState(1)[0]}</b>;");
  await says('function Walk(', 'async function Walk(', /Walk is async/, /take the async out/);
  await says(h1, '<Later />', /Later is async/, /take the async out/, '\nconst Later = async () => <b>x</b>;');
  await says(h1, '<h1 {...{ style: "color:red" } as any}>x</h1>', /style of <h1> is written as words/, /style=\{\{/);
  await says(h1, '<h1>{new Date(0) as any}</h1>', /<h1> holds a date/, /DateTimeFormat/);
  await says(h1, '<Suspense><b>x</b></Suspense>', /waits for data/, /take <Suspense> out/, "\nimport { Suspense } from 'react';");
  await says(h1, '<b>{React.useState(1)[0]}</b>', /useState needs a script/, /drawn once/, "\nimport React from 'react';");
  await says(h1, "{createElement('button', { onClick() {} })}", /<button> has onClick/, /<details>/, "\nimport { createElement } from 'react';");
  await says(h1, '<b>{() => 1}</b>', /has a function among its children/, /call it/);
  await says(h1, '<br>x</br>', /<br> can’t have anything in it/, /<br \/>/);
  await says(h1, '<Panel />', /isn’t a component/, /import/, '\nconst Panel = undefined as any;');
});

test('a file that says where it runs is refused, as pages have no script and no server of their own yet', async t => {
  const at = site(t); writeFileSync(join(at, 'site.tsx'), `// The site.\n\n"use client"\n${readFileSync(join(at, 'site.tsx'), 'utf8')}`);
  const [p, ...rest] = await wrong(at); assert.deepEqual([p!.says, p!.line, rest.length], ['This file says “use client”.', 3, 0]);
});

test('the worker consumes a slash-heavy comment once and reports a real following directive', async t => {
  const at = site(t), file = join(at, 'site.tsx'), was = readFileSync(file, 'utf8');
  const worker = () => bundled(realpathSync(at), { at, entry: 'site.tsx', collection: { titleField: 'title', fields: [] } }, 10);
  const slashes = '/'.repeat(40);
  writeFileSync(file, slashes + ' "use client" is a comment\n' + was);
  assert.match((await worker()).code, /export/);
  writeFileSync(file, slashes + '\r\n/* a comment */\r\n"use strict";\r\n  "use server"\r\n' + was);
  await assert.rejects(worker, error => {
    const [one] = (error as { errors: { text: string; location: { file: string; line: number; column: number; lineText: string } }[] }).errors;
    assert.equal(one?.text, 'This file says “use server”.');
    assert.deepEqual([one?.location.file, one?.location.line, one?.location.column, one?.location.lineText], ['site.tsx', 4, 2, '  "use server"']);
    return true;
  });
});

test('inherited names are not React packages in the worker', async t => {
  for (const name of ['constructor', 'toString', '__proto__']) {
    const at = site(t, [], `import '${name}';`);
    await assert.rejects(() => bundled(realpathSync(at), { at, entry: 'site.tsx', collection: { titleField: 'title', fields: [] } }, 10), error => {
      const [one] = (error as { errors: { text: string; detail: string }[] }).errors;
      assert.equal(one?.text, `${name} isn’t a file of this project.`);
      assert.match(one!.detail, /only use its own files/);
      return true;
    });
  }
});

test('packages say what to do instead', async t => {
  for (const [name, fix] of [['next/link', /<a href/], ['react-dom/server', /Wiblet draws the pages/], ['clsx', /only use its own files/]] as const) {
    const at = site(t, [], `\nimport x from '${name}'; export const y = x;`), p = await only(at); assert.match(p.fix, fix); assert.match(p.says, new RegExp(name.split('/')[0]!));
  }
});

test('a field that isn’t always asked for is told before anyone could miss it', async t => {
  const extra = "\nfunction Extra() { return <p>{details.text('extra', 'More')}</p>; }", hidden = /extra is in a component that isn’t always drawn/;
  for (const [from, to] of [['<h1>{entry.title}</h1>', "<h1>{entry.title}</h1>{entry.id === 'dusk' && <Extra />}"], ['<ul>{useEntries()', '{useEntries().length > 40 && <Extra />}<ul>{useEntries()'], ['<ul>{useEntries()', "{lead.value === 'Boo' && <Extra />}<ul>{useEntries()"]] as const) {
    const p = await only(site(t, [[from, to]], extra)); assert.match(p.says, hidden); assert.equal(p.on, extra.trim()); assert.match(p.fix, /details\.text\('extra', …\)/);
  }
  // One behind an option of the site’s own is found, because each option is tried.
  await sound(site(t, [['<nav>', "{corners.value === 'round' && <Extra />}<nav>"]], extra));
  // A page that people look at goes on, with the words of the code and nothing to press.
  const p = await load(site(t, [['<ul>{useEntries()', "{lead.value === 'Boo' && <Extra />}<ul>{useEntries()"]], extra)), seen = draw(p, '/', 'preview', { lead: 'Boo' });
  assert.match(main(seen), /<p>More<\/p>/); assert.ok(!seen.occurrences.some(o => o.id.startsWith('extra')));
});

test('one that is never used, and one of an entry that isn’t there, are told', async t => {
  const look = async (from: string, to: string) => { const p = await sound(site(t, [[from, to]])); return (await worthALook(p)).map(f => f.says); };
  assert.deepEqual(await look("const Words = () => <article>", "const Words = () => <article>{void text('spare')}"), ['spare is asked for, and nothing is drawn or decided with it on any page.']);
  assert.deepEqual(await look("<div>{entry.picture('cover')}</div>", "<div>{entry.picture('cover').filled && 'With a picture'}</div>"), [], 'whether there is one can be all that a page says');
  const typo = await only(site(t, [["entry.date('starts')", "entry.date('strats')"]])); assert.deepEqual([typo.says, typo.fix, typo.on], ['An entry has no field strats.', 'write starts.', "const starts = entry.date('strats');"]);
  assert.match((await only(site(t, [["entry.date('starts')", "entry.text('starts')"]]))).fix, /entry\.date\('starts'\)/);
  assert.match((await only(site(t, [['<ul>{useEntries()', '{useEntries()[0]!.title}<ul>{useEntries()']]))).says, /can’t be drawn before anything is written/);
});

test('a field that one page has isn’t on another, and the page goes on with its own words', async t => {
  const p = await load(site(t, [["const Words = () => <article>", "const Words = () => <article>{text('lead').value === 'Boo' && <Note />}"], ['<h1>{title}</h1>\n    {lead', '<h1>{title}</h1><Note />\n    {lead']], "\nfunction Note() { return <p className=\"note\">{text('note', 'Dogs welcome')}</p>; }"));
  assert.match(main(draw(p, '/', 'preview')), /<p class="note" data-wb-occurrence="note:home">Dogs welcome<\/p>/); assert.match(main(draw(p, '/about', 'preview', { lead: 'Boo' })), /<p class="note">Dogs welcome<\/p>/);
  assert.match((await only(site(t, [['<h1>{entry.title}</h1>', "<h1>{entry.title}</h1>{entry.id === 'dusk' && <i>{details.text('about', 'x')}</i>}"]]))).says, /^about is in a component that isn’t always drawn/, 'the ID of a page is no field');
});

test('a field at the top can be used under any condition, and is still sound', async t => {
  const lead = "const lead = text('lead', 'Bring a coat.', { label: 'Opening line' });", many = `${lead} const many = text('many', 'Lots'), kind = option('kind', { a: 'A', b: 'B' });`;
  for (const when of ['useEntries().length > 1', 'useEntries().length > 40', "usePage().path === '/elsewhere'", "kind.value === 'b'", "lead.value === 'Boo'"]) {
    const p = await sound(site(t, [[lead, many], ['<h1>{title}</h1>\n    {lead', `<h1>{title}</h1>{${when} && <p>{many}</p>}{kind.value}\n    {lead`]])); assert.ok(p.schema.parts!.pages!.fields.some(f => f.id === 'many'), when);
  }
  await sound(site(t, [['<h1>{entry.title}</h1>', '<h1>{entry.title}</h1><a href={useEntries()[(useEntries().findIndex(e => e.id === entry.id) + 1) % useEntries().length]!.path}>Next</a>']]));
});

test('a page knows its own title while its fields are found, and each can start with other words', async t => {
  const p = await sound(site(t, [['<h1>{title}</h1>\n    {lead', "<h1>{title}</h1>{usePage().title === 'Tonight' && <Note />}\n    {lead"], ["<p>{text('lead')}</p>", "<p>{text('lead', `Welcome to ${usePage().title}`)}</p>"], ["about = plain.page('about', '/about', 'About')", "about = plain.page('about', '/about', 'About'), more = plain.page('more', '/more', 'More')"], ['pages: [plain, about,', 'pages: [plain, about, more,']], "\nfunction Note() { return <p>{text('note', 'Dogs welcome')}</p>; }"));
  assert.deepEqual([p.kept.about!.lead, p.kept.more!.lead, p.kept.home!.note], ['Welcome to About', 'Welcome to More', 'Dogs welcome']);
});

test('an option is never empty, and can pick a component', async t => {
  const p = await sound(site(t, [['<h1>{title}</h1>\n    {lead', "<h1>{title}</h1><Look />\n    {lead"], ["const lead = text(", "const Look = { a: A, b: B }[option('look', { a: 'A', b: 'B' }, 'a').value!], lead = text("]], '\nfunction A() { return <i>a</i>; }\nfunction B() { return <b>b</b>; }'));
  assert.match(main(draw(p, '/', 'public', { look: null })), /<i>a<\/i>/); assert.match(main(draw(p, '/', 'public', { look: 'b' })), /<b>b<\/b>/);
});

test('a setting of the design starts as the code says, and takes nothing unsafe after that', async t => {
  const change: [string, string][] = [['<style>{`', "<style>{`h1{font-family:${design.text('font', '\"Gill Sans\", serif')};max-width:${design.text('measure', '60ch')}}"]], p = await sound(site(t, change)), css = (font: string | null) => /<style>.*?<\/style>/s.exec(draw(p, '/', 'public', {}, { site: { design: { font } } }).html)![0];
  assert.match(css(null), /font-family:"Gill Sans", serif;max-width:60ch/); assert.match(css('"Gill Sans", serif'), /family:"Gill Sans", serif;/); assert.match(css('Georgia'), /family:Georgia;/); assert.match(css('x}body{display:none'), /family:"Gill Sans", serif;/);
  assert.deepEqual((await worthALook(p)), []);
});

test('memo makes a component of a page too, and a drawing keeps its shapes', async t => {
  const p = await sound(site(t, [["'Tonight', Home,", "'Tonight', memo(Home),"], ['<h1>{title}</h1>\n    {lead', '<h1>{title}</h1><svg><text>Est. {lead}</text><Dot /><foreignObject><p>On {lead}</p></foreignObject></svg><p>At {lead}</p>\n    {lead']], "\nimport { memo } from 'react';\nconst Dot = () => <text>. {details.text('phone')}</text>;"));
  assert.match(main(draw(p)), /<svg><text>Est\. <tspan>Bring a coat\.<\/tspan><\/text><text>\. <tspan>01 234<\/tspan><\/text><foreignObject><p>On <span>Bring a coat\.<\/span><\/p><\/foreignObject><\/svg><p>At <span>/);
  const picture = await only(site(t, [["{picture('poster', { asset: 'lamp', alt: 'A paper lamp' })}", "<svg><g /><g />{picture('poster', { asset: 'lamp', alt: 'A paper lamp' })}</svg>"]])); assert.match(picture.says, /can’t have an <img> there/); assert.match(picture.fix, /poster\.as\(p => <image/);
});

test('a style sheet can point at what it has itself, and an import can be written as elsewhere', async t => {
  const at = site(t, [['<style>{`', '<style>{sheet}{`']], "\nimport sheet from './site.css'; import { x } from './part.js'; import { y } from './parts'; import { z } from '.'; export const all = [x, y, z];"); mkdirSync(join(at, 'parts'));
  writeFileSync(join(at, 'site.css'), "/* @import 'x.css'; url(a.png) */ a{fill:url(\"#g\");mask:url( 'data:image/svg+xml,x' );cursor:url(\"https://example.test/x\")}"); writeFileSync(join(at, 'part.tsx'), "/*\nimport './old.css';\n*/ export const x = <b />;"); writeFileSync(join(at, 'parts/index.jsx'), 'export const y = <b />;'); writeFileSync(join(at, 'index.ts'), 'export const z = 1;');
  await sound(at);
});

test('messages speak of what stands in the code', async t => {
  const h1 = '<h1>{title}</h1>\n    {lead', says = async (to: string, more = '') => only(site(t, [[h1, `<h1>{title}</h1>${to}\n    {lead`]], more));
  assert.match((await says('<a href="/nowhere">x</a>')).fix, /pages of site\(/); assert.match((await says('{lead.toUpperCase()}')).fix, /lead\.as\(words => words\.toUpperCase/); assert.match((await says('{<button {...{ onClick: "go()" } as any}>x</button>}')).says, /<button> has onClick/);
  assert.match((await only(site(t, [['<h1>{entry.title}</h1>', "<h1>{entry.title}</h1>{details.text('starts', 'x')}"]]))).fix, /Those of an entry, in wiblet\.json, count too/);
  const p = await sound(site(t, [[h1, `<h1>{title}</h1><img src="/logo.png" alt="" />\n    {lead`]])), [logo, ...no] = (await worthALook(p)); assert.match(logo!.says, /^\/logo\.png is a picture on \//); assert.match(logo!.source!, /logo\.png/); assert.deepEqual(no, []);
});

test('what a newcomer got wrong is told', async t => {
  assert.match((await only(site(t, [["<p>{text('lead')}</p>", '<p>{(opening as any)}</p>']]))).fix, /^write opening above this, or import it/);
  const p = await only(site(t, [['pages: [plain, about, home,', 'pages: [plain, home,']])); assert.match(p.says, /isn’t a page of the site/); assert.match(p.fix, /^add that page to the site’s own list of pages, or use one of home/);
  const look = async (...change: [string, string][]) => { const p = await sound(site(t, change)); return (await worthALook(p)).map(f => [f.says, f.source?.trim()]); };
  assert.deepEqual(await look(['<h1>{entry.title}</h1>', '<h1>{entry.title} {(entry as any).cover}</h1>']), [['cover is a field of an entry, and entry.cover gives nothing.', '<><h1>{entry.title} {(entry as any).cover}</h1>'].map((s, n) => n ? `return ${s}{starts.filled && <p>From {starts}</p>}<div>{entry.picture('cover')}</div></>;` : s)]);
  assert.deepEqual(await look(['<h1>There is nothing here</h1>', '<ul>{useEntries().map(e => <li key={e.id}><a href={e.path}>{e.title}</a></li>)}</ul>']), []);
  const [sorted] = await look(['useEntries().map(walk', "useEntries().sort((a, b) => a.title.value!.localeCompare(b.title.value!)).map(walk"], ['<ul>{', '<ul>{']); assert.match(sorted![0]!, /^\/ stops when two walks have nothing in them yet: /); assert.match(sorted![1]!, /localeCompare/);
  const [menu, ...more] = await look(["href: 'mailto:hello@example.test' }", "href: '/contact' }"]); assert.deepEqual(more, []); assert.equal(menu![0], 'The menu main starts with Write, which goes to /contact, and that isn’t a page.'); assert.match(menu![1]!, /\/contact/);
  assert.deepEqual((await look(['<h1>There is nothing here</h1>', '<a href="/hoem">Home</a>'])).map(f => f[0]), ['The page for an address that isn’t there links to /hoem, which isn’t a page either.']);
  // One detail in a style, with more than ten fields beside it, is one finding and not one for each with the same beginning.
  const many = Array.from({ length: 12 }, (_, n) => `{details.text('n${'abcdefghijkl'[n]}', 'x')}`).join(''); assert.equal((await look(['<style>{`', `<style>{\`b:after{content:"\${details.text('nl', 'x')}"}`], ['<nav>', `<b>${many}</b><nav>`])).length, 1);
});

test('a field stays one that no page shows, though the code reads the whole wiblet.json', async t => {
  const at = site(t, [["<div>{entry.picture('cover')}</div>", '<i>{manifest.name}</i>']], "\nimport manifest from './wiblet.json';"), p = await sound(at);
  assert.match((await worthALook(p)).map(f => f.says).join(), /No page shows Cover \(cover\)/);
});

test('names of the project’s own are left alone', async t => {
  await sound(site(t, [['<h1>{entry.title}</h1>', "<h1>{entry.title}</h1>{course('soup')}{notes.get('slow')}"]], "\nconst menu = (x: string) => <i>{x}</i>, course = (x: string) => { const menu = (y: string) => <b>{y}</b>; return menu('soup'); }; const notes = new Map([['slow', 'x']]);\nconst inner = () => { const details = new Map([['a', 'b']]); return details.get('a'); }; inner();".replace('const menu = (x: string) => <i>{x}</i>, ', 'const ')));
});

test('styles are imported as words, and what people write can’t end one', async t => {
  const at = site(t, [['<style>{`', '<style>{sheet}{`']], "\nimport sheet from './site.css';"); writeFileSync(join(at, 'site.css'), 'h1 > b{color:red}'); assert.match(draw(await sound(at)).html, /<style>h1 > b\{color:red\}:root/);
  const css = async (line: string, text = 'h1{}', name = 'site.css') => { const at = site(t, [], `\n${line}`); writeFileSync(join(at, name), text); return only(at); };
  assert.match((await css("import './site.css';")).fix, /import style from '\.\/site\.css'/); assert.match((await css("import s from './site.css'; export const y = s;", 'b{src:url(x.woff)}')).says, /can’t bring another file/); assert.match((await css("import s from './a.module.css'; export const y = s;", 'b{}', 'a.module.css')).says, /CSS modules aren’t there/);
  const p = await sound(site(t, [['<h1>{title}</h1>\n    {lead', "<h1 style={{ color: text('tint', 'red') as any }}>{title}</h1>\n    {lead"]])); assert.match(main(draw(p)), /<h1 style="color:red">/); assert.doesNotMatch(draw(p, '/', 'public', { tint: 'red;position:fixed' }).html, /fixed/);
});

test('as prints a field in an element of the project’s own, which takes the mark', async t => {
  const p = await sound(site(t, [["{picture('poster', { asset: 'lamp', alt: 'A paper lamp' })}", "{picture('poster', { asset: 'lamp', alt: 'A paper lamp' }).as(p => <img {...p} className=\"wide\" />)}<p title={String(lead.as(w => `Say: ${w}`))}>On {lead.as(w => <time>{w}</time>)}</p>"]]));
  assert.match(main(draw(p, '/', 'preview')), /<img src="[^"]*" alt="A paper lamp" class="wide" data-wb-occurrence="poster:home"\/><p title="Say: Bring a coat.">On <time data-wb-occurrence="lead-2:home">Bring a coat.<\/time><\/p>/);
  assert.match((await wrong(site(t, [['<h1>{title}</h1>\n    {lead', '<h1 title={String(lead.as(w => <b>{w}</b>))}>{title}</h1>\n    {lead']])))[0]!.says, /lead is printed as an element/);
});

test('an option that decides something only together with another is fine', async t => {
  await sound(site(t, [['<h1>{title}</h1>\n    {lead', "<h1>{title}</h1>{split.value === 'yes' ? <i className={side}>x</i> : <b>full</b>}\n    {lead"], ["const lead = text(", "const split = option('split', { no: 'No', yes: 'Yes' }, 'no'), left = option('side', { l: 'Left', r: 'Right' }, 'l'), side = left.value === 'l' ? 'l' : 'r', lead = text("]]));
});

test('words that are printed and not the field are worth a look, at their line', async t => {
  const look = async (...change: [string, string][]) => { const p = await sound(site(t, change)); return (await worthALook(p)).map(f => [f.says.replace(/ on .*| goes into .*/, ''), f.source?.trim(), f.fix]); };
  assert.deepEqual(await look(), []);
  const [title, ...no] = await look(['<h1>{entry.title}</h1>', '<h1>{String(entry.title)}</h1>']); assert.deepEqual(no, []); assert.equal(title![0], 'Nobody can press Title (title)'); assert.match(title![1]!, /String\(entry\.title\)/); assert.match(title![2]!, /^print the field itself/);
  const [raw] = await look(['<p>{text(\'lead\')}</p>', '<p dangerouslySetInnerHTML={{ __html: String(text(\'lead\')) }} />']); assert.equal(raw![0], 'Opening line (lead)'); assert.match(raw![2]!, /dangerouslySetInnerHTML/);
  const [menu] = await look(["{ label: 'Write', href: 'mailto:hello@example.test' }])}", "{ label: 'Write', href: 'mailto:hello@example.test' }]).links.map(l => <a key={l.href} href={l.href}>{l.label}</a>)}"]); assert.equal(menu![0], 'Nobody can press the menu main');
  assert.deepEqual(await look(["{ label: 'Write', href: 'mailto:hello@example.test' }])}", "{ label: 'Write', href: 'mailto:hello@example.test' }]).as(links => <ul>{links.map(l => <li key={l.href}><a href={l.href}>{l.label}</a></li>)}</ul>)}"]), []);
  const [never] = await look(["<div>{entry.picture('cover')}</div>", '']); assert.match(never![0]!, /^No page shows Cover \(cover\)/);
});

test('words that are made into a style can break it, and are worth a look', async t => {
  const p = await sound(site(t, [['<h1>{title}</h1>\n    {lead', "<h1 style={{ width: `${text('wide', '4em')}` }}>{title}</h1>\n    {lead"]])), found = (await worthALook(p));
  assert.deepEqual(found.map(f => f.says), ['Wide (wide) goes into a style on / as it is. A ; or a } that someone writes there can break the page.']); assert.match(found[0]!.fix, /design\.text/);
});

test('a small computer can check a site: where each field stands is only worked out for a message', t => {
  const run = spawnSync(process.execPath, ['--max-old-space-size=120', join(import.meta.dirname, '../src/wiblet.ts'), 'check', site(t)], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr.slice(0, 300));
});

test('the rules for fields are those of the plain way', async t => {
  const page = '<article><h1>{title}</h1>';
  for (const [from, to, says] of [
    [page, `${page}{text('phone')}`, /phone is in the (details and in the pages|pages and in the details)/], [page, `${page}{longText('lead')}`, /lead is a field of two kinds/],
    ['<nav>', "<nav>{text('top')}", /top is a field of pages, and this isn’t on one/], ["details.text('phone', '01 234')}</p>", "details.text('phone', '05 678')}</p>", /phone starts as two different things/],
    ["text('lead', 'Bring a coat.', { label: 'Opening line' })", "text('lead', String(Math.random()), { label: 'Opening line' })", /starts with something else each time/],
  ] as const) assert.match((await wrong(site(t, [[from, to]])))[0]!.says, says);
});

test('the module stands alone: it draws with nothing but the language round it', async t => {
  const p = await sound(site(t)), at = mkdtempSync(join(site(t), 'alone-')); writeFileSync(join(at, 'x.mjs'), p.code);
  assert.doesNotMatch(p.code, /\b(?:MessageChannel|ReadableStream)\s*\(/); assert.ok(p.code.length < 260_000, `${p.code.length} characters`);
  assert.match(p.code, /@license React/, 'React’s licence stays with it');
  const code = p.code.replace(/export\s*\{([^}]*)\};?\s*(?=\/\*!|$)/, (_, names: string) => `globalThis.out={${names.split(',').map(n => { const [from, to] = n.trim().split(/\s+as\s+/); return `${to ?? from}:${from}`; }).join(',')}};`);
  const world = vm.createContext(Object.create(null)); vm.runInContext(code, world);
  const drawn = vm.runInContext(`out.render(${JSON.stringify({ path: '/walks/dusk', records: p.fixtures, purpose: 'public', page: null, site: { pages: {}, menus: {}, details: {}, design: {} } })}, 0)`.replace('"page":null', '"page":null,"look":()=>""'), world) as { html: string };
  assert.match(drawn.html, /<h1>Dusk<\/h1>/);
});

test('a project that isn’t in React has nothing of this in it', async t => {
  const at = project(); t.after(() => remove(at)); const p = await load(at);
  assert.doesNotMatch(p.code, /React|wiblet:collection/); assert.deepEqual(p.loose, []);
});

const WORKS = `
const works = collection('portfolio', { label: 'Portfolio item', plural: 'Portfolio' });
function Work({ entry }: { entry: CollectionEntry }) {
  const client = entry.text('client', { sample: 'Ninefold Yard' }), story = entry.longText('story');
  return <><h1>{entry.title}</h1>{client.filled && <p>For {client}</p>}{story.filled && <div>{story}</div>}</>;
}
const Works = () => <><h1>{title}</h1><ul>{useEntries(works).map(w => <li key={w.id}><a href={w.path}>{w.title}</a></li>)}</ul></>;`;
const PAGES = "page('works', '/work', 'Work', Works), entryPages('/work', Work, { of: works })";
const withWorks = (code = WORKS, more = PAGES): Parameters<typeof reactSite> => [[['about, home,', `about, home, ${more},`]], code];
const HELD: HeldEntries = { portfolio: { name: 'portfolio-name', entries: { a1: { 'portfolio-name': 'The Long Table', client: 'Kit <b>', story: null }, b2: { 'portfolio-name': 'Café bench', client: null, secret: 'x' } } } };
/** The site with these entries, as the admin and a release give them. */
function held(p: Project, entries: HeldEntries = HELD) {
  const { parts } = p.schema, whole = withEntries(templates.get(p) as never, parts!.collections!, entries), all = wholeSite(whole, parts!.pages?.templates ?? [], {}, p.kept as never);
  return { pages: all.pages, at: (path: string, purpose: 'preview' | 'public' = 'public') => whole.render({ path, records: {}, purpose, look: (_: string, v: string) => ({ label: `the ${v}` }), ...all.at(path) } as never) as unknown as ReturnType<Template['render']> };
}

test('React pages and entries draw a document link and the exact player frame for nonempty fields', async t => {
  const film = { from: 'vimeo', id: '76979871', title: 'Round the yard' }, sheet = { file: 'guide', words: 'Get <guide>' };
  const p = await sound(site(t, [['{lead.filled', "<p>{document('sheet')}</p><div>{video('tour')}</div>{lead.filled"]],
    "import { document, video } from 'wiblet';"));
  const look = withFilm((_, id) => id === 'guide' ? { label: 'Guide', src: '/files/guide/document.pdf', about: 'PDF, 12 kB' } : 'Missing');
  const render = (purpose: 'preview' | 'public') => templates.get(p)!.render({ path: '/', purpose, records: {}, look,
    page: { id: 'home', path: '/', template: 'front', title: 'Home', values: { sheet, tour: film } },
    site: { pages: {}, menus: {}, details: {}, design: {} } });
  const page = render('public'), seen = render('preview');
  assert.match(page.html, /<a href="\/files\/guide\/document.pdf">Get &lt;guide&gt; \(PDF, 12 kB\)<\/a>/);
  assert.deepEqual(playersIn(page.html), ['vimeo']);
  assert.equal(seen.html.replace(/ data-wb-occurrence="[^"]*"/g, ''), page.html);
  for (const id of ['tour:home', 'sheet:home']) assert.ok(seen.occurrences.some(o => o.id === id));
  const at = site(t, [["{entry.picture('cover')}", "{entry.picture('cover')}{entry.document('guide')}{entry.video('clip')}"]]);
  const manifest = JSON.parse(readFileSync(join(at, 'wiblet.json'), 'utf8')), fixtures = JSON.parse(readFileSync(join(at, 'fixtures.json'), 'utf8'));
  manifest.schema.fields.push({ id: 'guide', label: 'Guide', type: 'document' }, { id: 'clip', label: 'Clip', type: 'video' });
  Object.assign(fixtures.dawn, { guide: null, clip: null });
  Object.assign(fixtures.dusk, { guide: { file: 'sample-document' }, clip: film });
  writeFileSync(join(at, 'wiblet.json'), JSON.stringify(manifest));
  writeFileSync(join(at, 'fixtures.json'), JSON.stringify(fixtures));
  const dusk = (await publicPages(await sound(at))).find(p => p.path === '/walks/dusk')!;
  assert.match(dusk.html, /Sample document \(PDF, 240 kB\)/);
  assert.deepEqual(playersIn(dusk.html), ['vimeo']);
  const works = await sound(site(t, ...withWorks(WORKS.replace('{story.filled', "<p>{entry.document('sheet')}</p><div>{entry.video('tour')}</div>{story.filled"))));
  const whole = withEntries(templates.get(works) as never, works.schema.parts!.collections!, { portfolio: { name: 'name', entries: { a: { name: 'Desk', sheet, tour: film } } } });
  const html = (whole.render({ path: '/work/desk', records: {}, purpose: 'public', look, site: { pages: {}, menus: {}, design: {}, details: {} }, page: null } as never) as unknown as ReturnType<Template['render']>).html;
  assert.match(html, /Get &lt;guide&gt;/);
  assert.deepEqual(playersIn(html), ['vimeo']);
});

test('a collection made in the admin has pages and lists, and its fields are written once', async t => {
  const p = await sound(site(t, ...withWorks())), { pages, at } = held(p);
  assert.deepEqual(p.schema.parts!.collections, [{ id: 'portfolio', label: 'Portfolio item', plural: 'Portfolio', path: '/work', fields: [{ id: 'client', label: 'Client', type: 'text', sample: 'Ninefold Yard' }, { id: 'story', label: 'Story', type: 'long-text' }] }]);
  assert.deepEqual(pages.filter(g => g.path.startsWith('/work/')).map(g => [g.path, g.entry]), [['/work/cafe-bench', 'b2'], ['/work/the-long-table', 'a1']]);
  assert.equal(main(at('/work')), '<h1>Work</h1><ul><li><a href="/work/cafe-bench">Café bench</a></li><li><a href="/work/the-long-table">The Long Table</a></li></ul>');
  assert.equal(main(at('/work/the-long-table')), '<h1>The Long Table</h1><p>For <span>Kit &lt;b&gt;</span></p>'); assert.match(at('/work/the-long-table').html, /<title>The Long Table \|/);
  assert.equal(main(held(p, {}).at('/work')), '<h1>Work</h1><ul></ul>'); assert.match(main(at('/work/other')), /There is nothing here/);
  const seen = at('/work/the-long-table', 'preview'); assert.deepEqual(seen.occurrences.filter(o => o.id.endsWith(':a1')).map(o => o.fieldIds), [['portfolio-name'], ['client'], ['story']]);
  assert.match(main(seen), /No story yet/); assert.doesNotMatch(main(at('/work/cafe-bench', 'preview')), /story|secret/, 'one that this person can’t see isn’t there');
  assert.deepEqual((await worthALook(p)).map(q => q.says), []);
  for (const as of ['visitors', 'editor', 'empty'] as const) { const { pages } = await pagesAs(p, as); assert.ok(pages.some(g => g.path.startsWith('/work/'))); assert.deepEqual(pages.filter(g => g.stopped !== undefined), [], `the preview draws them for ${as}`); }
});

test('its fields can choose, order and make the address, and lead to another collection', async t => {
  const p = await sound(site(t, ...withWorks(`${WORKS.replace("'client', { sample: 'Ninefold Yard' }", "'client'").replace('{story.filled', "{entry.choice('made-by', 'maker')}{story.filled").replace('useEntries(works)', "useEntries(works).filter(w => w.text('sold').value !== 'yes').sort((a, b) => (a.date('done').value ?? '') < (b.date('done').value ?? '') ? -1 : 1).slice(0, 2)")}`, PAGES.replace('of: works', "of: works, address: 'code'"))));
  assert.deepEqual(new Set(p.schema.parts!.collections![0]!.fields.map(f => `${f.id} ${f.type}`)), new Set(['sold text', 'done date', 'client text', 'made-by choice', 'story long-text', 'code text'])); assert.equal(p.schema.parts!.collections![0]!.address, 'code'); assert.doesNotMatch(JSON.stringify(p.schema.parts!.collections), /sometimes/);
  const { at } = held(p, { portfolio: { name: 'n', entries: { a: { n: 'A', code: 'QS 1', done: '2027-02-01', 'made-by': 'iris' }, b: { n: 'B', done: '2027-01-01' }, c: { n: 'C', sold: 'yes' }, d: { n: 'D', done: '2028-01-01' } } } });
  assert.equal(main(at('/work')), '<h1>Work</h1><ul><li><a href="/work/b">B</a></li><li><a href="/work/qs-1">A</a></li></ul>'); assert.match(main(at('/work/qs-1')), /<h1>A<\/h1>the iris|<h1>A<\/h1><span>the iris<\/span>/);
});

test('a mistake with such a collection is told at its line', async t => {
  const tell = async (code: string, more?: string) => { const { says, fix, on } = await only(site(t, ...withWorks(code, more))); assert.ok(fix); return [says, on] as const; };
  assert.deepEqual(await tell(WORKS, "page('works', '/work', 'Work', Works)"), ['A link goes to a page of Portfolio, and they have no pages of their own.', "const Works = () => <><h1>{title}</h1><ul>{useEntries(works).map(w => <li key={w.id}><a href={w.path}>{w.title}</a></li>)}</ul></>;"]);
  assert.match((await tell(WORKS, `${PAGES}, entryPages('/more', Work, { of: works })`))[0], /^Portfolio have two pages each\./);
  assert.match((await tell(WORKS.replace("entry.longText('story')", "entry.longText('client')")))[0], /^client of Portfolio is a field of two kinds\./);
  assert.match((await tell(WORKS, PAGES.replace('of: works', "of: works, address: 'story'")))[0], /^The addresses of Portfolio can’t end with story, which isn’t one line of text\./);
  assert.match((await tell(WORKS, PAGES.replace('of: works', "of: 'portfolio' as never")))[0], /^The pages under \/work are of something that isn’t a collection\./);
  const [says, on] = await tell(WORKS.replace("'client'", "'constructor'")); assert.equal(says, 'constructor is an ID of Wiblet’s own.'); assert.match(on!, /entry\.text\('constructor'/);
  const [late, there] = await tell(WORKS.replace('{story.filled', "{entry.title.value === 'Sample Portfolio item' && <b>{entry.text('buyer')}</b>}{story.filled")); assert.match(late, /^buyer is in a component that isn’t always drawn/); assert.match(there!, /entry\.text\('buyer'\)/);
  assert.match((await tell(WORKS, `${PAGES}, page('x', '/x', 'X', () => <a href="/work/the-long-table">x</a>)`))[0], /links to \/work\/the-long-table, which isn’t a page/);
  assert.ok((await worthALook(await sound(site(t, ...withWorks(WORKS.replace('{story.filled', '{(entry as any).buyer}{story.filled')))))).some(q => q.says === 'entry.buyer gives nothing.'));
});

test('lists that lead to each other are followed when the fields are found', async t => {
  const makers = "\nconst makers = collection('maker', { label: 'Maker' });\nfunction Maker({ entry }: { entry: CollectionEntry }) { return <><h1>{title}</h1><ul>{useEntries(works).filter(w => w.choice('made-by', 'maker').value === entry.id).map(w => <li key={w.id}>{w.title}, {w.date('done')}</li>)}</ul></>; }";
  const linked = WORKS.replace('{story.filled', "{(maker => maker && <i>{maker.title}, {maker.text('town')}</i>)(useEntries(makers).find(m => m.id === entry.choice('made-by', 'maker').value))}{story.filled");
  const p = await sound(site(t, ...withWorks(linked + makers, `${PAGES}, entryPages('/makers', Maker, { of: makers })`))), { at } = held(p, { portfolio: { name: 'n', entries: { a: { n: 'Table', 'made-by': 'iris', done: '2027-02-01' }, b: { n: 'Bench' } } }, maker: { name: 'm', entries: { iris: { m: 'Iris', town: 'Leith' } } } });
  assert.equal(main(at('/makers/iris')), '<h1><span>Iris</span></h1><ul><li><span>Table</span>, <span>2027-02-01</span></li></ul>'.replace('<span>Iris</span>', 'Iris')); assert.match(main(at('/work/table')), /<i><span>Iris<\/span>, <span>Leith<\/span><\/i>/);
  assert.deepEqual(at('/makers/iris', 'preview').occurrences.find(o => o.id === 'page-title:iris')!.fieldIds, ['m'], 'the title of the page is the name of the entry'); assert.match(main(draw(await sound(site(t, [['<h1>{entry.title}</h1>', '<h1>{title}</h1>']])), '/walks/dusk')), /^<h1>Dusk<\/h1>/, 'on the page of the site’s own entries too');
});

test('what no try could find is told, with what to do in React', async t => {
  const odd = async (code: string, more?: string) => (await worthALook(await sound(site(t, ...withWorks(code, more))))).map(q => [q.says, q.source?.trim().slice(0, 12)] as const), list = (how: string) => WORKS.replace('useEntries(works).map(w => <li key={w.id}>', `useEntries(works)${how}.map(w => <li key={w.id}>{w.text('buyer')}`);
  assert.deepEqual(await odd(list(".filter(w => w.text('state').value === 'Finished')")), [['buyer is asked for where no entry that Wiblet tried came by, so visitors would never see it.', 'const Works ']]);
  assert.deepEqual(await odd(list(".filter(w => w.text('state', { sample: 'Finished' }).value === 'Finished')")), []); assert.deepEqual(await odd(list('.filter(w => w.title.filled)')), []);
  assert.deepEqual(await odd(WORKS.replace('{story.filled && <div>{story}</div>}', '{story.filled && <b>Has a story</b>}')), []);
  const unsafe = await odd(WORKS.replace('<div>{story}</div>', '<div dangerouslySetInnerHTML={{ __html: String(story) }} />').replace('For {client}', '{`For ${client}`}'));
  assert.deepEqual(unsafe.map(([says]) => says), ['Story (story) of a portfolio item goes into /work/sample-portfolio-item as it is. A <, " or \' that someone writes there can break the page.', 'Nobody can press Client (client) of a portfolio item on /work/sample-portfolio-item to change it.', 'Nobody can press Story (story) of a portfolio item on /work/sample-portfolio-item to change it.'].sort((a, b) => unsafe.findIndex(u => u[0] === a) - unsafe.findIndex(u => u[0] === b)));
  const tell = async (code: string, more?: string) => { const { says, fix, on } = await only(site(t, ...withWorks(code, more))); assert.ok(on, says); return `${says} ${fix}`; };
  assert.match(await tell(WORKS, PAGES.replace('of: works', 'of: undefined as never')), /isn’t a collection\. .*in a file of its own/); assert.match(await tell(WORKS.replace('useEntries(works)', 'useEntries(undefined as never)')), /^useEntries\(…\) is given something that isn’t a collection\./);
  assert.match(await tell(WORKS, `page('x', '/x', 'X', () => <>{useEntries().length > 0 && useEntries().length < 3 && <Works />}</>)`), /^Portfolio are listed in a component that isn’t always drawn/);
  assert.match(await tell(WORKS, "entryPages('/work', () => <h1>Work</h1>, { of: works })"), /is the same, whatever is in it\. print something of it in the component of its page/);
  assert.match(await tell(WORKS.replace("'client'", "'clientName'")), /^“clientName” can’t be the ID of a field\./);
  assert.match(await tell(WORKS.replace('{story.filled', "{entry.title.value === 'Sample Portfolio item' && <b>{entry.longText('client')}</b>}{story.filled")), /^client of Portfolio is a field of two kinds, text and longText\./);
});

test('the preview keeps the address of an entry when nothing is written in it', async t => {
  const p = await sound(site(t, ...withWorks())), paths = async (as: 'editor' | 'empty') => (await pagesAs(p, as)).pages.map(g => g.path), empty = await paths('empty');
  for (const path of await paths('editor')) assert.ok(empty.includes(path), path);
});

test('component design keeps explicit placement widths across site changes in preview and public pages', async t => {
  const p = await sound(site(t, [['{lead.filled', '<Card place="feature"/><Card place="grid"/><Card place="grid"/>{lead.filled'], ['<body><nav>', '<body><Card place="banner"/><nav>']], `
    import { componentDesign } from 'wiblet';
    const card = componentDesign([
      { id: 'frame', type: 'px', start: 2, choices: [0,2,6], css: '--frame' },
      { id: 'ink', type: 'colour', start: '#123456', css: '--ink' }
    ], [{ id: 'art', variants: { featured: ['frame','ink'], compact: ['frame'] } }], [
      { id: 'feature', component: 'art', variant: 'featured', region: 'body', shell: {frame: 6}, template: {frame: 0}, page: {frame: 2}, edit: { frame: 'feature-frame' } },
      { id: 'grid', component: 'art', variant: 'compact', region: 'body' },
      { id: 'banner', component: 'art', variant: 'compact', region: 'shell', shell: {frame: 0} }
    ]);
    function Card({place}: {place: string}) {
      const {style, variant, sources} = card(place);
      return <article className={variant} data-source={sources.frame} style={style}><details><summary>Credit</summary>Lee</details></article>;
    }`));
  const { pages, design } = p.schema.parts!;
  assert.ok(pages!.templates.find(t => t.id === 'front')!.fields.includes('feature-frame'));
  assert.ok(!pages!.templates.find(t => t.id === 'plain')!.fields.includes('feature-frame'));
  assert.equal(design!.start.frame, 'px2');
  assert.equal(design!.start.ink, '#123456');
  for (const purpose of ['preview', 'public'] as const) {
    const cards = (width: string, frame = 'px6') => draw(p, '/', purpose, { 'feature-frame': width }, { site: { design: { frame, ink: '#abcdef' } } }).html;
    const html = cards('px0');
    assert.match(html, /data-source="shell" style="--frame:0px"/);
    assert.match(html, /data-source="placement" style="--frame:0px;--ink:#abcdef"/);
    assert.equal(html.match(/data-source="site" style="--frame:6px"/g)?.length, 2);
    assert.match(cards('inherit'), /data-source="page" style="--frame:2px;/);
    assert.match(cards('px2', 'px2'), /data-source="placement" style="--frame:2px;/);
    assert.match(cards('px2'), /data-source="placement" style="--frame:2px;/);
    assert.match(html, /<details><summary>Credit<\/summary>Lee<\/details>/);
    assert.doesNotMatch(html, /<script/);
    assert.throws(() => cards('px0;background:url(x)'), /Invalid value for frame/);
  }
  assert.doesNotMatch(draw(p, '/about').html, /--ink|featured/);
});

test('component design rejects invalid declarations before rendering, including unused placements', async t => {
  const setting = { id: 'frame', type: 'px', choices: [0, 2], start: 2, css: '--frame' };
  const place = { id: 'banner', component: 'art', variant: 'small', region: 'shell' };
  const check = async (message: RegExp, settings: object[], places: object[], uses = ['frame']) => {
    const declaration = JSON.stringify([settings, [{ id: 'art', variants: { small: uses } }], places]);
    const problems = await wrong(site(t, [], `import { componentDesign } from 'wiblet'; componentDesign(...${declaration});`));
    assert.match(problems.map(p => p.says).join(' '), message);
  };
  await check(/repeated CSS name/, [setting, { ...setting, id: 'other' }], []);
  await check(/repeated field ID/, [setting, setting], []);
  await check(/repeated placement ID/, [setting], [place, place]);
  await check(/Check settings/, [setting], [place], ['missing']);
  await check(/region and page settings/, [setting], [{ ...place, page: { frame: 0 } }]);
  await check(/Invalid value for frame/, [setting], [{ ...place, placement: { frame: -1 } }]);
  await check(/Invalid value for frame/, [{ ...setting, type: 'colour', start: 'url(x)' }], []);
  await check(/Invalid or repeated CSS name/, [{ ...setting, css: '--a;color:red' }], []);
});

test('component catalogue follows aliases and reports synthetic uses once per placement and route', async t => {
  const at = site(t, [['{lead.filled', '<Card/><Card/>{lead.filled'], ['<article><h1>', '<article style={art("archive").style}><h1>']], `
    import { componentDesign } from 'wiblet';
    const art = componentDesign([
      { id: 'edge', type: 'alias', target: 'border', css: '--edge' },
      { id: 'border', type: 'alias', target: 'frame', css: '--border' },
      { id: 'frame', type: 'px', start: 2, choices: [0,2,6], css: '--frame' }
    ], [{ id: 'art', variants: { large: ['edge'], small: ['border'], extra: ['frame'] } }], [
      { id: 'feature', component: 'art', variant: 'large', region: 'body', edit: { edge: 'feature-edge' } },
      { id: 'archive', component: 'art', variant: 'small', region: 'body', template: { frame: 0 } },
      { id: 'spare', component: 'art', variant: 'extra', region: 'shell' }
    ]);
    function Card() {
      const {style, sources} = art('feature');
      return <aside style={style} data-source={sources.edge}/>;
    }`);
  const p = await sound(at);
  const report = await checked(at);
  assert.match(report, /Components seen in sample renders\. Other uses may exist\.\n/);
  assert.match(report, /Alias edge uses border\n  Alias border uses frame/);
  assert.match(report, /Variant art\/large uses edge/);
  assert.match(report, /Placement feature in body uses art\/large edits edge=feature-edge/);
  assert.match(report, /Placement spare in shell uses art\/extra/);
  assert.equal(report.match(/Observed feature on front at \/\n/g)?.length, 1);
  assert.match(report, /Observed archive on plain at \/about/);
  assert.doesNotMatch(report, /Observed spare|Observed feature on plain|Observed archive on front/);
  assert.doesNotMatch(JSON.stringify(p.schema), /componentReport|Observed feature|feature-edge.*spare/);
  for (const purpose of ['preview', 'public'] as const) {
    const home = (width: string) => draw(p, '/', purpose, { 'feature-edge': width }, { site: { design: { frame: 'px6' } } }).html;
    assert.match(home('inherit'), /style="--edge:6px" data-source="site"/);
    assert.match(home('px0'), /style="--edge:0px" data-source="placement"/);
    assert.doesNotMatch(home('inherit'), /--frame|--border|Observed feature|componentReport/);
    const archive = draw(p, '/about', purpose, { 'feature-edge': 'px6' }).html;
    assert.match(archive, /style="--border:0px"/);
    assert.doesNotMatch(archive, /--frame|--edge|Observed archive/);
  }
});

test('component catalogue refuses cycles, dangling aliases and wrong override types before use', async t => {
  const alias = (id: string, target: string) => ({ id, type: 'alias', css: '--' + id, target });
  for (const [expected, settings] of [
    [/Design alias cycle/, [alias('a', 'b'), alias('b', 'a')]],
    [/Unknown design setting/, [alias('a', 'missing')]],
    [/Invalid value for ink/, [alias('a', 'ink'), { id: 'ink', css: '--ink', type: 'colour', start: '#224466' }]],
  ] as const) {
    const problems = await wrong(site(t, [], `import { componentDesign } from 'wiblet';
      componentDesign(${JSON.stringify(settings)}, [{id:'card', variants:{main:['a']}}],
        [{id:'here',component:'card',variant:'main',region:'body',placement:{a:0}}]);`));
    assert.match(problems.map(p => p.says).join(' '), expected);
  }
});

test('component catalogue bounds site diagnostics and excludes terminal controls', async t => {
  const at = site(t), file = join(at, 'site.tsx');
  writeFileSync(file, readFileSync(file, 'utf8') + `
    Object.defineProperty(parts, 'componentReport', { value: [
      'Variant bad\\x1b[31mred', 'Observed bad\\nsecond line', 'Alias ' + 'long'.repeat(120),
      ...Array.from({length: 210}, (_, i) => 'Placement sample' + i)
    ] });
  `);
  const message = await checked(at);
  assert.match(message, /Placement sample196\n  Some component details were omitted\./);
  assert.doesNotMatch(message, /Variant bad|second line|longlonglong|Placement sample197/);
});

test('the check follows each file to what uses it through others, and says where an import can’t be followed', async t => {
  const at = site(t, [['{lead.filled', '<ArtworkCard/>{lead.filled']], `import { ArtworkCard } from './components/artwork-card.tsx';`);
  const put = (name: string, code: string) => { mkdirSync(dirname(join(at, name)), { recursive: true }); writeFileSync(join(at, name), code); };
  put('components/button.tsx', `import type { Size } from './size.ts'; export const Button = ({ size }: { size?: Size }) => <a href="/about" data-size={size}>About</a>;`);
  put('components/size.ts', `export type Size = 'large';`);
  put('components/artwork-card.tsx', `import { componentDesign } from 'wiblet'; import { Button } from './button.tsx';
    const card = componentDesign([{ id: 'frame', type: 'px', start: 2, choices: [0, 2], css: '--frame' }], [{ id: 'art', variants: { large: ['frame'] } }], [{ id: 'feature', component: 'art', variant: 'large', region: 'body' }]);
    export const ArtworkCard = () => <article style={card('feature').style}><Button/></article>;`);
  const report = await checked(at);
  assert.match(report, /Files that use each file, directly or through another:\n  components\/artwork-card\.tsx: site\.tsx\n  components\/button\.tsx: components\/artwork-card\.tsx, site\.tsx\n/);
  assert.doesNotMatch(report, /size\.ts|Can’t be followed|wiblet:/);
  put('components/button.tsx', `export const Button = () => <a href="/about">About</a>; export const later = (name: string) => import(name);`);
  put('components/artwork-card.tsx', readFileSync(join(at, 'components/artwork-card.tsx'), 'utf8').replace('{ Button }', '{ Button, later }').replace('export const ArtworkCard', 'export const more = later;\nexport const ArtworkCard').replace('<Button/>', '<Button/>{typeof later}'));
  assert.match(await checked(at), /Can’t be followed: components\/button\.tsx\. An import there/);
  assert.doesNotMatch(await checked(site(t)), /Files that use each file|Components seen/);
});

test('files that take in each other are followed once', () => {
  assert.deepEqual([...usedBy({ imports: { 'a.ts': ['b.ts'], 'b.ts': ['a.ts', 'c.ts'], 'c.ts': [] }, unknown: [] })], [['a.ts', ['b.ts']], ['b.ts', ['a.ts']], ['c.ts', ['b.ts', 'a.ts']]]);
});
