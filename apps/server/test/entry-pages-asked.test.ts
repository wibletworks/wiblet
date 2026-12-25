import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { asServer, bring, coded, make, me, on, owner, publish, SITE, structure, visit } from './entry-pages-kit.ts';

// What a site’s code asks for, made in one go with the IDs it has there: docs/architecture/01d-pages-for-any-collection.md. A picture among it.
test('a collection that the code asks for is made with all its fields, and its pages show a picture too', async () => {
  const text = await bring(coded(`const works = collection('piece', { label: 'Work', plural: 'Works' });
export const work = works.pages('/work', html\`<h1>\${title}</h1><p>\${works.text('made-by', 'Ninefold Yard')}</p>\${works.picture('front')}<i>\${works.choice('after', 'piece')}</i>\`);`, 'work'));
  assert.match(text, /There is no collection with the ID piece here, so nothing of it shows yet\. An owner can make it under Collections and fields, with the fields that the code asks for\./);
  const { draws } = (await on.http('GET', '/api/installation', { cookie: owner })).json.site, [d] = draws; assert.equal(d.id, 'piece');
  // Names that would give an ID which the code means for something else get another one. Beside the code’s own collection, they get exactly that.
  const press = async (change: object) => (await on.http('POST', '/api/schema', { cookie: owner, body: { operationId: randomUUID(), change } })).json, plain = { make: 'field', collection: 'exhibition', type: 'text', shared: true };
  const front = await press({ ...plain, base: 1, label: 'Front' }); assert.match(front.field, /^front-\w{5}$/); assert.match((await press({ ...plain, base: 2, label: 'Piece' })).field, /^piece-\w{5}$/);
  const shop = await press({ make: 'collection', label: 'After', plural: 'Afters', nameLabel: 'Made by', seenBy: 'everyone', keptBy: 'creators' }); assert.match(shop.collection, /^after-\w{5}$/); assert.match(JSON.parse(await asServer('SELECT read_schema($1, $2)', SITE, me)).collections.find((c: any) => c.id === shop.collection).nameField, /^made-by-\w{5}$/);
  await structure({ make: 'collection', id: d.id, label: d.label, plural: d.plural, nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators', fields: d.fields.filter((f: any) => f.id !== 'made-by').map(({ id, label, type, target }: any) => ({ id, label, type, ...(target ? { target } : {}) })) });
  assert.match((await press({ ...plain, collection: 'piece', base: 1, label: 'Made by', type: 'date' })).field, /^made-by-/); assert.equal((await press({ ...plain, collection: 'piece', base: 2, label: 'Made by it' })).field, 'made-by-it'); assert.equal((await press({ ...plain, collection: 'piece', base: 3, label: 'Made-by' })).field, 'made-by');
  const { nameField } = JSON.parse(await asServer('SELECT read_schema($1, $2)', SITE, me)).collections.find((c: any) => c.id === 'piece'); assert.equal(nameField, 'piece-name');
  const asset = (await on.admin.query("SELECT id FROM drafts.link_targets WHERE site = $1 AND kind = 'asset' LIMIT 1", [SITE])).rows[0].id;
  const first = await make('piece', { [nameField]: 'The Long Table', 'made-by': 'Kit', front: { asset, alt: 'A long table.' } }); await make('piece', { [nameField]: 'Second', after: first });
  const c = await publish(); assert.deepEqual(c.pages.map((p: any) => p.path).filter((p: string) => p.startsWith('/work')).sort(), ['/work/second', '/work/the-long-table']);
  const page = String(await visit('/work/the-long-table')); assert.match(page, /<h1>The Long Table<\/h1><p>Kit<\/p><img [^>]*src="\/media\/[0-9a-f]{64}\.\w+"[^>]*alt="A long table\."|<img [^>]*alt="A long table\."[^>]*src="\/media\//); assert.match(String(await visit('/work/second')), /<i>The Long Table<\/i>/);
});
