import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Body } from '../src/contracts.ts';
import { pageFields } from '../src/site.ts';
import { everything, type Drawable, type Look, type Template } from '../connected/site-code/template.ts';
import { listed, ownerOf } from '../connected/site-preview.ts';
import { gallery, quarry } from './example-template.ts';
import { exampleSite } from './example-site.ts';

const QUARRY = quarry as unknown as Template, steps = exampleSite('quarry-steps');
const look: Look = (_, value) => ({ label: `called ${value}`, src: `data:image/svg+xml,${value}` });
const site = (change: (entries: { [id: string]: { collection: string; body: Body } }) => void = () => {}) => { const entries = structuredClone(steps.content.entries); change(entries); return everything(QUARRY, steps.collections, { entries }); };
const draw = (all: Drawable, path: string, purpose = 'preview') => all.template.render({ path, records: all.records, purpose: purpose as 'preview', look, ...all.at(path) });
/** What a page looks like without the marks that only an editor gets. */
const plain = (html: string) => html.replace(/ data-wb-occurrence="[^"]*"/g, '');

test('the example’s pages, menu, details and settings are all on the page', () => {
  const all = site(), { html, occurrences } = draw(all, '/visit');
  assert.deepEqual(all.pages.map(p => [p.path, p.label]), [['/', 'Exhibitions'], ['/about', 'About the quarry'], ['/visit', 'Visit'], ...Object.keys(all.records).map(id => [`/exhibitions/${id}`, 'Its own page'])]);
  assert.match(plain(html), /<nav aria-label="Main"><ul><li><a href="\/">Exhibitions<\/a><\/li><li><a href="\/visit" aria-current="page">Visit<\/a><\/li><li><a href="\/about">About<\/a>/);
  assert.match(html, /There are ninety steps and one lift/); assert.match(html, /01632 960 118/); assert.match(html, /--accent:#7a3b1d/); assert.match(html, /data:image\/svg\+xml,cut-stone/);
  assert.deepEqual(occurrences.map(o => o.id).sort(), ['email:site_details', 'gallery:site_details', 'hours:visit', 'lead:visit', 'menu:menu_main', 'page-title:visit', 'phone:site_details', 'photo:visit', 'place:site_details', 'text:visit']);
  assert.deepEqual(all.lost, []);
});

test('every value that a page shows can be chosen there, and only the marks of its own lead to it', () => {
  for (const [name, own] of [['quarry-steps', quarry], ['gallery', gallery]] as const) {
    const { collections, content } = exampleSite(name), all = everything(own as unknown as Template, collections, content), pages = collections.find(c => c.part === 'pages');
    for (const { path, entry } of all.pages) {
      const { html, occurrences } = draw(all, path), leads = occurrences.flatMap(o => o.fieldIds.map(f => `${f} of ${ownerOf(all, o)}`)), id = entry ?? path.split('/').find(p => Object.hasOwn(all.records, p));
      const shown = entry ? pageFields(pages!.fields as never[], pages!.templates!, all.entries[entry]!.body.page_template).map(f => f.id).filter(f => !['page_path', 'page_template', ...(all.entries[entry]!.body.page_template === 'front' ? ['page_title'] : [])].includes(f))
        : id ? collections.find(c => c.main)!.fields.map(f => f.id) : [];
      const everywhere = pages ? ['menu_items of menu_main', ...collections.find(c => c.part === 'details')!.fields.map(f => `${f.id} of site_details`)] : [];
      assert.deepEqual([...shown.map(f => `${f} of ${id}`), ...everywhere].filter(x => !leads.includes(x)), [], `${name} ${path}`);
      for (const o of occurrences) assert.ok(html.includes(`data-wb-occurrence="${o.id}"`), o.id);
    }
  }
});

test('it is the same page for an editor and for visitors, on every page that is filled in', () => {
  const all = site();
  for (const { path } of all.pages) if (path !== '/exhibitions/not-written-yet' && path !== '/') assert.equal(plain(draw(all, path).html), draw(all, path, 'public').html, path);
  for (const { path } of all.pages) assert.doesNotMatch(draw(all, path, 'public').html, /data-wb-|No .* yet/, path);
});

test('each of its templates draws a page that is empty, and one whose fields are out of sight', () => {
  const pages = steps.collections.find(c => c.part === 'pages')!, fields = pages.fields as never[];
  for (const t of pages.templates!) for (const values of [null, undefined, '']) {
    const all = site(entries => { const { body } = entries.about!; body.page_template = t.id; for (const f of pageFields(fields, pages.templates!, t.id)) if (!f.id.startsWith('page_')) if (values === undefined) delete body[f.id]; else body[f.id] = values; });
    assert.match(draw(all, '/about').html, /<\/html>$/, t.id); assert.doesNotMatch(draw(all, '/about', 'public').html, /undefined|null|No .* yet/, t.id);
  }
});

test('another template keeps the words that both show', () => {
  const all = site(entries => { entries.visit!.body.page_template = 'words'; }), { html } = draw(all, '/visit');
  assert.match(html, /Come by the lower gate/); assert.match(html, /ninety steps/); assert.doesNotMatch(html, /eleven until dusk/);
});

test('without a page at the front it has the list there, and without any settings the look it came with', () => {
  const bare = site(entries => { for (const id of Object.keys(entries)) if (steps.collections.find(c => c.id === entries[id]!.collection)?.part) delete entries[id]; }), { html, occurrences } = draw(bare, '/');
  assert.equal(bare.pages.at(-1)!.path, '/');
  assert.match(html, /<h1>Down the steps, mind the last one\.<\/h1>/); assert.match(html, /<a href="\/"><img src="data:[^"]+" alt="">Quarry Steps<\/a><\/header>/); assert.doesNotMatch(html, /<nav/); assert.match(html, /:root\{--accent:#7a3b1d;--paper:#eef0ec;--letters:Georgia,serif\}/);
  assert.ok(occurrences.every(o => Object.hasOwn(bare.records, o.id.split(':').at(-1)!)));
});

test('a setting that isn’t a colour doesn’t reach the styles', () => {
  const all = site(entries => { entries.site_design!.body = { accent: 'red;}body{display:none', paper: null, letters: 'plain' }; });
  assert.doesNotMatch(draw(all, '/').html, /display:none/); assert.match(draw(all, '/').html, /--letters:system-ui/);
});

test('a project from before pages could be edited has its fixed ones listed', () => {
  const { collections, content } = exampleSite('gallery'), rows = listed(everything(gallery as unknown as Template, collections, content));
  assert.deepEqual(rows.site.map(r => [r.path, r.label, r.entry]), [['/', 'Visit', undefined], ['/exhibitions', 'Exhibitions', undefined]]);
  assert.equal(rows.records.length, Object.keys(content.entries).length);
  assert.deepEqual(rows.off, []);
});
