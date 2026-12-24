import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftWarning } from '../src/ui/FieldSheet.tsx';
import { comparisonNote, showValue } from '../src/values.ts';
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

test('two values that can’t be named or told apart are never passed off as a choice between them', () => {
  const field = { id: 'cover', label: 'Cover image', type: 'image' as const, options: [{ value: 'sea', label: 'sea.svg', src: 'data:,' }, { value: 'sea-2', label: 'sea.svg', src: 'data:,' }] };
  const none = { ...field, options: [] }, mine = { asset: 'sea' }, theirs = { asset: 'red', alt: '' };
  const said = (f: typeof field, more: object) => comparisonNote(f, { mine, theirs, by: 'Kit', kept: true, ...more });
  const later = 'Kit’s is in the draft and yours is kept in this tab, so you can choose later.', alike = 'Nothing here tells yours and Kit’s apart.';
  assert.equal(said(none, { phase: 'failed' })!.text, `Can’t show either of these now. The server didn’t answer. ${alike} ${later}`);
  assert.equal(said(field, { phase: 'failed' })!.text, `Can’t show one of these now. The server didn’t answer. ${later}`, 'one has a name, so they do differ');
  assert.equal(said(none, { phase: 'failed', theirs: { asset: 'red', alt: 'Red' } })!.text, `Can’t show either of these now. The server didn’t answer. ${later}`, 'a description tells them apart');
  assert.equal(said(none, { phase: 'reading' })!.text, `Reading what these are… ${alike} ${later}`);
  for (const phase of ['ready', 'denied', undefined]) assert.deepEqual(said(none, { phase }), { text: `Can’t show either of these. It may have been removed, or isn’t available to you. ${alike} ${later}`, unnamed: true, retry: false }, String(phase));
  assert.deepEqual(said(field, { phase: 'ready', theirs: { asset: 'sea-2' } }), { text: `${alike} ${later}`, unnamed: false, retry: false }, 'two images with one name');
  assert.equal(said(field, { phase: 'ready', theirs: null }), null);
  assert.equal(comparisonNote(none, { mine, theirs, phase: 'failed', kept: false })!.text, 'Can’t show either of these now. The server didn’t answer. Nothing here tells yours and theirs apart. Theirs is in the draft. Yours is only on this screen, so stay here until you choose.');
  assert.equal(showValue(none, mine), 'An image we can’t show, with no description');
  assert.doesNotMatch(JSON.stringify([said(none, { phase: 'failed' }), showValue(none, theirs)]), /sea|red/);
});
