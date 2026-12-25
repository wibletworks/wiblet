import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressesOf, templateOf } from '../connected/drawn-by.ts';
import { onSite } from '../connected/on-site.ts';
import { everything, type Template } from '../connected/site-code/template.ts';
import type { Everything } from '../connected/site-preview.ts';
import { exampleSite } from './example-site.ts';
import { quarry } from './example-template.ts';

const site = exampleSite('quarry-steps'), main = site.collections.find(c => c.main)!, artist = { id: 'artist', label: 'Artist', plural: 'Artists', nameField: 'name', mayAdd: true, fields: [{ id: 'name', label: 'Name', type: 'text' }] } as typeof main;
const drawn = (template: Template, c = main, entries: Everything['entries'] = site.content.entries, owns = true) => {
  const collections = [...site.collections, artist], all = attempt(() => everything(template, collections, { entries })); return [templateOf(c, onSite(all, collections, c.id), owns), addressesOf(c, all)];
};
const attempt = (what: () => Everything) => { try { return what(); } catch { return null; } };
const own = quarry as unknown as Template, none = Object.fromEntries(Object.entries(site.content.entries).filter(([, e]) => e.collection !== main.id));

test('a collection says which template draws its pages, and what their addresses look like', () => {
  assert.deepEqual(drawn(own), ['The site’s own, for exhibitions', '/exhibitions/…']); assert.deepEqual(drawn(own, artist), ['None', '']);
  // One that has pages and nothing in it yet has no address to show, and neither has one whose addresses aren’t alike.
  assert.deepEqual(drawn(own, main, none), ['The site’s own, for exhibitions', '']);
  const odd = { pages: (records: object) => Object.keys(records).map((id, n) => ({ path: `/${n ? 'later' : 'now'}/${id}`, label: id })), render: () => ({ html: '', occurrences: [] }) } as unknown as Template;
  assert.deepEqual(drawn(odd), ['The site’s own, for exhibitions', '']);
});

test('nothing is claimed while it isn’t known, by a template that stops, or to someone who may not see why', () => {
  const stops = { pages: () => { throw new Error('stopped'); }, render: () => ({}) } as unknown as Template, bare = { pages: () => [], render: () => ({ html: '', occurrences: [] }) } as unknown as Template;
  assert.equal(templateOf(main, undefined, true), ''); assert.equal(templateOf(main, { own: 'unknown', problem: null }, true), ''); assert.equal(addressesOf(main, undefined), '');
  assert.deepEqual(drawn(stops), ['Can’t be shown', '']); assert.deepEqual([drawn(bare)[0], drawn(bare, main, undefined, false)[0]], ['None', '']);
});
