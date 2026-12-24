import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Body, Field, PageTemplate } from '../src/contracts.ts';
import { pageFields, wholeSite, type Site } from '../src/site.ts';

const templates: PageTemplate[] = [{ id: 'front', label: 'Front', fields: ['lead'] }, { id: 'words', label: 'Words', fields: ['lead', 'body'] }];
const page = (path: string | null, template: string | null, more: Body = {}) => ({ page_title: 'Visit', page_path: path, page_template: template, lead: 'Mind the step.', body: 'Kept.', ...more });
const lists = { pages: (records: { [id: string]: Body }) => [{ path: '/works', label: 'Works' }, ...Object.keys(records).map(id => ({ path: `/works/${id}`, label: 'Its own page' }))] };
const menu = (...items: object[]) => ({ menu_main: { menu_name: 'Main', menu_items: items as Body[] } });

test('kept pages come first, the front page before the rest, and then what the template lists', () => {
  const { pages } = wholeSite(lists, templates, { tides: {} }, { visit: page('/visit', 'words'), home: page('/', 'front', { page_title: null }), about: page('/about', 'words') });
  assert.deepEqual(pages, [{ path: '/', label: 'Page without a title', entry: 'home' }, { path: '/about', label: 'Visit', entry: 'about' }, { path: '/visit', label: 'Visit', entry: 'visit' },
    { path: '/works', label: 'Works' }, { path: '/works/tides', label: 'Its own page' }]);
});

test('a page without an address, or with a design the project doesn’t have, is off the site', () => {
  const { pages } = wholeSite(lists, templates, {}, { a: page(null, 'words'), b: page('/b', null), c: page('/c', 'gone') });
  assert.deepEqual(pages.map(p => p.path), ['/works']);
});

test('a template gets only what the page’s design shows, and nothing for a field out of sight', () => {
  const { at } = wholeSite(lists, templates, {}, { home: page('/', 'front'), visit: { page_title: 'Visit', page_path: '/visit', page_template: 'words', lead: null } });
  assert.deepEqual(at('/').page, { id: 'home', path: '/', title: 'Visit', template: 'front', values: { lead: 'Mind the step.' } });
  assert.deepEqual(at('/visit').page?.values, { lead: null });
  assert.equal(at('/works').page, null);
});

test('a menu item follows its page, and one without a page is named and left out', () => {
  const parts = { visit: page('/find-us', 'words'), off: page(null, 'words'), ...menu({ label: 'Find us', entry: 'visit' }, { label: 'Tides', entry: 'tides' }, { label: 'Off', entry: 'off' }, { label: 'Write', href: 'mailto:hello@example.test' }) };
  const { at, lost } = wholeSite(lists, templates, { tides: {} }, parts);
  assert.deepEqual(at('/find-us').site.menus.main, [{ label: 'Find us', href: '/find-us', here: true }, { label: 'Tides', href: '/works/tides', here: false }, { label: 'Write', href: 'mailto:hello@example.test', here: false }]);
  assert.deepEqual(lost, [{ menu: 'menu_main', label: 'Off', entry: 'off' }]);
});

test('pages() has the menus with nothing in them, because they need its answer', () => {
  let seen: Site | undefined;
  wholeSite({ pages: (_, site) => { seen = site; return []; } }, templates, {}, { ...menu({ label: 'Works', href: '/works' }), site_details: { phone: '1' }, site_design: { accent: '#000000' } });
  assert.deepEqual(seen, { pages: {}, menus: { main: [] }, details: { phone: '1' }, design: { accent: '#000000' } });
});

test('what a template writes over stays its own', () => {
  const parts = { visit: page('/visit', 'words'), site_design: { accent: '#000000' } }, { at } = wholeSite({ pages: (_, site) => { site.design.accent = 'red'; site.pages.visit!.values.lead = 'Changed'; return []; } }, templates, {}, parts);
  at('/visit').site.design.accent = 'blue';
  assert.equal(at('/visit').site.design.accent, '#000000');
  assert.equal(at('/visit').page?.values.lead, 'Mind the step.');
  assert.equal(parts.site_design.accent, '#000000');
});

test('a page has the fields of its design and Wiblet’s own', () => {
  const field = (id: string): Field => ({ id, label: id, type: 'text' }), fields = ['page_title', 'page_path', 'lead', 'page_template', 'body'].map(field);
  assert.deepEqual(pageFields(fields, templates, 'front').map(f => f.id), ['page_title', 'page_path', 'lead', 'page_template']);
  assert.deepEqual(pageFields(fields, templates, null).map(f => f.id), ['page_title', 'page_path', 'page_template']);
});
