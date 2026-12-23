import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import './example.css';
import { DraftLine, DraftSession, RecordEditor, same, Shell, type DraftGateway, type PreviewAdapter, type PublishedGateway, type RecoveryStore, type Served } from '../src/index.ts';
import { schema, served as servedRecords } from './fixture.ts';
import { pages, renderSite } from './site.ts';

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
const preview: PreviewAdapter = {
  pages: id => [`/exhibitions/${id}`, '/', '/exhibitions'].flatMap(path => pages.filter(x => x.path === path && (id === 'tides' || path !== '/'))),
  async render({ recordId, path, source }) {
    const { html, occurrences } = renderSite(path, source.kind === 'draft' ? { ...servedRecords, [recordId]: source.body } : servedRecords, 'preview');
    return { html, occurrences: occurrences.filter(o => o.recordId === recordId) };
  },
  async showing({ recordId, fieldId, body }) {
    return preview.pages(recordId).filter(l => renderSite(l.path, { ...servedRecords, [recordId]: body }, 'preview').occurrences.some(o => o.recordId === recordId && o.fieldIds.includes(fieldId)));
  },
};

function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const go = () => setHash(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  const id = /^#\/exhibitions\/(\w+)$/.exec(hash)?.[1];
  return id && servedRecords[id] ? <Editing key={id} id={id} /> : <Frame status={<span>Synthetic example. Choose an exhibition.</span>}>
    <div className="wb-list"><h1>Exhibitions</h1><ul>{Object.entries(servedRecords).map(([k, r]) => <li key={k}><a href={`#/exhibitions/${k}`}>{String(r.title)}<span>/exhibitions/{k}</span></a></li>)}</ul></div>
  </Frame>;
}

function Frame({ status, children }: { status: React.ReactNode; children: React.ReactNode }) {
  return <Shell site={{ name: 'Alder Street Rooms', address: 'Synthetic local site' }} person={{ name: 'Jo', role: 'Editor' }} status={status}
    sections={[{ label: 'Content', items: [{ label: 'Exhibitions', href: '#/exhibitions', count: Object.keys(servedRecords).length, current: true }] }]}>{children}</Shell>;
}

function Editing({ id }: { id: string }) {
  const session = useMemo(() => new DraftSession({ draftId: id, gateway, recovery }), [id]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const [served, setServed] = useState<Served[] | null>(null);
  useEffect(() => {
    void session.open();
    published.served(id).then(setServed, () => setServed(null));
    const look = () => { if (document.visibilityState === 'visible') void session.refresh(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', look); addEventListener('visibilitychange', look);
    return () => { session.close(); clearInterval(every); removeEventListener('focus', look); removeEventListener('visibilitychange', look); };
  }, [session, id]);
  const differs = served ? schema.fields.filter(f => !same(state.body[f.id], served[0]?.body[f.id])).length : 0;
  return <Frame status={<DraftLine state={state} served={served} notServed={differs} />}>
    <RecordEditor recordId={id} schema={schema} session={session} preview={preview} served={served} listing={{ label: 'Exhibitions', href: '#/exhibitions' }} />
  </Frame>;
}

/** Not part of the admin: ways to cause trouble in the synthetic server. */
function Trouble() {
  const [offline, setOffline] = useState(false);
  const act = (path: string, body: object = {}) => void post(`/example/${path}`, body);
  return <aside className="trouble" aria-label="Example controls"><b>Synthetic example</b>
    <button aria-pressed={offline} onClick={() => { act('offline', { on: !offline }); setOffline(!offline); }}>{offline ? 'Reconnect' : 'Disconnect'}</button>
    <button onClick={() => act('fault', { fault: 'lose-reply' })}>Lose the next reply</button>
    <button onClick={() => act('edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' })}>Ana sets Opens to 19 Feb</button>
    <button onClick={() => { void post('/example/reset', {}).then(() => { sessionStorage.clear(); location.reload(); }); }}>Reset</button></aside>;
}
createRoot(document.getElementById('app')!).render(<><Trouble /><App /></>);
