import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import './connected.css';
import './pages.css';
import './site.css';
import './entries.css';
import './structure.css';
import './first-launch.css';
import './tour.css';
import { Caution, ChoiceLists, DraftLine, DraftSession, Empty, MENU, More, Notice, PAGE, pageFields, PageHead, PictureLibrary, RecordEditor, Said, Shell, Waiting, Words, withChoices, type IconName, type MoreItem, type NavItem, type ShellProps, type Body, type ChoiceState, type Json, type Field, type PageLink, type PreviewAdapter, type RecordSchema, type RenderedPage, type SessionState } from '../src/index.ts';
import { AccountScreen } from './account.tsx';
import { Welcome } from './first-launch/welcome.tsx';
import { Door } from './door.tsx';
import { Join } from './join.tsx';
import { MENU_LIST, MenusScreen, siteItems } from './menus.tsx';
import { PAGES, PagesScreen, SiteFields, useSite } from './pages.tsx';
import { Home, HOME } from './home.tsx';
import { forgetRecent, opened } from './home.ts';
import { codeIn } from './people-access.ts';
import { servedAtOf } from './served-at.ts';
import { prepares as mayPrepare, inOrder, releaseRoute, screenOf, usual } from './places.ts';
import { draftAt, draftOf } from './draft-address.ts';
import { tellOthers } from './elsewhere.ts';
import { longTexts, pointing } from './open-drafts.ts';
import { ReleaseArea, justThis, onStage, servedPreview, useChanges, usePlaces, useServed, type Answered } from './release-area.tsx';
import { releaseConnection, type Releases } from './release-connection.ts';
import { connect, forget, signIn, signOut, whoIsHere, type Cleared, type Collection, type Connection, type Entry, type Ownership, type Person, type SiteContent, type Structure, type Use } from './connection.ts';
import { EntryList, Publishing, type Listed, type Seen } from './entry-list.tsx';
import { choosingWith } from './picture-dialog.tsx';
import { DocumentsScreen } from './documents.tsx';
import { DOCUMENTS, MEDIA, renamed, unfinished } from './picture-library.tsx';
import { PicturesScreen, type Place } from './pictures.tsx';
import { COMING, noPageHere } from './no-page.ts';
import { pagesByEntry } from './on-site.ts';
import type { SiteCode } from './site-code/site-code.ts';
import type { Look } from './site-code/template.ts';
import { drawnOn, film, settled, sitePreview, type Everything } from './site-preview.ts';
import { useAround, useAway, useKept, useOverdue, useWhole } from './use-site-code.ts';
import { SourceCode } from './source.tsx';
import { STRUCTURE, StructureScreen } from './structure.tsx';
import { HELP, PRACTICE } from './tour/at.ts';
import { HelpScreen } from './tour/help.tsx';
import { Practice, PRACTICE_SAYS } from './tour/practice.tsx';
import type { Tour } from './tour/progress.ts';
import { usePublished } from './tour/published.ts';
import { stepsFor } from './tour/steps.ts';
import { stepOf, TourPanel } from './tour/tour.tsx';
import { lower } from './words.ts';

/** The site whose entries these are. Its fields and its page template are its own. */
export interface Project {
  name: string;
  /** The second line under the name. */
  address: string;
  /** Its own fields, for a server that can’t say which there are. An installation always can. */
  schema?: RecordSchema;
  /** The site’s own code, behind its wall, to draw every page with everything that is on the site. */
  code?: SiteCode;
  /** Only for the local example, whose pages are drawn by code of the admin’s own, each from one entry alone. */
  own?: {
    /** The pages one entry of the site’s own collection can appear on, its own first. */
    pagesOf(id: string): PageLink[];
    render(path: string, records: { [id: string]: Body }, purpose: 'preview', look: Look): RenderedPage;
  };
}
/**
 * One more screen beside the entries. `href` starts with `#/` and is not under `#/exhibitions` or `#/in`. It gets the entries of
 * the site’s own collection, its fields, and the address it is open at. `under` says where it is listed: beside the collections,
 * with what is the whole site’s, in the settings, which have a list of their own, or at the foot of either list.
 */
export interface Screen { label: string; href: string; icon: IconName; under: 'content' | 'site' | 'settings' | 'foot'; /** It has addresses of its own below `href`. */ deep?: true; render(entries: Entry[], schema: RecordSchema, at: string): React.ReactNode }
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
  return Object.assign((fieldId: string, value: string) => {
    const f = fields.find(x => x.id === fieldId), phase = lists[fieldId]?.phase;
    const found = f && 'options' in f && f.options.find(o => o.value === value);
    const name = f?.label.toLowerCase() ?? '', coming = f?.type === 'image' && found && !found.src;
    if (found && !coming) return f.type === 'document' ? { ...found, src: `/files/${value}/document.pdf` } : found;
    return phase === 'reading' || coming ? `Reading the ${name}…` : phase === 'failed' || phase === 'unlisted' ? `Can’t show this ${name} now` : `This ${name} isn’t available to you`;
  }, { film });
};
/** Drawn from the selected draft alone, so other entries don’t appear on the site’s own pages. */
const previewOf = (project: NonNullable<Project['own']>, schema: RecordSchema, id: string, lists: ChoiceState, releases: Releases): PreviewAdapter => {
  const look = lookIn(schema, lists), links = project.pagesOf(id);
  return {
    pages: () => links,
    async render({ path, source }) {
      if (source.kind === 'served') return servedPreview(releases, path, source.destinationId);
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
      note: (why === 'expired' ? 'Your session has ended. Sign in again to carry on.' : 'Someone else has signed in to this browser, so this tab was closed.') + lost(left === 'none' && unfinished(link) ? 'cleared' : left) }) });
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
  const gone = () => history.replaceState(null, '', HOME);

  switch (where.at) {
    case 'in': return <Fragment key={where.person.id}>{inside({ person: where.person, link: where.link, onSignOut: () => {
      const left = where.link.leave();
      void leave(left === 'failed' ? lost(left).trim() : '');
    }, onNamed: name => setWhere(was => was.at === 'in' ? { ...was, person: { ...was.person, name } } : was) })}</Fragment>;
    case 'unclaimed': return <Welcome command={where.command} installation={where.installation} onIn={enter} onClosed={note => setWhere({ at: 'out', note })} />;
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
        : person === null ? 'This browser didn’t keep your sign-in. Allow cookies for this address, then try again.'
          : 'The server didn’t answer as expected, so we don’t know if you’re signed in. Try again.');
  };
  return <Door title="Sign in to Wiblet" foot={what}>
    <form method="post" onSubmit={e => void submit(e)}>
      <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <Said>{problem}</Said>
      <button className="wb-button" data-main aria-disabled={busy}><Words of={['Sign in', 'Signing in…']} show={busy ? 1 : 0} /></button>
    </form></Door>;
}

/** For words that come later at the foot of a list. A second line would push up all that is above it. */
const ONE_LINE = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
/** Where the site’s own collection is. An owner’s are under `#/in/<collection>`. */
const LIST = '#/exhibitions', IN = '#/in/', CHANGES = '#/changes';
export const ACCOUNT = '#/account';
/** Where an entry is edited, for a screen that knows only its collection. */
export const editAt = (collection: Pick<Collection, 'id' | 'main'> | undefined, id: string) => !collection || collection.main ? `${LIST}/${id}` : `${IN}${collection.id}/${id}`;
/** Fewer entries of a list, by what follows it, such as `~attention`. No entry can have such an ID. */
const fewer = /^(#\/(?:exhibitions|in\/[\w-]{1,100}))\/~([\w-]{1,100})$/;
const inside = /^#\/in\/([\w-]{1,100})(?:\/([\w-]{1,100}))?$/;
/** The address, after putting an older one of ours right. */
const hashNow = () => { const now = renamed(location.hash); if (now !== location.hash) history.replaceState(history.state, '', now); return now; };
const addressOf = (id: string) => id.startsWith('#') ? id : id ? `${LIST}/${id}` : LIST;
const nothing = { subscribe: () => () => {}, get: () => null };
const noLists: ChoiceState = {};
const unlisted = { subscribe: () => () => {}, get: () => noLists };
/** The page of an entry of the site’s own collection, or what the template would list first for it if it has none now. */
const itsOwn = (all: Everything | null | undefined, id: string): PageLink | undefined => { const path = all && pagesByEntry(all).get(id); return all?.pages.find(p => p.path === path) ?? all?.facts.first(id); };
/** Before anything of the site is read. */
const NOTHING: Collection[] = [], UNREAD: SiteContent = { mark: '', entries: {}, names: {} };
/** An entry without pages of its own. */
const noPages: PreviewAdapter = { pages: () => [], render: () => Promise.reject(new Error('It has no page')), showing: async () => [] };

/** A collection as the screens use it. `id` is null for the site’s own. */
interface Kind { id: string | null; label: string; plural: string; mayAdd: boolean; schema: RecordSchema; /** One of the parts every site can have, with a screen of its own. */ part?: Collection['part'] | undefined; /** The site’s code shows it by itself, so it is published by itself. */ drawn?: true; /** Nobody hears of it: connection.ts. */ unused?: true }
/** What a field may hold is asked for each entry. The project’s own options stand only where the server has no list. */
export const kindOf = (c: Collection, own?: RecordSchema): Kind => ({ id: c.main ? null : c.id, label: c.label, plural: c.plural, mayAdd: c.mayAdd, part: c.part, ...(c.drawn ? { drawn: true as const } : {}), ...(c.unused ? { unused: true as const } : {}), schema: { label: c.label, plural: c.plural, titleField: c.part === 'details' || c.part === 'design' ? '' : c.nameField ?? '', // There is one, and it goes by what it is.
  fields: c.fields.map(({ target: _, owner: __, shared: ___, ...f }) => {
    const mine = own?.fields.find(o => o.id === f.id);
    return (f.type === 'choice' || f.type === 'image' || f.type === 'document' ? { ...f, options: mine && 'options' in mine ? mine.options : [] } : f) as Field;
  }) } });

export function Workbench({ person, link, onSignOut, onNamed, project, screens: given = [], tour }: Inside & { project: Project; screens?: Screen[]; /** How far this person is with the first look round. Left out where a server keeps nothing of it, and then there is neither a tour nor Help. */ tour?: Tour | undefined }) {
  /** Undefined until it has been read once, null when the server can’t say which collections there are. */
  const [collected, setStructure] = useState<Structure | null | undefined>(undefined);
  /** With what the site’s code shows of each. */
  const structure = useMemo(() => collected && { ...collected, collections: drawnOn(collected.collections, project.code?.draws), ...(collected.away ? { away: drawnOn(collected.away, project.code?.draws) } : {}) }, [collected, project.code]);
  const { kinds, main } = useMemo(() => {
    const kinds = (structure?.collections ?? []).map(c => kindOf(c, project.schema)), own = project.schema;
    const main: Kind | null = kinds.find(k => k.id === null) ?? (own ? { id: null, label: own.label, plural: own.plural ?? `${own.label}s`, mayAdd: !structure, schema: own } : null);
    return { kinds: main ? [main, ...kinds.filter(k => k.id !== null)] : kinds, main };
  }, [structure, project]);
  /** The site’s own collection. Undefined until it has been read once, null when the server has only its one draft. */
  const [entries, setEntries] = useState<Entry[] | null | undefined>(undefined);
  /** The others, by their ID. */
  const [others, setOthers] = useState<{ [collection: string]: Entry[] }>({});
  const site = useSite(link, !!project.code), { content } = site.state, late = useSyncExternalStore(site.store.pictures.subscribe, site.store.pictures.count);
  /** Every page and every menu of the site, for a server that gives all of it in one answer. */
  const pages: Screen[] = project.code && structure && content !== null ? [{ label: 'Home', href: HOME, icon: 'home', under: 'site', render: () => <Home {...whole!} {...{ person, releases, stage, published }} {...(unsaid ? { places: undefined, place: undefined } : { places, place })} changes={compared?.of === place?.id ? changes : undefined} compared={answer?.of === place?.id ? answer : undefined} late={unsaid ? slow : waited} owns={structure.mayChange} name={project.name} settings={given.map(x => x.href)} /> }, { label: 'Pages', href: PAGES, icon: 'page', under: 'content', deep: true, render: (_, __, at) => <PagesScreen {...whole!} {...(at === PAGES ? drawn : {})} link={link} changes={changes} stage={stage} at={at} /> },
    { label: 'Menus', href: MENU_LIST, icon: 'menu', under: 'site', render: () => <MenusScreen {...whole!} {...drawn} changes={changes} stage={stage} /> }] : [];
  /** Where a use of a picture or a document is. */
  const used: Place = use => {
    const k = kinds.find(k => k.id === use.collection) ?? main ?? kinds[0]!;
    return { href: addressOf(idOf(k, use.id)), kind: k.plural, field: k.schema.fields.find(f => f.id === use.field)?.label ?? use.field };
  };
  /** For whoever has a field that holds one. */
  const pictures: Screen[] = structure?.collections.some(c => c.fields.some(f => f.type === 'image' || f.type === 'document')) ? [{ label: 'Media', href: MEDIA, icon: 'picture', under: 'content', deep: true, render: (_, __, at) => {
    const Shown = at === DOCUMENTS || at.startsWith(`${DOCUMENTS}/`) ? DocumentsScreen : PicturesScreen;
    return <Shown link={link} at={at} adds={!!structure.mayChange || kinds.some(k => k.mayAdd && !k.part)} place={used} />;
  } }] : [];
  /** Someone who doesn’t own the site has nothing to set but their own account. A server that can’t say who owns it says so on the screen itself. */
  const settings: Screen[] = [...(!structure || structure.mayChange ? given : []), ...(structure?.mayChange ? [{ label: 'Collections and fields', href: STRUCTURE, icon: 'structure' as const, under: 'settings' as const, deep: true as const, render: (_: Entry[], __: RecordSchema, at: string) => <StructureScreen {...{ link, structure, at }} onRead={readList} site={project.code && { code: project.code, content }}
    count={c => (c.main ? entries ?? undefined : others[c.id])?.length} listAt={c => c.main ? LIST : `${IN}${c.id}`} people={given.find(x => x.icon === 'people')?.href} shown={{ stages: places ?? (waited ? [] : undefined), ask: releases.still }} changes={prepares ? CHANGES : undefined} /> }] : [])];
  const screens: Screen[] = entries && structure !== undefined ? [...pages, ...pictures, ...settings,
    { label: 'Your account', href: ACCOUNT, icon: 'person', under: 'settings', render: () => <AccountScreen person={person} link={link} onNamed={onNamed} /> },
    ...(tour ? [{ label: 'Help', href: HELP, icon: 'help' as const, under: 'foot' as const, deep: true as const, render: () => practising ? <Practice back={toured?.href} /> : shown?.id === PRACTICE && !sure ? <><PageHead title="Help" /><div className="wb-body"><Waiting label="Reading what you may do here…" rows={2} /></div></> : <HelpScreen tour={tour} steps={steps} why={sure ? undefined : 'Reading what you may do here…'} /> }] : [])] : [];
  const [unread, setUnread] = useState(false);
  const asked = useRef(0), hasList = useRef(false), hasStructure = useRef(false), mark = useRef<string | null | undefined>(undefined);
  /** The title being asked for in each collection. This and the next outlive the form, so leaving the list and coming back can’t make a second one. */
  const [creating, setCreating] = useState<{ [kind: string]: string }>({});
  /** Titles that had no clear answer, each with the operation ID to ask again with. */
  const [unclear, setUnclear] = useState<{ [kind: string]: ReadonlyMap<string, string> }>({});
  const readList = useCallback(async () => {
    const turn = ++asked.current;
    try {
      const [now, list] = await Promise.all([link.structure(), link.entries()]);
      if (now) hasStructure.current = true;
      if (list) hasList.current = true; // Even a late one says what kind of server this is.
      const more = Object.fromEntries(await Promise.all((now?.collections ?? []).filter(c => !c.main).map(async c => [c.id, await link.entries(c.id) ?? []] as const)));
      const late = turn !== asked.current;
      if (late && !list) return;
      if ((!list && hasList.current) || (!now && hasStructure.current)) return setUnread(true); // It had these, so this isn’t an older server. What was read stays.
      // A late one is better than none, until a later read replaces it.
      setStructure(was => late && was !== undefined ? was : now); setOthers(was => late ? { ...more, ...was } : more); setEntries(was => late ? was ?? list : list);
      if (!late) { mark.current = now ? now.mark : null; setUnread(false); }
    }
    catch { if (turn === asked.current) setUnread(true); }
  }, [link]);

  const releases = useMemo(() => releaseConnection(link), [link]);
  /** Where this person may publish, if anywhere, and where their changes go unless they choose. That is remembered in this tab. */
  const places = usePlaces(releases), [last, setLast] = useState(() => link.keep('place').load('changes'));
  const place = places && usual(places, last), apart = !!structure?.mayChange && places?.length === 0 && given.some(x => x.href === '#/installation'), published = usePublished(link, releases, apart), unsaid = apart && published === undefined, [slow, setSlow] = useState(false);
  /** It is asked only once their stages are known, which may be long after the start. So it has three seconds of its own. */
  useEffect(() => { if (!unsaid) return; const enough = setTimeout(() => setSlow(true), 3000); return () => { clearTimeout(enough); setSlow(false); }; }, [unsaid]);
  /** `sift` is which entries of a list are asked for. It is no part of where someone is: what is open stays, and so does the keyboard. */
  const [full, setHash] = useState(hashNow), [, listAt, sift = ''] = fewer.exec(full) ?? [], hash = listAt ?? full;
  useEffect(() => { const go = () => setHash(hashNow()); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  /** Which list or entry an address of ours means. Null for any other screen. */
  const placeOf = (id: string): { kind: Kind; entry: string } | null => {
    const [, kind, entry = ''] = inside.exec(id) ?? [], found = kind ? kinds.find(k => k.id === kind) : id.startsWith('#') ? null : main;
    return found && (entry || !found.part) ? { kind: found, entry: kind ? entry : id } : null; // A part has a screen of its own in place of a list.
  };
  /** Where the address points, and what is open. They differ while unsaved work holds a switch back. '' is the site’s own list, and '#…' another screen or an owner’s collection. */
  const [shown, setShown] = useState<{ id: string; session: DraftSession | null; choices: ChoiceLists | null } | null>(null);
  const store = shown?.session ?? nothing;
  const state = useSyncExternalStore<SessionState | null>(store.subscribe, store.get), unsaved = !!state?.unsaved.length;
  // A collection that went out of sight while something typed in it isn’t saved keeps them there, until it is or they go elsewhere.
  const asksFor = unsaved && hash === shown?.id ? hash : (!hash || hash === '#/') && screens.some(s => s.href === HOME) ? HOME : screens.some(s => isAt(s, hash)) || (inside.test(hash) && placeOf(hash)) ? hash : entries === null ? (hash === LIST ? '' : ONLY) : /^#\/exhibitions\/([\w-]{1,100})$/.exec(hash)?.[1] ?? '';
  /** An address from before the site’s own collection was `unused` leads to nothing that anyone hears of. What is asked for of a release has no screen of its own, so it looks the same here. */
  const wanted = main?.unused && !asksFor.startsWith('#') && !releaseRoute(hash) && screens.some(s => s.href === HOME) ? HOME : asksFor;
  const lists = useSyncExternalStore((shown?.choices ?? unlisted).subscribe, (shown?.choices ?? unlisted).get);
  const open = useRef<{ session: DraftSession; choices: ChoiceLists; /** Stops telling this person’s other tabs what is typed here. */ quiet?(): void } | null>(null);
  const shut = () => { open.current?.quiet?.(); open.current?.session.close(); open.current?.choices.close(); open.current = null; };
  /** Where they are. A collection that went out of sight while open keeps its last name here, so what they typed is still on screen. Before anything is open, it is the site’s own list, if its name is known. */
  const kept = useRef<ReturnType<typeof placeOf>>(null), now = !shown ? main && { kind: main, entry: '' } : placeOf(shown.id) ?? (shown.session ? kept.current : null);
  kept.current = now;
  const kind = now?.kind ?? null, schema = kind?.schema ?? null, record = now?.entry ?? '';

  const move = (id: string) => {
    shut(); // Keeps unsent work in this tab and ignores late answers.
    const to = placeOf(id);
    if (to?.entry) {
      opened(person.id, to.entry);
      const { entry, kind: { schema: { fields } } } = to, { gateway, recovery, choices } = link.open(entries === null ? null : entry, entry);
      open.current = { session: new DraftSession({ draftId: entry, gateway, recovery, merges: longTexts(fields) }), choices: new ChoiceLists({ fields: pointing(fields), gateway: choices }) };
      if (project.code) open.current.quiet = tellOthers(person.id, entry, open.current.session);
    }
    setShown({ id, session: open.current?.session ?? null, choices: open.current?.choices ?? null });
    void open.current?.session.open(); void open.current?.choices.read();
    if (shown && entries !== null) void readList(); // Titles may have changed.
    if (shown && project.code) void site.store.read();
  };
  const ready = entries !== undefined;
  useEffect(() => { if (ready && shown?.id !== wanted && !unsaved) move(wanted); }, [ready, wanted, shown, unsaved]);
  // A field added while this was open. What someone is typing stays.
  useEffect(() => { if (schema) { open.current?.session.merge(longTexts(schema.fields)); open.current?.choices.know(pointing(schema.fields)); } }, [schema, shown]);
  const releasing = shown?.id === '' ? screenOf(hash) : '';
  useEffect(() => { if (shown && !document.activeElement?.closest('.wb-tour')) document.getElementById('wb-main')?.focus(); }, [shown, releasing, !!releasing && !!place]); // Whoever goes round with the tour keeps the keyboard there. The last draws the screen anew once it is known what they may do.
  useEffect(() => { void readList(); return shut; }, [readList]);

  const atList = shown?.id === '', listing = !!now && !record, screen = screens.find(s => isAt(s, shown?.id)), route = atList ? releaseRoute(hash) : null, paged = kind?.id === null || !!kind?.part || !!kind?.drawn;
  const servedNow = useServed(releases, shown?.session && paged ? record : '', !!place);
  const served = place && paged ? servedNow : [];
  const prepares = mayPrepare(place), [answer, setAnswer] = useState<Answered>();
  /** For whoever sends changes, and beside each page and menu for whoever else takes part in publishing. */
  const heard = useChanges(releases, place && (prepares || pages.some(x => x === screen)) ? place.id : null, `${shown?.id} ${releasing}`, setAnswer), compared = heard && places?.some(p => p.id === heard.of) ? heard : undefined, several = !!places && (places.length > 1 || !!places[0]?.private);
  /** With several stages, or only a private one, which has no visitors: the one that the count and every list are about. */
  const stage = several ? compared?.label ?? place?.label : undefined, changes = useMemo(() => compared && (several ? onStage(compared, [MENU.items, ...kinds.map(k => k.schema.titleField)]) : compared.changes), [compared, several, kinds]), [waited, setWaited] = useState(false);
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
  const titled = (k: Kind, entry: string, title: string) => (shown?.id === idOf(k, entry) && state && Object.hasOwn(state.body, k.schema.titleField) ? String(state.body[k.schema.titleField] ?? '') : title) || (k.part && !k.schema.titleField ? k.label : `Untitled ${lower(k.label)}`);
  const listed = (k: Kind) => k.id !== null ? others[k.id] ?? [] : entries ?? (entries === null ? [{ id: ONLY, title: '' }] : []);
  /** Two with one title are told apart by the start of their IDs. */
  const rowsOf = (k: Kind): Listed[] => { const titles = new Map<string, number>(), all = listed(k).map(e => ({ id: e.id, title: titled(k, e.id, e.title) })); for (const { title } of all) titles.set(title, (titles.get(title) ?? 0) + 1); return all.map(e => ({ ...e, href: addressOf(idOf(k, e.id)), mark: titles.get(e.title)! > 1 ? e.id.slice(0, 8) : undefined })); };
  const rows = useMemo(() => listing && kind && entries !== undefined ? rowsOf(kind) : undefined, [listing, kind, entries, others]);
  /** What is chosen in each list, for as long as they are signed in. */
  const seen = useRef<{ [kind: string]: Seen }>({});
  /** An entry someone was sent to by its ID alone, such as from a release. */
  const entryAddress = (id: string) => { const k = kinds.find(k => k.id !== null && listed(k).some(e => e.id === id)); return k ? addressOf(idOf(k, id)) : siteAddress(id); };
  const titleOf = (id: string) => { for (const k of kinds) { const e = listed(k).find(x => x.id === id); if (e) return titled(k, id, e.title); } return undefined; };
  /** The same, for one that may have been made a moment ago. */
  const siteAddress = useCallback((id: string, collection = content?.entries[id]?.collection) => { const k = kinds.find(k => k.id !== null && k.id === collection) ?? main ?? kinds[0]!; return addressOf(idOf(k, id)); }, [kinds, main, content]);
  /** The states in these lists have more room on a site with several stages. So on opening one of them straight away, its rows wait until that is known. */
  const drawn = place === undefined && !waited ? { state: { ...site.state, content: undefined } } : {};
  const whole = project.code && structure ? { code: project.code, collections: structure.collections, store: site.store, state: site.state, address: siteAddress } : null, own = kind?.id ?? structure?.collections.find(c => c.main)?.id;
  /** What a collection’s own screens know of it and of the rest of the site. An owner’s settings for it have an address of their own. */
  const collection = structure?.collections.find(c => c.id === own && !c.part), around = whole && collection && content !== null ? { ...whole, collection, ...(structure?.mayChange ? { settings: (id: string) => `${STRUCTURE}/${id}` } : {}) } : undefined;
  const read = content || content === undefined && site.state.failed, on = useMemo(() => project.code && structure && paged && record && own && read ? { id: record, collection: own } : null, [project, !!structure, paged, record, own, !!read]);
  const around_ = useAround(project.code, structure?.collections ?? NOTHING, content ?? UNREAD, on);
  /** Why there is no page beside the fields. It is about the site as it is stored, and one that was just made is read from its own draft until it is there. */
  const its = content?.entries[record]?.body ?? state?.saved;
  const withIt = useMemo(() => !content || content.entries[record] || !its || !own ? content : { ...content, entries: { ...content.entries, [record]: { collection: own, revision: 0, body: its } } }, [content, its, own, record]);
  const all = useWhole(project.code, structure?.collections ?? NOTHING, withIt), away = useAway(project.code), asks = !!project.code && !!structure && !!content && !!its && !!own;
  /** Its pages and the word about having none, both of one state of the site: one that came before the other would leave an empty place for a moment. Undefined until both are known. */
  const here = useKept(useMemo(() => {
    if (on && around_?.content !== (content ?? UNREAD)) return undefined;
    if (!asks) return { around: around_, noPage: null };
    const why = all === null || all?.entries === withIt!.entries ? settled(all, () => noPageHere(all, structure!.collections, record, own!, STRUCTURE, away)) : undefined;
    return why && { around: around_, noPage: why.said };
  }, [on, around_, content, asks, all, away, withIt, structure, own, record]), `${own} ${record}`), noPage = here?.noPage ?? null;
  const preview = useMemo((): PreviewAdapter | undefined => {
    if (!paged || !schema || !record) return noPages;
    if (!project.code || content === null) return kind?.part || kind?.drawn || !project.own ? noPages : previewOf(project.own, schema, record, lists, releases);
    // A template that stops leaves the fields as they are. They still work and still save.
    const found = here?.around;
    return !on || !found ? undefined : found.around ? sitePreview({ code: project.code, collections: found.collections, content: found.content, pictures: site.store.pictures, entry: on, lists, address: siteAddress, served: (path, destinationId) => servedPreview(releases, path, destinationId) }, found.around) : noPages;
  }, [project, schema, paged, record, lists, releases, here?.around, on, content === null, late, away, siteAddress]);
  /** Its page is there, or the word about having none. The fields never wait for that longer than a moment: they then come beside an empty place for the page. */
  const settledOn = !!preview && !!here && !(project.code && structure && content === undefined && !site.state.failed), overdue = useOverdue(shown?.session ? !settledOn : undefined), shownPreview = settledOn ? preview : noPages;
  const servedAt = servedAtOf(served, structure?.collections.find(c => c.id === content?.entries[record]?.collection), record);
  /** The same one from letter to letter, so that the editor doesn’t begin anew at each. */
  const template = state?.body[PAGE.template], waiting = state && kind?.part === 'pages' ? Object.keys({ ...state.conflicts, ...state.typed, ...state.issues }).sort().join(' ') : '';
  const shownSchema = useMemo(() => schema && structure && kind?.part === 'pages' ? pageSchema(schema, structure.collections, template, waiting.split(' ')) : null, [schema, structure, kind?.part, template, waiting]);
  const fielded = (editor: (more: MoreItem[]) => React.ReactNode) => whole && state && (kind?.part || kind?.drawn) ? <SiteFields {...whole} entry={record} schema={kind.schema} session={shown!.session!} draft={state} preview={shownPreview} servedAt={servedAt} several={several}>{editor}</SiteFields> : editor([]);
  /** An entry’s own page, for a screen that isn’t about one entry. Undefined until that is known. */
  const ownPage = useCallback((id: string): PageLink | undefined => {
    const path = content?.entries[id]?.body[PAGE.path];
    if (typeof path === 'string') return { path, label: 'This page' };
    const listed = project.own?.pagesOf(id)[0], found = listed ? { said: listed } : !project.code || content === null || site.state.failed || away ? { said: itsOwn(all, id) } : all === undefined ? undefined : settled(all, () => itsOwn(all, id));
    return found && (found.said ?? { path: '/', label: 'The front page' });
  }, [content, project, site.state.failed, away, all]);
  const choosing = choosingWith(link, () => open.current?.choices, !!main?.mayAdd || !!structure?.mayChange);
  const leaving = shown !== null && shown.id !== wanted && unsaved;
  const stay = () => { history.replaceState(null, '', addressOf(shown!.id)); setHash(location.hash); document.getElementById('wb-main')?.focus(); };

  useEffect(() => { // An entry asks for itself.
    const ask = (e: BeforeUnloadEvent) => { if (unfinished(link)) e.preventDefault(); };
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [link]);

  /** Which list of places is beside the screen. The settings have their own. Until it is known what someone may do here, there is none: a place that comes later would push the others down. */
  const set = screen?.under === 'settings', known = structure !== undefined && entries !== undefined && (place !== undefined || waited) && (!project.code || content !== undefined || site.state.failed || waited);
  const item = (x: Screen): NavItem => ({ label: x.label, href: x.href, icon: x.icon, current: x === screen }), at = (under: Screen['under']) => screens.filter(x => x.under === under && !pages.includes(x)).map(item);
  /** The places of the site’s own parts. */
  const parts = whole && content !== null ? siteItems(whole.collections, id => others[id] ?? [], siteAddress, route ? undefined : kind?.part ?? (screen?.href === PAGES ? 'pages' : screen?.href === MENU_LIST ? 'menus' : undefined)) : { content: [], site: [] };
  /** Where they were before the settings, for the way back. */
  const from = useRef(''), toSettings = [ACCOUNT, STRUCTURE, ...given.map(x => x.href)].some(href => hash === href || hash.startsWith(`${href}/`));
  useEffect(() => { if (known && !set && !toSettings) from.current = full; }, [full, known, set, toSettings]);
  const reviewing = route?.at === 'review';
  /** The places of the site itself, which the tour goes by wherever someone is. */
  const everywhere: ShellProps['sections'] = !known ? [] : [
    { items: [...screens.filter(x => x.href === HOME).map(item), ...(prepares && main ? [{ label: 'Changes', href: CHANGES, icon: 'review' as const, count: changes?.size, current: reviewing }] : [])] },
    { label: 'Content', items: [...parts.content, ...kinds.filter(k => !k.part && !k.unused).map((k): NavItem => ({ label: k.plural, href: addressOf(idOf(k)), icon: 'entries', current: !screen && !route && kind?.id === k.id })), ...at('content')] },
    { label: 'Site', items: [...parts.site, ...at('site'), ...(place && main ? [{ label: 'Releases', href: '#/releases', icon: 'release' as const, current: !!route && !reviewing }] : [])] },
  ];
  /** What this person can do in each list. While the entries aren’t there yet, it is only known where they may add. */
  const held = Object.fromEntries((structure?.collections ?? []).filter(c => !c.unused && (!c.part || c.part === 'pages')).map(c => {
    const inIt = content && Object.entries(content.entries).filter(([, e]) => e.collection === c.id).map(([id]) => id);
    return [c.part ? PAGES : c.main ? LIST : `${IN}${c.id}`, { some: inIt && inIt.length > 0, adds: c.mayAdd, changes: !inIt?.length ? false : inIt.every(id => content!.mayChange?.includes(id)) || inIt.some(id => content!.mayChange?.includes(id)) && 'some' }];
  }));
  /** The server has said all that the steps go by. Half of it would lead someone to the wrong step. */
  const sure = known && !!structure && !!places && !unsaid && (!project.code || content !== undefined);
  /** Nothing until then, and for someone who has been given nothing. */
  const steps = tour && sure && structure && main ? stepsFor({ sections: everywhere, settings: at('settings').map(x => x.href), places, lists: held, owns: !!structure.mayChange, published }) : [], toured = tour && stepOf(tour, steps);
  /** Only someone who can change something on the site has a page to practise on, also if they come by its address. */
  const practising = shown?.id === PRACTICE && steps.some(s => s.practice);
  /** The place that the tour is about has a mark, except while they practise. */
  const marked = (items: NavItem[]): NavItem[] => toured && !practising ? items.map(i => i.href === toured.href ? { ...i, toured: true } : i) : items;
  const sections = (!known ? [] : set ? settingsList(person.name || person.email, at('settings').filter(x => x.href !== ACCOUNT), shown?.id, from.current || (screens.some(x => x.href === HOME) ? HOME : LIST)) : everywhere).map(s => ({ ...s, items: marked(s.items) }));
  /** What someone may set, beginning with their own account, which everyone has. */
  const foot: NavItem[] = !known && toSettings ? [] : [...marked(at('foot')), ...!set ? [{ label: 'Settings', href: ACCOUNT, icon: 'settings' as const }, { label: person.name || person.email, name: `${person.name || person.email}, your account`, href: ACCOUNT, icon: 'person' as const }] : []];
  const frame = (content: React.ReactNode, status: React.ReactNode) => <Shell site={project} person={{ id: person.id, role: person.email }}
    account={<><button type="button" className="wb-button" onClick={() => {
      if ((unsaved || link.hasKept() || unfinished(link)) && !confirm('Some changes aren’t saved yet. Sign out and lose them?')) return;
      shut(); forgetRecent(person.id); onSignOut();
    }}>Sign out</button><SourceCode /></>}
    status={status} sections={sections} foot={foot} tour={tour && steps.length > 0 && <TourPanel tour={tour} steps={steps} at={practising ? PRACTICE : shown?.id === PRACTICE ? HELP : shown?.id ?? ''} />}>
    {content}</Shell>;
  if (route && !place) return frame(<div className="wb-list"><h1>Releases</h1><p role="status">{place === undefined ? 'Reading what you may do here…' : 'You can’t take part in publishing here. Ask a site administrator if you need to.'}</p></div>, <span>Releases</span>);
  if (route && place && main) return <ReleaseArea route={route} releases={releases} line={link} places={places!} place={place} onPlace={id => { setLast(id); try { link.keep('place').store('changes', id); } catch { /* It is remembered until this page is gone. */ } }} schema={main.schema} draws={project.code?.draws} own={ownPage} address={entryAddress} title={titleOf} open={id => link.open(id, id)} frame={frame} />;
  const count = kind && listing ? listed(kind).length : 0;
  return frame(<>
    {shown?.session && kind ? <>
      {(!paged || kind.drawn) && <Uses key={`uses ${shown.id}`} link={link} entry={record} one={lower(kind.label)} addressOf={u => addressOf(idOf(kinds.find(k => k.id === u.collection) ?? main ?? kind, u.id))} />}
      {!settledOn && !overdue ? <><PageHead title={titled(kind, record, titleOf(record) ?? '')} /><p className={content ? 'wb-loading wb-waiting' : 'wb-loading'} role="status">Reading the site…</p></>
        : fielded(more => <PictureLibrary value={pictures.length ? choosing : null}><RecordEditor key={shown.id} recordId={record} schema={shownSchema ?? kind.schema} all={kind.schema.fields} more={more} session={shown.session!} choices={shown.choices ?? undefined} preview={shownPreview} noPage={settledOn ? noPage : COMING} pageLater={!settledOn || away} served={served} full={whole && content ? path => kind.part === 'pages' && path === shownPreview.pages(record)[0]?.path ? draftOf(record) : draftAt(path) : undefined} listing={kind.part === 'details' || kind.part === 'design' ? undefined : kind.part === 'menus' ? { label: kind.plural, href: MENU_LIST } : kind.part ? { label: 'Pages', href: PAGES } : { label: kind.plural, href: addressOf(idOf(kind)) }}
        ask={leaving && state && <Leaving state={state} schema={kind.schema} name={titled(kind, record, '')} onStay={stay} onLeave={() => move(wanted)} />}
        {...(prepares && paged ? { onReview: (field: string) => { justThis(link, record, field); location.hash = `#/review/${record}/${field}`; }, actions: <a className="wb-button" data-main={place?.alone ? '' : undefined} href={`#/review/${record}`} aria-label={place?.alone ? 'Review and publish' : 'Review changes'}><span>Review<span className="wb-wide"> {place?.alone ? 'and publish' : 'changes'}</span></span></a> } : prepares && !paged && around ? { actions: <Publishing key={record} {...around} id={record} /> } : {})} /></PictureLibrary>)}</>
      : screen && (main || screen.href === ACCOUNT || screen.href === HELP) ? screen.render(entries ?? [], main?.schema ?? { label: '', titleField: '', fields: [] }, shown!.id) : kind ? <EntryList key={kind.id} kind={kind} mayAdd={entries ? kind.mayAdd && !kind.unused : undefined} link={link} unread={unread} onRead={() => void readList()} stage={stage} changes={changes} comparing={place === undefined ? !waited : prepares && answer?.of !== place?.id} entries={project.code && place === undefined && !waited && rows?.length ? undefined : rows} around={around} href={addressOf(idOf(kind))} show={sift} seen={seen.current[kind.id ?? ''] ??= { words: '', all: false }}
        busy={creating[kind.id ?? ''] ?? ''} onBusy={title => setCreating(was => ({ ...was, [kind.id ?? '']: title }))}
        unclear={unclear[kind.id ?? ''] ?? new Map()} onUnclear={change => setUnclear(was => ({ ...was, [kind.id ?? '']: change(was[kind.id ?? ''] ?? new Map()) }))} onCreated={entry => {
          asked.current++; // A list asked for before this may not have it.
          const add = (was: Entry[] = []) => [...was.filter(e => e.id !== entry.id), entry];
          if (kind.id === null) setEntries(was => add(was ?? [])); else setOthers(was => ({ ...was, [kind.id!]: add(was[kind.id!]) }));
          location.hash = addressOf(idOf(kind, entry.id));
        }} /> : <><PageHead title={entries === undefined ? project.name : 'Nothing here yet'} /><div className="wb-body">
        {unread ? <div role="alert"><Empty title="Can’t read what is here." action={<button type="button" className="wb-button" onClick={() => void readList()}>Try again</button>}>The server didn’t answer. Nothing has been lost.</Empty></div>
          : entries === undefined ? <Waiting label="Reading the list…" rows={4} /> : <Empty title="Nobody has shared anything on this site with you.">Ask a site administrator.</Empty>}</div></>}
  </>, state ? <DraftLine state={state} served={served} beside={place?.id} /> : <span role="status" style={stage ? ONE_LINE : undefined}>{!kind ? practising ? PRACTICE_SAYS : screen?.href === MENU_LIST && changes && stage ? `Compared with ${stage}` : '' : kind.id === null && !entries ? (entries === null ? `One ${lower(kind.label)}` : kind.plural) : `${count} ${lower(count === 1 ? kind.label : kind.plural)}${listing && changes && stage ? `, compared with ${stage}` : ''}`}</span>);
}
/** One page’s fields: its template first, then what that template shows. At the end are any others where something waits for this person, because nowhere else could they settle it. */
export const pageSchema = (schema: RecordSchema, collections: Collection[], template: Json | undefined, waiting: string[]): RecordSchema => {
  const fields = pageFields(schema.fields, collections.find(c => c.part === 'pages')?.templates ?? [], template);
  return { ...schema, fields: [...fields.filter(f => f.id === PAGE.template), ...fields.filter(f => f.id !== PAGE.template), ...schema.fields.filter(f => !fields.includes(f) && waiting.includes(f.id))] };
};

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
  // Its line is there from the start, so that the answer pushes nothing.
  const places = [...new Map((uses ?? []).map(u => [u.id, u])).values()], called = (u: Use) => u.title || 'one without a title', more = places.slice(3);
  return <section className="wb-uses" aria-label={uses ? `Where this ${one} is used` : undefined}>{uses && <div>{places.length ? <>Used in {places.slice(0, 3).map((u, n) => <Fragment key={u.id}>{n > 0 && ', '}<a href={addressOf(u)}>{called(u)}</a></Fragment>)}{more.length > 0 && <> and <More label={`where this ${one} is used`} text={`${more.length} more`} word items={more.map(u => ({ label: called(u), onSelect: () => { location.hash = addressOf(u); } }))} /></>}</>
    : 'Nothing you can see uses this yet.'}</div>}<Caution id="wb-uses-help" about={`changing this ${one}`} tone="help">{places.length > 0 && 'A change here shows in each draft. Visitors see it once a release includes it.'}</Caution></section>;
}

/** Shown while unsaved work holds a switch back. If saving finishes, the switch happens by itself. */
function Leaving({ state, schema, name, onStay, onLeave }: { state: SessionState; schema: RecordSchema; name: string; onStay(): void; onLeave(): void }) {
  const fields = state.unsaved.map(f => schema.fields.find(x => x.id === f)?.label ?? f).join(', ');
  const unsure = state.unsaved.some(f => Object.hasOwn(state.unsure, f));
  // Asking again about a save with no answer is also ‘saving’. It mustn’t sound like news, or move the buttons, each time.
  const saving = !unsure && ['waiting', 'saving'].includes(state.phase) && !Object.keys(state.typed).length;
  return <Notice actions={<><button type="button" className="wb-button" onClick={onStay}>Stay here</button><button type="button" className="wb-button" onClick={onLeave}>{state.kept ? 'Leave anyway' : 'Leave and lose it'}</button></>}>
    {saving ? <strong>Saving {name} before you leave it…</strong> : <><strong>{fields} in {name} {unsure ? 'may not be' : state.unsaved.length > 1 ? 'aren’t' : 'isn’t'} saved.</strong> {state.kept
      ? 'If you leave, your change is kept in this tab and comes back when you open it again. Closing the tab or signing out loses it.' : 'This browser can’t keep a copy, so leaving loses your change.'}</>}</Notice>;
}

export function start(entrance: Entrance): void {
  createRoot(document.getElementById('root')!).render(<App {...entrance} />);
}
