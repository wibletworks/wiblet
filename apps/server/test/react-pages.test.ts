import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { PAGE } from '../../admin/src/site.ts';
import type { Template } from '../src/checking.ts';
import { Broken, load as loaded, publicPages, sound as whole, worthALook, type Problem, type Project } from '../src/project.ts';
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
  assert.deepEqual(await look("const Words = () => <article>", "const Words = () => <article>{text('spare').filled}"), ['spare is asked for, and nothing is drawn or decided with it on any page.']);
  assert.ok((await look("<div>{entry.picture('cover')}</div>", "<div>{entry.picture('cover').filled && 'x'}</div>")).some(s => /cover/.test(s)));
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
  const p = await sound(site(t, [[h1, `<h1>{title}</h1><img src="/logo.png" alt="" />\n    {lead`]])), [logo, ...no] = (await worthALook(p)); assert.match(logo!.says, /^\/logo\.png is a picture or a film on \//); assert.match(logo!.source!, /logo\.png/); assert.deepEqual(no, []);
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
