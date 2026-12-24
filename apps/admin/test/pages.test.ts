import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Field } from '../src/contracts.ts';
import { addressFor, isAddress, itemFault, itemIssue, itemsOf, switching, tidyAddress, tidyColour } from '../src/pages.ts';

test('an address comes from the title, and what someone types is made into one', () => {
  assert.equal(addressFor('How to find us'), '/how-to-find-us'); assert.equal(addressFor(' Café & bar’s hours! '), '/cafe-bars-hours'); assert.equal(addressFor('展覧'), '');
  assert.equal(addressFor(`${'long '.repeat(40)}`).length <= 81, true);
  for (const [typed, meant] of [['find us', '/find-us'], ['/Find us/', '/find-us'], ['visit//story', '/visit/story'], ['/', '/'], ['  ', ''], ['/a_b', '/a_b'], ['!!', '!!'], ['https://shop.example/a', 'https://shop.example/a']]) assert.equal(tidyAddress(typed!), meant);
  for (const good of ['/', '/visit', '/visit/our-story_2', '/-x']) assert.ok(isAddress(good), good);
  for (const bad of ['', 'visit', '/visit/', '//x', '/vis it', '/über', '/-', '/-/x']) assert.ok(!isAddress(bad), bad);
});

test('switching says what stays on the page, what waits in the draft and what is still empty', () => {
  const field = (id: string, type: 'text' | 'image' = 'text') => ({ id, label: id, type, ...(type === 'image' ? { options: [] } : {}) }) as Field;
  const fields = [field('page_title'), field('lead'), field('body'), field('photo', 'image'), field('note'), field('secret')], templates = [{ id: 'a', label: 'A', fields: ['lead', 'body', 'photo'] }, { id: 'b', label: 'B', fields: ['lead', 'note', 'secret'] }];
  const { kept, hidden, needed } = switching(fields, templates, { page_title: 'Visit', page_template: 'a', lead: 'Hello', body: 'Words', photo: { asset: '' }, note: ' ' }, 'b');
  assert.deepEqual([kept, hidden, needed].map(l => l.map(f => f.id)), [['lead'], ['body'], ['note']], 'and nothing about a field out of sight');
});

test('a colour can be typed the ways people write one', () => {
  for (const [typed, meant] of [['1D2526', '#1d2526'], [' #fff ', '#ffffff'], ['#1d2526', '#1d2526'], ['red', null], ['#12', null]] as const) assert.equal(tidyColour(typed), meant);
});

test('an item of a menu says what it still needs', () => {
  assert.equal(itemIssue({ label: ' ', entry: 'visit' }), 'Write what the menu says.'); assert.equal(itemIssue({ label: 'Visit', entry: '' }), 'Choose where it goes.');
  for (const href of ['https://shop.example/a', 'mailto:hello@example.test', 'tel:+61 2 5550 0100', '/works#top', '/']) assert.equal(itemIssue({ label: 'x', href }), null, href);
  for (const href of ['', 'shop.example', 'javascript:alert(1)', '//shop.example', 'https://', 'data:text/html,x']) assert.ok(itemIssue({ label: 'x', href }), href);
  assert.deepEqual([{ label: '', entry: '' }, { label: 'A', entry: '' }, { label: 'A', href: 'x' }, { label: 'A', entry: 'a' }].map(itemFault), ['label', 'where', 'href', null]);
  assert.deepEqual(itemsOf([{ label: 'A', entry: 'a' }, { label: 'B', href: '/b' }, { label: 'C' }, 7]), [{ label: 'A', entry: 'a' }, { label: 'B', href: '/b' }]); assert.deepEqual(itemsOf(null), []);
});
