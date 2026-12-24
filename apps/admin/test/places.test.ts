import { test } from 'node:test';
import assert from 'node:assert/strict';
import { besideOf, bringAt, homeOf, inOrder, openAt, releaseRoute, releasesOf, reviewAt, screenOf, usual } from '../connected/places.ts';
import type { Place } from '../connected/release-connection.ts';

const at = (id: string, may: Place['may'] = ['prepare']): Place => ({ id, label: id, url: '', may });
const ids = (places: Place[]) => places.map(p => p.id);

test('places are in the order work moves through them, and others come after as the server listed them', () => {
  assert.deepEqual(ids(inOrder(['test', 'production', 'dev'].map(id => at(id)))), ['dev', 'test', 'production']);
  assert.deepEqual(ids(inOrder(['north', 'production', 'east', 'test'].map(id => at(id)))), ['test', 'production', 'north', 'east']);
  assert.deepEqual(inOrder([]), []);
});

test('changes go where someone last chose, else to the test site, else to the first where they may prepare', () => {
  const all = ['dev', 'test', 'production'].map(id => at(id)), to = (places: Place[], last: string | null = null) => usual(places, last)?.id;
  assert.equal(to(all), 'test');
  assert.equal(to(all, 'production'), 'production');
  assert.equal(to(all, 'gone'), 'test', 'one they no longer have');
  assert.equal(to([at('dev'), at('test', ['approve']), at('production')]), 'dev', 'not where they can’t prepare');
  assert.equal(to([at('dev'), at('test'), at('production', ['publish'])], 'production'), 'test');
  // Someone who prepares nowhere is told so by name. One place is what it always was.
  assert.equal(to([at('test', ['approve'])]), 'test'); assert.equal(to([at('production', ['approve'])]), 'production');
  assert.equal(to([]), undefined);
});

test('an address says which review it is and where it goes, and never takes an entry for a place', () => {
  const review = (recordId: string | null, fieldId?: string, to?: string) => ({ at: 'review', recordId, fieldId, to });
  for (const [hash, means] of [
    ['#/changes', review(null)], ['#/changes/to/production', review(null, undefined, 'production')],
    ['#/review/tides', review('tides')], ['#/review/tides/opens', review('tides', 'opens')],
    ['#/review/to/test/tides', review('tides', undefined, 'test')], ['#/review/to/test/tides/opens', review('tides', 'opens', 'test')],
    // An entry called “to”, and a field of it.
    ['#/review/to', review('to')], ['#/review/to/opens', review('to', 'opens')], ['#/review/to/test/to', review('to', undefined, 'test')],
    ['#/releases', { at: 'history' }], ['#/releases/at/test', { at: 'history', of: 'test' }], ['#/bring/test/production', { at: 'bring', from: 'test', to: 'production' }], ['#/releases/at', { at: 'copy', candidateId: 'at' }], ['#/releases/c-7', { at: 'copy', candidateId: 'c-7' }],
  ] as const) {
    assert.deepEqual(releaseRoute(hash), means, hash);
    if (means.at === 'review') assert.equal(reviewAt(means.recordId, means.fieldId, means.to), hash);
  }
  for (const other of ['', '#/', '#/changes/production', '#/changes/to/', '#/review/', '#/review/a/b/c', '#/review/to/a/b/c/d', '#/releases/', '#/bring/test', '#/bring/test/production/c-7', '#/exhibitions/tides', `#/review/${'a'.repeat(101)}`]) assert.equal(releaseRoute(other), null, other);
});

test('choosing another place is the same screen, and everything else is another one', () => {
  assert.equal(screenOf('#/changes/to/production'), screenOf('#/changes'));
  assert.equal(screenOf('#/review/to/production/tides/opens'), screenOf('#/review/tides/opens'));
  assert.equal(new Set(['#/changes', '#/review/tides', '#/review/tides/opens', '#/releases', '#/releases/c-7'].map(screenOf)).size, 5);
  assert.equal(screenOf('#/exhibitions/tides'), '');
});

test('a private stage is opened through Wiblet, and any other at its address', () => {
  const url = 'http://127.0.0.1:4322';
  assert.equal(openAt({ id: 'test', url, private: true }), '/open/test');
  assert.equal(openAt({ id: 'test', url, private: false }), url); assert.equal(openAt({ id: 'test', url }), url, 'one from before stages');
  assert.deepEqual(releaseRoute(releasesOf('production')), { at: 'history', of: 'production' }); assert.deepEqual(releaseRoute(bringAt('dev', 'test')), { at: 'bring', from: 'dev', to: 'test' });
});

test('one approval can only cover Test site and Production, for someone who takes part in both', () => {
  const all = ['dev', 'test', 'production'].map(id => at(id)), of = (places: Place[], id: string) => besideOf(places, id)?.id;
  assert.deepEqual(['dev', 'test', 'production', 'north'].map(id => of(all, id)), [undefined, 'production', 'test', undefined]);
  assert.equal(of([at('test')], 'test'), undefined);
});

test('a copy goes by its own place, and one for a place that isn’t known here is never taken for another’s', () => {
  const test = at('test'), production = at('production', ['approve']), back = (id: string) => ({ id, label: id, href: releasesOf(id) });
  assert.deepEqual(homeOf([test, production], production, test), { place: production, to: back('production') });
  assert.deepEqual(homeOf([test], test, test), { place: test }, 'one place has one list');
  // Someone was let in there after this page asked.
  assert.deepEqual(homeOf([test], production, test), { place: undefined, to: back('production') }); assert.deepEqual(homeOf([at('dev'), test], production, test), { place: undefined, to: back('production') });
  // Before the copy is there, only the way back has a name.
  assert.deepEqual(homeOf([test, production], undefined, test), { place: undefined, to: back('test') }); assert.deepEqual(homeOf([test], undefined, test), { place: undefined });
});
