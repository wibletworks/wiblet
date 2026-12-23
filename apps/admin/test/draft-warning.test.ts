import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftWarning, showValue } from '../src/ui/FieldSheet.tsx';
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

test('a choice we can’t find is never said to be empty, removed or forbidden, because we may only not know yet', () => {
  assert.equal(showValue({ id: 'artist', label: 'Artist', type: 'choice', options: [] }, 'alex'), 'A choice we can’t show');
  const cover = { id: 'cover', label: 'Cover image', type: 'image' as const, options: [] };
  assert.equal(showValue(cover, { asset: 'sea', alt: 'Water.' }), 'An image we can’t show, described as “Water.”');
  assert.match(showValue(cover, { alt: 'Water.' }), /^No image/);
});
