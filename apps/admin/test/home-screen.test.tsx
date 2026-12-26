import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Home, type HomeProps } from '../connected/home.tsx';
import { directly } from './directly.ts';
import { hideVisit, stepsOf, visitHidden } from '../connected/first-visit.tsx';
import { quarry } from './example-template.ts';
import { exampleSite } from './example-site.ts';

// Before any answer of the server’s own requests, which effects make and markup doesn’t.
const { collections, content } = exampleSite('quarry-steps'), may = (...may: string[]) => ({ id: 'test', label: 'Test site', url: 'http://127.0.0.1:4322', may });
const words = (more: object = {}) => {
  const at = 'place' in more ? more.place as object | null | undefined : may('prepare');
  const p = { code: directly(quarry), collections, state: { content, failed: false }, store: {}, address: (id: string) => `#to/${id}`, person: { id: 'jo', name: 'Jo Example', email: '' }, releases: {}, owns: true, name: 'Quarry Steps', settings: ['#/people', '#/installation', '#/agents'], place: at, places: at === undefined ? undefined : at ? [at] : [], late: false, changes: new Map(), compared: { lost: false, design: false }, ...more } as unknown as HomeProps;
  return renderToStaticMarkup(<Home {...p} />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
};

test('what is said about publishing fits what this person may do', () => {
  assert.match(words(), /Ready to publish Test site has everything\. What you change next/); assert.match(words({ place: { ...may('prepare'), alone: true } }), /Review and publish/);
  assert.match(words({ place: may('approve', 'publish') }), /Others make the copies that go out\. One that needs you is in the list below\./);
  assert.doesNotMatch(words({ place: null, owns: false }), /publish|visitors/i, 'they have no part in it, or nobody publishes yet');
});

test('an owner whose site is nowhere yet is told that it is in, and what people do next', () => {
  const first = words({ place: null }); assert.match(first, /Quarry Steps is in It is in Wiblet, and not on the internet yet\..*Edit a page .*Invite someone .*Turn on publishing .*Let an agent in .*Hide this/);
  assert.doesNotMatch(first, /Ready to publish|Done/); for (const other of [{ place: null, owns: false }, { place: undefined }, {}]) assert.doesNotMatch(words(other), /is in It is in Wiblet/);
  assert.doesNotMatch(words({ place: null, published: true }), /not on the internet yet|Turn on publishing/, 'publishing is on, and they take part in none of it');
  assert.doesNotMatch(words({ place: null, settings: ['#/agents'] }), /Invite someone|Turn on publishing/, 'a step leads only to what is there');
});

test('a step is done only where that is known', () => {
  const steps = (revision: number, recent: string[]) => stepsOf({ content: { entries: { ...content.entries, about: { ...content.entries.about!, revision } } }, collections, recent, settings: [] }).map(s => s.done);
  assert.deepEqual([steps(2, ['about']), steps(1, ['about']), steps(2, []), steps(2, ['menu_main'])], [[true], [undefined], [undefined], [undefined]]);
  assert.deepEqual(stepsOf({ content: { entries: {} }, collections, recent: [], settings: [] }), [], 'no page to edit');
});

test('hiding it is kept for this person in this browser', () => {
  const held = new Map<string, string>(), store = { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => { held.set(k, v); } };
  assert.equal(visitHidden('jo', store), false); hideVisit('jo', store); assert.deepEqual([visitHidden('jo', store), visitHidden('kit', store)], [true, false]);
  assert.equal(visitHidden('jo', { ...store, getItem: () => { throw new Error('blocked'); } }), false);
});

test('nothing is called empty, equal or done before it is known, and what fails says so', () => {
  assert.match(words({ changes: undefined, compared: undefined }), /Comparing the draft with Test site…/); assert.match(words({ changes: undefined, compared: { lost: true, design: false } }), /Can’t compare the draft with Test site now\./);
  assert.match(words({ place: undefined }), /Reading what is published….*Looking for what needs you…/); assert.doesNotMatch(words({ place: undefined }), /Nothing needs you/);
  assert.match(words({ place: undefined, late: true }), /The server didn’t say what is published\..*Can’t tell all that needs you now\./);
  for (const late of [false, true]) assert.match(words({ late }), /Looking for what needs you…/, 'also for someone who comes back to Home');
  assert.match(words({ compared: { lost: false, design: true } }), /has a newer page design\. Test site has everything else\..*Review changes/);
  assert.match(words({ changes: new Map([['about', 'changed']]), compared: { lost: false, design: true } }), /has a newer page design too\. About the quarry\./);
});

test('on a site with several stages it names the one that it is about', () => {
  const dev = { id: 'dev', label: 'Development', url: 'http://127.0.0.1:4325', may: ['prepare'], private: true }, live = { ...dev, id: 'production', label: 'Production', url: 'http://127.0.0.1:4324', private: false };
  const said = words({ place: dev, places: [dev, live], stage: 'Development', changes: new Map([['about', 'new']]) });
  assert.match(said, /Ready for Development 1 thing isn’t on Development yet/); assert.match(said, /The front page on Development Open Development/); assert.doesNotMatch(said, /visitors/i, 'nobody else gets in there');
  assert.match(words({ place: live, places: [dev, live], stage: 'Production' }), /What visitors see on Production Open Production/);
});
