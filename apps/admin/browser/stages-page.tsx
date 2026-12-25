import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/connected.css';
import { schema, served } from '../example/fixture.ts';
import { ReleaseArea } from '../connected/release-area.tsx';
import { inOrder, releaseRoute, usual } from '../connected/places.ts';
import type { Line, Place, Releases } from '../connected/release-connection.ts';
import { Shell, type Between, type BringLine, type BringRequest, type Candidate, type Comparison, type ReleaseGateway, type FreezeResult, type PastRelease, type RecoveryStore, type WaitingCopy } from '../src/index.ts';

/** For stages.check.ts only. The real screens for three stages, with answers a test sets. Everything is in this page’s memory. */
const at = (id: string, label: string, more: Partial<Place> = {}): Place => ({ id, label, url: `http://${id}.example.test`, may: ['prepare', 'approve', 'publish'], private: id !== 'production', ...more });
const change = (fieldId: string, live: string, draft: string): Comparison['differences'][number] => ({ recordId: 'tides', recordTitle: 'Tides', fieldId, live, draft, mine: true });
/** The newest first. The letter says which stage. */
const past = (letter: string, n: number, more: Partial<PastRelease> = {}): PastRelease => ({ releaseId: `${letter}-${n}`, generation: n, by: 'Kit', at: '2026-12-24T09:00:00Z', note: '', current: false, otherDesign: false, removes: [], check: 'matched', ...more });
const line = (fieldId: string, source: string, target: string, take: BringLine['take'], more: Partial<BringLine> = {}): BringLine => ({ recordId: 'tides', recordTitle: 'Tides', fieldId, source, target, take, ...more });
const world = {
  /** As the server lists them: the first is what a screen that knows one stage shows. */
  places: [at('test', 'Test site'), at('dev', 'Development'), at('production', 'Production')],
  differences: { dev: [change('opens', '2027-02-05', '2027-02-12')], test: [change('opens', '2027-02-05', '2027-02-12'), change('closes', '2027-04-04', '2027-04-11')], production: [change('opens', '2027-02-05', '2027-02-12'), change('closes', '2027-04-04', '2027-04-11'), change('title', 'Tide', 'Tides')] } as { [place: string]: Comparison['differences'] },
  /** Null for someone who may not see it. */
  history: { dev: [], test: [past('t', 4, { current: true }), past('t', 3)], production: [past('p', 11, { current: true }), past('p', 10, { check: 'failed' })] } as { [place: string]: PastRelease[] | null },
  waits: { test: [{ candidateId: 'c-7', preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: '', changes: 2, approved: false }] } as { [place: string]: WaitingCopy[] },
  /** What `between` says beside the two stages, by “from>to”. Null for someone who may not see both. */
  between: { 'test>production': { goes: [line('title', 'Tides', 'Tide', 'source')], kept: [line('opens', '2027-02-05', '2027-02-12', 'target', { since: 'p-11' })], choose: [line('closes', '2027-04-11', '2027-04-18', null, { since: 'p-11' })], base: ['p-10'] } } as { [pair: string]: Partial<Between> | null },
  /** The choices each question about two stages came with. */
  chosen: [] as unknown[],
  /** What an open copy is. Null for one that isn’t there. */
  copy: null as Candidate | null,
  /** What a whole copy is shown at, or null if it can’t be. */
  preview: { url: `${location.origin}/whole`, until: '2026-12-24T11:00:00Z' } as { url: string; until: string } | null,
  operation: { status: 'unknown' } as Awaited<ReturnType<ReleaseGateway['operation']>>,
  alone: false, answer: { status: 'frozen', candidateId: 'c-9' } as FreezeResult | 'lost' | 'slow',
  /** How long the next answers of one kind take, in milliseconds. Below zero, it fails after them. */
  slow: {} as { [ask: string]: number[] }, asked: [] as [string, unknown][],
  /** What fails until it is taken out: a kind of question, or that and what it is about. */
  down: [] as string[],
  /** The most questions of one kind that were out at once. */
  most: {} as { [ask: string]: number },
};
/** A copy for one of them, made from what it serves now. */
const copy = (id: string, more: Partial<Candidate> = {}): Candidate => ({ id: 'c-9', digest: 'sha256:9', destination: place(id), base: serving(id), serving: serving(id), preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: '', policyVersion: 'p1', included: [], leftOut: [], pages: [{ path: '/exhibitions/tides', label: 'Tides' }], approval: null, blockers: [], activation: null, may: { approve: true, publish: true }, ...more });
Object.assign(window, { past, line, copy, place, serving, world });
function serving(id: string) { const live = world.history[id]?.find(r => r.current); return live ? { releaseId: live.releaseId, generation: live.generation } : { releaseId: `${id[0]}-0`, generation: 0 }; }
function place(id: string) { const { id: _, label, url } = world.places.find(p => p.id === id)!; return { id, label, url }; }
const out: { [ask: string]: number } = {};
/** Notes what was asked and waits as long as the test says, before the answer is made. */
async function ask(name: string, about: unknown) {
  world.asked.push([name, structuredClone(about)]);
  world.most[name] = Math.max(world.most[name] ?? 0, out[name] = (out[name] ?? 0) + 1);
  const wait = world.slow[name]?.shift(), down = world.down.some(d => d === name || d === `${name} ${about}`);
  await new Promise(r => setTimeout(r, Math.abs(wait ?? 0)));
  out[name]!--;
  if (down || wait && wait < 0) throw new Error('no answer');
}
/** What the server answers, or how it fails to. */
const answer = () => { if (world.answer === 'lost') throw new Error('lost'); if (world.answer === 'slow') throw Object.assign(new Error('slow'), { status: 503, why: 'slow' }); return world.answer; };
const releases = {
  async compare({ destinationId }: { destinationId: string }): Promise<Comparison> {
    await ask('compare', destinationId);
    return { destination: place(destinationId), serving: serving(destinationId), differences: world.differences[destinationId]!, blockers: [], records: { tides: served.tides! }, ...(world.alone ? { alone: true } : {}) };
  },
  async freeze(request: unknown) { await ask('freeze', request); return answer(); },
  async operation(id: string) { await ask('operation', id); return world.operation; },
  async preview(request: unknown) { await ask('preview', request); return world.preview; },
  async endPreview(request: unknown) { await ask('end-preview', request); },
  async approve(request: unknown) { await ask('approve', request); answer(); if (world.copy) { const { together: _, ...copy } = world.copy; world.copy = { ...copy, approval: { by: 'Kit', at: '2026-12-24T11:00:00Z' } }; } return { status: 'applied' }; },
  async releases(id: string) { const said = world.history[id]!; await ask('releases', id); return said; },
  async waiting(id: string) { return world.history[id] && (world.waits[id] ?? []); },
  async bring(request: BringRequest) { await ask('bring', request); return answer(); },
  async between({ from, to, ...chosen }: { from: string; to: string }): Promise<Between | null> {
    world.chosen.push(chosen);
    const said = world.between[`${from}>${to}`], sides = { from: { ...place(from), ...serving(from) }, to: { ...place(to), ...serving(to) } };
    await ask('between', `${from}>${to}`);
    return said === null ? null : { ...sides, base: [], goes: [], kept: [], choose: [], exact: false, nothing: !said, drops: [], removes: [], wrong: [], ...said };
  },
  async served() { return []; },
  async candidate(id: string) { await ask('candidate', id); return world.copy ? { status: 'ok', candidate: { ...structuredClone(world.copy), id } } : { status: 'missing' }; },
  async page() { return '<h1>Tides</h1>'; },
} as unknown as Releases;

const kept = new Map<string, string>();
const keep = (name: string): RecoveryStore => ({ load: id => kept.get(`${name}:${id}`) ?? null, store: (id, v) => { kept.set(`${name}:${id}`, v); }, clear: id => { kept.delete(`${name}:${id}`); } });
Object.assign(window, { kept });
const tab: Line = { request: async () => { throw new Error('nothing is asked this way'); }, keep, keptIn: () => [] };

function Page() {
  const [hash, setHash] = useState(location.hash || '#/changes'), [last, setLast] = useState(() => tab.keep('place').load('changes')), [, again] = useState(0);
  useEffect(() => { const go = () => setHash(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  Object.assign(window, { again: () => again(n => n + 1) });
  const places = inOrder(world.places), route = releaseRoute(hash);
  const frame = (content: React.ReactNode, status: React.ReactNode) => <Shell site={{ name: 'Alder Street', address: 'Invented' }} person={{ role: 'jo@example.test' }} status={status} sections={[{ items: [{ label: 'Changes', href: '#/changes' }, { label: 'Releases', href: '#/releases' }] }]}>{content}</Shell>;
  return route ? <ReleaseArea route={route} releases={releases} line={tab} places={places} place={usual(places, last)!} onPlace={id => { setLast(id); tab.keep('place').store('changes', id); }} schema={schema}
    own={id => ({ path: `/exhibitions/${id}`, label: 'Exhibition page' })} title={() => 'Tides'} frame={frame}
    open={id => ({ gateway: { read: async () => ({ status: 'ok', draft: { draftId: id, revision: 3, body: { ...served.tides!, opens: '2027-02-12' }, readOnly: [] } }), save: async () => ({ status: 'denied' }) }, recovery: keep('draft') })} /> : frame(<h1>Elsewhere</h1>, null);
}
createRoot(document.getElementById('root')!).render(<Page />);
