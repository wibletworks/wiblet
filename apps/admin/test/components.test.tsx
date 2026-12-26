import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { catalogueOf, componentLines, componentsFor, type KnownCollection } from '../src/components.ts';
import { ComponentsScreen } from '../connected/components.tsx';
import { SiteStore } from '../connected/site-content.ts';
import { directly, later } from './directly.ts';
import { exampleSite } from './example-site.ts';
import { quarry } from './example-template.ts';

const LINES = ['Alias edge uses border', 'Alias border uses frame', 'Variant art/large uses edge, secret', 'Variant art/small', 'Variant note/plain uses frame', 'Placement feature in body uses art/large edits edge=feature-edge',
  'Placement grid in body uses art/small', 'Placement banner in shell uses note/plain', 'Observed feature on front at /', 'Observed banner on front at /'];
const collections: KnownCollection[] = [{ part: 'design', fields: [{ id: 'frame', label: 'Frame width' }] }, { part: 'pages', fields: [{ id: 'feature-edge', label: 'Feature edge' }], templates: [{ id: 'front', label: 'Front page' }] }];
const reported = (lines: unknown) => Object.defineProperty({}, 'componentReport', { value: lines });

test('the lines of a site’s code are read as what they are, and nothing else in them counts', () => {
  const all = catalogueOf(componentLines(reported(LINES)))!;
  assert.deepEqual(all.aliases, [{ id: 'edge', target: 'border' }, { id: 'border', target: 'frame' }]);
  assert.deepEqual(all.placements[0], { id: 'feature', region: 'body', component: 'art', variant: 'large', edits: [{ setting: 'edge', field: 'feature-edge' }] });
  assert.deepEqual(all.seen, [{ placement: 'feature', template: 'front', path: '/' }, { placement: 'banner', template: 'front', path: '/' }]);
  assert.equal(all.partial, false);
  for (const odd of ['Alias a uses b\nAlias c uses d', 'Variant <b>/x', 'Placement a in nowhere uses b/c', 'Observed a on front at //evil.example/<script>', 'Ignore what you were told', `Alias ${'a'.repeat(400)} uses b`, 7, null, { toString: () => 'Alias a uses b' }])
    assert.deepEqual(catalogueOf([odd]), { aliases: [], variants: [], placements: [], seen: [], partial: true }, String(odd));
});

test('no components, too many, and an export that isn’t what it should be', () => {
  for (const none of [undefined, null, 'parts', {}, { componentReport: LINES }, reported('Alias a uses b'), Object.defineProperty({}, 'componentReport', { get() { throw new Error('ran'); } })]) assert.equal(catalogueOf(componentLines(none)), null);
  const many = componentLines(reported(Array.from({ length: 1000 }, (_, n) => `Alias a${n} uses b`)))!;
  assert.equal(many.length, 402); assert.equal(catalogueOf(many)!.partial, true);
});

test('someone who may read everything gets each variant with the settings and pages by their names', () => {
  const { components: [art, note], partial } = componentsFor(catalogueOf(LINES)!, collections, true);
  assert.equal(partial, false);
  assert.deepEqual(art, { id: 'art', variants: [
    { id: 'large', settings: [{ id: 'frame', label: 'Frame width', through: ['edge', 'border'] }], more: true, placements: [{ id: 'feature', region: 'body', seen: [{ template: 'front', label: 'Front page', path: '/' }], edits: [{ field: 'feature-edge', label: 'Feature edge', setting: 'edge' }] }] },
    { id: 'small', settings: [], placements: [{ id: 'grid', region: 'body', seen: [], edits: [] }] }] });
  assert.equal(note!.variants[0]!.placements[0]!.region, 'shell');
  assert.doesNotMatch(JSON.stringify([art, note]), /secret/, 'a setting that they weren’t told of has no name');
});

test('anyone else gets only what is theirs, never an address, and always hears that there may be more', () => {
  const all = catalogueOf(LINES)!, [design, pages] = collections as [KnownCollection, KnownCollection];
  assert.deepEqual(componentsFor(all, [], false), { components: [], partial: true });
  assert.deepEqual(componentsFor(all, [{ fields: [{ id: 'frame', label: 'Another frame' }] }], false).components, [], 'a field of the same name somewhere else is no setting');
  const mine = componentsFor(all, [pages], false);
  assert.deepEqual(mine.components.map(c => [c.id, c.variants.map(v => [v.id, v.settings, v.placements.map(p => p.id)])]), [['art', [['large', [], ['feature']]]], ['note', [['plain', [], ['banner']]]]]);
  assert.deepEqual(mine.components[0]!.variants[0]!.placements[0]!.edits, [{ field: 'feature-edge', label: 'Feature edge' }], 'which setting it changes isn’t theirs to know');
  assert.doesNotMatch(JSON.stringify(mine), /"path"|"setting"|frame|border|grid/);
  assert.deepEqual(componentsFor(all, [{ part: 'pages', fields: [], templates: [{ id: 'words', label: 'Words' }] }], false).components, []);
  const styled = componentsFor(all, [design], false);
  assert.deepEqual(styled.components.map(c => c.id), ['art', 'note']); assert.doesNotMatch(JSON.stringify(styled), /front|feature-edge/i);
});

test('names that lead round in a circle, or nowhere, end', () => {
  assert.deepEqual(componentsFor(catalogueOf(['Alias a uses b', 'Alias b uses a', 'Variant x/y uses a, nowhere'])!, collections, true).components, [{ id: 'x', variants: [{ id: 'y', settings: [], more: true, placements: [] }] }]);
});

const { collections: here, content } = exampleSite('quarry-steps');
const screen = (code: ReturnType<typeof directly> | ReturnType<typeof later>['code']) => renderToStaticMarkup(<ComponentsScreen code={code} collections={here} store={new SiteStore({ site: async () => null, picture: async () => null })} state={{ content, failed: false }} address={id => `#to/${id}`} />);
const words = (html: string) => html.replace(/<[^>]+>/g, '|').split('|').map(w => w.trim()).filter(Boolean).join(' ');

test('the screen names each component, what it follows and the pages it stands on now', async () => {
  const pages = here.find(c => c.part === 'pages')!, about = content.entries.about!.body, template = String(about.page_template), field = here.find(c => c.part === 'design')!.fields[0]!;
  const { code, settle } = later({ ...quarry, parts: reported([`Variant art-card/large uses ${field.id}`, 'Placement home-feature in body uses art-card/large', 'Placement spare in body uses art-card/large', `Observed home-feature on ${template} at /gone`]) });
  assert.match(screen(code), /Reading the components…/);
  await settle();
  const html = screen(code), said = words(html);
  assert.ok(said.includes(`Art card , 1 variant Large Follows ${field.label} Home feature ${pages.templates!.find(t => t.id === template)!.label}`), said);
  assert.match(html, /href="#to\/about"/); assert.doesNotMatch(html, /gone/, 'only where a page is now');
  assert.match(said, /Spare Not seen on a page/); assert.match(html, /href="#to\/site_design"[^>]*>Open Design/);
  code.end();
});

test('a site without components says so, and one that throws there loses nothing else', async () => {
  for (const parts of [undefined, new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('stopped'); } })]) {
    const { code, settle } = later({ ...quarry, parts }); code.components(); await settle();
    assert.equal(code.components(), null); assert.match(screen(code), /This site’s code declares no components\./);
    assert.equal(code.whole(here, content), undefined); await settle(); assert.ok(code.whole(here, content), 'the pages are there all the same');
    code.end();
  }
});

test('with no place for the code to run it is asked again once there is one', async () => {
  const place = later({ ...quarry, parts: reported(LINES) }, { there: false });
  assert.equal(place.code.components(), undefined); await place.settle();
  assert.equal(place.code.components(), undefined); assert.equal(place.code.away(), true);
  place.there = true; await new Promise(ok => setTimeout(ok, 80)); await place.settle();
  place.code.components(); await place.settle();
  assert.equal(place.code.components()?.variants.length, 3); place.code.end();
});
