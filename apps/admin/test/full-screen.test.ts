import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { Body } from '../src/index.ts';
import { draftAt, draftOf, draftRoute, leads } from '../connected/draft-address.ts';
import { visited, type Template } from '../connected/site-preview.ts';
import { quarry } from './example-template.ts';
import { exampleSite } from './example-site.ts';

// The screen brings its own styles, which only a browser takes.
registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', shortCircuit: true, source: '' } : next(url, context) });
const { hides, placeOf } = await import('../connected/full-screen.tsx');

test('each page of the draft has an address, which a reload and a colleague can use', () => {
  assert.deepEqual(['/', '/visit', '/exhibitions/a_b-1'].map(p => draftRoute(draftAt(p))), [{ path: '/', at: null }, { path: '/visit', at: null }, { path: '/exhibitions/a_b-1', at: null }]);
  assert.deepEqual(draftRoute(draftAt('/visit', 'opening hours')), { path: '/visit', at: 'opening hours' }); assert.deepEqual(draftRoute(draftAt('/visit', '')), { path: '/visit', at: '' });
  for (const path of ['/café', '/a%23b', '/50%']) { assert.equal(new URL(draftAt(path), 'https://x.test').hash, draftAt(path)); assert.deepEqual(draftRoute(draftAt(path)), { path, at: null }); }
  assert.deepEqual(draftRoute(draftOf('find-us')), { entry: 'find-us' });
  assert.deepEqual(draftRoute('#/draft/caf%C3%A9?x=1#%zz'), { path: '/café', at: '%zz' });
  for (const other of ['', '#/', '#/draft', '#/drafts/x', '#/draft-of/', '#/draft-of/a/b', '#/pages', '#/exhibitions/draft']) assert.equal(draftRoute(other), null, other);
});

test('a link leads to a page, a part of one or out of the site, as in a browser, and never into the admin', () => {
  const from = (href: string, path = '/exhibitions/tides') => leads(href, path);
  assert.deepEqual(from('/visit'), { path: '/visit', at: null }); assert.deepEqual(from('banks'), { path: '/exhibitions/banks', at: null }); assert.deepEqual(from('../visit#hours'), { path: '/visit', at: 'hours' });
  assert.deepEqual(from('#top'), { path: '/exhibitions/tides', at: 'top' }); assert.deepEqual(from('#'), { path: '/exhibitions/tides', at: '' }); assert.deepEqual(from(''), { path: '/exhibitions/tides', at: null }); assert.deepEqual(from('/visit?from=menu'), { path: '/visit', at: null });
  assert.deepEqual(from('https://example.org/a?b#c'), { out: 'https://example.org/a?b#c' }); assert.deepEqual(from('//example.org'), { out: 'https://example.org/' }); assert.deepEqual(from('mailto:hello@example.test'), { out: 'mailto:hello@example.test' }); assert.deepEqual(from('tel:01632960118'), { out: 'tel:01632960118' });
  for (const no of ['javascript:alert(1)', 'data:text/html,x', 'blob:null/1', 'file:///etc', 'http://[']) assert.equal(from(no), null, no);
});

const { collections, content } = exampleSite('quarry-steps'), template = quarry as unknown as Template;
const site = (page: Body = {}) => visited({ template, collections, content: { ...content, entries: { ...content.entries, visit: { ...content.entries.visit!, body: { ...content.entries.visit!.body, ...page } } } } });
test('a page is followed when its address changes, and is the one that visitors would get when it is gone', () => {
  const at = { path: '/visit', at: null }, was = placeOf(site(), at, null); assert.deepEqual(was, { path: '/visit', key: 'visit', entry: 'visit' });
  assert.deepEqual(placeOf(site({ page_path: '/find-us' }), at, was), { path: '/find-us', key: 'visit', entry: 'visit' });
  assert.deepEqual(placeOf(site({ page_path: '/find-us' }), at, null), { path: '/visit', key: '/visit' }, 'someone who only now comes to the old address finds nothing there');
  const gone = placeOf(site({ page_path: null }), at, was); assert.deepEqual(gone, { path: '/visit', key: 'visit', entry: 'visit' });
  assert.deepEqual(placeOf(site({ page_path: '/back' }), at, gone).path, '/back');
  assert.equal(placeOf(site({ page_path: '/find-us' }), { path: '/about', at: null }, was).path, '/about', 'going elsewhere is going elsewhere');
  // On the way it has the address of another page for a moment. That one isn’t followed instead.
  const twice = placeOf(site({ page_path: '/about' }), at, was); assert.deepEqual(twice, { path: '/about', key: 'visit', entry: 'visit' });
  const still = placeOf(site({ page_path: '/about' }), { path: '/about', at: null }, twice); assert.equal(still.entry, 'visit'); assert.equal(placeOf(site({ page_path: '/find-us' }), { path: '/about', at: null }, still).path, '/find-us');
});
test('an entry’s own page is found by its name, on the site or off it', () => {
  const of = (entry: string, page?: Body) => placeOf(site(page), { entry }, null).path, [show] = Object.keys(content.entries);
  assert.equal(of('visit'), '/visit'); assert.equal(of('visit', { page_path: null }), '/not-on-the-site-yet_'); assert.equal(of(show!), `/exhibitions/${show}`); assert.equal(of('site_details'), '/not-on-the-site-yet_');
});
test('the page is begun anew when anything that could be read can’t be any more', () => {
  const one = (body: Body, names: { [f: string]: { [id: string]: string } } = {}) => ({ entries: { a: { collection: 'c', revision: 1, body } }, names });
  assert.equal(hides(one({ x: 1, y: 2 }), one({ x: 1 })), true); assert.equal(hides(one({ x: 1 }), { entries: {}, names: {} }), true); assert.equal(hides(one({ x: 1 }), one({ x: null, y: 2 })), false); assert.equal(hides(undefined, one({})), false);
  // The name of what a field has counts too. One that nothing has any more isn’t a loss.
  const named = (artist: string, ids: { [id: string]: string }) => one({ artist, cover: { asset: 'dune' } }, { artist: ids, cover: { dune: 'A dune' } });
  assert.equal(hides(named('kit', { kit: 'Kit' }), named('kit', {})), true); assert.equal(hides(named('kit', { kit: 'Kit' }), named('sam', { sam: 'Sam' })), false); assert.equal(hides(named('kit', {}), { ...named('kit', {}), names: {} }), true);
});
