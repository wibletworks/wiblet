import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { PagesScreen } from '../connected/pages.tsx';
import type { Connection } from '../connected/connection.ts';
import { SiteStore } from '../connected/site-content.ts';
import type { Template } from '../connected/site-preview.ts';
import * as quarry from '../../../projects/quarry-steps/template/site.ts';
import { exampleSite } from './example-site.ts';

const { collections, content } = exampleSite('quarry-steps');
/** The list as it is first drawn, as words, one row a line. */
const draw = (more: object = {}, at = '#/pages') => renderToStaticMarkup(<PagesScreen template={quarry as unknown as Template} collections={collections} store={new SiteStore({ site: async () => null, picture: async () => null })} state={{ content, failed: false }}
  address={id => `#to/${id}`} link={{} as Connection} changes={undefined} at={at} {...more} />);
const rows = (html: string) => [...html.matchAll(/<li class="wb-row"[^>]*>(.*?)<\/li>/g)].map(m => [/href="([^"]*)"/.exec(m[1]!)?.[1], m[1]!.replace(/<[^>]+>/g, '|').split('|').filter(Boolean).join(' ')].join(' ')).slice(0, 3);

test('each page says where it is, what visitors have of it, and leads to where it is changed', () => {
  assert.deepEqual(rows(draw({ changes: new Map([['about', 'new'], ['visit', 'changed']]) })), ['#to/home Exhibitions / Published Front page', '#to/about About the quarry /about Not published yet Words', '#to/visit Visit /visit Changed Visit']);
  assert.doesNotMatch(draw(), /Published|Changed/, 'nothing is said of it while that isn’t known');
});

test('it is never called empty before it is read, and a failed read keeps what was there', () => {
  const reading = draw({ state: { content: undefined, failed: false } }); assert.match(reading, /Reading the pages…/); assert.doesNotMatch(reading, /no pages/);
  assert.match(draw({ state: { content: undefined, failed: true } }), /Can’t read the pages\..*Try again/);
  const old = draw({ state: { content, failed: true } }); assert.equal(rows(old).length, 3); assert.match(old, /What you see may be out of date\./);
});

test('someone who may not add pages gets no button for it, and an address that isn’t there says so', () => {
  assert.match(draw(), /New page/); assert.doesNotMatch(draw({ collections: collections.map(c => ({ ...c, mayAdd: false })) }), /New page/);
  assert.match(draw({}, '#/pages/look/nowhere'), /There is no such page\./);
});
