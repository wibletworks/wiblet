import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import { schema, served } from '../example/fixture.ts';
import { ReleaseList, ReviewChanges, type Comparison, type FreezeResult, type PastRelease, type ReleaseGateway, type WaitingCopy } from '../src/index.ts';

/** For releases.check.ts only. The real screens with answers a test sets. Everything is in this page’s memory. */
const destination = { id: 'test', label: 'Test site', url: '' };
const past = (n: number, more: Partial<PastRelease> = {}): PastRelease => ({ releaseId: `t-${n}`, generation: n, by: 'Kit', at: '2026-12-24T09:00:00Z', note: '', current: false, otherDesign: false, removes: [], ...more });
const world = {
  design: 'd2' as string | null,
  releases: [past(3, { current: true }), past(2, { otherDesign: true, note: 'Second' }), past(1, { removes: [{ path: '/exhibitions/banks', label: 'Banks' }] })] as PastRelease[] | null,
  copies: [{ candidateId: 'c-7', preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: 'Please look', changes: 2, approved: false }] as WaitingCopy[],
  answer: { status: 'frozen', candidateId: 'c-9' } as FreezeResult | 'lost',
  operation: { status: 'applied', candidateId: 'c-9' } as Awaited<ReturnType<ReleaseGateway['operation']>>,
  sent: [] as unknown[], went: '',
};
Object.assign(window, { world, past });
const reply = async (r: unknown): Promise<FreezeResult> => { world.sent.push(structuredClone(r)); if (world.answer === 'lost') throw new Error('lost'); return world.answer; };
const compare = async (): Promise<Comparison> => ({ destination, serving: { releaseId: 't-3', generation: 3 }, blockers: [], differences: [], records: { tides: served.tides! }, ...(world.design ? { design: { live: 'd1', next: world.design } } : {}) });
const gateway = { compare, freeze: reply, restore: reply, operation: async () => world.operation, releases: async () => world.releases, waiting: async () => world.releases && world.copies } as unknown as ReleaseGateway & Parameters<typeof ReleaseList>[0]['gateway'];
const went = (id: string) => { world.went = id; };

function Harness() {
  const [revision, setRevision] = useState(1);
  Object.assign(window, { again: () => setRevision(r => r + 1) });
  return <div className="wb-app" style={{ display: 'block' }}><main style={{ height: '100vh', overflow: 'auto' }}>{location.search === '?review'
    ? <ReviewChanges recordId="tides" destinationId="test" schema={schema} gateway={gateway} initial={[]} unsettled={{}} draftRevision={revision} back={{ label: 'Back', href: '#' }} onFrozen={went} />
    : <ReleaseList destination={destination} gateway={gateway} mayPrepare={location.search !== '?reader'} onFrozen={went} />}</main></div>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
