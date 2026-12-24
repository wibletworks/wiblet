import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import './connected.css';
import './site.css';
import { ChoiceLists, DraftLine, DraftSession, PictureLibrary, RecordEditor, Shell, withChoices, type IconName, type NavItem, type ShellProps, type Body, type ChoiceState, type Field, type PageLink, type PreviewAdapter, type RecordSchema, type RenderedPage, type SessionState } from '../src/index.ts';
import { AccountScreen } from './account.tsx';
import { Claim } from './claim.tsx';
import { Door } from './door.tsx';
import { Join } from './join.tsx';
import { codeIn } from './people-access.ts';
import { ReleaseArea, justThis, releaseRoute, servedPreview, useChanges, usePlace, useServed } from './release-area.tsx';
import { releaseConnection, type Releases } from './release-connection.ts';
import { connect, forget, signIn, signOut, whoIsHere, type Cleared, type Collection, type Connection, type Entry, type Ownership, type Person, type Structure, type Use } from './connection.ts';
import { ChoosePicture } from './picture-dialog.tsx';
import { PICTURES } from './picture-library.tsx';
import { PicturesScreen } from './pictures.tsx';
import { StructureScreen } from './structure.tsx';
import { a, lower } from './words.ts';

/** Finds what a field names: something to draw, or words to show an editor in its place. */
export type Look = (fieldId: string, value: string) => { label: string; src?: string } | string;
/** The site whose entries these are. Its fields and its page template are its own. */
export interface Project {
  name: string;
  /** The second line under the name. */
  address: string;
  /** Its own fields, for a server that can’t say which there are. An installation always can. */
  schema?: RecordSchema;
  /** The pages one entry of the site’s own collection can appear on, its own first. */
  pagesOf(id: string): PageLink[];
  render(path: string, records: { [id: string]: Body }, purpose: 'preview', look: Look): RenderedPage;
}
/**
 * One more screen beside the entries. `href` starts with `#/` and is not under `#/exhibitions` or `#/in`. It gets the entries of
 * the site’s own collection, its fields, and the address it is open at. `under` says where it is listed: beside the collections,
 * with what is the whole site’s, or in the settings, which have a list of their own.
 */
export interface Screen { label: string; href: string; icon: IconName; under: 'content' | 'site' | 'settings'; /** It has addresses of its own below `href`. */ deep?: true; render(entries: Entry[], schema: RecordSchema, at: string): React.ReactNode }
const isAt = (s: Screen, id: string | undefined) => id === s.href || !!s.deep && !!id?.startsWith(`${s.href}/`);
/** The settings’ own list. It begins with the way back. `rest` is only for who may use it. */
export const settingsList = (name: string, rest: NavItem[], at: string | undefined, back?: string): ShellProps['sections'] => [
  { items: back ? [{ label: 'Back to the site', href: back, icon: 'previous' }] : [] },
  { label: name, items: [{ label: 'Your account', href: ACCOUNT, icon: 'person', current: at === ACCOUNT }] },
  { label: 'This site', items: rest },
];
/** `what` says which Wiblet this is, for someone who isn’t in yet. Two can run on one computer. */
interface Entrance { inside(p: Inside): React.ReactNode; ownership?(): Promise<Ownership>; what?: string }
export interface Inside { person: Person; link: Connection; onSignOut(): void; /** They changed their own name. */ onNamed(name: string): void }

/** What an older server’s single draft is called here. */
export const ONLY = 'tides';
/** Finds what the draft names in this entry’s own lists, and nowhere else. */
const lookIn = (schema: RecordSchema, lists: ChoiceState): Look => {
  const { fields } = withChoices(schema, lists);
  return (fieldId, value) => {
    const f = fields.find(x => x.id === fieldId), phase = lists[fieldId]?.phase;
    const found = f && 'options' in f && f.options.find(o => o.value === value);
    if (found && (f.type !== 'image' || 'src' in found && found.src)) return found;
    const name = f?.label.toLowerCase() ?? '';
    return found || phase === 'reading' ? `Reading the ${name}…` : phase === 'failed' || phase === 'unlisted' ? `Can’t show this ${name} now` : `This ${name} isn’t available to you`;
  };
};
/** Drawn from the selected draft alone, so other entries don’t appear on the site’s own pages. */
const previewOf = (project: Project, schema: RecordSchema, id: string, lists: ChoiceState, releases: Releases): PreviewAdapter => {
  const look = lookIn(schema, lists), links = project.pagesOf(id);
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
  | { at: 'unclaimed'; command: string; installation: string | undefined }
  | { at: 'joining'; code: string; here: Person | null }
  | { at: 'in'; person: Person; link: Connection };

const lost = (left: Cleared) => left === 'cleared' ? ' Changes that weren’t saved were removed from this browser.'
  : left === 'failed' ? ' This browser didn’t let us remove its copy of your unsaved changes. Close this tab and clear its site data.' : '';

/** `inside` is what a signed-in person gets. `ownership` is for a server that can be without an owner. */
function App({ inside, ownership, what: given = '' }: Entrance) {
  const [where, setWhere] = useState<Where>({ at: 'checking' });
  const [what, setWhat] = useState(given);
  const know = (o?: Ownership) => { if (o?.claimed && o.installation) setWhat(`This is installation ${o.installation}, which has an owner.`); };
  // Someone who has just claimed it, or was signed in when this opened, hasn’t needed it before. Without an answer they can still sign in.
  useEffect(() => { if (where.at === 'out' && !what) ownership?.().then(know, () => {}); }, [where.at, what]);

  const enter = (person: Person) => {
    const link = connect({ person, onEnd: (why, left) => setWhere({ at: 'out',
      note: (why === 'expired' ? 'Your session has ended. Sign in again to carry on.' : 'Someone else has signed in to this browser, so this tab was closed.') + lost(left) }) });
    setWhere({ at: 'in', person, link });
  };
  const check = async () => {
    setWhere({ at: 'checking' });
    try {
      const person = await whoIsHere(), code = ownership && codeIn(location.hash);
      if (code) return setWhere({ at: 'joining', code, here: person });
      if (person) return enter(person);
      const note = lost(forget(sessionStorage)).trim(), owned = await ownership?.();
      know(owned);
      setWhere(owned && !owned.claimed ? { at: 'unclaimed', command: owned.command, installation: owned.installation } : { at: 'out', note });
    } catch { setWhere({ at: 'unreachable' }); }
  };
  const leave = async (note: string) => {
    setWhere({ at: 'leaving' });
    setWhere(await signOut() ? { at: 'out', note } : { at: 'stuck', note });
  };
  useEffect(() => { void check(); }, []);
  // A link opened in a tab that is here already changes only what follows the #. What isn’t saved stays in the tab.
  useEffect(() => { const go = () => { if (ownership && codeIn(location.hash)) location.reload(); }; addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  /** The link is spent or not wanted, so its code goes from the address too. */
  const gone = () => history.replaceState(null, '', LIST);

  switch (where.at) {
    case 'in': return <Fragment key={where.person.id}>{inside({ person: where.person, link: where.link, onSignOut: () => {
      const left = where.link.leave();
      void leave(left === 'failed' ? lost(left).trim() : '');
    }, onNamed: name => setWhere(was => was.at === 'in' ? { ...was, person: { ...was.person, name } } : was) })}</Fragment>;
    case 'unclaimed': return <Claim command={where.command} installation={where.installation} onIn={enter} onClosed={note => setWhere({ at: 'out', note })} />;
    case 'joining': return <Join code={where.code} here={where.here} onIn={person => { gone(); enter(person); }} onLeave={note => { gone(); if (where.here && !note) enter(where.here); else setWhere({ at: 'out', note }); }} />;
    case 'out': return <SignIn note={where.note} what={what} onIn={enter} />;
    case 'stuck': return <Door title="You may still be signed in"><p role="alert">The server didn’t confirm that you signed out. The draft is gone from this screen, but someone using this browser could open it again. {where.note}</p>
      <button type="button" className="wb-button" data-main autoFocus onClick={() => void leave(where.note)}>Try signing out again</button></Door>;
    case 'unreachable': return <Door title="Can’t reach Wiblet"><p role="alert">The server didn’t answer, so we don’t know if you’re signed in.</p>
      <button type="button" className="wb-button" data-main autoFocus onClick={() => void check()}>Try again</button></Door>;
    default: return <Door title="Wiblet"><p role="status">{where.at === 'leaving' ? 'Signing out…' : 'Checking who is signed in…'}</p></Door>;
  }
}

function SignIn({ note, what, onIn }: { note: string; what: string; onIn(person: Person): void }) {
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
    </form>{what && <p>{what}</p>}</Door>;
}

/** Where the site’s own collection is. An owner’s are under `#/in/<collection>`. */
const LIST = '#/exhibitions', IN = '#/in/', STRUCTURE = '#/structure', CHANGES = '#/changes';
export const ACCOUNT = '#/account';
const inside = /^#\/in\/([\w-]{1,100})(?:\/([\w-]{1,100}))?$/;
const addressOf = (id: string) => id.startsWith('#') ? id : id ? `${LIST}/${id}` : LIST;
const nothing = { subscribe: () => () => {}, get: () => null };
const noLists: ChoiceState = {};
const unlisted = { subscribe: () => () => {}, get: () => noLists };
/** An entry without pages of its own. */
const noPages: PreviewAdapter = { pages: () => [], render: () => Promise.reject(new Error('It has no page')), showing: async () => [] };

/** A collection as the screens use it. `id` is null for the site’s own. */
interface Kind { id: string | null; label: string; plural: string; mayAdd: boolean; schema: RecordSchema }
/** What a field may hold is asked for each entry. The project’s own options stand only where the server has no list. */
const kindOf = (c: Collection, own: RecordSchema | undefined): Kind => ({ id: c.main ? null : c.id, label: c.label, plural: c.plural, mayAdd: c.mayAdd, schema: { label: c.label, plural: c.plural, titleField: c.nameField ?? '',
  fields: c.fields.map(({ target: _, owner: __, shared: ___, ...f }) => {
    const mine = own?.fields.find(o => o.id === f.id);
    return (f.type === 'choice' || f.type === 'image' ? { ...f, options: mine && 'options' in mine ? mine.options : [] } : f) as Field;
  }) } });

export function Workbench({ person, link, onSignOut, onNamed, project, screens: given = [] }: Inside & { project: Project; screens?: Screen[] }) {
  /** Undefined until it has been read once, null when the server can’t say which collections there are. */
  const [structure, setStructure] = useState<Structure | null | undefined>(undefined);
  const { kinds, main } = useMemo(() => {
    const kinds = (structure?.collections ?? []).map(c => kindOf(c, project.schema)), own = project.schema;
    const main: Kind | null = kinds.find(k => k.id === null) ?? (own ? { id: null, label: own.label, plural: own.plural ?? `${own.label}s`, mayAdd: !structure, schema: own } : null);
    return { kinds: main ? [main, ...kinds.filter(k => k.id !== null)] : kinds, main };
  }, [structure, project]);
  /** The site’s own collection. Undefined until it has been read once, null when the server has only its one draft. */
  const [entries, setEntries] = useState<Entry[] | null | undefined>(undefined);
  /** The others, by their ID. */
  const [others, setOthers] = useState<{ [collection: string]: Entry[] }>({});
  /** For whoever has a field that holds one. */
  const pictures: Screen[] = structure?.collections.some(c => c.fields.some(f => f.type === 'image')) ? [{ label: 'Pictures', href: PICTURES, icon: 'picture', under: 'content', deep: true, render: (_, __, at) => <PicturesScreen link={link} at={at} adds={!!structure?.mayChange || kinds.some(k => k.mayAdd)} place={use => {
    const k = kinds.find(k => k.id === use.collection) ?? main ?? kinds[0]!;
    return { href: addressOf(idOf(k, use.id)), kind: k.plural, field: k.schema.fields.find(f => f.id === use.field)?.label ?? use.field };
  }} /> }] : [];
  /** Someone who doesn’t own the site has nothing to set but their own account. A server that can’t say who owns it says so on the screen itself. */
  const settings: Screen[] = [...(!structure || structure.mayChange ? given : []), ...(structure?.mayChange ? [{ label: 'Collections and fields', href: STRUCTURE, icon: 'structure' as const, under: 'settings' as const, render: () => <StructureScreen link={link} structure={structure} onRead={readList} /> }] : [])];
  const screens: Screen[] = entries && structure !== undefined ? [...pictures, ...settings,
    { label: 'Your account', href: ACCOUNT, icon: 'person', under: 'settings', render: () => <AccountScreen person={person} link={link} onNamed={onNamed} /> }] : [];
  const [unread, setUnread] = useState(false);
  const asked = useRef(0), hasList = useRef(false), mark = useRef<string | null | undefined>(undefined);
  /** The title being asked for in each collection. This and the next outlive the form, so leaving the list and coming back can’t make a second one. */
  const [creating, setCreating] = useState<{ [kind: string]: string }>({});
  /** Titles that had no clear answer, each with the operation ID to ask again with. */
  const [unclear, setUnclear] = useState<{ [kind: string]: ReadonlyMap<string, string> }>({});
  const readList = useCallback(async () => {
    const turn = ++asked.current;
    try {
      const [now, list] = await Promise.all([link.structure(), link.entries()]);
      if (list) hasList.current = true; // Even a late one says what kind of server this is.
      const more = Object.fromEntries(await Promise.all((now?.collections ?? []).filter(c => !c.main).map(async c => [c.id, await link.entries(c.id) ?? []] as const)));
      const late = turn !== asked.current;
      if (late && !list) return;
      if (!list && hasList.current) return setUnread(true); // It had a list, so this isn’t a server with one draft.
      // A late one is better than none, until a later read replaces it.
      setStructure(was => late && was !== undefined ? was : now); setOthers(was => late ? { ...more, ...was } : more); setEntries(was => late ? was ?? list : list);
      if (!late) { mark.current = now ? now.mark : null; setUnread(false); }
    }
    catch { if (turn === asked.current) setUnread(true); }
  }, [link]);

  const releases = useMemo(() => releaseConnection(link), [link]);
  /** Where this person may publish, if anywhere. */
  const place = usePlace(releases);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const go = () => setHash(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  /** Which list or entry an address of ours means. Null for any other screen. */
  const placeOf = (id: string): { kind: Kind; entry: string } | null => {
    const [, kind, entry = ''] = inside.exec(id) ?? [], found = kind ? kinds.find(k => k.id === kind) : id.startsWith('#') ? null : main;
    return found ? { kind: found, entry: kind ? entry : id } : null;
  };
  /** Where the address points, and what is open. They differ while unsaved work holds a switch back. '' is the site’s own list, and '#…' another screen or an owner’s collection. */
  const [shown, setShown] = useState<{ id: string; session: DraftSession | null; choices: ChoiceLists | null } | null>(null);
  const store = shown?.session ?? nothing;
  const state = useSyncExternalStore<SessionState | null>(store.subscribe, store.get), unsaved = !!state?.unsaved.length;
  // A collection that went out of sight while something typed in it isn’t saved keeps them there, until it is or they go elsewhere.
  const wanted = unsaved && hash === shown?.id ? hash : screens.some(s => isAt(s, hash)) || (inside.test(hash) && placeOf(hash)) ? hash : entries === null ? (hash === LIST ? '' : ONLY) : /^#\/exhibitions\/([\w-]{1,100})$/.exec(hash)?.[1] ?? '';
  const lists = useSyncExternalStore((shown?.choices ?? unlisted).subscribe, (shown?.choices ?? unlisted).get);
  const open = useRef<{ session: DraftSession; choices: ChoiceLists } | null>(null);
  const shut = () => { open.current?.session.close(); open.current?.choices.close(); open.current = null; };
  /** Where they are. A collection that went out of sight while open keeps its last name here, so what they typed is still on screen. Before anything is open, it is the site’s own list, if its name is known. */
  const kept = useRef<ReturnType<typeof placeOf>>(null), now = !shown ? main && { kind: main, entry: '' } : placeOf(shown.id) ?? (shown.session ? kept.current : null);
  kept.current = now;
  const kind = now?.kind ?? null, schema = kind?.schema ?? null, record = now?.entry ?? '';

  const move = (id: string) => {
    shut(); // Keeps unsent work in this tab and ignores late answers.
    const to = placeOf(id);
    if (to?.entry) {
      const { entry, kind: { schema: { fields } } } = to, { gateway, recovery, choices } = link.open(entries === null ? null : entry, entry);
      open.current = { session: new DraftSession({ draftId: entry, gateway, recovery, merges: longTexts(fields) }), choices: new ChoiceLists({ fields: pointing(fields), gateway: choices }) };
    }
    setShown({ id, session: open.current?.session ?? null, choices: open.current?.choices ?? null });
    void open.current?.session.open(); void open.current?.choices.read();
    if (shown && entries !== null) void readList(); // Titles may have changed.
  };
  const ready = entries !== undefined;
  useEffect(() => { if (ready && shown?.id !== wanted && !unsaved) move(wanted); }, [ready, wanted, shown, unsaved]);
  // A field added while this was open. What someone is typing stays.
  useEffect(() => { if (schema) { open.current?.session.merge(longTexts(schema.fields)); open.current?.choices.know(pointing(schema.fields)); } }, [schema, shown]);
  const releasing = shown?.id === '' && releaseRoute(hash) ? hash : '';
  useEffect(() => { if (shown) document.getElementById('wb-main')?.focus(); }, [shown, releasing, !!releasing && !!place]); // The last draws the screen anew once it is known what they may do.
  useEffect(() => { void readList(); return shut; }, [readList]);

  const atList = shown?.id === '', listing = !!now && !record, screen = screens.find(s => isAt(s, shown?.id)), route = atList ? releaseRoute(hash) : null, paged = kind?.id === null;
  const servedNow = useServed(releases, shown?.session && paged ? record : '', !!place);
  const served = place && paged ? servedNow : [];
  const prepares = !!place?.may.includes('prepare');
  const changes = useChanges(releases, prepares ? place!.id : null, `${shown?.id} ${releasing}`), [waited, setWaited] = useState(false);
  useEffect(() => { const enough = setTimeout(() => setWaited(true), 3000); return () => clearTimeout(enough); }, []); // Publishing didn’t answer. The rest is there all the same.
  useEffect(() => {
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      void open.current?.session.refresh(); open.current?.choices.recover(); void open.current?.choices.readNames();
      // The structure has changed for them, so read everything that depends on it. A server that has none isn’t asked again.
      if (mark.current) link.structure().then(s => { if (s && mark.current && s.mark !== mark.current) void readList(); }, () => {});
    };
    const back = () => { look(); void open.current?.choices.read(); if (listing && entries !== null) void readList(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', back); addEventListener('visibilitychange', look);
    return () => { clearInterval(every); removeEventListener('focus', back); removeEventListener('visibilitychange', look); };
  }, [listing, entries === null, readList, link]);

  const idOf = (k: Kind, entry = '') => k.id === null ? entry : `${IN}${k.id}${entry && `/${entry}`}`;
  const titled = (k: Kind, entry: string, title: string) => (shown?.id === idOf(k, entry) && state && Object.hasOwn(state.body, k.schema.titleField) ? String(state.body[k.schema.titleField] ?? '') : title) || `Untitled ${lower(k.label)}`;
  const listed = (k: Kind) => k.id !== null ? others[k.id] ?? [] : entries ?? (entries === null ? [{ id: ONLY, title: '' }] : []);
  /** An entry someone was sent to by its ID alone, such as from a release. */
  const entryAddress = (id: string) => addressOf(idOf(kinds.find(k => k.id !== null && listed(k).some(e => e.id === id)) ?? main ?? kinds[0]!, id));
  const preview = useMemo(() => paged && schema ? previewOf(project, schema, record, lists, releases) : noPages, [project, schema, paged, record, lists, releases]);
  /** The entry’s own list is read first, so that what was picked, perhaps added a moment ago, has its name and picture at once. */
  const choosing: React.ContextType<typeof PictureLibrary> = ({ field, chosen, onPick }) => <ChoosePicture link={link} chosen={chosen} onPick={async p => { await open.current?.choices.read(field); onPick(p.id, p.alt || undefined); }}>{main?.mayAdd || structure?.mayChange ? 'Choose or add a picture' : 'Choose a picture'}</ChoosePicture>;
  const leaving = shown !== null && shown.id !== wanted && unsaved;
  const stay = () => { history.replaceState(null, '', addressOf(shown!.id)); setHash(location.hash); document.getElementById('wb-main')?.focus(); };

  /** Which list of places is beside the screen. The settings have their own. Until it is known what someone may do here, there is none: a place that comes later would push the others down. */
  const set = screen?.under === 'settings', known = structure !== undefined && entries !== undefined && (place !== undefined || waited);
  const item = (x: Screen): NavItem => ({ label: x.label, href: x.href, icon: x.icon, current: x === screen }), at = (under: Screen['under']) => screens.filter(x => x.under === under).map(item);
  /** Where they were before the settings, for the way back. */
  const from = useRef(LIST), toSettings = [ACCOUNT, STRUCTURE, ...given.map(x => x.href)].some(href => hash === href || hash.startsWith(`${href}/`));
  useEffect(() => { if (known && !set && !toSettings) from.current = hash || LIST; }, [hash, known, set, toSettings]);
  const reviewing = route?.at === 'changes' || route?.at === 'review';
  const sections: ShellProps['sections'] = !known ? [] : set ? settingsList(person.name || person.email, at('settings').filter(x => x.href !== ACCOUNT), shown?.id, from.current) : [
    // Home goes first here, once there is a screen for it.
    { items: prepares && main ? [{ label: 'Changes', href: CHANGES, icon: 'publish', count: changes, current: reviewing }] : [] },
    // Pages goes first here.
    { label: 'Content', items: [...kinds.map((k): NavItem => ({ label: k.plural, href: addressOf(idOf(k)), icon: 'entries', current: !screen && !route && kind?.id === k.id })), ...at('content')] },
    // Menus, Site details and Design go here, before Releases. Give each a Screen with `under: 'site'`.
    { label: 'Site', items: [...at('site'), ...(place && main ? [{ label: 'Releases', href: '#/releases', icon: 'history' as const, current: !!route && !reviewing }] : [])] },
  ];
  /** What someone may set, beginning with their own account, which everyone has. */
  const foot: NavItem[] = !set && (known || !toSettings) ? [{ label: 'Settings', href: ACCOUNT, icon: 'settings' }, { label: person.name || person.email, name: `${person.name || person.email}, your account`, href: ACCOUNT, icon: 'person' }] : [];
  const frame = (content: React.ReactNode, status: React.ReactNode) => <Shell site={project} person={{ role: person.email }}
    account={<button type="button" className="wb-button" onClick={() => {
      if ((unsaved || link.hasKept()) && !confirm('Some changes aren’t saved yet. Sign out and lose them?')) return;
      shut(); onSignOut();
    }}>Sign out</button>}
    status={status} sections={sections} foot={foot}>
    {content}</Shell>;
  if (route && !place) return frame(<div className="wb-list"><h1>Releases</h1><p role="status">{place === undefined ? 'Reading what you may do here…' : 'You can’t take part in publishing here. Ask a site administrator if you need to.'}</p></div>, <span>Releases</span>);
  if (route && place && main) return <ReleaseArea route={route} releases={releases} line={link} place={place} schema={main.schema} own={id => project.pagesOf(id)[0]!} address={entryAddress} open={id => link.open(id, id)} frame={frame} />;
  const count = kind && listing ? listed(kind).length : 0;
  return frame(<>
    {leaving && state && kind && <Leaving state={state} schema={kind.schema} name={titled(kind, record, '')} onStay={stay} onLeave={() => move(wanted)} />}
    {shown?.session && kind ? <>
      {!paged && <Uses key={`uses ${shown.id}`} link={link} entry={record} one={lower(kind.label)} addressOf={u => addressOf(idOf(kinds.find(k => k.id === u.collection) ?? main ?? kind, u.id))} />}
      <PictureLibrary value={pictures.length ? choosing : null}><RecordEditor key={shown.id} recordId={record} schema={kind.schema} session={shown.session} choices={shown.choices ?? undefined} preview={preview} served={served} listing={{ label: kind.plural, href: addressOf(idOf(kind)) }}
        {...(prepares && paged ? { onReview: (field: string) => { justThis(link, record, field); location.hash = `#/review/${record}/${field}`; }, actions: <a className="wb-button" data-main={place?.alone ? '' : undefined} href={`#/review/${record}`}>{place?.alone ? 'Review and publish' : 'Review changes'}</a> } : {})} /></PictureLibrary></>
      : screen && (main || screen.href === ACCOUNT) ? screen.render(entries ?? [], main?.schema ?? { label: '', titleField: '', fields: [] }, shown!.id) : kind ? <div className="wb-list"><h1>{kind.plural}</h1>
        {unread && <p role="alert">Can’t read the list of {lower(kind.plural)}.{entries ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void readList()}>Try again</button></p>}
        {entries === undefined ? !unread && <p role="status">Reading the list…</p> : <>
          {count ? <ul>{listed(kind).map(e => <li key={e.id}><a href={addressOf(idOf(kind, e.id))}>{titled(kind, e.id, e.title)}<span>{e.id}</span></a></li>)}</ul> : <p>There are no {lower(kind.plural)} yet.</p>}
          {entries && (kind.mayAdd ? <Create key={kind.id} kind={kind} link={link} busy={creating[kind.id ?? ''] ?? ''} onBusy={title => setCreating(was => ({ ...was, [kind.id ?? '']: title }))}
            unclear={unclear[kind.id ?? ''] ?? new Map()} onUnclear={change => setUnclear(was => ({ ...was, [kind.id ?? '']: change(was[kind.id ?? ''] ?? new Map()) }))} onUnsure={() => void readList()} onCreated={entry => {
              asked.current++; // A list asked for before this may not have it.
              const add = (was: Entry[] = []) => [...was.filter(e => e.id !== entry.id), entry];
              if (kind.id === null) setEntries(was => add(was ?? [])); else setOthers(was => ({ ...was, [kind.id!]: add(was[kind.id!]) }));
              location.hash = addressOf(idOf(kind, entry.id));
            }} /> : <p>You can’t add {a(kind.label)}. Ask a site administrator if you need to.</p>)}</>}
      </div> : <div className="wb-list"><h1>{entries === undefined ? project.name : 'Nothing here yet'}</h1>
        {unread ? <p role="alert">Can’t read what is here. <button type="button" className="wb-button" onClick={() => void readList()}>Try again</button></p>
          : <p role="status">{entries === undefined ? 'Reading the list…' : 'Nobody has shared anything on this site with you. Ask a site administrator.'}</p>}</div>}
  </>, state ? <DraftLine state={state} served={served} /> : <span role="status">{!kind ? '' : kind.id === null && !entries ? (entries === null ? `One ${lower(kind.label)}` : kind.plural) : `${count} ${lower(count === 1 ? kind.label : kind.plural)}`}</span>);
}
const pointing = (fields: Field[]) => fields.filter(f => 'options' in f);
const longTexts = (fields: Field[]) => fields.filter(f => f.type === 'long-text').map(f => f.id);

/** Where something shared is used, as far as this person can see. The server never says that there is more. */
function Uses({ link, entry, one, addressOf }: { link: Connection; entry: string; one: string; addressOf(use: Use): string }) {
  const [uses, setUses] = useState<Use[] | null | undefined>(undefined);
  useEffect(() => {
    let turn = 0;
    const look = () => { if (document.visibilityState !== 'visible') return; const mine = ++turn; link.uses(entry).then(u => { if (mine === turn) setUses(u); }, () => {}); };
    look();
    const every = setInterval(look, 4000);
    addEventListener('focus', look);
    return () => { turn = Infinity; clearInterval(every); removeEventListener('focus', look); };
  }, [link, entry]);
  if (!uses) return null;
  const places = [...new Map(uses.map(u => [u.id, u])).values()];
  return <section className="wb-uses" aria-label={`Where this ${one} is used`}><p>{places.length ? <>Used in {places.map((u, n) => <Fragment key={u.id}>{n > 0 && ', '}<a href={addressOf(u)}>{u.title || 'one without a title'}</a></Fragment>)}. A change here shows in each draft. Visitors see it once a release includes it.</>
    : 'Nothing you can see uses this yet.'}</p></section>;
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
  kind: Kind;
  link: Connection;
  busy: string; onBusy(title: string): void;
  unclear: ReadonlyMap<string, string>; onUnclear(change: (was: ReadonlyMap<string, string>) => ReadonlyMap<string, string>): void;
  onCreated(entry: Entry): void; onUnsure(): void;
}
function Create({ kind, link, busy, onBusy, unclear, onUnclear, onCreated, onUnsure }: Creating) {
  /** What its first field is called, such as Title or Name. */
  const name = kind.schema.fields.find(f => f.id === kind.schema.titleField)?.label ?? 'Title', called = lower(name), one = lower(kind.label);
  const [problem, setProblem] = useState('');
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const create = async (title: string) => {
    if (busy) return;
    const before = unclear.get(title), operationId = before ?? crypto.randomUUID();
    onBusy(title); setProblem('');
    const said = await link.create(title, operationId, kind.id ?? undefined).catch(() => null); // Null when the session ended, which has its own screen.
    onBusy('');
    if (!said) return;
    // Being denied a repeat says nothing about the first try.
    const open = said.status === 'unknown' || (said.status === 'denied' && before !== undefined);
    onUnclear(was => { const now = new Map(was); if (open) now.set(title, operationId); else now.delete(title); return now; });
    if (!here.current) return onUnsure(); // They have moved on, so don’t take them anywhere.
    if (said.status === 'created') return onCreated(said.entry);
    if (said.status === 'unknown') return onUnsure();
    setProblem(said.status === 'refused' ? `That ${called} wasn’t accepted. Change it and try again.` : `You don’t have permission to create ${a(kind.label)}.`);
  };
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const title = String(new FormData(e.currentTarget).get('title')).trim();
    if (title) void create(title); else if (!busy) setProblem(`Give it a ${called} first. You can change it later.`);
  };
  return <form className="wb-create" onSubmit={submit}><h2>New {one}</h2>
    <label>{name} of the new {one}<input name="title" autoComplete="off" /></label>
    <button className="wb-button" data-main aria-disabled={!!busy}>{busy ? 'Creating…' : `Create ${one}`}</button>
    <p role="alert">{problem}</p>
    {[...unclear.keys()].map(title => <p key={title} role="alert">The server didn’t give a clear answer, so “{title}” may or may not have been created. Trying again can’t make a second one.{' '}
      <button type="button" className="wb-button" aria-disabled={!!busy} onClick={() => void create(title)}>{busy === title ? 'Trying again…' : 'Try again'}</button></p>)}</form>;
}

export function start(entrance: Entrance): void {
  createRoot(document.getElementById('root')!).render(<App {...entrance} />);
}
