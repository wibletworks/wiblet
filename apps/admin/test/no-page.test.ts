import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Collection } from '../connected/connection.ts';
import { noPageHere } from '../connected/no-page.ts';
import { everything, type Template } from '../connected/site-code/template.ts';
import type { Everything } from '../connected/site-preview.ts';
import { exampleSite } from './example-site.ts';
import { quarry } from './example-template.ts';

const site = exampleSite('quarry-steps'), real = quarry as unknown as Template, picky: Template = { ...real, pages: (records, parts) => real.pages(records, parts).filter(p => { const of = /^\/exhibitions\/([^/]+)$/.exec(p.path); return !of || !!records[of[1]!]!.opens; }) };
const collections: Collection[] = [...site.collections, { id: 'portfolio', label: 'Portfolio', plural: 'Portfolios', nameField: 'portfolio-name', mayAdd: true, fields: [{ id: 'portfolio-name', label: 'Name', type: 'text' as const }] }].map(c => ({ ...c, owner: ('main' in c && c.main) || ('part' in c && c.part) ? 'project' as const : 'site' as const }));
const main = collections.find(c => c.main)!.id, [show] = Object.entries(site.content.entries).find(([, e]) => e.collection === main)!;
const say = (all: Everything | null | undefined, entry: string, collection: string) => noPageHere(all, collections, entry, collection, '#/structure');

test('an entry without a page says why, with the field to fill in or the screen to go to', () => {
  const all = (opens: string | null) => everything(picky, collections, { entries: { ...site.content.entries, [show]: { collection: main, body: { ...site.content.entries[show]!.body, opens } } } });
  assert.equal(say(all('2027-01-02'), show, main), null);
  const missing = say(all(null), show, main)!; assert.deepEqual([missing.title, missing.fields, missing.link], ['No page yet', ['opens'], undefined]); assert.match(missing.says, /because Opens is empty/); assert.match(missing.fix, /^Fill in Opens\./); assert.equal(missing.spot, 'pages');
  const portfolio = say(all(null), 'any', 'portfolio')!; assert.deepEqual([portfolio.title, portfolio.fields, portfolio.link], ['Not on any page', undefined, { label: 'Collections and fields', href: `#/structure/${main}` }]);
});

test('nothing is said while the site is read, nor of the site’s own parts, unless its template stopped', () => {
  const all = everything(real, collections, site.content);
  for (const part of collections.filter(c => c.part)) { assert.equal(say(all, 'any', part.id), null); assert.equal(say(undefined, 'any', part.id), null); const stopped = say(null, 'any', part.id)!; assert.deepEqual([stopped.title, stopped.spot], ['The site’s pages can’t be shown', undefined], 'no drawing beside trouble'); }
  assert.equal(say(undefined, show, main), null); assert.equal(say(all, 'any', 'no-such-collection'), null);
});
