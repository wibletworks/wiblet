import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import './example.css';
import {
  DraftLine, DraftSession, PageHead, RecordEditor, ReleaseScreen, ReleaseSession, ReviewChanges, Row, Rows, Shell,
  type Change, type Chosen, type DraftGateway, type PreviewAdapter, type PublishedGateway, type RecoveryStore, type ReleaseGateway, type Served,
} from '../src/index.ts';
import { schema, served as servedRecords } from './fixture.ts';
import { pages, renderSite, type Records } from './site.ts';

async function post<T>(path: string, body: unknown): Promise<T> {
  // An answer that takes too long is an unknown outcome, not a failure.
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`${path} answered ${r.status}`);
  return r.json() as Promise<T>;
}
const gateway: DraftGateway = { read: draftId => post('/api/draft/read', { draftId }), save: request => post('/api/draft/save', request) };
const published: PublishedGateway = { served: recordId => post('/api/served', { recordId }) };
const recovery: RecoveryStore = {
  load: id => sessionStorage.getItem(`example:jo:${id}`),
  store: (id, value) => sessionStorage.setItem(`example:jo:${id}`, value),
  clear: id => sessionStorage.removeItem(`example:jo:${id}`),
};
const release: ReleaseGateway = {
  compare: r => post('/api/release/compare', r), freeze: r => post('/api/release/freeze', r), candidate: candidateId => post('/api/release/candidate', { candidateId }),
  approve: r => post('/api/release/approve', r), activate: r => post('/api/release/activate', r), check: async r => { await post('/api/release/check', r); }, operation: operationId => post('/api/release/operation', { operationId }),
};
const records = (ask: object = {}) => post<Records>('/api/records', ask);
const preview: PreviewAdapter = {
  pages: id => [`/exhibitions/${id}`, '/', '/exhibitions'].flatMap(path => pages.filter(x => x.path === path && (id === 'tides' || path !== '/'))),
  async render({ recordId, path, source }) {
    const all = source.kind === 'draft' ? { ...await records(), [recordId]: source.body } : source.kind === 'candidate' ? await records({ candidateId: source.candidateId, side: source.side }) : await records();
    const { html, occurrences } = renderSite(path, all, 'preview');
    return { html, occurrences: occurrences.filter(o => o.recordId === recordId) };
  },
  async showing({ recordId, fieldId, body }) {
    return preview.pages(recordId).filter(l => renderSite(l.path, { ...servedRecords, [recordId]: body }, 'preview').occurrences.some(o => o.recordId === recordId && o.fieldIds.includes(fieldId)));
  },
};

const useHash = () => useSyncExternalStore(go => { addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, () => location.hash);
/** What was chosen on each review, for as long as this page is open. */
const reviews = new Map<string, Chosen>();
/** Values handed from an outdated copy to the next comparison. */
let rebuild: Change[] | null = null;
/** The copy someone asked to have published when it was made. */
let straight: string | null = null;

function App() {
  const [, screen, id = '', field] = useHash().split('/');
  const known = Object.hasOwn(servedRecords, id);
  if (screen === 'exhibitions' && known) return <Editing key={id} id={id} />;
  if (screen === 'review' && known) return <Reviewing key={id + field} id={id} field={field} />;
  if (screen === 'changes') return <Everything />;
  if (screen === 'releases' && id) return <Releasing key={id} id={id} />;
  return <Frame current="exhibitions" status={<span>Synthetic example. Choose an exhibition.</span>}>
    <PageHead title="Exhibitions" /><div className="wb-body"><Rows>{Object.entries(servedRecords).map(([k, r]) => <Row key={k} title={String(r.title)} detail={`/exhibitions/${k}`} href={`#/exhibitions/${k}`} />)}</Rows></div>
  </Frame>;
}

function Frame({ current, status, children }: { current: string; status: React.ReactNode; children: React.ReactNode }) {
  const [me, setMe] = useState({ name: '', role: '' });
  useEffect(() => { post<typeof me>('/api/me', {}).then(setMe, () => {}); }, []);
  return <Shell site={{ name: 'Alder Street Rooms', address: 'Synthetic local site' }} person={me} status={status} sections={[
    { label: 'Content', items: [{ label: 'Exhibitions', href: '#/exhibitions', count: Object.keys(servedRecords).length, current: current === 'exhibitions' }] },
    { label: 'Publishing', items: [{ label: 'Changes', href: '#/changes', current: current === 'changes' }, { label: 'Review changes', href: '#/review/tides', current: current === 'review' }] },
  ]}>{children}</Shell>;
}

function Everything() {
  const [memory] = useState(() => ({ load: () => reviews.get('') ?? null, store: (c: Chosen | null) => { if (c) reviews.set('', c); else reviews.delete(''); } }));
  return <Frame current="changes" status={<span>Changes in every exhibition</span>}><ReviewChanges recordId={null} destinationId="test" schema={schema} gateway={release} recovery={corner('review')} memory={memory} unsettled={{}}
    draftRevision={0} onFrozen={(c, publish) => { straight = publish ? c : null; location.hash = `#/releases/${c}`; }} /></Frame>;
}

function useDraft(id: string) {
  const session = useMemo(() => new DraftSession({ draftId: id, gateway, recovery }), [id]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const [served, setServed] = useState<Served[] | null | undefined>(undefined);
  useEffect(() => {
    void session.open();
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      void session.refresh();
      published.served(id).then(setServed, () => setServed(null));
    };
    look();
    const every = setInterval(look, 4000);
    addEventListener('focus', look); addEventListener('visibilitychange', look);
    return () => { session.close(); clearInterval(every); removeEventListener('focus', look); removeEventListener('visibilitychange', look); };
  }, [session, id]);
  return { session, state, served, line: <DraftLine state={state} served={served} /> };
}

function Editing({ id }: { id: string }) {
  const { session, served, line } = useDraft(id);
  return <Frame current="exhibitions" status={line}>
    <RecordEditor recordId={id} schema={schema} session={session} preview={preview} served={served} listing={{ label: 'Exhibitions', href: '#/exhibitions' }}
      onReview={field => { reviews.delete(`${id}/${field}`); location.hash = `#/review/${id}/${field}`; }} actions={<a className="wb-button" aria-label="Review changes" href={`#/review/${id}`}><span>Review<span className="wb-wide"> changes</span></span></a>} />
  </Frame>;
}

/** Each kind of work gets its own corner of the store. */
const corner = (name: string): RecoveryStore => ({ load: k => recovery.load(`${name}:${k}`), store: (k, v) => recovery.store(`${name}:${k}`, v), clear: k => recovery.clear(`${name}:${k}`) });

function Reviewing({ id, field }: { id: string; field: string | undefined }) {
  const { state, line } = useDraft(id);
  const at = `${id}/${field ?? ''}`, [memory] = useState(() => ({ load: () => reviews.get(at) ?? null, store: (c: Chosen | null) => { if (c) reviews.set(at, c); else reviews.delete(at); } }));
  const [initial] = useState(() => { const from = rebuild; rebuild = null; if (from) memory.store(null); return from ?? (field ? [{ recordId: id, fieldId: field }] : undefined); });
  const unsettled = { [id]: Object.fromEntries(state.unsaved.map(f => [f, state.conflicts[f] ? 'conflict' as const : 'unsaved' as const])) };
  return <Frame current="review" status={line}>
    {state.phase !== 'loading' ? <ReviewChanges recordId={id} destinationId="test" schema={schema} gateway={release} recovery={corner('review')} memory={memory} initial={initial} unsettled={unsettled}
      draftRevision={state.revision} back={{ label: 'Back to the draft', href: `#/exhibitions/${id}` }} onFrozen={(c, publish) => { straight = publish ? c : null; location.hash = `#/releases/${c}`; }} /> : <p className="wb-loading" role="status">Opening the draft…</p>}
  </Frame>;
}

function Releasing({ id }: { id: string }) {
  const session = useMemo(() => new ReleaseSession({ candidateId: id, gateway: release, recovery: corner('release') }), [id]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  useEffect(() => {
    const publish = straight === id;
    straight = null;
    void session.open().then(() => { if (publish) return session.publishNow(); });
    return () => session.close();
  }, [session]);
  const c = state.candidate;
  return <Frame current="review" status={c?.serving ? <span><b>{c.destination.label}</b> serves {c.serving.releaseId}{state.fresh ? '' : ', last time we looked'}</span> : <span>Fixed copy</span>}>
    <ReleaseScreen session={session} schema={schema} preview={preview} back={{ label: 'Back to the draft', href: `#/exhibitions/${c?.included[0]?.recordId ?? 'tides'}` }}
      onRebuild={changes => { rebuild = changes; location.hash = `#/review/${changes[0]!.recordId}`; }} />
  </Frame>;
}

/** Not part of the admin: ways to cause trouble in the synthetic server. */
function Trouble() {
  const releasing = /^#\/(review|releases)/.test(useHash());
  const [offline, setOffline] = useState(false);
  const act = (path: string, body: object = {}) => post(`/example/${path}`, body);
  return <aside className="trouble" aria-label="Example controls"><b>Synthetic example</b>
    <button onClick={() => void act('actor', { name: 'Jo' }).then(() => location.reload())}>Be Jo</button>
    <button onClick={() => void act('actor', { name: 'Kit' }).then(() => location.reload())}>Be Kit</button>
    {releasing ? <>
      <button onClick={() => void act('release-fault', { fault: 'lose-reply' })}>Lose the next reply</button>
      <button onClick={() => void act('release-fault', { fault: 'stop-before-switch' })}>Stop before the switch</button>
      <button onClick={() => void act('stuck', { path: '/exhibitions' })}>Keep an old page</button>
      <button onClick={() => void act('stuck', { path: null })}>Let it update</button>
    </> : <>
      <button aria-pressed={offline} onClick={() => { void act('offline', { on: !offline }); setOffline(!offline); }}>{offline ? 'Reconnect' : 'Disconnect'}</button>
      <button onClick={() => void act('fault', { fault: 'lose-reply' })}>Lose the next reply</button>
      <button onClick={() => void act('edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' })}>Ana sets Opens to 19 Feb</button>
    </>}
    <button onClick={() => { void act('reset').then(() => { sessionStorage.clear(); location.reload(); }); }}>Reset</button></aside>;
}
createRoot(document.getElementById('app')!).render(<><Trouble /><App /></>);
