import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import './connected.css';
import { DraftLine, DraftSession, RecordEditor, Shell, type PreviewAdapter } from '../src/index.ts';
// The synthetic exhibition’s fields and page template. No other example data, and none of its stand-in servers.
import { schema } from '../example/fixture.ts';
import { pages, renderSite } from '../example/site.ts';
import { connect, forget, signIn, signOut, whoIsHere, type Cleared, type Connection, type Person } from './connection.ts';

/** The one synthetic record the server reads, and the site page it appears on. */
const RECORD = 'tides';
const preview: PreviewAdapter = {
  pages: id => [`/exhibitions/${id}`, '/', '/exhibitions'].flatMap(path => pages.filter(p => p.path === path))
    .map(p => p.path === `/exhibitions/${id}` ? { ...p, label: 'Its own page' } : p), // The example’s label is a title this draft may not have.
  async render({ recordId, path, source }) {
    if (source.kind !== 'draft') throw new Error('Only the draft can be shown here');
    return renderSite(path, { [recordId]: source.body }, 'preview');
  },
  async showing({ recordId, fieldId, body }) {
    return preview.pages(recordId).filter(l => renderSite(l.path, { [recordId]: body }, 'preview').occurrences.some(o => o.fieldIds.includes(fieldId)));
  },
};

type Where =
  | { at: 'checking' | 'unreachable' | 'leaving' }
  | { at: 'out' | 'stuck'; note: string }
  | { at: 'in'; person: Person; link: Connection; session: DraftSession };

const lost = (left: Cleared) => left === 'cleared' ? ' Changes that weren’t saved were removed from this browser.'
  : left === 'failed' ? ' This browser didn’t let us remove its copy of your unsaved changes. Close this tab and clear its site data.' : '';

function App() {
  const [where, setWhere] = useState<Where>({ at: 'checking' });

  const enter = (person: Person) => {
    const link = connect({ person, recordId: RECORD, onEnd: (why, left) => {
      session.close();
      setWhere({ at: 'out', note: (why === 'expired' ? 'Your session has ended. Sign in again to carry on.' : 'Someone else has signed in to this browser, so this tab was closed.') + lost(left) });
    } });
    const session = new DraftSession({ draftId: RECORD, gateway: link.gateway, recovery: link.recovery });
    setWhere({ at: 'in', person, link, session });
  };
  const check = async () => {
    setWhere({ at: 'checking' });
    try {
      const person = await whoIsHere();
      if (person) enter(person); else setWhere({ at: 'out', note: lost(forget(sessionStorage)).trim() });
    } catch { setWhere({ at: 'unreachable' }); }
  };
  const leave = async (note: string) => {
    setWhere({ at: 'leaving' });
    setWhere(await signOut() ? { at: 'out', note } : { at: 'stuck', note });
  };
  useEffect(() => { void check(); }, []);

  switch (where.at) {
    case 'in': return <Workbench key={where.person.id} person={where.person} session={where.session} onSignOut={() => {
      if (where.session.get().unsaved.length && !confirm('Some changes aren’t saved yet. Sign out and lose them?')) return;
      where.session.close();
      const left = where.link.leave();
      void leave(left === 'failed' ? lost(left).trim() : '');
    }} />;
    case 'out': return <SignIn note={where.note} onIn={enter} />;
    case 'stuck': return <Door title="You may still be signed in"><p role="alert">The server didn’t confirm that you signed out. The draft is gone from this screen, but someone using this browser could open it again. {where.note}</p>
      <button type="button" className="wb-button" data-main autoFocus onClick={() => void leave(where.note)}>Try signing out again</button></Door>;
    case 'unreachable': return <Door title="Can’t reach Wiblet"><p role="alert">The server didn’t answer, so we don’t know if you’re signed in.</p>
      <button type="button" className="wb-button" data-main autoFocus onClick={() => void check()}>Try again</button></Door>;
    default: return <Door title="Wiblet"><p role="status">{where.at === 'leaving' ? 'Signing out…' : 'Checking who is signed in…'}</p></Door>;
  }
}

function Door({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="wb-app wb-door"><main><h1>{title}</h1>{children}</main></div>;
}

function SignIn({ note, onIn }: { note: string; onIn(person: Person): void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(note);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    setBusy(true); setProblem('');
    const said = await signIn(String(form.get('email')), String(form.get('password')));
    // Signed in only once the server recognises the cookie.
    const person = said === 'in' ? await whoIsHere().catch(() => undefined) : undefined;
    if (person) return onIn(person);
    setBusy(false);
    setProblem(said === 'refused' ? 'That email and password don’t match an account.'
      : said === 'wait' ? 'Too many tries. Wait a moment, then try again.'
        : person === null ? 'You signed in, but this browser didn’t keep it. Allow cookies for this address, then try again.'
          : 'The server didn’t answer as expected, so we don’t know if you’re signed in. Try again.');
  };
  return <Door title="Sign in to Wiblet"><p role="alert">{problem}</p>
    <form method="post" onSubmit={e => void submit(e)}>
      <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button className="wb-button" data-main aria-disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form></Door>;
}

function Workbench({ person, session, onSignOut }: { person: Person; session: DraftSession; onSignOut(): void }) {
  const state = useSyncExternalStore(session.subscribe, session.get);
  const list = useSyncExternalStore(go => { addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, () => location.hash) === '#/exhibitions';
  const began = useRef(false);
  useEffect(() => {
    if (!began.current) { began.current = true; void session.open(); document.getElementById('wb-main')?.focus(); }
    const look = () => { if (document.visibilityState === 'visible') void session.refresh(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', look); addEventListener('visibilitychange', look);
    return () => { clearInterval(every); removeEventListener('focus', look); removeEventListener('visibilitychange', look); };
  }, [session]);
  return <Shell site={{ name: 'Alder Street Rooms', address: 'Synthetic local site' }} person={{ name: person.name || person.email, role: person.name ? person.email : '' }}
    account={<button type="button" className="wb-button" onClick={onSignOut}>Sign out</button>} status={<DraftLine state={state} served={[]} />}
    sections={[{ label: 'Content', items: [{ label: 'Exhibitions', href: '#/exhibitions', current: true }] }]}>
    {list ? <div className="wb-list"><h1>Exhibitions</h1><ul><li><a href={`#/exhibitions/${RECORD}`}>{String(state.body[schema.titleField] ?? '') || schema.label}<span>/exhibitions/{RECORD}</span></a></li></ul></div>
      // Nothing is published from here yet, so there is no served version to compare with.
      : <RecordEditor recordId={RECORD} schema={schema} session={session} preview={preview} served={[]} listing={{ label: 'Exhibitions', href: '#/exhibitions' }} />}
  </Shell>;
}

createRoot(document.getElementById('root')!).render(<App />);
