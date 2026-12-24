import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import './connected.css';
import { ChoiceLists, DraftLine, DraftSession, RecordEditor, Shell, withChoices, type Body, type ChoiceState, type PageLink, type PreviewAdapter, type RecordSchema, type RenderedPage, type SessionState } from '../src/index.ts';
import { Claim } from './claim.tsx';
import { Door } from './door.tsx';
import { ReleaseArea, releaseRoute, servedPreview, usePlace, useServed } from './release-area.tsx';
import { releaseConnection, type Releases } from './release-connection.ts';
import { connect, forget, signIn, signOut, whoIsHere, type Cleared, type Connection, type Entry, type Ownership, type Person } from './connection.ts';

/** Finds what a field names: something to draw, or words to show an editor in its place. */
export type Look = (fieldId: string, value: string) => { label: string; src?: string } | string;
/** The site whose exhibitions these are. Its fields and its page template are its own. */
export interface Project {
  name: string;
  /** The second line under the name. */
  address: string;
  schema: RecordSchema;
  /** The pages one exhibition can appear on, its own first. */
  pagesOf(id: string): PageLink[];
  render(path: string, records: { [id: string]: Body }, purpose: 'preview', look: Look): RenderedPage;
}
/** One more screen beside the exhibitions. `href` starts with `#/` and is not under `#/exhibitions`. */
export interface Screen { label: string; href: string; render(entries: Entry[]): React.ReactNode }
interface Entrance { inside(p: Inside): React.ReactNode; ownership?(): Promise<Ownership> }
export interface Inside { person: Person; link: Connection; onSignOut(): void }

/** What an older server’s single draft is called here. */
export const ONLY = 'tides';
/** Finds what the draft names in this exhibition’s own lists, and nowhere else. */
const lookIn = (schema: RecordSchema, lists: ChoiceState): Look => {
  const { fields } = withChoices(schema, lists);
  return (fieldId, value) => {
    const f = fields.find(x => x.id === fieldId), phase = lists[fieldId]?.phase;
    const found = f && 'options' in f && f.options.find(o => o.value === value);
    if (found) return found;
    const name = f?.label.toLowerCase() ?? '';
    return phase === 'reading' ? `Reading the ${name}…` : phase === 'failed' || phase === 'unlisted' ? `Can’t show this ${name} now` : `This ${name} isn’t available to you`;
  };
};
/** Drawn from the selected draft alone, so other exhibitions don’t appear on the site’s own pages. */
const previewOf = (project: Project, id: string, lists: ChoiceState, releases: Releases): PreviewAdapter => {
  const look = lookIn(project.schema, lists), links = project.pagesOf(id);
  return {
    pages: () => links,
    async render({ path, source }) {
      if (source.kind === 'served') return servedPreview(releases, path);
      if (source.kind !== 'draft') throw new Error('A fixed copy has its own screen');
      return project.render(path, { [id]: source.body }, 'preview', look);
    },
    async showing({ fieldId, body }) {
      return links.filter(l => project.render(l.path, { [id]: body }, 'preview', look).occurrences.some(o => o.fieldIds.includes(fieldId)));
    },
  };
};

type Where =
  | { at: 'checking' | 'unreachable' | 'leaving' }
  | { at: 'out' | 'stuck'; note: string }
  | { at: 'unclaimed'; command: string }
  | { at: 'in'; person: Person; link: Connection };

const lost = (left: Cleared) => left === 'cleared' ? ' Changes that weren’t saved were removed from this browser.'
  : left === 'failed' ? ' This browser didn’t let us remove its copy of your unsaved changes. Close this tab and clear its site data.' : '';

/** `inside` is what a signed-in person gets. `ownership` is for a server that can be without an owner. */
function App({ inside, ownership }: Entrance) {
  const [where, setWhere] = useState<Where>({ at: 'checking' });

  const enter = (person: Person) => {
    const link = connect({ person, onEnd: (why, left) => setWhere({ at: 'out',
      note: (why === 'expired' ? 'Your session has ended. Sign in again to carry on.' : 'Someone else has signed in to this browser, so this tab was closed.') + lost(left) }) });
    setWhere({ at: 'in', person, link });
  };
  const check = async () => {
    setWhere({ at: 'checking' });
    try {
      const person = await whoIsHere();
      if (person) return enter(person);
      const note = lost(forget(sessionStorage)).trim(), owned = await ownership?.();
      setWhere(owned && !owned.claimed ? { at: 'unclaimed', command: owned.command } : { at: 'out', note });
    } catch { setWhere({ at: 'unreachable' }); }
  };
  const leave = async (note: string) => {
    setWhere({ at: 'leaving' });
    setWhere(await signOut() ? { at: 'out', note } : { at: 'stuck', note });
  };
  useEffect(() => { void check(); }, []);

  switch (where.at) {
    case 'in': return <Fragment key={where.person.id}>{inside({ person: where.person, link: where.link, onSignOut: () => {
      const left = where.link.leave();
      void leave(left === 'failed' ? lost(left).trim() : '');
    } })}</Fragment>;
    case 'unclaimed': return <Claim command={where.command} onIn={enter} onClosed={note => setWhere({ at: 'out', note })} />;
    case 'out': return <SignIn note={where.note} onIn={enter} />;
    case 'stuck': return <Door title="You may still be signed in"><p role="alert">The server didn’t confirm that you signed out. The draft is gone from this screen, but someone using this browser could open it again. {where.note}</p>
      <button type="button" className="wb-button" data-main autoFocus onClick={() => void leave(where.note)}>Try signing out again</button></Door>;
    case 'unreachable': return <Door title="Can’t reach Wiblet"><p role="alert">The server didn’t answer, so we don’t know if you’re signed in.</p>
      <button type="button" className="wb-button" data-main autoFocus onClick={() => void check()}>Try again</button></Door>;
    default: return <Door title="Wiblet"><p role="status">{where.at === 'leaving' ? 'Signing out…' : 'Checking who is signed in…'}</p></Door>;
  }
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

const LIST = '#/exhibitions';
const addressOf = (id: string) => id.startsWith('#') ? id : id ? `${LIST}/${id}` : LIST;
const nothing = { subscribe: () => () => {}, get: () => null };
const noLists: ChoiceState = {};
const unlisted = { subscribe: () => () => {}, get: () => noLists };

export function Workbench({ person, link, onSignOut, project, screens: given = [] }: Inside & { project: Project; screens?: Screen[] }) {
  const { schema } = project;
  const untitled = `Untitled ${schema.label.toLowerCase()}`;
  /** Fields that name something kept elsewhere, so the server says what they may name. */
  const pointing = schema.fields.filter(f => 'options' in f);
  /** Undefined until it has been read once, null when the server has only its one draft. */
  const [entries, setEntries] = useState<Entry[] | null | undefined>(undefined);
  const screens = entries ? given : [];
  const [unread, setUnread] = useState(false);
  const asked = useRef(0), hasList = useRef(false);
  /** The title being asked for, or ''. This and the next outlive the form, so leaving the list and coming back can’t make a second one. */
  const [creating, setCreating] = useState('');
  /** Titles that had no clear answer, each with the operation ID to ask again with. */
  const [unclear, setUnclear] = useState<ReadonlyMap<string, string>>(new Map());
  const readList = useCallback(async () => {
    const turn = ++asked.current;
    try {
      const list = await link.entries();
      if (list) hasList.current = true; // Even a late one says what kind of server this is.
      if (turn !== asked.current) return list ? setEntries(was => was ?? list) : undefined; // Better than none, until a later read replaces it.
      if (!list && hasList.current) return setUnread(true); // It had a list, so this isn’t a server with one draft.
      setEntries(list); setUnread(false);
    }
    catch { if (turn === asked.current) setUnread(true); }
  }, [link]);

  const releases = useMemo(() => releaseConnection(link), [link]);
  /** Where this person may publish, if anywhere. */
  const place = usePlace(releases);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const go = () => setHash(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  /** Where the address points, and what is open. They differ while unsaved work holds a switch back. '' is the list, and '#…' another screen. */
  const wanted = screens.some(s => s.href === hash) ? hash : entries === null ? (hash === LIST ? '' : ONLY) : /^#\/exhibitions\/([\w-]{1,100})$/.exec(hash)?.[1] ?? '';
  const [shown, setShown] = useState<{ id: string; session: DraftSession | null; choices: ChoiceLists | null } | null>(null);
  const store = shown?.session ?? nothing;
  const state = useSyncExternalStore<SessionState | null>(store.subscribe, store.get);
  const lists = useSyncExternalStore((shown?.choices ?? unlisted).subscribe, (shown?.choices ?? unlisted).get);
  const open = useRef<{ session: DraftSession; choices: ChoiceLists } | null>(null);
  const shut = () => { open.current?.session.close(); open.current?.choices.close(); open.current = null; };

  const move = (id: string) => {
    shut(); // Keeps unsent work in this tab and ignores late answers.
    if (id && !id.startsWith('#')) {
      const { gateway, recovery, choices } = link.open(entries === null ? null : id, id);
      open.current = { session: new DraftSession({ draftId: id, gateway, recovery, merges: schema.fields.filter(f => f.type === 'long-text').map(f => f.id) }), choices: new ChoiceLists({ fields: pointing, gateway: choices }) };
    }
    setShown({ id, session: open.current?.session ?? null, choices: open.current?.choices ?? null });
    void open.current?.session.open(); void open.current?.choices.read();
    if (shown && entries !== null) void readList(); // Titles may have changed.
  };
  const unsaved = !!state?.unsaved.length;
  const ready = entries !== undefined;
  useEffect(() => { if (ready && shown?.id !== wanted && !unsaved) move(wanted); }, [ready, wanted, shown, unsaved]);
  const releasing = shown?.id === '' && releaseRoute(hash) ? hash : '';
  useEffect(() => { if (shown) document.getElementById('wb-main')?.focus(); }, [shown, releasing, !!releasing && !!place]); // The last draws the screen anew once it is known what they may do.
  useEffect(() => { void readList(); return shut; }, [readList]);

  const atList = shown?.id === '', screen = screens.find(s => s.href === shown?.id), route = atList ? releaseRoute(hash) : null;
  const servedNow = useServed(releases, shown?.session ? shown.id : '', !!place);
  const served = place ? servedNow : [];
  const prepares = !!place?.may.includes('prepare');
  useEffect(() => {
    const look = () => { if (document.visibilityState !== 'visible') return; void open.current?.session.refresh(); open.current?.choices.recover(); };
    const back = () => { look(); void open.current?.choices.read(); if (atList && entries !== null) void readList(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', back); addEventListener('visibilitychange', look);
    return () => { clearInterval(every); removeEventListener('focus', back); removeEventListener('visibilitychange', look); };
  }, [atList, entries === null, readList]);

  const titled = (id: string, title: string) => (shown?.id === id && state && Object.hasOwn(state.body, schema.titleField) ? String(state.body[schema.titleField] ?? '') : title) || untitled;
  const listed = entries ?? (entries === null ? [{ id: ONLY, title: '' }] : []);
  const preview = useMemo(() => previewOf(project, shown?.id ?? '', lists, releases), [project, shown?.id, lists, releases]);
  const leaving = shown !== null && shown.id !== wanted && unsaved;
  const stay = () => { history.replaceState(null, '', addressOf(shown!.id)); setHash(location.hash); document.getElementById('wb-main')?.focus(); };

  const frame = (content: React.ReactNode, status: React.ReactNode) => <Shell site={project} person={{ name: person.name || person.email, role: person.name ? person.email : '' }}
    account={<button type="button" className="wb-button" onClick={() => {
      if ((unsaved || link.hasKept()) && !confirm('Some changes aren’t saved yet. Sign out and lose them?')) return;
      shut(); onSignOut();
    }}>Sign out</button>}
    status={status}
    sections={[{ label: 'Exhibitions', items: [{ label: 'All exhibitions', href: LIST, current: atList && !route }, ...listed.map(e => ({ label: titled(e.id, e.title), href: addressOf(e.id), current: shown?.id === e.id }))] },
      ...(place ? [{ label: 'Publishing', items: [{ label: `Releases of ${place.label}`, href: '#/releases', current: !!route }] }] : []),
      ...(screens.length ? [{ label: 'Owner', items: screens.map(s => ({ label: s.label, href: s.href, current: shown?.id === s.href })) }] : [])]}>
    {content}</Shell>;
  if (route && !place) return frame(<div className="wb-list"><h1>Releases</h1><p role="status">{place === undefined ? 'Reading what you may do here…' : 'You can’t take part in publishing here. Ask a site administrator if you need to.'}</p></div>, <span>Releases</span>);
  if (route && place) return <ReleaseArea route={route} releases={releases} line={link} place={place} schema={schema} own={id => project.pagesOf(id)[0]!} open={id => link.open(id, id)} frame={frame} />;
  return frame(<>
    {leaving && state && <Leaving state={state} schema={schema} name={titled(shown.id, '')} onStay={stay} onLeave={() => move(wanted)} />}
    {shown?.session ? <RecordEditor key={shown.id} recordId={shown.id} schema={schema} session={shown.session} choices={shown.choices ?? undefined} preview={preview} served={served} listing={{ label: 'Exhibitions', href: LIST }}
      {...(prepares ? { onReview: (field: string) => { location.hash = `#/review/${shown.id}/${field}`; }, actions: <a className="wb-button" href={`#/review/${shown.id}`}>Review changes</a> } : {})} />
      : screen ? screen.render(entries ?? []) : <div className="wb-list"><h1>Exhibitions</h1>
        {unread && <p role="alert">Can’t read the list of exhibitions.{entries ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void readList()}>Try again</button></p>}
        {entries === undefined ? !unread && <p role="status">Reading the list…</p> : <>
          {listed.length ? <ul>{listed.map(e => <li key={e.id}><a href={addressOf(e.id)}>{titled(e.id, e.title)}<span>{e.id}</span></a></li>)}</ul> : <p>There are no exhibitions yet.</p>}
          {entries && <Create link={link} busy={creating} onBusy={setCreating} unclear={unclear} onUnclear={setUnclear} onUnsure={() => void readList()} onCreated={entry => {
            asked.current++; // A list asked for before this may not have it.
            setEntries(was => [...(was ?? []).filter(e => e.id !== entry.id), entry]);
            location.hash = addressOf(entry.id);
          }} />}</>}
      </div>}
  </>, state ? <DraftLine state={state} served={served} /> : <span role="status">{entries ? `${entries.length} ${entries.length === 1 ? 'exhibition' : 'exhibitions'}` : entries === null ? 'One exhibition' : 'Exhibitions'}</span>);
}

/** Shown while unsaved work holds a switch back. If saving finishes, the switch happens by itself. */
function Leaving({ state, schema, name, onStay, onLeave }: { state: SessionState; schema: RecordSchema; name: string; onStay(): void; onLeave(): void }) {
  const fields = state.unsaved.map(f => schema.fields.find(x => x.id === f)?.label ?? f).join(', ');
  const unsure = state.unsaved.some(f => Object.hasOwn(state.unsure, f));
  // Asking again about a save with no answer is also ‘saving’. It mustn’t sound like news, or move the buttons, each time.
  const saving = !unsure && ['waiting', 'saving'].includes(state.phase) && !Object.keys(state.typed).length;
  return <div className="wb-strip" role="alert"><p>{saving ? <strong>Saving {name} before you leave it…</strong> : <><strong>{fields} in {name} {unsure ? 'may not be' : state.unsaved.length > 1 ? 'aren’t' : 'isn’t'} saved.</strong> {state.kept
    ? 'If you leave, your change is kept in this tab and comes back when you open it again. Closing the tab or signing out loses it.' : 'This browser can’t keep a copy, so leaving loses your change.'}</>}</p>
    <button type="button" className="wb-button" onClick={onStay}>Stay here</button>
    <button type="button" className="wb-button" onClick={onLeave}>{state.kept ? 'Leave anyway' : 'Leave and lose it'}</button></div>;
}

interface Creating {
  link: Connection;
  busy: string; onBusy(title: string): void;
  unclear: ReadonlyMap<string, string>; onUnclear(change: (was: ReadonlyMap<string, string>) => ReadonlyMap<string, string>): void;
  onCreated(entry: Entry): void; onUnsure(): void;
}
function Create({ link, busy, onBusy, unclear, onUnclear, onCreated, onUnsure }: Creating) {
  const [problem, setProblem] = useState('');
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const create = async (title: string) => {
    if (busy) return;
    const before = unclear.get(title), operationId = before ?? crypto.randomUUID();
    onBusy(title); setProblem('');
    const said = await link.create(title, operationId).catch(() => null); // Null when the session ended, which has its own screen.
    onBusy('');
    if (!said) return;
    // Being denied a repeat says nothing about the first try.
    const open = said.status === 'unknown' || (said.status === 'denied' && before !== undefined);
    onUnclear(was => { const now = new Map(was); if (open) now.set(title, operationId); else now.delete(title); return now; });
    if (!here.current) return onUnsure(); // They have moved on, so don’t take them anywhere.
    if (said.status === 'created') return onCreated(said.entry);
    if (said.status === 'unknown') return onUnsure();
    setProblem(said.status === 'refused' ? 'That title wasn’t accepted. Change it and try again.' : 'You don’t have permission to create an exhibition.');
  };
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const title = String(new FormData(e.currentTarget).get('title')).trim();
    if (title) void create(title); else if (!busy) setProblem('Give it a title first. You can change it later.');
  };
  return <form className="wb-create" onSubmit={submit}><h2>New exhibition</h2>
    <label>Title of the new exhibition<input name="title" autoComplete="off" /></label>
    <button className="wb-button" data-main aria-disabled={!!busy}>{busy ? 'Creating…' : 'Create exhibition'}</button>
    <p role="alert">{problem}</p>
    {[...unclear.keys()].map(title => <p key={title} role="alert">The server didn’t give a clear answer, so “{title}” may or may not have been created. Trying again can’t make a second one.{' '}
      <button type="button" className="wb-button" aria-disabled={!!busy} onClick={() => void create(title)}>{busy === title ? 'Trying again…' : 'Try again'}</button></p>)}</form>;
}

export function start(entrance: Entrance): void {
  createRoot(document.getElementById('root')!).render(<App {...entrance} />);
}
