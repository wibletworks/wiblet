import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { schema, served } from '../example/fixture.ts';
import { compose } from '../src/compose.ts';
import { DraftLine, ReleaseScreen, ReleaseSession, type Candidate, type Comparison, type Difference, type ReleaseGateway, type SessionState } from '../src/index.ts';
import { entryName, valueName } from '../src/release-status.ts';

// An entry that only others show, such as someone an exhibition links to. The site says what it is called: here a Maker with a Full name.
const kind = 'Maker', name = { id: 'full-name', label: 'Full name', type: 'text' as const }, by = { id: 'maker', label: 'Made by', type: 'choice' as const, options: [] };
const destination = { id: 'test', label: 'Test site', url: '' };

test('an entry goes by what the site calls it, and one with pages by its title', () => {
  assert.deepEqual([entryName({ recordTitle: 'Iris Calloway', kind }), entryName({ recordTitle: 'Tides' })], ['Maker: Iris Calloway', 'Tides']);
  assert.deepEqual([valueName({ recordTitle: 'Iris Calloway', kind }, 'Full name'), valueName({ recordTitle: 'Tides' }, 'Opens')], ['Maker: Iris Calloway, Full name', 'Tides: Opens']);
});

/** The screen for a copy as text, with a space between its parts. */
async function screen(more: Partial<Candidate>): Promise<string> {
  const candidate = { id: 'c-7', digest: 'sha256:0', destination, base: { releaseId: 't-2', generation: 2 }, serving: { releaseId: 't-2', generation: 2 }, preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: '', policyVersion: 'p1',
    included: [], leftOut: [], pages: [], approval: null, blockers: [], activation: null, may: { approve: true, publish: true }, ...more } as Candidate;
  const session = new ReleaseSession({ candidateId: 'c-7', gateway: { candidate: async () => ({ status: 'ok', candidate }) } as unknown as ReleaseGateway });
  await session.open();
  (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: false });
  return renderToStaticMarkup(<ReleaseScreen session={session} schema={schema} preview={{ pages: () => [], render: async () => ({ html: '', occurrences: [] }), showing: async () => [] }} back={{ label: 'Back', href: '#' }} />)
    .replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '’').replace(/\s+/g, ' ');
}

test('a copy says what changes in it, with fields and entries the screen was opened without', async () => {
  const text = await screen({ fields: [by, name], names: { maker: { 'e-1': 'Iris Galloway' } },
    included: [{ recordId: 'tides', recordTitle: 'Tides', fieldId: 'maker', before: null, after: 'e-1', differsFromDraft: false }, { recordId: 'e-1', recordTitle: 'Iris Calloway', kind, fieldId: 'full-name', before: 'Iris Calloway', after: 'Iris Galloway', differsFromDraft: false }],
    leftOut: [{ recordId: 'e-2', recordTitle: 'Oona Blyth', kind, fieldId: 'full-name', changedBy: 'Ana' }] });
  assert.match(text, /Tides: Made by Empty Iris Galloway/);
  assert.match(text, /Maker: Iris Calloway, Full name Iris Calloway Iris Galloway/);
  assert.match(text, /Left out 1 other draft change is left out, and still in the draft\. Maker: Oona Blyth, Full name by Ana/);
  assert.doesNotMatch(text, /artist|e-1|e-2|rewritten|can’t show/i);
});

const link: Difference = { recordId: 'tides', recordTitle: 'Tides', fieldId: 'maker', live: null, draft: 'e-1' }, own: Difference = { recordId: 'e-1', recordTitle: 'Iris Calloway', kind, fieldId: 'full-name', live: null, draft: 'Iris Calloway' };
const comparison: Comparison = { destination, serving: { releaseId: 't-1', generation: 1 }, blockers: [], records: { tides: served.tides!, 'e-1': { 'full-name': null } }, differences: [link, own] };
const run = (picked: Difference[], differences = [link, own]) => compose({ comparison: { ...comparison, differences }, picks: Object.fromEntries(picked.map(d => [`${d.recordId}.${d.fieldId}`, { value: d.draft }])), schema: { ...schema, fields: [...schema.fields, by, name] }, unsettled: {} }).problems;

test('a link to something that isn’t out yet asks for its name before anything is sent', () => {
  assert.deepEqual(run([link]), [{ key: 'tides.maker', message: 'Iris Calloway isn’t on Test site yet. Tick that name too, or leave Made by out.' }]);
  assert.deepEqual(run([link, own]), []);
  assert.deepEqual(run([link], [link, { ...own, live: 'Iris Calloway', draft: 'Iris Galloway' }]), [], 'one that is out keeps the name it has there');
});

test('a field that never goes out isn’t counted as different from what is served', () => {
  const state = { phase: 'saved', revision: 3, body: { 'full-name': 'Iris Galloway', 'born-in': 'Somewhere' }, unsaved: [], conflicts: {}, unsure: {}, typed: {}, issues: {}, lost: {} } as unknown as SessionState;
  const line = (body: { [f: string]: string }) => renderToStaticMarkup(<DraftLine state={state} served={[{ destination, releaseId: 't-3', activatedAt: '2026-12-24T10:00:00Z', check: 'matched', body }]} />);
  assert.match(line({ 'full-name': 'Iris Calloway' }), /1 field differs from Test site/);
  assert.doesNotMatch(line({ 'full-name': 'Iris Galloway' }), /differ/);
});
