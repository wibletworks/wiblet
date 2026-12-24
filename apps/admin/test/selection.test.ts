import { test } from 'node:test';
import assert from 'node:assert/strict';
import { served } from '../example/fixture.ts';
import { allPartners, include, missingNames, ownWork, partners } from '../src/selection.ts';
import type { Comparison, Difference } from '../src/release-contracts.ts';

const of = (fieldId: string, draft: string, more: Partial<Difference> = {}): Difference => ({ recordId: 'tides', recordTitle: 'Tides', fieldId, live: null, draft, mine: true, ...more });
const about = (differences: Difference[], more: Partial<Comparison> = {}): Comparison => ({ destination: { id: 'test', label: 'Test site', url: '' }, serving: { releaseId: 't-1', generation: 1 }, blockers: [], records: { tides: served.tides! }, differences, ...more });
const link = of('artist', 'e-1'), name: Difference = { ...of('name', 'Iris Calloway', { kind: 'Artist' }), recordId: 'e-1', recordTitle: 'Iris Calloway' };

test('including everything ticks each change once, and keeps a value already chosen', () => {
  const rows = [of('opens', '2027-02-19'), of('summary', 'New.', { mine: undefined, others: ['Ana'] } as Partial<Difference>)];
  assert.deepEqual(include({ comparison: about(rows), unsettled: {} }, { 'tides.opens': { value: '2027-02-12' } }, rows), { 'tides.opens': { value: '2027-02-12' }, 'tides.summary': { value: 'New.' } });
});

test('what needs a look of its own is never swept in', () => {
  const rows = [of('title', 'Tides'), of('credit', 'Kit'), of('opens', '2027-02-19', { corrected: { releaseId: 't-2' } }), of('cover', 'x'), of('summary', 'New.')];
  const given = { comparison: about(rows, { blockers: [{ id: 'b', recordId: 'tides', fieldId: 'credit', message: 'No place for this.' }] }), unsettled: { tides: { cover: 'conflict' as const, summary: 'unsaved' as const } } };
  assert.deepEqual(Object.keys(include(given, {}, rows)), ['tides.title']);
});

test('a change is somebody else’s unless the server says it is one’s own', () => {
  const unsaid = { mine: undefined } as Partial<Difference>;
  assert.deepEqual([of('a', ''), of('b', '', { ...unsaid, others: ['Ana', 'Tom'], changedBy: 'Jo' }), of('c', '', { ...unsaid, changedBy: 'Tom' }), of('d', '', unsaid)].map(partners), [[], ['Ana', 'Tom'], ['Tom'], ['someone']]);
  assert.deepEqual(allPartners([of('b', '', { ...unsaid, others: ['Ana', 'Tom'] }), of('c', '', { ...unsaid, others: ['Tom'] })]), ['Ana', 'Tom']);
});

test('a link to an entry that isn’t out yet names what is missing, until it is ticked too', () => {
  const comparison = about([link, name]), given = { comparison, unsettled: {} };
  assert.deepEqual(missingNames(given, {}), []);
  assert.deepEqual(missingNames(given, { 'tides.artist': { value: 'e-1' } }), [name]);
  assert.deepEqual(missingNames(given, { 'tides.artist': { value: 'e-1' }, 'e-1.name': { value: 'Iris Calloway' } }), []);
  assert.deepEqual(missingNames({ comparison: about([link, { ...name, live: 'Iris C.' }]), unsettled: {} }, { 'tides.artist': { value: 'e-1' } }), [], 'one that is out keeps the name it has');
});

test('someone’s own work is ticked for them, and nobody else’s', () => {
  const theirs = { mine: undefined, others: ['Ana'] } as Partial<Difference>, unknown = { mine: undefined } as Partial<Difference>;
  const rows = [of('title', 'Tides'), link, name, of('summary', 'Half a sente', theirs), of('cover', 'x', unknown), of('opens', '2027-02-19', { corrected: { releaseId: 't-2' } }), { ...of('title', 'Banks'), recordId: 'banks' }];
  assert.deepEqual(Object.keys(ownWork({ comparison: about(rows), unsettled: {} }, 'tides')).sort(), ['e-1.name', 'tides.artist', 'tides.title']);
  // A name someone else wrote is asked about. It isn’t theirs to send without looking.
  const written = rows.map(d => d === name ? { ...name, ...theirs } as Difference : d);
  assert.deepEqual(Object.keys(ownWork({ comparison: about(written), unsettled: {} }, 'tides')), ['tides.title', 'tides.artist']);
});
