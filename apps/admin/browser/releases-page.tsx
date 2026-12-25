import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import { schema, served } from '../example/fixture.ts';
import { ReleaseList, ReleaseScreen, ReleaseSession, ReviewChanges, type Candidate, type Change, type Comparison, type FreezeResult, type PastRelease, type ReleaseGateway, type WaitingCopy } from '../src/index.ts';

/** For releases.check.ts only. The real screens with answers a test sets. Everything is in this page’s memory. */
const destination = { id: 'test', label: 'Test site', url: '' };
const past = (n: number, more: Partial<PastRelease> = {}): PastRelease => ({ releaseId: `t-${n}`, generation: n, by: 'Kit', at: '2026-12-24T09:00:00Z', note: '', current: false, otherDesign: false, removes: [], ...more });
const world = {
  design: 'd2' as string | null,
  releases: [past(3, { current: true }), past(2, { otherDesign: true, note: 'Second' }), past(1, { removes: [{ path: '/exhibitions/banks', label: 'Banks' }] })] as PastRelease[] | null,
  copies: [{ candidateId: 'c-7', preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: 'Please look', changes: 2, approved: false, mayApprove: true }] as WaitingCopy[],
  answer: { status: 'frozen', candidateId: 'c-9' } as FreezeResult | 'lost' | 'slow',
  operation: { status: 'applied', candidateId: 'c-9' } as Awaited<ReturnType<ReleaseGateway['operation']>>,
  sent: [] as unknown[], went: '',
  /** The answer to a copy that was asked for waits for this. */
  until: null as Promise<void> | null,
  /** Holds back the next list, once for each number of milliseconds. Below zero, it fails after them. */
  slow: [] as number[],
  copy: { id: 'c-7', digest: 'sha256:0', destination, base: { releaseId: 't-2', generation: 2 }, serving: { releaseId: 't-3', generation: 3 }, preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: '', policyVersion: 'p1',
    included: [{ recordId: 'tides', recordTitle: 'Tides', fieldId: 'opens', before: '2027-02-05', after: '2027-02-12', differsFromDraft: false }], leftOut: [], pages: [], removes: [], design: { before: 'd1', after: 'd2' },
    approval: null, blockers: [], activation: null, may: { approve: true, publish: true } } as Candidate,
  /** The changes at `?rows`. */
  rows: [{ recordId: 'tides', recordTitle: 'Tides', fieldId: 'opens', live: '2027-02-05', draft: '2027-02-12' }, { recordId: 'tides', recordTitle: 'Tides', fieldId: 'closes', live: '2027-04-04', draft: '2027-04-11' }] as Comparison['differences'],
  asked: 0, kept: null as string | null, again: null as unknown,
};
Object.assign(window, { world, past });
/** What the server answers, or how it fails to. */
const answer = () => { if (world.answer === 'lost') throw new Error('lost'); if (world.answer === 'slow') throw Object.assign(new Error('slow'), { status: 503, why: 'slow' }); return world.answer; };
const reply = async (r: unknown): Promise<FreezeResult> => { world.sent.push(structuredClone(r)); await world.until; return answer(); };
const compare = async (): Promise<Comparison> => ({ destination, serving: { releaseId: 't-3', generation: 3 }, blockers: [], differences: [], records: { tides: served.tides! }, ...(world.design ? { design: { live: 'd1', next: world.design } } : {}), ...(location.search === '?review-alone' ? { alone: true as const } : {}) });
const gateway = { compare, freeze: reply, restore: reply, operation: async () => { world.asked++; return world.operation; }, candidate: async () => ({ status: 'ok', candidate: structuredClone(world.copy) }),
  releases: async () => { const said = world.releases, wait = world.slow.shift(); if (wait) await new Promise(r => setTimeout(r, Math.abs(wait))); if (wait && wait < 0) throw new Error('no answer'); return said; }, waiting: async () => world.releases && world.copies } as unknown as ReleaseGateway & Parameters<typeof ReleaseList>[0]['gateway'];
const went = (id: string) => { world.went = id; };

const copy = new ReleaseSession({ candidateId: 'c-7', gateway, recovery: { load: () => world.kept, store: (_k, v) => { world.kept = v; }, clear: () => { world.kept = null; } } });
Object.assign(window, { copy });
if (location.search.startsWith('?copy')) void copy.open();
const differs = async (): Promise<Comparison> => ({ ...await compare(), differences: [{ recordId: 'tides', recordTitle: 'Tides', fieldId: 'opens', live: '2027-02-05', draft: '2027-02-12' }] });
/** An owner’s own collection, and a field added since the screen was opened. The site calls them Maker, Full name and Made by. */
const linked = async (): Promise<Comparison> => ({ destination, serving: { releaseId: 't-3', generation: 3 }, blockers: [], records: { tides: served.tides!, 'e-1': { 'full-name': null } }, names: { maker: { 'e-1': 'Iris Calloway' } },
  fields: [{ id: 'maker', label: 'Made by', type: 'choice', options: [] }, { id: 'full-name', label: 'Full name', type: 'text' }],
  differences: [{ recordId: 'e-1', recordTitle: 'Iris Calloway', kind: 'Maker', fieldId: 'full-name', live: null, draft: 'Iris Calloway' }, { recordId: 'tides', recordTitle: 'Tides', fieldId: 'maker', live: null, draft: 'e-1' }] });
const renamed = async (): Promise<Comparison> => { const c = await linked(); return { ...c, differences: [{ ...c.differences[0]!, live: 'Iris Calloway', draft: 'Iris Galloway' }] }; };

function Harness() {
  const [revision, setRevision] = useState(1);
  Object.assign(window, { again: () => setRevision(r => r + 1) });
  return <div className="wb-app" style={{ display: 'block' }}><main style={{ height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>{location.search.startsWith('?copy')
    ? <ReleaseScreen session={copy} schema={schema} preview={{ pages: () => [], render: async () => ({ html: '', occurrences: [] }), showing: async () => [] }} back={{ label: 'Back', href: '#' }}
      {...(location.search === '?copy' ? { onRebuild: (changes: Change[], design: string | undefined) => { world.again = { changes, design }; } } : {})} />
    : location.search === '?linked' ? <ReviewChanges recordId="tides" destinationId="test" schema={schema} gateway={{ ...gateway, compare: linked }} initial={[{ recordId: 'tides', fieldId: 'maker' }]} unsettled={{}} draftRevision={revision} back={{ label: 'Back', href: '#' }} onFrozen={went} />
    : location.search === '?rows' ? <ReviewChanges recordId="tides" destinationId="test" schema={schema} gateway={{ ...gateway, compare: async () => { const said = { ...await compare(), differences: world.rows }, wait = world.slow.shift(); if (wait) await new Promise(r => setTimeout(r, wait)); return said; } }} unsettled={{}} draftRevision={revision} back={{ label: 'Back', href: '#' }} onFrozen={went} />
    : location.search === '?renamed' ? <ReviewChanges recordId="tides" destinationId="test" schema={schema} gateway={{ ...gateway, compare: renamed }} initial={[]} unsettled={{}} draftRevision={revision} back={{ label: 'Back', href: '#' }} onFrozen={went} />
    : location.search === '?again' ? <ReviewChanges recordId="tides" destinationId="test" schema={schema} gateway={{ ...gateway, compare: differs }} initial={[{ recordId: 'tides', fieldId: 'opens' }]} initialDesign="d2" unsettled={{ tides: { closes: 'unsaved' } }} draftRevision={revision} back={{ label: 'Back', href: '#' }} onFrozen={went} />
    : location.search.startsWith('?review')
    ? <ReviewChanges recordId="tides" destinationId="test" schema={schema} gateway={gateway} initial={[]} unsettled={{}} draftRevision={revision} back={{ label: 'Back', href: '#' }} onFrozen={went} />
    : <ReleaseList destination={destination} gateway={gateway} mayPrepare={location.search !== '?reader'} onFrozen={went} />}</main></div>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
