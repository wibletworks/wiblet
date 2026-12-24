import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Home, type HomeProps } from '../connected/home.tsx';
import * as quarry from '../../../projects/quarry-steps/template/site.ts';
import { exampleSite } from './example-site.ts';

// Before any answer of the server’s own requests, which effects make and markup doesn’t.
const { collections, content } = exampleSite('quarry-steps'), may = (...may: string[]) => ({ id: 'test', label: 'Test site', url: 'http://127.0.0.1:4322', may });
const words = (more: object = {}) => {
  const p = { template: quarry, collections, state: { content, failed: false }, store: {}, address: (id: string) => `#to/${id}`, person: { id: 'jo', name: 'Jo Example', email: '' }, releases: {}, owns: true, place: may('prepare'), late: false, changes: new Map(), compared: { lost: false, design: false }, ...more } as unknown as HomeProps;
  return renderToStaticMarkup(<Home {...p} />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
};

test('what is said about publishing fits what this person may do', () => {
  assert.match(words(), /Ready to publish Test site has everything\. What you change next/); assert.match(words({ place: { ...may('prepare'), alone: true } }), /Review and publish/);
  assert.match(words({ place: may('approve', 'publish') }), /Others make the copies that go out\. One that needs you is in the list below\./);
  assert.match(words({ place: may() }), /Someone else publishes to Test site\. What you save waits/);
  assert.doesNotMatch(words({ place: may(), owns: false, collections: collections.map(c => ({ ...c, mayAdd: false })) }), /What you save/);
  assert.doesNotMatch(words({ place: null }), /publish|visitors/i, 'nobody publishes this site yet');
});

test('nothing is called empty, equal or done before it is known, and what fails says so', () => {
  assert.match(words({ changes: undefined, compared: undefined }), /Comparing the draft with Test site…/); assert.match(words({ changes: undefined, compared: { lost: true, design: false } }), /Can’t compare the draft with Test site now\./);
  assert.match(words({ place: undefined }), /Reading what is published….*Looking for what needs you…/); assert.doesNotMatch(words({ place: undefined }), /Nothing needs you/);
  assert.match(words({ place: undefined, late: true }), /The server didn’t say what is published\..*Can’t tell all that needs you now\./);
  assert.doesNotMatch(words(), /Nothing is at its front page|Nothing needs you/, 'neither has been asked yet');
  assert.match(words({ compared: { lost: false, design: true } }), /has a newer page design\. Test site has everything else\..*Review changes/);
});
