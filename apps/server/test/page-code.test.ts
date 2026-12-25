import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGE } from '../../admin/src/site.ts';
import { Broken, check, load, publicPages, sound as whole, type Problem, type Project } from '../src/project.ts';
import type { Template } from '../src/checking.ts';
import { templateOf } from './template-kit.ts';
import { project, remove } from './parts-project.ts';

// Fields that a page’s own code brings, with no database: docs/architecture/01c-fields-in-code.md.
const root = fileURLToPath(new URL('../../../', import.meta.url)), helper = join(root, 'projects/quarry-steps/template');
/** The invented site of parts-project.ts with nothing in its wiblet.json, and `code` as the file that says what people edit. It has to export `kept`. */
function site(t: TestContext, code: string, { parts = undefined as unknown, file = 'pages.ts' } = {}): string {
  const at = project({ change: m => { (m as { parts?: unknown }).parts = parts; }, template: SITE }); t.after(() => remove(at));
  for (const name of ['wiblet.ts', 'contract.ts']) cpSync(join(helper, name), join(at, name));
  writeFileSync(join(at, file), `import { choice, colour, css, date, declare, design, details, html, longText, menu, option, page, picture, raw, template, text, title, when } from './wiblet.ts';\n${code}`);
  return at;
}
const SITE = `
import { kept } from './pages.ts';
export const parts = kept.parts;
export const pages = (records: any) => Object.keys(records).map(id => ({ path: '/walks/' + id, label: 'A walk' }));
export function render(request: any) {
  const occurrences: any[] = [], show = kept.show(request, occurrences), id = request.path.split('/')[2], all = kept as any;
  const main = request.page ? show(request.page) : request.records[id] ? '<h1>A walk</h1>' : '<h1>There is nothing here</h1>';
  return { occurrences, html: '<!doctype html><html lang="en"><head><title>x</title><style>' + (all.look ? show(all.look) : '') + '</style></head><body>' + (all.top ? show(all.top) : '') + '<main>' + main + '</main></body></html>' };
}
`;
const HOME = `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${text('lead', 'Bring a coat.')}</h1>\`));`;
const templates = new WeakMap<Project, Template>();
/** With its template beside it, so that a test can draw one page with anything in it. */
const sound = async (at: string) => { const p = await whole(at); templates.set(p, await templateOf(p)); return p; };
const draw = (p: Project, path = '/', purpose: 'preview' | 'public' = 'public', change: { [fieldId: string]: unknown } = {}, site = {}) => {
  const home = Object.entries(p.kept).find(([, body]) => body[PAGE.path] === path)!, { [PAGE.path]: _, [PAGE.title]: title, [PAGE.template]: template, ...values } = { ...home[1], ...change } as { [id: string]: any };
  return templates.get(p)!.render({ path, records: p.fixtures, purpose, look: (f, v) => v === 'lamp' ? { label: 'Lamp', src: 'data:image/svg+xml,lamp' } : `This ${f} isn’t available to you`, page: { id: home[0], path, title, template, values }, site: { pages: {}, menus: {}, details: p.kept.site_details ?? {}, design: p.kept.site_design ?? {}, ...site } as any });
};
const main = ({ html }: { html: string }) => /<main>(.*)<\/main>/s.exec(html)![1]!;
async function wrong(at: string): Promise<Problem[]> { try { await sound(at); } catch (error) { if (error instanceof Broken) return error.problems; throw error; } return []; }

test('one line names a field, says what it starts with, prints it and lets people press it', async t => {
  const p = await sound(site(t, HOME));
  assert.deepEqual(p.schema.parts, { pages: { fields: [{ id: 'lead', label: 'Lead', type: 'text' }], templates: [{ id: 'home', label: 'Tonight', fields: ['lead'] }], start: [{ id: 'home', path: '/', title: 'Tonight', template: 'home', values: { lead: 'Bring a coat.' } }] } });
  assert.deepEqual(p.kept.home, { [PAGE.title]: 'Tonight', [PAGE.path]: '/', [PAGE.template]: 'home', lead: 'Bring a coat.' });
  assert.equal(main(draw(p)), '<h1>Bring a coat.</h1>', 'what a page of plain HTML would have');
  assert.equal(main(draw(p, '/', 'public', { lead: 'Two <b>coats</b> & "gloves"' })), '<h1>Two &lt;b&gt;coats&lt;/b&gt; &amp; &quot;gloves&quot;</h1>');
  const seen = draw(p, '/', 'preview'); assert.equal(main(seen), '<h1 data-wb-occurrence="lead:home">Bring a coat.</h1>'); assert.deepEqual(seen.occurrences, [{ id: 'lead:home', fieldIds: ['lead'] }]);
  assert.equal(main(draw(p, '/', 'preview', { lead: null })), '<h1 data-wb-occurrence="lead:home">No lead yet</h1>'); assert.equal(main(draw(p, '/', 'public', { lead: null })), '<h1></h1>');
});

test('a project with the same parts in its code is the same to everything that reads it', async t => {
  const said = await sound(project({ change: m => { m.parts.menus.pop(); } })), at = site(t, `
const home = page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\${text('lead', 'Bring a coat.', { label: 'Opening line' })}\${picture('poster', { asset: 'lamp', alt: 'A paper lamp' })}\`, { template: 'front', label: 'Front page' });
const plain = template('plain', 'Words', html\`<h1>\${title}</h1>\${text('lead')}<div>\${longText('words')}</div>\`, { help: 'A heading and text.' }), about = plain.page('about', '/about', 'About');
const top = html\`<nav>\${menu('main', 'Main menu', [home, about, { label: 'Write', href: 'mailto:hello@example.test' }])}</nav><p>\${details.text('phone', '01 234')}</p>\`;
const look = css\`:root{--accent:\${design.colour('accent', '#1d2526')};--corners:\${design.option('corners', { round: 'Round', square: 'Square' }, 'square').as(c => c === 'round' ? '9px' : '0')}}\`;
export const kept = Object.assign(declare(home, about, top, look), { top, look });`), p = await sound(at);
  const order = (s: Project) => ({ ...s.schema.parts!, pages: { ...s.schema.parts!.pages!, fields: [...s.schema.parts!.pages!.fields].sort((a, b) => a.id < b.id ? -1 : 1) } });
  assert.deepEqual(order(p), order(said)); assert.deepEqual(p.kept, said.kept); assert.deepEqual(p.links, said.links);
  assert.match(draw(p).html, /:root\{--accent:#1d2526;--corners:0\}/);
  assert.equal(JSON.stringify(p.schema).includes('where'), false, 'the lines they are on stay out of it');
  assert.equal((await load(at)).digest, p.digest);
});

test('a field that isn’t drawn now is known all the same', async t => {
  const p = await sound(site(t, `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>
\${when(now => Object.keys(now.records).length > 50, html\`<p>\${text('crowded', 'We are full.')}</p>\`, html\`<p>\${text('quiet', 'There is room.')}</p>\`)}
\${when(option('shape', { low: 'Low', high: 'High' }, 'low').is('high'), html\`<p>\${text('view', 'Mind your head.')}</p>\`)}
\${longText('notes').unlessEmpty(notes => html\`<p class="n">\${notes}</p>\`)}\`));`));
  assert.deepEqual(p.schema.parts!.pages!.templates[0]!.fields, ['crowded', 'quiet', 'shape', 'view', 'notes']); assert.equal(p.kept.home!.crowded, 'We are full.');
  assert.doesNotMatch(JSON.stringify(p.schema), /sometimes/); assert.doesNotMatch(draw(p).html, /We are full|Mind your|"n"/); assert.match(draw(p).html, /There is room/); assert.match(draw(p, '/', 'public', { shape: 'high' }).html, /Mind your head/);
  assert.match(draw(p, '/', 'preview').html, /<p class="n" data-wb-occurrence="notes:home">No notes yet<\/p>/);
  assert.deepEqual(await check(p), { problems: [], pages: ['/', '/walks/dusk', '/walks/dawn'] });
});

test('a field is printed for the place it stands in', async t => {
  const p = await sound(site(t, `export const kept = declare(page('home', '/', 'Tonight', html\`<p class="a \${option('tone', { warm: 'Warm', cold: 'Cold' }, 'warm')}">Come at \${text('time', 'six')}, or \${text('time')}</p><br>\${text('last', 'late')}
<a href="\${text('way', '/walks/dusk')}" title='\${text('hint', "It's here")}'>\${text('go', 'Go')}</a><p>\${longText('more', 'One\\nTwo')}</p><p>\${longText('raw', 'One\\nTwo').as(v => v)}</p><p>\${date('day', '2027-03-06').as(d => html\`<b>\${d.slice(0, 4)}</b>\`)}</p>
<div style="color:\${colour('ink', '#102030')}">\${picture('poster', { asset: 'lamp', alt: 'A "lamp"', crop: { x: 10, y: 20, zoom: 150 } })}</div>\${picture('poster')}<title>\${title}</title><!-- a > b --><em>\${['a', 1, false, null, html\`<i>\${'<'}</i>\`]}</em>\`));`));
  const LAMP = '<img src="data:image/svg+xml,lamp" alt="A &quot;lamp&quot;" style="object-position:10% 20%;transform-origin:10% 20%;transform:scale(1.5)">';
  assert.equal(main(draw(p)), `<p class="a warm">Come at <span>six</span>, or <span>six</span></p><br><span>late</span>
<a href="/walks/dusk" title='It&#39;s here'>Go</a><p>One<br>Two</p><p>One\nTwo</p><p><b>2027</b></p>
<div style="color:#102030"><img src="data:image/svg+xml,lamp" alt="A &quot;lamp&quot;" style="object-position:10% 20%;transform-origin:10% 20%;transform:scale(1.5)"></div>${LAMP}<title>Tonight</title><!-- a > b --><em>a1<i>&lt;</i></em>`);
  const { html, occurrences } = draw(p, '/', 'preview'); assert.deepEqual(occurrences.map(o => o.id), ['time:home', 'time-2:home', 'last:home', 'go:home', 'more:home', 'raw:home', 'day:home', 'poster:home', 'poster-2:home']);
  assert.match(html, /<a href="\/walks\/dusk" title='It&#39;s here' data-wb-occurrence="go:home">Go<\/a>/); assert.match(html, /Come at <span data-wb-occurrence="time:home">six<\/span>/); assert.match(html, /<div style="color:#102030" data-wb-occurrence="poster:home"><img src.*<img data-wb-occurrence="poster-2:home" src/);
  assert.equal(html.replace(/ data-wb-occurrence="[^"]*"/g, ''), draw(p).html);
  // What people type can’t become a script, an attribute or another rule.
  for (const way of ['javascript:alert(1)', ' java\nscript:alert(1)', 'vbscript:x', 'data:text/html,x']) assert.match(draw(p, '/', 'public', { way }).html, /<a href="" /, way);
  for (const way of ['mailto:a@example.test', 'https://example.test/?a=1', 'visit us']) assert.ok(draw(p, '/', 'public', { way }).html.includes(`<a href="${way}" `), way);
  assert.match(draw(p, '/', 'public', { ink: 'red;}body{display:none' }).html, /<div style="color:">/); assert.match(draw(p, '/', 'public', { tone: '" onclick="x' }).html, /class="a &quot; onclick=&quot;x"/);
});

test('an address in several pieces is looked at whole, and so is a style', async t => {
  const p = await sound(site(t, `const one = text('one', '/walks'), two = text('two', '/dusk'), three = text('three', 'red'), four = text('four', 'blue');
export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1><a class="x" href="\${one}\${two}" id="\${text('id', 'go')}">a</a><a href='x\${one}'>b</a><a/href="\${[one, two]}">c</a><p style="background:\${three}\${four}(x)">d</p>\`));`));
  const seen = (one: unknown, two: unknown, three: unknown = 'red', four: unknown = 'blue') => main(draw(p, '/', 'public', { one, two, three, four })).slice(16);
  assert.equal(seen('/walks', '/dusk'), `<a class="x" href="/walks/dusk" id="go">a</a><a href='x/walks'>b</a><a/href="/walks/dusk">c</a><p style="background:redblue(x)">d</p>`);
  for (const [one, two] of [['java', 'script:x()'], [null, 'javascript:x()'], ['data', ':text/html,x']]) assert.match(seen(one, two), /^<a class="x" href="" id="go">a<\/a>.*<a\/href="">c<\/a>/);
  assert.match(seen('', '', 'ur', 'l'), /style="background:url\(x\)"/, 'the brackets are the code’s own'); assert.match(seen('', '', 'ur', 'l(e)'), /style="background:ur\(x\)"/);
});

test('a style leaves out what someone typed, and says so of the project’s own words', async t => {
  const p = await sound(site(t, `const shadow = design.option('shadow', { on: 'Shadow', off: 'No shadow' }, 'on').as(v => v === 'on' ? raw('box-shadow:0 0 4px red') : '');
const look = css\`a{\${shadow}}b{\${design.text('ink', 'red').as(v => ['color:', v].map((x, n) => n ? x : raw(x)))}}i{color:\${now => (now.site.design.ink as string) ?? 'red'}}\`;
export const kept = Object.assign(declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1><p \${when(() => true, raw('hidden'))}><input type=text \${raw('disabled')}><textarea>\${option('size', { l: 'Large' }, 'l')}</textarea></p>\`), look), { look, top: '' });`));
  const styles = (design: object) => /<style>(.*?)<\/style>/.exec(draw(p, '/', 'public', {}, { design }).html)![1];
  assert.equal(styles({ shadow: 'on', ink: 'blue' }), 'a{box-shadow:0 0 4px red}b{color:blue}i{color:blue}'); assert.equal(styles({ shadow: 'off', ink: 'blue' }), 'a{}b{color:blue}i{color:blue}');
  assert.equal(styles({ shadow: 'on', ink: 'x;}y{' }), 'a{box-shadow:0 0 4px red}b{color:red}i{color:}', 'what someone typed never stops a page');
  assert.equal(styles({ shadow: 'on' }), 'a{box-shadow:0 0 4px red}b{color:red}i{color:red}');
  assert.equal(main(draw(p)), '<h1>Tonight</h1><p hidden><input type=text disabled><textarea>Large</textarea></p>');
});

test('what someone typed never stops a page, whatever the code makes of it', async t => {
  const p = await sound(site(t, `const inner = design.text('inner', '0'), look = css\`a{b:\${design.colour('constructor', '#ffffff')};c:\${design.option('width', { a: 'A', b: 'B' }, 'a').as(v => v === 'a' ? raw('1px') : [raw('2px '), inner])};d:\${inner}}\`;
export const kept = Object.assign(declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1><p style="color:\${text('tint', 'red').as(v => v.toLowerCase())};width:\${now => String(now.page!.values.wide ?? '').split(' ')[0]!}">\${longText('wide', '4 5')}</p><p \${now => now.page!.values.odd as string}>\${text('odd')}</p><p data-\${raw('hint')}="a > b" title="\${text('hint', 'x')}">a</p><a data-\${raw('a')}="1 > 2" href="\${text('to', '/x')}">b</a><p>\${text('go', 'one').as(v => html\`<b \${v.split(' ')[1]} title="\${v.length > 5 ? html\`<i>\${v}</i>\` : v}">\${v}</b>\`)}\${text('see', 'one').as(v => v.startsWith('https:') ? html\`<a href=\${v}>\${v}</a>\` : v)}</p>\`), look), { look, top: '' });`));
  const typed = { tint: 'RGB(1 2 3)', wide: 'calc(1px);x:y z', odd: 'onclick=x', hint: '" onclick="x', to: 'javascript:x()', go: 'one onclick=x', see: 'https://example.test' };
  assert.equal(main(draw(p, '/', 'public', typed)), '<h1>Tonight</h1><p style="color:;width:">calc(1px);x:y z</p><p >onclick=x</p><p data-hint="a > b" title="&quot; onclick=&quot;x">a</p><a data-a="1 > 2" href="">b</a><p><span><b  title="">one onclick=x</b></span><span></span></p>');
  const styles = (design: object) => /<style>(.*?)<\/style>/.exec(draw(p, '/', 'public', {}, { design }).html)![1];
  assert.equal(styles({}), 'a{b:#ffffff;c:1px;d:0}'); assert.equal(styles({ width: 'b', inner: 'x;' }), 'a{b:#ffffff;c:2px 0;d:0}');
});

test('ordinary words with & and < in them are only words', async t => {
  const p = await sound(site(t, `export const kept = declare(page('home', '/', 'R&D; and more', html\`<h1>\${title}</h1><p>\${text('one', 'AT&T; 5 < 6, Fish &chips; <3')}</p>\`));`));
  assert.equal(main(draw(p)), '<h1>R&amp;D; and more</h1><p>AT&amp;T; 5 &lt; 6, Fish &amp;chips; &lt;3</p>');
});

test('a page brings its own words for the head, and a picture its own attributes', async t => {
  const at = site(t, `export const kept = declare(page('home', '/', 'Tonight', html\`\${picture('poster', { asset: 'lamp', alt: '' }, { attributes: 'class="wide" width="600"' })}\`, { head: html\`<meta name="description" content="\${text('description', 'Walks & "lamps"')}">\` }));`);
  writeFileSync(join(at, 'site.ts'), SITE.replace("<title>x</title>'", "<title>x</title>' + (request.page ? show(request.page, 'head') : '')").replace("</title><style>'", "</title>' + (request.page ? show(request.page, 'head') : '') + '<style>'"));
  const p = await sound(at); assert.deepEqual(p.schema.parts!.pages!.templates[0]!.fields, ['poster', 'description']);
  assert.match(draw(p).html, /<title>x<\/title><meta name="description" content="Walks &amp; &quot;lamps&quot;"><style>/); assert.match(draw(p).html, /<main><img src="data:image\/svg\+xml,lamp" alt="" class="wide" width="600"><\/main>/);
});

test('without the menu, the details and the design a page is still a page', async t => {
  const p = await sound(site(t, `const top = html\`\${menu('main', 'Main menu', [{ label: 'Walks', href: '/walks/dusk' }]).unlessEmpty(m => html\`<nav>\${m}</nav>\`)}<p>\${details.text('phone', '01 234')}</p>\`, look = css\`a{color:\${design.colour('accent', '#7a3b1d')};background:\${design.colour('paper')}}\`;
export const kept = Object.assign(declare(${HOME.slice(HOME.indexOf('page('), -2)}, top, look), { top, look });`));
  const link = { main: [{ label: 'Walks & talks', href: '/walks/dusk', here: true }] };
  assert.match(draw(p, '/', 'preview', {}, { menus: link }).html, /<nav data-wb-occurrence="menu:menu_main"><a href="\/walks\/dusk" aria-current="page">Walks &amp; talks<\/a><\/nav><p data-wb-occurrence="phone:site_details">01 234<\/p>/);
  for (const purpose of ['preview', 'public'] as const) assert.match(draw(p, '/', purpose, {}, { menus: {}, details: {}, design: {} }).html, /a\{color:#7a3b1d;background:inherit\}<\/style><\/head><body><p><\/p><main>/);
  assert.match(draw(p, '/', 'public', {}, { menus: link, design: { accent: 'red;}' } }).html, /color:#7a3b1d/);
});

for (const [what, code, says, line, fix] of [
  ['a field made while a page is drawn', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n\${() => html\`<p>\${text('late', 'x')}</p>\`}\`));`, /^late is a field that Wiblet doesn’t know of, because it is made while a page is drawn/, 3, /use when\(…\)/],
  ['one round which there is something, made in the same way', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n\${() => text('late', 'x').unlessEmpty(w => html\`<p>\${w}</p>\`)}\`));`, /^late is a field that Wiblet doesn’t know of/, 3, /when\(…\)/],
  ['one that only decides something, made in the same way', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n\${() => when(option('late', { a: 'A', b: 'B' }).is('a'), 'yes', 'no')}\`));`, /^late is a field that Wiblet doesn’t know of/, 3, /when\(…\)/],
  ['a menu made in the same way', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n\${() => menu('late', 'Late', [{ label: 'x', href: '/' }]).unlessEmpty(m => m)}\`));`, /^late is a menu that Wiblet doesn’t know of/, 3, /when\(…\)/],
  ['a field between the attributes', `export const kept = declare(page('home', '/', 'Tonight', html\`<p \${text('late', 'x')}>a</p>\`));`, /^late stands between the attributes of a tag, at <p \$\{…\}\.$/, 2, /with quotes/],
  ['a field that would be the name of an attribute', `export const kept = declare(page('home', '/', 'Tonight', html\`<p data-\${text('late', 'x')}="a">a</p>\`));`, /^late stands between the attributes/, 2, /with quotes/],
  ['an attribute that is only partly there without quotes', `export const kept = declare(page('home', '/', 'Tonight', html\`<a href=/x/\${text('late', 'x')}>a</a>\`));`, /^href has no quotes/, 2, /href="/],
  ['words between the attributes', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1><p \${'hidden'}>a</p>\`));`, /^“hidden” stands between the attributes/, 2, /raw\(…\)/],
  ['HTML in an attribute, though it isn’t drawn now', `export const kept = declare(page('home', '/', 'Tonight', html\`<p title="\${when(() => false, html\`<b>x</b>\`)}">a</p>\`));`, /^html`…` stands in an attribute or a title, at <p title="\$\{…\}\.$/, 2, /only words/],
  ['a date in place of words', `export const kept = declare(page('home', '/', 'Tonight', html\`<p>\${new Date(0) as any}</p>\`));`, /^Date isn’t something a page can hold/, 2, /a field or words/],
  ['a field in ordinary words', `const lead = text('lead', 'x');\nexport const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${raw(\`<b>\${lead}</b>\`)}</h1>\`));`, /^lead stands in ordinary `…`, which only takes words\.$/, 2, /write html/],
  ['styles that would be lost', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1><style>\${'p{color:red}'}</style>\`));`, /^“p\{color:red\}” has more in it than a value of a style/, 2, /raw\(…\)/],
  ['HTML’s own spelling of a letter', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${text('lead', 'Repairs &amp; more')}</h1>\`));`, /^lead starts with &amp;, and visitors would read those letters\.$/, 2, /the character itself/],
  ['bold words in a field', `const a = template('a', 'A', html\`<h1>\${text('lead')}</h1>\`);\nexport const kept = declare(a.page('home', '/', 'Tonight', { lead: 'Very <strong>late</strong>' }));`, /^lead starts with <strong>/, 3, /plain words/],
  ['a menu before its page', `const m = menu('main', 'Main', [undefined as any]);\nexport const kept = declare(m);`, /^The menu main leads to a page that isn’t written yet, in place 1\.$/, 2, /above the menu/],
  ['the wrong day on the second of two pages', `const a = page('home', '/', 'Tonight', html\`\${date('day', '2027-01-01')}\`);\nconst b = page('about', '/about', 'About', html\`\n\${date('day', 'tomorrow')}\`);\nexport const kept = declare(a, b);`, /^The day of the page about isn’t a date\.$/, 4, /2027-03-06/],
  ['a title of its own that Wiblet keeps already', `export const kept = declare(page('home', '/', 'Tonight', html\`\${text('page_title', 'x')}\`));`, /^page_title is a field of Wiblet’s own\.$/, 2, /another ID/],
  ['a field of two kinds', `const a = page('home', '/', 'Tonight', html\`<h1>\${text('lead', 'x')}</h1>\`);\nconst b = page('about', '/about', 'About', html\`<h1>\${longText('lead', 'y')}</h1>\`);\nexport const kept = declare(a, b);`, /^lead is a field of two kinds\. The other is at .*pages\.ts:2\.$/, 3, /another ID/],
  ['a field with two labels', `const a = html\`\${text('lead', 'x', { label: 'One' })}\`, b = html\`\${text('lead', 'y', { label: 'Two' })}\`;\nexport const kept = declare(page('home', '/', 'Tonight', a), page('about', '/about', 'About', b));`, /^lead has two different labels: One, and Two\./, 2, /write it in one place/],
  ['a field that starts as two things on one page', `export const kept = declare(page('home', '/', 'Tonight', html\`\${text('lead', 'x')}\n\${text('lead', 'y')}\`));`, /^lead starts as two different things on one page\. The other is at .*:2\.$/, 3, /once/],
  ['a detail that starts as two things', `export const kept = declare(html\`\${details.text('phone', '1')}\${details.text('phone', '2')}\`);`, /^phone starts as two different things, and the whole site has it once/, 2, /one place/],
  ['a field of a page and of the details', `export const kept = declare(page('home', '/', 'Tonight', html\`\${text('phone', '1')}\n\${details.text('phone', '1')}\`));`, /^phone is in the pages and in the details\./, 3, /another ID/],
  ['a field of pages that is on none', `export const kept = declare(html\`<p>\${text('phone', '1')}</p>\`);`, /^phone is a field of pages, and this isn’t on one\.$/, 2, /details\.text\('phone', …\)/],
  ['two pages with one address', `export const kept = declare(page('home', '/', 'Tonight', html\`a\`),\npage('about', '/', 'About', html\`b\`));`, /^home and about have the same address, \/\.$/, 3, /its own/],
  ['two designs with one ID', `export const kept = declare(page('home', '/', 'Tonight', html\`a\`, { template: 'front' }),\npage('about', '/about', 'About', html\`b\`, { template: 'front' }));`, /^Two templates have the ID front\.$/, 3, /its own/],
  ['two menus with one ID', `export const kept = declare(menu('main', 'One', []),\nmenu('main', 'Two', []));`, /^There are two menus with the ID main\. The other/, 3, /another ID/],
  ['a menu to a page that isn’t given', `const about = page('about', '/about', 'About', html\`x\`);\nexport const kept = declare(menu('main', 'Main', [about]));`, /^The menu main goes to about, which isn’t a page/, 3, /use one of/],
  ['an ID that isn’t one', `export const kept = declare(page('home', '/', 'Tonight', html\`\${text('Opening words', 'x')}\`));`, /^Every field needs an "id" and a "label"\.$/, 2, /lower-case letter/],
  ['an ID of Wiblet’s own', `export const kept = declare(page('home', '/', 'Tonight', html\`\${text('page_path', 'x')}\`));`, /^page_path is a field of Wiblet’s own\.$/, 2, /another ID/],
  ['the ID of a record’s field', `export const kept = declare(page('home', '/', 'Tonight', html\`\${text('starts', 'x')}\`));`, /^Two fields have the ID starts\.$/, 2, /its own/],
  ['a picture that isn’t listed', `export const kept = declare(page('home', '/', 'Tonight', html\`\n\${picture('poster', { asset: 'moon' })}\`));`, /^The page home names moon, which isn’t among this project’s pictures\.$/, 3, /use one of lamp/],
  ['words for a field that a page hasn’t', `const plain = template('plain', 'Words', html\`\${text('lead')}\`);\nexport const kept = declare(plain.page('home', '/', 'Tonight', { led: 'x' }));`, /^The page home has a value for led, which it doesn’t show\.$/, 3, /use one of lead/],
  ['a field that is printed as nothing', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n\${text('lead', 'x').as(() => '')}\`));`, /^The template home has lead, and its page is the same without it\.$/, 3, /print what is in it/],
  ['an attribute without quotes', `export const kept = declare(page('home', '/', 'Tonight', html\`<p class=\${text('lead', 'x')}>a</p>\`));`, /^class has no quotes round what stands in it: .*<p class=\$\{…\}\.$/, 2, /write class="\$\{…\}"/],
  ['an attribute that is a script', `export const kept = declare(page('home', '/', 'Tonight', html\`<p onclick="\${text('lead', 'x')}">a</p>\`));`, /^Something stands in onclick, which is a script: /, 2, /take it out/],
  ['a field in a comment', `export const kept = declare(page('home', '/', 'Tonight', html\`<!-- \${text('lead', 'x')} -->\`));`, /^Something stands in a comment/, 2, /take it out/],
  ['words right after a <', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<p>\${text('kg', '4').as(v => html\`Under <\${v} kg\`)}</p>\`));`, /^A < stands right before something else: Under <\$\{…\}\.$/, 3, /write &lt;/],
  ['a tag’s name that isn’t written out', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<\${raw('a')} href="\${text('to', '/x')}">x</a>\`));`, /^A < stands right before/, 2, /written out/],
  ['HTML that ends in the middle of a tag', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<p>\${html\`<b class="\`}x</p>\`));`, /^An html`…` ends in the middle of a tag/, 3, /close it/],
  ['quotes inside an attribute that has none', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<a class=x?q="\${text('to', 'b')}">x</a>\`));`, /^class has no quotes/, 2, /class="/],
  ['the page’s own words in a style, though they aren’t drawn now', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<p style="\${when(() => false, 'width:50%')}">x</p>\`));`, /^“width:50%” has more in it than a value of a style/, 2, /raw\(…\)/],
  ['the page’s own words in a style, while it is drawn', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n\${() => html\`<p style="\${\`--i:\${1}\`}">x</p>\`}\`));`, /^“--i:1” has more in it/, 3, /raw\(…\)/],
  ['a field that starts with more than a style takes', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<p style="font-family:\${text('font', 'Inter, "Arial"')}">x</p>\`));`, /^font starts with “Inter, "Arial"”/, 3, /an option/],
  ['words between the attributes that aren’t there yet', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<p \${when(() => false, 'hidden')}>x</p>\`));`, /^“hidden” stands between/, 2, /raw\(…\)/],
  ['a style among the attributes of a picture', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n\${picture('poster', { asset: 'lamp' }, { attributes: 'class="a" style="width:1px"' })}\`));`, /^poster has style among the attributes/, 3, /a class/],
  ['HTML’s own spelling in the name of a page', `export const kept = declare(page('home', '/', 'Food &amp; drink', html\`<h1>\${title}</h1>\`));`, /^The name of home starts with &amp;/, 2, /the character itself/],
  ['an = that belongs to no attribute', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<a href/="\${text('to', '/x')}">x</a>\`));`, /^An attribute of <a> has no name that can be read before the page is drawn: .*<a href\/=\.$/, 2, /name="…"/],
  ['quotes right after a hole in the name of a tag', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1><h\${raw('2')}="\${text('to', 'x')}">x</h2>\`));`, /^An attribute of <h> has no name that can be read before the page is drawn: /, 2, /name="…"/],
  ['an attribute whose name may be nothing', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1><p \${when(() => true, raw('title'))}="\${text('to', 'x')}">x</p>\`));`, /^An attribute of <p> has no name that can be read/, 2, /data- or aria-/],
  ['a page inside a page', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<iframe srcdoc="\${text('to', 'x')}"></iframe>\`));`, /^Something stands in srcdoc, which is a page/, 2, /frames/],
  ['a menu in a title', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<p title="\${menu('main', 'Main', [])}">x</p>\`));`, /^The menu main stands in a tag, a title or a style/, 2, /as\(links => …\)/],
  ['words of its own that a function puts in a style', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${title}</h1>\n<p style="\${text('n', '1').as(v => \`--i:\${v}\`)}">x</p>\`));`, /^“--i:1” has more in it/, 2, /raw\(…\)/],
  ['words that change by themselves', `export const kept = declare(page('home', '/', 'Tonight', html\`<h1>\${text('lead', String(Math.random()))}</h1>\`));`, /^What people can edit isn’t the same each time the template is loaded\.$/, undefined, /can’t depend on the time/],
  ['a mistake of the code’s own', `const nobody: any = null;\nexport const kept = declare(nobody.page);`, /^The template stopped while loading: Cannot read properties of null/, 3, /correct this line/],
] as [string, string, RegExp, number | undefined, RegExp][]) test(`page code is refused with its line for ${what}`, async t => {
  const at = site(t, code), [p] = await wrong(at); assert.ok(p, 'nothing is wrong');
  assert.match(p.says, says); assert.match(p.fix, fix); assert.deepEqual([p.file, p.line], [join(at, line ? 'pages.ts' : 'site.ts'), line], p.says);
});

test('a template that forgets to export its parts is told so', async t => {
  const at = site(t, HOME); writeFileSync(join(at, 'site.ts'), SITE.replace('export const parts = kept.parts;', '').replace("request.page ? show(request.page)", "request.path === '/walks/dusk' ? show('x')"));
  const [p] = await wrong(at); assert.match(p!.says, /^Wiblet doesn’t know what people edit here/); assert.match(p!.fix, /export const \{ parts \}/); assert.equal(p!.line, 2);
});

test('each part is in one place, and a project can move them one by one', async t => {
  const phone = { fields: [{ id: 'phone', label: 'Phone', type: 'text' }], start: { phone: '01 234' } }, menus = [{ id: 'main', label: 'Main', start: [{ label: 'Tonight', entry: 'home' }] }];
  const p = await sound(site(t, HOME, { parts: { details: phone, menus } })); assert.deepEqual(Object.keys(p.schema.parts!), ['pages', 'menus', 'details']); assert.equal(p.kept.home!.lead, 'Bring a coat.');
  const at = site(t, HOME, { parts: { pages: { templates: [] } } }), [both] = await wrong(at); assert.match(both!.says, /^"pages" is in wiblet\.json and in the template’s code\.$/); assert.match(both!.fix, /everything people wrote stays/);
  for (const parts of [null, {}, []]) assert.match((await wrong(site(t, HOME, { parts })))[0]!.says, /^"parts" has nothing in it here\.$/);
  // What is wrong in the file is still told with the file’s line.
  const [odd] = await wrong(site(t, HOME, { parts: { details: { ...phone, start: { fax: '1' } } } })); assert.match(`${odd!.file}:${odd!.line} ${odd!.says}`, /wiblet\.json:\d+ The details has a value for fax/);
});

test('a page brought in for one that a record has is refused, wherever it is written', async t => {
  const [p] = await wrong(site(t, `export const kept = declare(page('dusk', '/', 'Dusk', html\`<h1>\${text('lead', 'x')}</h1>\`));`)); assert.match(p!.says, /^dusk is a page that the site starts with\.$/); assert.match(p!.file, /fixtures\.json$/);
});

test('the helper is a file of the project’s own: it uses nothing of Wiblet, and the guide’s copy works in any folder', async t => {
  assert.doesNotMatch(readFileSync(join(helper, 'wiblet.ts'), 'utf8'), /from '(?!\.\/contract\.ts')/); assert.deepEqual(readdirSync(helper).filter(f => f === 'wiblet.ts'), ['wiblet.ts']);
  const at = site(t, HOME); mkdirSync(join(at, 'template')); const p = await sound(at); assert.deepEqual((await publicPages(p)).map(x => x.path), ['/', '/walks/dusk', '/walks/dawn']);
});
