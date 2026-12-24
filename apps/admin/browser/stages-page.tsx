import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/connected.css';
import { schema, served } from '../example/fixture.ts';
import { ReleaseArea } from '../connected/release-area.tsx';
import { inOrder, releaseRoute, usual } from '../connected/places.ts';
import type { Line, Place, Releases } from '../connected/release-connection.ts';
import { Shell, type Comparison, type FreezeResult, type RecoveryStore } from '../src/index.ts';

/** For stages.check.ts only. The real screens for three stages, with answers a test sets. Everything is in this page’s memory. */
const at = (id: string, label: string, more: Partial<Place> = {}): Place => ({ id, label, url: `http://${id}.example.test`, may: ['prepare', 'approve', 'publish'], private: id !== 'production', ...more });
const change = (fieldId: string, live: string, draft: string): Comparison['differences'][number] => ({ recordId: 'tides', recordTitle: 'Tides', fieldId, live, draft, mine: true });
const world = {
  /** As the server lists them: the first is what a screen that knows one stage shows. */
  places: [at('test', 'Test site'), at('dev', 'Development'), at('production', 'Production')],
  differences: { dev: [change('opens', '2027-02-05', '2027-02-12')], test: [change('opens', '2027-02-05', '2027-02-12'), change('closes', '2027-04-04', '2027-04-11')], production: [change('opens', '2027-02-05', '2027-02-12'), change('closes', '2027-04-04', '2027-04-11'), change('title', 'Tide', 'Tides')] } as { [place: string]: Comparison['differences'] },
  serving: { dev: { releaseId: 'd-1', generation: 1 }, test: { releaseId: 't-4', generation: 4 }, production: { releaseId: 'p-11', generation: 11 } } as { [place: string]: Comparison['serving'] },
  alone: false, answer: { status: 'frozen', candidateId: 'c-9' } as FreezeResult | 'lost',
  /** How long the next answers of one kind take, in milliseconds. Below zero, it fails after them. */
  slow: {} as { [ask: string]: number[] }, asked: [] as [string, unknown][],
};
Object.assign(window, { world });
const place = (id: string) => { const { id: _, label, url } = world.places.find(p => p.id === id)!; return { id, label, url }; };
/** Notes what was asked and waits as long as the test says, before the answer is made. */
async function ask(name: string, about: unknown) {
  world.asked.push([name, structuredClone(about)]);
  const wait = world.slow[name]?.shift();
  if (wait) await new Promise(r => setTimeout(r, Math.abs(wait)));
  if (wait && wait < 0) throw new Error('no answer');
}
const releases = {
  async compare({ destinationId }: { destinationId: string }): Promise<Comparison> {
    await ask('compare', destinationId);
    return { destination: place(destinationId), serving: world.serving[destinationId]!, differences: world.differences[destinationId]!, blockers: [], records: { tides: served.tides! }, ...(world.alone ? { alone: true } : {}) };
  },
  async freeze(request: unknown) { await ask('freeze', request); if (world.answer === 'lost') throw new Error('lost'); return world.answer; },
  async operation(id: string) { await ask('operation', id); return { status: 'unknown' }; },
  async served() { return []; },
  async candidate() { return { status: 'missing' }; },
} as unknown as Releases;

const kept = new Map<string, string>();
const keep = (name: string): RecoveryStore => ({ load: id => kept.get(`${name}:${id}`) ?? null, store: (id, v) => { kept.set(`${name}:${id}`, v); }, clear: id => { kept.delete(`${name}:${id}`); } });
Object.assign(window, { kept });
const line: Line = { request: async () => { throw new Error('nothing is asked this way'); }, keep, keptIn: () => [] };

function Page() {
  const [hash, setHash] = useState(location.hash || '#/changes'), [last, setLast] = useState(() => line.keep('place').load('changes')), [, again] = useState(0);
  useEffect(() => { const go = () => setHash(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  Object.assign(window, { again: () => again(n => n + 1) });
  const places = inOrder(world.places), route = releaseRoute(hash);
  const frame = (content: React.ReactNode, status: React.ReactNode) => <Shell site={{ name: 'Alder Street', address: 'Invented' }} person={{ role: 'jo@example.test' }} status={status} sections={[{ items: [{ label: 'Changes', href: '#/changes' }, { label: 'Releases', href: '#/releases' }] }]}>{content}</Shell>;
  return route ? <ReleaseArea route={route} releases={releases} line={line} places={places} place={usual(places, last)!} onPlace={id => { setLast(id); line.keep('place').store('changes', id); }} schema={schema}
    own={id => ({ path: `/exhibitions/${id}`, label: 'Exhibition page' })} title={() => 'Tides'} frame={frame}
    open={id => ({ gateway: { read: async () => ({ status: 'ok', draft: { draftId: id, revision: 3, body: { ...served.tides!, opens: '2027-02-12' }, readOnly: [] } }), save: async () => ({ status: 'denied' }) }, recovery: keep('draft') })} /> : frame(<h1>Elsewhere</h1>, null);
}
createRoot(document.getElementById('root')!).render(<Page />);
