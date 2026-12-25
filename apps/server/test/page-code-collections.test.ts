import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Body } from '../../admin/src/contracts.ts';
import { withEntries, type HeldEntries } from '../../admin/src/entry-pages.ts';
import { wholeSite } from '../../admin/src/site.ts';
import { editable } from '../src/parts.ts';
import { Broken, check, load, sound as sounds, worthALook, type Problem, type Project } from '../src/project.ts';
import { project, remove } from './parts-project.ts';
import { templateOf } from './template-kit.ts';

// Pages of a collection that an owner makes in the admin, with no database: docs/architecture/01d-pages-for-any-collection.md.
const helper = fileURLToPath(new URL('../../../projects/quarry-steps/template', import.meta.url));
const SITE = `import { kept } from './pages.ts';
export const parts = kept.parts;
export const pages = (records: any) => Object.keys(records).map(id => ({ path: '/walks/' + id, label: 'A walk' }));
export function render(request: any) {
  const occurrences: any[] = [], show = kept.show(request, occurrences), own = request.page ?? request.entry;
  return { occurrences, html: '<!doctype html><html lang="en"><head><title>x</title>' + (own ? show(own, 'head') : '') + '</head><body><main>' + (own ? show(own) : request.records[request.path.split('/')[2]] ? '<h1>A walk</h1>' : '<h1>There is nothing here</h1>') + '</main></body></html>' };
}`;
function site(t: TestContext, code: string, parts?: unknown): string {
  const at = project({ change: m => { (m as { parts?: unknown }).parts = parts; }, template: SITE }); t.after(() => remove(at));
  for (const name of ['wiblet.ts', 'contract.ts']) cpSync(join(helper, name), join(at, name));
  writeFileSync(join(at, 'pages.ts'), `import { address, collection, declare, html, longText, page, text, title, when } from './wiblet.ts';\nconst works = collection('portfolio', { label: 'Portfolio item', plural: 'Portfolio' });\n${code}`);
  return at;
}
const WORK = "const work = works.pages('/work', html`<h1>${title}</h1><p>${works.text('client', 'Ninefold Yard')}</p>${works.longText('story').unlessEmpty(s => html`<div>${s}</div>`)}`);";
const LIST = "const list = page('works', '/work', 'Work', html`<h1>${title}</h1><ul>${works.each(html`<li><a href=\"${address}\">${title}</a></li>`, { none: html`<li>Soon</li>` })}</ul>`);";
const HELD: HeldEntries = { portfolio: { name: 'portfolio-name', entries: { a1: { 'portfolio-name': 'The Long Table', client: 'Kit <b>', story: null }, b2: { 'portfolio-name': 'Café bench', client: null, secret: 'x' }, c3: { 'portfolio-name': 'Café bench' } } } };
type Drawn = Project & { template: Awaited<ReturnType<typeof templateOf>> };
const sound = async (at: string): Promise<Drawn> => { const p = await sounds(at); return { ...p, template: await templateOf(p) }; };
/** The site with these entries, as the admin and a release give them. */
function drawn(p: Drawn, held: HeldEntries = HELD) {
  const parts = p.kept as { [id: string]: Body }, whole = withEntries(p.template as never, p.schema.parts!.collections!, held), all = wholeSite(whole, p.schema.parts!.pages?.templates ?? [], {}, parts);
  return { pages: all.pages, at: (path: string, purpose: 'preview' | 'public' = 'public') => whole.render({ path, records: {}, purpose, look: (_: string, v: string) => ({ label: `the ${v}` }), ...all.at(path) } as never) as unknown as { html: string; occurrences: { id: string; fieldIds: string[]; entry?: string }[] } };
}
const main = ({ html }: { html: string }) => /<main>(.*)<\/main>/s.exec(html)![1]!;
async function wrong(at: string): Promise<Problem[]> { try { await sound(at); } catch (error) { if (error instanceof Broken) return error.problems; throw error; } return []; }

test('the code says which collection, which fields and where, and nothing of it is in wiblet.json', async t => {
  const p = await sound(site(t, `${WORK}\n${LIST}\nexport const kept = declare(list, work);`));
  assert.deepEqual(p.schema.parts!.collections, [{ id: 'portfolio', label: 'Portfolio item', plural: 'Portfolio', path: '/work', fields: [{ id: 'client', label: 'Client', type: 'text', sample: 'Ninefold Yard' }, { id: 'story', label: 'Story', type: 'long-text' }] }]);
  const { pages, at } = drawn(p); assert.deepEqual(pages.map(x => [x.path, x.label, x.entry]), [['/work', 'Work', 'works'], ['/work/cafe-bench', 'Café bench', 'b2'], ['/work/cafe-bench', 'Café bench', 'c3'], ['/work/the-long-table', 'The Long Table', 'a1']], 'two with one name have one address, and a release says so');
  assert.equal(main(at('/work/the-long-table')), '<h1>The Long Table</h1><p>Kit &lt;b&gt;</p>'); assert.equal(main(at('/work')), '<h1>Work</h1><ul><li><a href="/work/cafe-bench">Café bench</a></li><li><a href="/work/cafe-bench">Café bench</a></li><li><a href="/work/the-long-table">The Long Table</a></li></ul>');
  assert.equal(main(drawn(p, {}).at('/work')), '<h1>Work</h1><ul><li>Soon</li></ul>'); assert.equal(main(at('/work/other')), '<h1>There is nothing here</h1>');
  const seen = at('/work/the-long-table', 'preview'); assert.deepEqual(seen.occurrences.map(o => [o.fieldIds, o.id.split(':').at(-1)]), [[['portfolio-name'], 'a1'], [['client'], 'a1'], [['story'], 'a1']].slice(0, seen.occurrences.length)); assert.ok(seen.occurrences.length >= 2);
});

test('a site that asks for none is the same as before, to the letter', async t => {
  const p = await sound(site(t, "export const kept = declare(page('home', '/', 'Tonight', html`<h1>${title}</h1>`));")); assert.ok(!('collections' in p.schema.parts!)); assert.doesNotMatch(JSON.stringify(p.schema), /collections/);
});

test('an address can be made of a field, and an entry without words for one has its ID', async t => {
  const p = await sound(site(t, `const year = works.text('code');\nconst work = works.pages('/work', html\`<h1>\${title}</h1>\`, { address: year, head: html\`<meta name="description" content="\${works.text('client')}">\` });\nexport const kept = declare(work);`));
  const { pages, at } = drawn(p, { portfolio: { name: 'n', entries: { a1: { n: 'One', code: 'QS 14/2', client: 'Kit "K"' }, b2: { n: '日本', code: null }, c3: { n: '' } } } });
  assert.deepEqual(pages.map(x => [x.path, x.label]), [['/work/c3', 'Without a name'], ['/work/qs-14-2', 'One'], ['/work/b2', '日本']]); assert.match(at('/work/qs-14-2').html, /<meta name="description" content="Kit &quot;K&quot;">/);
});

test('an entry tells the page which one it is, so a list can choose and order', async t => {
  const p = await sound(site(t, `${WORK}\nconst list = page('works', '/all', 'Work', html\`<h1>x</h1>\${works.each(html\`<i>\${title}, \${works.text('client')}</i>\`, { only: e => e.values.client, sort: (a, b) => a.title < b.title ? 1 : -1 })}\`);\nconst related = html\`<h1>\${title}</h1>\`;\nexport const kept = declare(list, work, related);`));
  assert.equal(main(drawn(p, { portfolio: { name: 'n', entries: { a: { n: 'A', client: '1' }, b: { n: 'B', client: '2' }, c: { n: 'C' } } } }).at('/all')), '<h1>x</h1><i><span>B</span>, <span>2</span></i><i><span>A</span>, <span>1</span></i>');
});

test('a mistake with a collection is refused at its line', async t => {
  for (const [code, says, line] of [
    ["export const kept = declare(page('home', '/', 'Tonight', html`<h1>${works.text('client')}</h1>`));", /^client is a field of Portfolio, and nothing here says of which one\.$/, 3],
    ["export const kept = declare(works.pages('/work', html`<h1>${text('client')}</h1>`));", /^client is a field of pages, and this is what one of Portfolio looks like\.$/, 3],
    [`${WORK}\nexport const kept = declare(work, works.pages('/works', html\`<h1>x</h1>\`));`, /^Portfolio have two pages each\. The other is at .*pages\.ts:3\.$/, 4],
    ["export const kept = declare(works.pages('work', html`<h1>${title}</h1>`));", /^The pages of portfolio have no address\.$/, 3],
    ["export const kept = declare(collection('Port folio').pages('/work', html`<h1>${title}</h1>`));", /^“Port folio” can’t be the ID of a collection\.$/, 3],
    ["export const kept = declare(collection('portfolio').pages('/work', html`<h1>${title}</h1>`), page('x', '/x', 'X', html`<h1>x</h1>${works.each(html`<b>${title}</b>`)}`));", /^The collection portfolio has two different names: Portfolios, and Portfolio\./, 2],
  ] as [string, RegExp, number][]) { const [first] = await wrong(site(t, code)); assert.ok(first, code); assert.match(first.says, says); assert.equal(first.line, line, `${first.says} ${first.file}`); assert.ok(first.fix); }
});

test('what check finds worth a look, it finds on the page of an entry too', async t => {
  const at = site(t, `${WORK}\n${LIST}\nexport const kept = declare(list, work);`), odd = async () => { const p = await sound(at); return (await worthALook(p)).map(x => x.says); }, before = await odd();
  writeFileSync(join(at, 'site.ts'), SITE.replace('own = request.page ?? request.entry;', "own = request.page ?? request.entry; if (request.entry) void request.site.menus.mian;"));
  const after = await odd(); assert.deepEqual(after.filter(says => !before.includes(says)), ['The template asks for mian, which is no menu of this site, so it gets nothing.']); assert.ok(!before.some(says => /portfolio|client|story/i.test(says)), before.join());
});

test('check draws them with what the code says is an example, and lists what it asks for', async t => {
  const at = site(t, `${WORK}\n${LIST}\nexport const kept = declare(list, work);`), p = await sound(at); assert.match(editable(p), /Portfolio/);
  const file = join(at, 'site.ts'); writeFileSync(file, SITE.replace('request.page ?? request.entry', 'request.page')); const { problems: lost } = await check(await load(at));
  assert.deepEqual(lost.map(x => x.says), ['The page of each of Portfolio is the same, whatever is in it.'], 'the site’s own file forgot them'); assert.equal(lost[0]!.line, 3); assert.match(lost[0]!.fix, /request\.entry/);
  assert.ok(readFileSync(join(at, 'wiblet.json'), 'utf8').indexOf('portfolio') < 0);
});

test('pictures, choices and what shows only sometimes are tried like the rest', async t => {
  const p = await sound(site(t, `const makers = collection('maker', { label: 'Maker' });
const work = works.pages('/work', html\`<h1>\${title}</h1>\${works.picture('photo', { attributes: 'class="wide"' }).unlessEmpty(p => html\`<div>\${p}</div>\`)}<b>\${works.choice('made-by', 'maker').as((id, now) => { const m = now.site.collections!.maker!.entries.find(m => m.id === id); return m && html\`<a href="\${m.path}">\${m.title}</a>\`; })}</b>\${when(now => now.entry!.values.sold === 'yes', html\`<i>\${works.text('buyer')}</i>\`)}\`);
const people = makers.pages('/makers', html\`<h1>\${title}</h1>\`);
const list = page('all', '/all', 'All', html\`<h1>x</h1>\${works.each(html\`<p>\${works.text('note')}</p>\`, { only: (e, now) => e.values.sold !== 'yes' && now.path === '/all', sort: (a, b) => String(a.values.done) < String(b.values.done) ? -1 : 1, first: 2 })}\`);
export const kept = declare(work, people, list, works.text('sold'), works.date('done'));`));
  assert.deepEqual(p.schema.parts!.collections![0]!.fields.map(f => [f.id, f.type]), [['photo', 'image'], ['made-by', 'choice'], ['buyer', 'text'], ['note', 'text'], ['sold', 'text'], ['done', 'date']]); assert.doesNotMatch(JSON.stringify(p.schema), /sometimes/, 'what only the check needs isn’t kept');
  const held: HeldEntries = { maker: { name: 'm', entries: { iris: { m: 'Iris Calloway' } } }, portfolio: { name: 'n', entries: { a: { n: 'A', 'made-by': 'iris', note: 'one', done: '2027-02-01' }, b: { n: 'B', note: 'two', done: '2027-01-01' }, d: { n: 'D', note: 'last', done: '2028-01-01' }, c: { n: 'C', note: 'three', sold: 'yes', buyer: 'Kit' } } } }, { at } = drawn(p, held);
  assert.equal(main(at('/work/a')), '<h1>A</h1><b><a href="/makers/iris-calloway">Iris Calloway</a></b>'); assert.equal(main(at('/work/c')), '<h1>C</h1><b></b><i>Kit</i>'); assert.equal(main(at('/all')), '<h1>x</h1><p>two</p><p>one</p>');
});

test('a mistake that would only show as nothing is told of', async t => {
  const says = async (code: string) => (await wrong(site(t, code))).map(q => [q.says, q.line] as const);
  assert.deepEqual(await says("const work = works.pages('/work', html`<h1>${title}</h1>`);\nconst list = page('all', '/all', 'All', html`<h1>x</h1>${works.each(html`<p>${title}</p>`, {\n  only: e => e.values.sold,\n  sort: (a, b) => a.values.done! < b.values.done! ? -1 : 1 })}`);\nexport const kept = declare(work, list);"),
    [['The code reads sold of Portfolio, and never asks for it.', 5]]);
  assert.deepEqual(await says("const work = works.pages('/work', html`<h1>${title}</h1>`);\nconst list = page('all', '/all', 'All', html`<h1>x</h1>${works.each(html`<p>${title}</p>`, { sort: (a, b) => a.values.done! < b.values.done! ? -1 : 1 })}`);\nexport const kept = declare(work, list);"), [['The code reads done of Portfolio, and never asks for it.', 4]]);
  assert.deepEqual(await says(`${LIST}\nexport const kept = declare(list);`), [['An address of Portfolio stands here, and they have no pages of their own.', 3]], 'or a link would go to the page it stands on');
  assert.deepEqual(await says("const work = works.pages('/work', html`<h1>${title}</h1>${when(() => false, 'x')}<p>${works.text('client').as(() => '')}</p>`);\nexport const kept = declare(work);"), [['No page shows client of portfolio, though the code asks for it.', 3]]);
  assert.deepEqual(await says(`${WORK}\nconst list = page('all', '/all', 'All', html\`<h1>x</h1>\${now => now.site.collections!.portfolio!.entries.filter(w =>\n  w.values.featured).map(w => w.title)}\`);\nexport const kept = declare(work, list);`), [['The code reads featured of Portfolio, and never asks for it.', 5]], 'also where the page reads the list itself');
  assert.deepEqual(await says("const work = works.pages('/work', html`<h1>${title}</h1>${when(works.text('sold').is('yes'), html`<b>Sold</b>`)}`);\nexport const kept = declare(work);"), [], 'a test isn’t printed, and has its reason');
  assert.deepEqual(await says("export const kept = declare(works.pages('/work', html`<h1>${title}</h1>`, { address: 'code' as never }));"), [['The addresses of Portfolio are to be made from "code", which isn’t a field.', 3]]);
  assert.deepEqual(await says("export const kept = declare(works.pages('/work', html`<h1>${title}</h1><p>${works.text('constructor')}</p>`));"), [['constructor is an ID of Wiblet’s own.', 3]]);
  assert.deepEqual(await says("export const kept = declare(collection('walk').pages('/w', html`<h1>${title}</h1>`), works.text('starts'));"), [['walk is something else on this site already.', 3], ['starts is something else on this site already.', 3]], 'an owner could never give these IDs');
  assert.deepEqual(await says("export const kept = declare(works.pages('/work', html`<h1>${title}</h1><p>${works.text('client', '')}</p>`));"), []);
  const [link] = await wrong(site(t, `${WORK}\nconst home = page('home', '/', 'Home', html\`<a href="/work/the-long-table">x</a>\`);\nexport const kept = declare(home, work);`)); assert.match(link!.says, /links to \/work\/the-long-table, which isn’t a page/); assert.match(link!.fix, /The address of one of Portfolio is made from what people write/);
  // What the site’s own files do with it counts too, and it can be copied like anything else.
  const own = site(t, `${WORK}\nexport const kept = declare(work);`), body = SITE.replace('const occurrences', "const copy = structuredClone({ ...request.site, ...request.entry }), n = request.entry?.values.year, x = request.site?.collections?.maker, y = request.entry?.values[request.entry.titleField]; const occurrences");
  writeFileSync(join(own, 'site.ts'), body); assert.deepEqual((await wrong(own)).map(q => [q.says, q.line]), [['The code reads the collection maker, and never asks for it.', 5], ['The code reads year of Portfolio, and never asks for it.', 5], ['The code looks for the name of one of Portfolio among its values.', 5]]);
  writeFileSync(join(own, 'site.ts'), SITE.replace('(records: any) =>', '(records: any, site?: any) => (site?.collections?.portfolio?.entries.some((e: any) => e.values.month), 0) ||')); assert.deepEqual((await wrong(own)).map(q => [q.says, q.line]), [['The code reads month of Portfolio, and never asks for it.', 3]]);
  const named = site(t, "const work = works.pages('/work', html`<h1>${title}</h1>`);\nexport const kept = declare(work);"); await sound(named); writeFileSync(join(named, 'site.ts'), SITE.replace('request.page ?? request.entry', 'request.page')); assert.deepEqual((await wrong(named)).map(q => q.says), ['The page of each of Portfolio is the same, whatever is in it.'], 'also when its name is all there is on it');
});
