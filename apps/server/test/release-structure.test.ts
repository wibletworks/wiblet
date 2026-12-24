import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { quarry, type Quarry } from './linked-world.ts';

// An owner changes what exhibitions hold while the server runs.
let w: Quarry;
before(async () => { w = await quarry('structure'); });
after(async () => { await w?.stop(); });
const CREDIT = { make: 'field', collection: 'exhibition', base: 1, label: 'Credit', type: 'text', shared: true };

test('a site’s first release is made under its recorded fields, which only the server’s own record says', async () => {
  await w.exhibition('slow-granite', w.fixtures['slow-granite']!);
  const c = await w.publish(await w.made(await w.freeze(w.whole('slow-granite', w.fixtures['slow-granite']!))));
  assert.deepEqual(await w.one('SELECT fixed -> $2 FROM releases.candidates WHERE id = $1', c.id, 'schemas'), { exhibition: 1 });
  assert.ok(!('schemas' in c), 'a number that jumps would tell of a field someone can’t see');
  assert.deepEqual(c.fields!.map(f => [f.id, f.label]), [['title', 'Title'], ['opens', 'Opens'], ['closes', 'Closes'], ['cover', 'Cover image'], ['summary', 'Description']]);
  assert.match((await w.visit('/exhibitions/slow-granite')).text, /<h1>Slow granite<\/h1>/);
});

test('a field added since is known at once, and stays in the draft if the page design has no place for it', async () => {
  const people = w.as('jo'); // Opened before the change.
  const { field } = await w.structure(CREDIT);
  const [served] = await w.as('kit').served('slow-granite'), draft = await w.editor('kit').read('slow-granite');
  assert.deepEqual(served!.body, draft.status === 'ok' && draft.draft.body, 'it is empty in both, so nothing differs yet');
  await w.edit('ana', 'slow-granite', { [field]: 'Photo by Oona Blyth', title: 'Slower granite' });
  const seen = (await people.compare({ recordId: 'slow-granite', destinationId: 'test' }))!, words = 'The page design doesn’t show Credit, so this stays in the draft.';
  assert.deepEqual(seen.differences.map(d => [d.fieldId, d.live, d.draft]), [['title', 'Slow granite', 'Slower granite'], ['credit', null, 'Photo by Oona Blyth']]);
  assert.deepEqual(seen.fields!.map(f => [f.id, f.label, f.type]), [['title', 'Title', 'text'], ['credit', 'Credit', 'text']]);
  assert.deepEqual(seen.blockers.map(b => [b.recordId, b.fieldId, b.message]), [['slow-granite', 'credit', words]]);
  assert.deepEqual(await w.freeze([w.change('slow-granite', 'credit', 'Photo by Oona Blyth')]), { status: 'changed', message: words });
  const c = await w.publish(await w.made(await w.freeze([w.change('slow-granite', 'title', 'Slower granite')])));
  assert.deepEqual([c.leftOut.map(l => l.fieldId), c.fields!.map(f => f.id)], [['credit'], ['title', 'credit']]);
  assert.deepEqual(await w.one('SELECT fixed -> $2 FROM releases.candidates WHERE id = $1', c.id, 'schemas'), { exhibition: 2 });
  assert.doesNotMatch((await w.visit('/exhibitions/slow-granite')).text, /Oona/);
});

test('a field only its owners have leaves no trace for anyone else', async () => {
  const { field } = await w.structure({ ...CREDIT, base: 2, label: 'Insurance value', shared: false });
  await w.edit('jo', 'slow-granite', { [field]: 'Nine thousand' });
  await w.allow('ana', ['prepare']);
  assert.match(JSON.stringify(await w.compare('jo')), /Insurance value.*Nine thousand|Nine thousand.*Insurance value/);
  assert.doesNotMatch(JSON.stringify(await w.compare('ana')), /insurance|Nine thousand/i);
  assert.deepEqual(await w.freeze([w.change('slow-granite', field, 'Nine thousand')], {}, 'ana'), { status: 'denied' }, 'as for a field that isn’t there');
  assert.deepEqual(await w.freeze([w.change('slow-granite', 'nothing', 'Nine thousand')], {}, 'ana'), { status: 'denied' });
  await w.edit('ana', 'slow-granite', { summary: 'Fewer blocks.' });
  const c = await w.made(await w.freeze([w.change('slow-granite', 'summary', 'Fewer blocks.')]));
  assert.doesNotMatch(JSON.stringify(c), /insurance|exhibition"/i);
  assert.match(JSON.stringify(await w.copy(c.id, 'jo')), /Insurance value/);
});

test('a renamed field goes by its new name, in a copy made before too', async () => {
  await w.edit('ana', 'slow-granite', { credit: 'Photo by someone else' });
  const c = await w.made(await w.freeze([w.change('slow-granite', 'summary', 'Fewer blocks.')]), 'jo');
  await w.structure({ make: 'label', collection: 'exhibition', base: 3, field: 'credit', label: 'Picture credit' });
  const now = await w.copy(c.id, 'jo');
  assert.equal(now.digest, c.digest);
  assert.equal(now.fields!.find(f => f.id === 'credit')!.label, 'Picture credit');
});
