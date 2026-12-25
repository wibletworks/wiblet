import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schema, served } from '../example/fixture.ts';
import { carry, compose, type Pick } from '../src/compose.ts';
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
test('a new page design is enough by itself', () => assert.deepEqual(compose({ comparison, picks: {}, schema, unsettled: {}, design: true }).problems, []));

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
  assert.equal(run({ 'tides.opens': { value: '2027-02-19', decided: 't-2' } }, { differences }).changes[0]!.replaces, 't-2', 'the server is told which one');
  const later = [{ ...differences[0]!, live: '2027-02-13', corrected: { releaseId: 't-3' } }];
  assert.match(messages(run({ 'tides.opens': { value: '2027-02-19', decided: 't-2' } }, { differences: later })), /^Opens was corrected on .+ in t-3.*Choose which/, 'a choice about one correction says nothing about the next');
});

test('dates are checked against what will actually be served', () => {
  assert.match(messages(run({ 'tides.opens': { value: '2027-05-01' } })), /Closes.*before/);
});

test('a value that is already live isn’t a change', () => {
  assert.match(messages(run({ 'tides.opens': { value: '2027-02-05' } })), /already/);
});

const withDraft = (draft: string): Comparison => ({ ...comparison, differences: [{ ...comparison.differences[0]!, draft }, comparison.differences[1]!] });

test('a tick on the draft’s value comes off when the draft changes', () => {
  const picks = { 'tides.opens': { value: '2027-02-19' }, 'tides.summary': { value: 'New.' } };
  const r = carry(comparison, withDraft('2027-02-26'), picks, {});
  assert.deepEqual(Object.keys(r.picks), ['tides.summary']);
  assert.deepEqual(r.untick.map(d => d.fieldId), ['opens']);
});

test('a date chosen on purpose stays when the draft changes', () => {
  const picks = { 'tides.opens': { value: '2027-02-12' } };
  assert.deepEqual(carry(comparison, withDraft('2027-02-26'), picks, {}), { picks, untick: [] });
  const typing = { 'tides.opens': { value: '2027-02-19' } };
  assert.deepEqual(carry(comparison, withDraft('2027-02-26'), typing, { 'tides.opens': true }).picks, typing, 'nor is one being typed');
});

test('a tick doesn’t outlive its difference', () => {
  const r = carry(comparison, { ...comparison, differences: [comparison.differences[1]!] }, { 'tides.opens': { value: '2027-02-12' } }, {});
  assert.deepEqual(r.picks, {});
  assert.deepEqual(r.untick.map(d => d.fieldId), ['opens']);
});

test('a field that is put away meanwhile can only be taken off, so a tick from before comes off', () => {
  const [d, ...rest] = comparison.differences, away = { ...comparison, differences: [{ ...d!, draft: null, away: true as const }, ...rest] }, key = 'tides.opens';
  assert.equal(`${d!.recordId}.${d!.fieldId}`, key);
  for (const value of [d!.draft, '2027-05-01']) { const r = carry(comparison, away, { [key]: { value } }, {}); assert.deepEqual([r.picks[key], r.untick.length], [undefined, 1]); }
  assert.deepEqual(carry(away, away, { [key]: { value: null } }, {}).picks[key], { value: null });
  assert.equal(carry(away, comparison, { [key]: { value: null } }, {}).untick.length, 1, 'nor does agreeing to that outlast its being brought back');
  assert.deepEqual(compose({ comparison: away, picks: { [key]: { value: null } }, schema, unsettled: {} }).changes, [{ recordId: 'tides', fieldId: 'opens', value: null, away: true }]);
});
