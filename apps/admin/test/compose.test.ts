import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schema, served } from '../example/fixture.ts';
import { compose, type Pick } from '../src/compose.ts';
import type { Comparison } from '../src/release-contracts.ts';

const comparison: Comparison = {
  destination: { id: 'test', label: 'Test site', url: '' }, serving: { releaseId: 't-1', generation: 1 }, blockers: [], records: { tides: served.tides! },
  differences: [
    { recordId: 'tides', recordTitle: 'Tides', fieldId: 'opens', live: '2027-02-05', draft: '2027-02-19', changedBy: 'Ana' },
    { recordId: 'tides', recordTitle: 'Tides', fieldId: 'summary', live: 'Old.', draft: 'New.' },
  ],
};
const run = (picks: { [key: string]: Pick }, more: Partial<Comparison> = {}, unsettled: { [f: string]: 'unsaved' | 'conflict' } = {}) =>
  compose({ comparison: { ...comparison, ...more }, picks, schema, unsettled: { tides: unsettled } });
const messages = (r: ReturnType<typeof run>) => r.problems.map(p => p.message).join(' ');

test('only what is ticked goes in, with the value shown', () => {
  const r = run({ 'tides.opens': { value: '2027-02-12' } });
  assert.deepEqual(r.changes, [{ recordId: 'tides', fieldId: 'opens', value: '2027-02-12' }]);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.leftOut.map(d => d.fieldId), ['summary']);
});

test('nothing ticked is not a release', () => assert.match(messages(run({})), /Choose at least one/));

test('unsent or conflicting work stops only the field it is on', () => {
  const picks = { 'tides.opens': { value: '2027-02-12' } };
  assert.deepEqual(run(picks, {}, { summary: 'unsaved' }).problems, []);
  assert.match(messages(run(picks, {}, { opens: 'unsaved' })), /Opens isn’t saved/);
  assert.match(messages(run(picks, {}, { opens: 'conflict' })), /two values for Opens/);
});

test('a blocker stops only a change to its own field', () => {
  const blockers = [{ id: 'q', recordId: 'tides', fieldId: 'summary', message: 'Which order?' }];
  assert.deepEqual(run({ 'tides.opens': { value: '2027-02-12' } }, { blockers }).problems, []);
  assert.match(messages(run({ 'tides.summary': { value: 'New.' } }, { blockers })), /Which order/);
});

test('a draft value older than a live correction needs a decision', () => {
  const differences = [{ ...comparison.differences[0]!, live: '2027-02-12', corrected: { releaseId: 't-2' } }];
  assert.match(messages(run({ 'tides.opens': { value: '2027-02-19' } }, { differences })), /Choose which/);
  assert.deepEqual(run({ 'tides.opens': { value: '2027-02-19', decided: 't-2' } }, { differences }).problems, []);
  const later = [{ ...differences[0]!, live: '2027-02-13', corrected: { releaseId: 't-3' } }];
  assert.match(messages(run({ 'tides.opens': { value: '2027-02-19', decided: 't-2' } }, { differences: later })), /corrected in t-3.*Choose which/, 'a choice about one correction says nothing about the next');
});

test('dates are checked against what will actually be served', () => {
  assert.match(messages(run({ 'tides.opens': { value: '2027-05-01' } })), /Closes.*before/);
});

test('a value that is already live isn’t a change', () => {
  assert.match(messages(run({ 'tides.opens': { value: '2027-02-05' } })), /already/);
});
