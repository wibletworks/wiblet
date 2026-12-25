import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { templateDesign } from '../src/releases/design.ts';
import { sound } from '../src/project.ts';
import { quarry, withoutParts, type Quarry } from './linked-world.ts';

// What publishing does with a field and a collection that an owner put away: nothing by itself, until a copy takes them off.
let w: Quarry, artists = '', wren = '', credit = '';
const base = async (what = 'exhibition') => Number(await w.one('SELECT revision FROM newest($1, $2)', w.SITE, what));
const page = async (id = 'slow-granite') => (await w.visit(`/exhibitions/${id}`)).text;
const show = async (id: string) => { if (id !== 'slow-granite') await w.exhibition(id, {}); await w.edit('ana', id, { ...w.fixtures['slow-granite']!, title: `Granite ${id}`, artist: wren }); };
before(async () => {
  w = await quarry('put_away');
  ({ artists } = await w.withArtists());
  await w.exhibition('slow-granite', {}); // So that everyone who sees exhibitions sees artists.
  wren = await w.person('Wren Of The Steps');
  for (const id of ['slow-granite', 'quick-lime']) await show(id);
  credit = (await w.structure({ make: 'field', collection: 'exhibition', base: await base(), label: 'Credit', type: 'text', shared: true })).field;
  const both = ['slow-granite', 'quick-lime'].flatMap(id => w.whole(id, { ...w.fixtures['slow-granite']!, title: `Granite ${id}`, artist: wren }));
  await w.publish(await w.made(await w.freeze([...both, w.change(wren, await w.one('SELECT name_field FROM collections WHERE site = $1 AND id = $2', w.SITE, artists) as string, 'Wren Of The Steps')])));
});
after(async () => { await w?.stop(); });

test('an owner is told where it still shows, and nobody else is', async () => {
  assert.match(await page(), /Wren Of The Steps/);
  const seen = await w.as('jo').still({ collection: 'exhibition', field: 'artist' });
  assert.deepEqual(seen!.map(s => [s.destination.label, s.count, s.titles]), [['Test site', 2, ['Granite quick-lime', 'Granite slow-granite']]]);
  assert.deepEqual(await w.as('jo').still({ collection: artists }), seen, 'a collection shows through the fields that link to it');
  assert.deepEqual((await w.as('jo').still({ collection: 'exhibition', field: credit }))!.map(s => s.count), [0], 'no page has a place for it');
  assert.equal(await w.as('kit').still({ collection: artists }), null);
});

test('putting a collection away changes nothing on the site, and offers to take its names off', async () => {
  const waiting = await w.made(await w.freeze([w.change('slow-granite', 'title', 'Slow granite, again')]));
  await w.structure({ make: 'away', collection: artists, base: await base(artists), links: ['artist'] });
  assert.match(await page(), /Wren Of The Steps/);
  assert.deepEqual((await w.as('jo').still({ collection: artists }))!.map(s => s.count), [2], 'and that can still be asked');
  const seen = await w.compare();
  assert.deepEqual(seen.differences.map(d => [d.recordId, d.fieldId, d.live, d.draft, d.away, d.mine]), ['quick-lime', 'slow-granite'].map(id => [id, 'artist', wren, null, true, true]));
  assert.equal(seen.names!.artist![wren], 'Wren Of The Steps');
  assert.equal(seen.fields!.find(f => f.id === 'artist')!.label, 'Artist');
  await w.allow('ana', ['prepare']);
  assert.deepEqual((await w.compare('ana')).differences.map(d => [d.fieldId, d.mine, d.others]), [['artist', undefined, ['Jo']], ['artist', undefined, ['Jo']]]);
  // Beside an entry, it is named without what is in it.
  const [served] = await w.as('jo').served('slow-granite');
  assert.deepEqual([served!.away, Object.hasOwn(served!.body, 'artist')], [['artist'], false]);
  // A copy from before goes out as it was looked at.
  await w.publish(waiting);
  assert.match(await page(), /Slow granite, again/); assert.match(await page(), /Wren Of The Steps/);
});

test('it can only be taken off, one page at a time or all, and the draft keeps it', async () => {
  const said = await w.freeze([w.change('slow-granite', 'artist', wren)]);
  assert.equal(said.status, 'changed'); assert.match(JSON.stringify(said), /Artist was put away, so it can only be taken off/);
  const c = await w.publish(await w.made(await w.freeze([w.change('slow-granite', 'artist', null)])));
  assert.deepEqual(c.included.map(i => [i.recordId, i.fieldId, i.before, i.after, i.differsFromDraft]), [['slow-granite', 'artist', wren, null, false]]);
  assert.deepEqual(c.leftOut.filter(l => l.fieldId === 'artist').map(l => l.recordId), ['quick-lime']);
  assert.doesNotMatch(await page(), /Wren Of The Steps/); assert.match(await page('quick-lime'), /Wren Of The Steps/);
  assert.deepEqual((await w.as('jo').still({ collection: artists }))!.map(s => s.titles), [['Granite quick-lime']]);
  const draft = await w.editor('ana').read('slow-granite');
  assert.equal(draft.status === 'ok' && draft.draft.body.artist, wren);
});

test('whoever put it away had a part in taking it off, so where that counts another approves it', async () => {
  await w.policy(true);
  await w.allow('jo', ['prepare', 'approve']);
  const c = await w.made(await w.freeze([w.change('quick-lime', 'artist', null)], {}, 'ana'), 'jo');
  assert.match(String(c.may.approve), /Someone who didn’t work on this change/);
  assert.equal((await w.copy(c.id, 'kit')).may.approve, true);
  await w.policy(false);
});

test('a release from before can come back whole, with its names, and then it is offered again', async () => {
  const first = await w.one('SELECT release FROM releases.activations WHERE site = $1 AND generation = 1', w.SITE) as string;
  const c = await w.made(await w.restore(first));
  assert.deepEqual(c.included.filter(i => i.fieldId === 'artist').map(i => [i.recordId, i.before, i.after, i.differsFromDraft]), [['slow-granite', null, wren, true]], 'it says so');
  await w.publish(c);
  assert.match(await page(), /Wren Of The Steps/);
  assert.equal((await w.compare()).differences.filter(d => d.away).length, 2);
});

test('what was agreed to while it was away isn’t done once it is back', async () => {
  await w.structure({ make: 'back', collection: artists, base: await base(artists) });
  const said = await w.freeze([{ ...w.change('slow-granite', 'artist', null), away: true }]);
  assert.deepEqual([said.status, (said as { message?: string }).message], ['changed', 'Artist was brought back meanwhile, so nothing was taken off. Look again.']);
  await w.structure({ make: 'away', collection: artists, base: await base(artists), links: ['artist'] });
});

test('only what a page shows is offered, and an empty value never is', async () => {
  const off = async (more = {}) => (await w.as('jo', more).compare({ destinationId: 'test' }))!.differences.filter(d => d.away).map(d => d.recordId).sort();
  assert.deepEqual(await off(), ['quick-lime', 'slow-granite']);
  const { code } = await sound(withoutParts()), bare = await templateDesign(w.SITE, { ...w.base.schema, ready: [] }, code, w.builds);
  await w.structure({ make: 'back', collection: artists, base: await base(artists) });
  // Served by a design that has no place for it, and nothing newer that has: there is nothing to see, so nothing to take off.
  await w.publish(await w.made(await w.as('jo', { design: bare }).freeze({ operationId: w.op(), destinationId: 'test', expectedGeneration: (await w.compare()).serving.generation, changes: [], note: '', design: bare.id })));
  await w.structure({ make: 'away', collection: artists, base: await base(artists), links: ['artist'] });
  assert.deepEqual(await off({ design: bare }), []); assert.deepEqual((await w.as('jo', { design: bare }).still({ collection: artists }))!.map(x => x.count), [0]);
  assert.deepEqual(await off(), ['quick-lime', 'slow-granite'], 'the site’s newest design would show it again');
  await w.structure({ make: 'back', collection: artists, base: await base(artists) });
  await w.publish(await w.made(await w.freeze([w.change('slow-granite', 'artist', '')], { design: w.base.design.id })));
  await w.structure({ make: 'away', collection: artists, base: await base(artists), links: ['artist'] });
  assert.deepEqual(await off(), ['quick-lime']);
  await w.structure({ make: 'back', collection: artists, base: await base(artists) });
  await w.publish(await w.made(await w.freeze([{ ...w.change('slow-granite', 'artist', wren), replaces: (await w.compare()).differences.find(d => d.recordId === 'slow-granite' && d.fieldId === 'artist')!.corrected!.releaseId }])));
  await w.structure({ make: 'away', collection: artists, base: await base(artists), links: ['artist'] });
});

test('a stage that can’t be read says only that, and only to an owner', async () => {
  const broken = { delivery: { ...w.base.delivery, live: async () => { throw new Error('gone'); }, since: async () => { throw new Error('gone'); } } } as never;
  assert.deepEqual((await w.as('jo', broken).still({ collection: artists }))!.map(x => [x.destination.label, x.count]), [['Test site', null]]);
  assert.equal(await w.as('kit', broken).still({ collection: artists }), null);
});

test('someone who can’t see the field is told nothing of it', async () => {
  await w.admin.query("DELETE FROM draft_grants WHERE site = $1 AND actor = 'ana' AND field = 'artist'", [w.SITE]);
  assert.doesNotMatch(JSON.stringify(await w.compare('ana')), /artist|Wren/i);
  assert.deepEqual(await w.freeze([w.change('slow-granite', 'artist', null)], {}, 'ana'), { status: 'denied' });
});

test('it needs no choice either after a release from before came back while it was away', async () => {
  await w.publish(await w.made(await w.freeze([w.change('quick-lime', 'artist', null)])));
  await w.publish(await w.made(await w.restore(await w.one('SELECT release FROM releases.activations WHERE site = $1 AND generation = 1', w.SITE) as string)));
  await w.publish(await w.made(await w.freeze([w.change('quick-lime', 'artist', null)])));
  await w.structure({ make: 'back', collection: artists, base: await base(artists) });
  assert.deepEqual((await w.compare()).differences.filter(d => d.fieldId === 'artist' && d.recordId === 'quick-lime').map(d => [d.draft, d.corrected]), [[wren, undefined]]);
  await w.publish(await w.made(await w.freeze([w.change('quick-lime', 'artist', wren)])));
  await w.structure({ make: 'away', collection: artists, base: await base(artists), links: ['artist'] });
});

test('taken off and then brought back, it goes out again like any change', async () => {
  await w.publish(await w.made(await w.freeze([w.change('quick-lime', 'artist', null)])));
  await w.structure({ make: 'back', collection: artists, base: await base(artists) });
  const seen = (await w.compare()).differences.filter(d => d.fieldId === 'artist'); assert.deepEqual(seen.map(d => [d.recordId, d.live, d.draft, d.corrected]), [['quick-lime', null, wren, undefined]]);
  await w.publish(await w.made(await w.freeze([w.change('quick-lime', 'artist', wren)]))); assert.match(await page('quick-lime'), /Wren Of The Steps/);
  // One that was corrected on the site before that still needs a choice.
  const other = await w.person('Someone Else'); await w.publish(await w.made(await w.freeze([w.change('quick-lime', 'artist', other), w.change(other, await w.one('SELECT name_field FROM collections WHERE site = $1 AND id = $2', w.SITE, artists) as string, 'Someone Else')])));
  await w.structure({ make: 'away', collection: artists, base: await base(artists), links: ['artist'] }); await w.publish(await w.made(await w.freeze([w.change('quick-lime', 'artist', null)])));
  await w.structure({ make: 'back', collection: artists, base: await base(artists) });
  assert.ok((await w.compare()).differences.find(d => d.recordId === 'quick-lime' && d.fieldId === 'artist')!.corrected);
  await w.publish(await w.made(await w.freeze([{ ...w.change('quick-lime', 'artist', wren), replaces: (await w.compare()).differences.find(d => d.recordId === 'quick-lime' && d.fieldId === 'artist')!.corrected!.releaseId }])));
});

test('brought back, it is what it was, and nothing is left to take off', async () => {
  assert.deepEqual((await w.compare()).differences.map(d => d.fieldId).filter(f => f === 'artist'), []);
  await w.edit('jo', wren, { [await w.one('SELECT name_field FROM collections WHERE site = $1 AND id = $2', w.SITE, artists) as string]: 'Wren Hallow' });
  assert.ok((await w.compare()).differences.some(d => d.recordId === wren && d.draft === 'Wren Hallow'));
});
