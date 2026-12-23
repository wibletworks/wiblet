import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import './example.css';
import {
  DraftLine, DraftSession, RecordEditor, ReleaseScreen, ReleaseSession, ReviewChanges, same, Shell,
  type Change, type DraftGateway, type PreviewAdapter, type PublishedGateway, type RecoveryStore, type ReleaseGateway, type Served,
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
/** Values handed from an outdated copy to the next comparison. */
let rebuild: Change[] | null = null;

function App() {
  const [, screen, id = '', field] = useHash().split('/');
  const known = Object.hasOwn(servedRecords, id);
  if (screen === 'exhibitions' && known) return <Editing key={id} id={id} />;
  if (screen === 'review' && known) return <Reviewing key={id + field} id={id} field={field} />;
  if (screen === 'releases' && id) return <Releasing key={id} id={id} />;
  return <Frame current="exhibitions" status={<span>Synthetic example. Choose an exhibition.</span>}>
    <div className="wb-list"><h1>Exhibitions</h1><ul>{Object.entries(servedRecords).map(([k, r]) => <li key={k}><a href={`#/exhibitions/${k}`}>{String(r.title)}<span>/exhibitions/{k}</span></a></li>)}</ul></div>
  </Frame>;
}

function Frame({ current, status, children }: { current: string; status: React.ReactNode; children: React.ReactNode }) {
  const [me, setMe] = useState({ name: '', role: '' });
  useEffect(() => { post<typeof me>('/api/me', {}).then(setMe, () => {}); }, []);
  return <Shell site={{ name: 'Alder Street Rooms', address: 'Synthetic local site' }} person={me} status={status} sections={[
    { label: 'Content', items: [{ label: 'Exhibitions', href: '#/exhibitions', count: Object.keys(servedRecords).length, current: current === 'exhibitions' }] },
    { label: 'Publishing', items: [{ label: 'Review changes', href: '#/review/tides', current: current === 'review' }] },
  ]}>{children}</Shell>;
}

function useDraft(id: string) {
  const session = useMemo(() => new DraftSession({ draftId: id, gateway, recovery }), [id]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const [served, setServed] = useState<Served[] | null>(null);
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
  const differs = served ? schema.fields.filter(f => !same(state.body[f.id], served[0]?.body[f.id])).length : 0;
  return { session, state, served, line: <DraftLine state={state} served={served} notServed={differs} /> };
}

function Editing({ id }: { id: string }) {
  const { session, served, line } = useDraft(id);
  return <Frame current="exhibitions" status={line}>
    <RecordEditor recordId={id} schema={schema} session={session} preview={preview} served={served} listing={{ label: 'Exhibitions', href: '#/exhibitions' }}
      onReview={field => { location.hash = `#/review/${id}/${field}`; }} actions={<a className="wb-button" href={`#/review/${id}`}>Review changes</a>} />
  </Frame>;
}

function Reviewing({ id, field }: { id: string; field: string | undefined }) {
  const { state, served, line } = useDraft(id);
  const [initial] = useState(() => { const from = rebuild; rebuild = null; return from ?? (field ? [{ recordId: id, fieldId: field }] : []); });
  const unsettled = { [id]: Object.fromEntries(state.unsaved.map(f => [f, state.conflicts[f] ? 'conflict' as const : 'unsaved' as const])) };
  return <Frame current="review" status={line}>
    {served && state.phase !== 'loading' ? <ReviewChanges recordId={id} destinationId="test" schema={schema} gateway={release} initial={initial} unsettled={unsettled} live={{ [id]: served[0]!.body }}
      draftRevision={state.revision} back={{ label: 'Back to the draft', href: `#/exhibitions/${id}` }} onFrozen={c => { location.hash = `#/releases/${c}`; }} /> : <p className="wb-loading" role="status">Reading what is served now…</p>}
  </Frame>;
}

function Releasing({ id }: { id: string }) {
  const session = useMemo(() => new ReleaseSession({ candidateId: id, gateway: release, recovery: { load: k => recovery.load(`release:${k}`), store: (k, v) => recovery.store(`release:${k}`, v), clear: k => recovery.clear(`release:${k}`) } }), [id]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  useEffect(() => { void session.open(); return () => session.close(); }, [session]);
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
