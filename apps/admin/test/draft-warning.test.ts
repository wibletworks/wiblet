import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftWarning } from '../src/ui/FieldSheet.tsx';
import type { RecordSchema } from '../src/index.ts';

test('a date before its partner is described with that field’s own label', () => {
  const schema = { fields: [
    { id: 'from', label: 'Bookings start', type: 'date' },
    { id: 'to', label: 'Bookings end', type: 'date', notBefore: 'from' },
  ] } as unknown as RecordSchema;
  assert.match(draftWarning(schema.fields[1]!, { from: '2027-02-12', to: '2027-02-01' }, schema)!, /before Bookings start, .*12 Feb 2027/);
  assert.equal(draftWarning(schema.fields[1]!, { from: '2027-02-12', to: '2027-02-12' }, schema), null);
});

test('an image is worth describing only while it can be shown', () => {
  const schema = { fields: [{ id: 'cover', label: 'Cover image', type: 'image', options: [{ value: 'sea', label: 'sea.svg', src: 'data:,' }] }] } as unknown as RecordSchema;
  const warn = (cover: { asset: string; alt?: string } | null) => draftWarning(schema.fields[0]!, { cover }, schema);
  assert.match(warn({ asset: 'sea' })!, /Describe this image/);
  for (const quiet of [null, { asset: 'sea', alt: 'Water.' }, { asset: 'gone' }]) assert.equal(warn(quiet), null);
});
