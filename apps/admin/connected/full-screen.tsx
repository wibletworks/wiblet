import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import './full-screen.css';
import { Decisions, Notice, describeDraft, DESIGN, DETAILS, DraftSession, Empty, FieldSheet, Icon, PAGE, PictureLibrary, PreviewFrame, stateWord, Status, useComing, useFields, whyNot, Words, type Json, type Pointing, type PreviewAdapter, type PreviewSource, type RecordSchema } from '../src/index.ts';
import type { Connection, Person, SiteContent, Structure } from './connection.ts';
import { draftAt, draftRoute, leads, type DraftRoute } from './draft-address.ts';
import { Elsewhere } from './elsewhere.ts';
import { alsoOn, FullFields, fieldsLeft, leaveFields } from './full-screen-fields.tsx';
import { opened } from './home.ts';
import { OpenDrafts, type OpenDraft } from './open-drafts.ts';
import { LOOK, PAGES, useSite, useSiteFields } from './pages.tsx';
import { choosingWith } from './picture-dialog.tsx';
import { unfinished } from './picture-library.tsx';
import { usual } from './places.ts';
import { servedAtOf } from './served-at.ts';
import { usePlaces, useServed } from './release-area.tsx';
import { releaseConnection } from './release-connection.ts';
import { NoPlace, type SiteCode } from './site-code/site-code.ts';
import { anyPage, blank, drawnOn, pageOf, lookAt, NOWHERE, recordOf, settled, sitePreview, titleOf, type Everything } from './site-preview.ts';
import { useAround, useAway, useKept, useWhole } from './use-site-code.ts';
import { kindOf, pageSchema } from './workbench.tsx';

/** What is on screen. `key` stays the same while it is the same page, also at another address. `entry` is whose page it is, for one that is edited here. */
export interface Place { path: string; key: string; entry?: string }
/** The page an address means. `was` is the page before, which is followed if it has moved. */
export function placeOf(all: Everything, route: DraftRoute, was: Place | null): Place {
  const own = (entry: string) => all.pages.find(p => p.entry === entry)?.path;
  if ('entry' in route) {
    const { entry } = route, path = pageOf(all, entry);
    // One that is off the site is still drawn for whoever asks for it by its name.
    return { path: path ?? NOWHERE, key: entry, entry };
  }
  const { path } = route, mine = was?.path === path ? was.entry : undefined, moved = mine !== undefined && own(mine);
  // Someone changed the address of the page on screen, perhaps to one that another page has too.
  if (mine !== undefined && moved) return { path: moved, key: mine, entry: mine };
  const found = all.pages.find(p => p.path === path);
  if (found) return { path, key: found.entry ?? path, ...(found.entry ? { entry: found.entry } : {}) };
  // It was taken off the site while it was on screen, so it may come back.
  return mine === undefined ? { path, key: path } : { path, key: mine, entry: mine };
}
type Read = Pick<SiteContent, 'entries' | 'names'>;
/** Whether something that could be read before can’t be any more: an entry, a field, or the name of what a field still has. */
export const hides = (was: Read | undefined, now: Read | undefined): boolean => !!was && !!now
  && (Object.entries(was.entries).some(([id, { body }]) => !now.entries[id] || Object.keys(body).some(f => !Object.hasOwn(now.entries[id]!.body, f)))
    || Object.entries(was.names).some(([f, ids]) => Object.keys(ids).some(id => now.names[f]?.[id] === undefined && Object.values(now.entries).some(e => JSON.stringify(e.body[f] ?? null).includes(JSON.stringify(id))))));

/** The step in the browser’s history that someone is at, and whether they were there before. */
function step(): { step: string; back: boolean } {
  const had: unknown = history.state?.step;
  if (typeof had === 'string') return { step: had, back: true };
  const step = crypto.randomUUID();
  history.replaceState({ step }, '');
  return { step, back: false };
}

const LOOK_AGAIN = 2000, nothing = () => {}, looking: PreviewSource = { kind: 'draft', body: {} };
/** Stands where no draft is open. It has nothing in it and asks nobody. */
const never = () => new Promise<never>(() => {}), NO_DRAFT = new DraftSession({ draftId: '', gateway: { read: never, save: never } }), NO_SCHEMA: RecordSchema = { label: '', titleField: '', fields: [] };
/** Kinds of field that have room beside what was chosen on the page. The others are only among the fields at the side. */
const SMALL = ['text', 'long-text', 'date', 'choice', 'image', 'document', 'video'], /** Of those, the ones that nobody can type on the page itself. */ PICKED = ['date', 'choice', 'image', 'document', 'video'], /** Kinds that no part of a page stands for. */ UNSEEN = ['address', 'option', 'colour'];
const NOBODY: string[] = [], NONE: Structure['collections'] = [], UNREAD: SiteContent = { mark: '', entries: {}, names: {} };
/** Room for the bubble after the end of a page. */
const BUBBLE = 76, NARROW = '(max-width:700px)';
function useNarrow(): boolean { const query = useMemo(() => matchMedia(NARROW), []); return useSyncExternalStore(f => { query.addEventListener('change', f); return () => query.removeEventListener('change', f); }, () => query.matches); }
/** Whether something in a draft waits for this person. */
const waits = ({ session }: OpenDraft): boolean => { const s = session.get(); return Object.keys(s.conflicts).length > 0 || s.withdrawn.length > 0 || s.lostCopy || (describeDraft(s).tone === 'stop' && s.phase !== 'read-only') || (s.phase === 'read-only' && s.unsaved.length > 0); };
/** One word about all of them: the one that matters most. */
const STATES = ['Not saved', 'Saving', 'Read only', 'Saved', 'Draft'];
export const stateOf = (open: OpenDraft[]): number => Math.min(STATES.length - 1, ...open.map(o => STATES.indexOf(stateWord(o.session.get()))).filter(n => n >= 0));
const STOPPED = 'This page can’t be drawn. The site’s template stopped, and whoever looks after its code has to correct that.', NOT_NOW = 'This page can’t be shown just now. It is tried again by itself.';

export interface FullScreenProps { person: Person; link: Connection; code: SiteCode; /** Where an entry is edited. */ editAt(collection: Structure['collections'][number] | undefined, id: string): string }
/** The draft of the whole site in the whole window, as a visitor would have it. It follows what is saved, and what this person types in another tab. */
export function FullScreen({ person, link, code, editAt }: FullScreenProps) {
  const { store, state: { content: stored, failed } } = useSite(link, true, LOOK_AGAIN);
  const late = useSyncExternalStore(store.pictures.subscribe, store.pictures.count, store.pictures.count);
  const [collected, setStructure] = useState<Structure | null>(), [tries, setTries] = useState(0);
  const structure = useMemo(() => collected && { ...collected, collections: drawnOn(collected.collections, code.draws) }, [collected, code]);
  // The site’s mark changes with its collections too.
  useEffect(() => {
    let on = true, again: ReturnType<typeof setTimeout> | undefined;
    void link.structure().then(s => { if (on) setStructure(s); }, () => { if (on) again = setTimeout(() => setTries(n => n + 1), LOOK_AGAIN); });
    return () => { on = false; clearTimeout(again); };
  }, [link, stored?.mark, tries]);

  const [, heard] = useState(0), elsewhere = useRef<Elsewhere>(null);
  useEffect(() => {
    const tabs = elsewhere.current = new Elsewhere(person.id, () => { heard(n => n + 1); const { content } = store.get(); if (content && tabs.ahead(content)) void store.read(false); });
    const every = setInterval(() => tabs.ask(), 2 * LOOK_AGAIN);
    return () => { clearInterval(every); tabs.close(); elsewhere.current = null; };
  }, [person.id, store]);

  // An old drawing must not stay when a right to read something ended, whatever becomes of the next one.
  const [sight, setSight] = useState({ stored, frame: 0 });
  if (sight.stored !== stored) setSight({ stored, frame: sight.frame + Number(hides(sight.stored ?? undefined, stored ?? undefined)) });

  const [said, setSaid] = useState(''), /** Another screen in this tab, which waits until all is saved. */ [leaving, setLeaving] = useState<string | null>(null);
  /** The address, how often someone went somewhere, and at which step that is. */
  const [at, setAt] = useState(() => ({ hash: location.hash, n: 1, ...step() }));
  useEffect(() => {
    const go = () => { const here = step(); setLeaving(null); setAt(was => ({ hash: location.hash, n: was.n + 1, ...here })); setSaid(''); };
    addEventListener('hashchange', go);
    return () => removeEventListener('hashchange', go);
  }, []);
  // ---- What is open for changes ----
  const drafts = useMemo(() => new OpenDrafts(link, person.id), [link, person.id]), changed = useSyncExternalStore(drafts.subscribe, drafts.count);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') drafts.look(); }, every = setInterval(look, 2 * LOOK_AGAIN), ask = (e: BeforeUnloadEvent) => { if (drafts.unsaved() || unfinished(link)) e.preventDefault(); };
    addEventListener('focus', look); addEventListener('beforeunload', ask);
    return () => { clearInterval(every); removeEventListener('focus', look); removeEventListener('beforeunload', ask); drafts.close(); };
  }, [drafts]);
  /** `marked` says that the page has its areas, so a click can choose one. Until then it is still a visitor’s. */
  const [editing, setEditing] = useState(false), [marked, setMarked] = useState(false);
  /** The entry that is being changed, on the page called `on`. Without it, it is the page’s own. */
  const [chosen, setChosen] = useState<{ on: string; entry: string } | null>(null);
  const active = useRef<string | null>(null);

  const typed = elsewhere.current?.count() ?? 0, content = useMemo(() => stored && (elsewhere.current?.over(stored, editing ? chosen?.entry ?? active.current : null) ?? stored), [stored, typed, editing, chosen]);
  const route = useMemo(() => draftRoute(at.hash) ?? { path: '/', at: null }, [at.hash]);
  const all = useWhole(code, structure?.collections ?? NONE, structure ? content : null), listed_ = all !== undefined, stopped_ = all === null, away_ = useAway(code);
  const from = useMemo(() => listed_ && content && structure ? { code, collections: structure.collections, content } : null, [code, structure, content, listed_, stopped_, away_]);
  const last = useRef<Place | null>(null), place = useMemo((): Place => {
    if (all) return placeOf(all, route, last.current);
    // Where the template can’t even list its pages, the one that was there stays only until someone goes elsewhere.
    const path = 'path' in route ? route.path : '';
    return last.current && (!path || path === last.current.path) ? last.current : { path, key: path };
  }, [all, route]);
  useEffect(() => {
    if (!all) return;
    last.current = place;
    if (place.path === NOWHERE || ('path' in route && route.path === place.path)) return;
    history.replaceState(history.state, '', draftAt(place.path)); setAt(was => ({ ...was, hash: location.hash }));
  }, [all, place, route]);

  // A field added while a draft is open, or a text that has got lines, counts in it from then on.
  useEffect(() => { for (const c of structure?.collections ?? []) drafts.know(c.id, kindOf(c).schema.fields); }, [drafts, structure]);

  const mayChange = content?.mayChange ?? NOBODY, own = place.entry ?? (all && recordOf(all, place.path)), mine = own && mayChange.includes(own) ? own : null;
  /** Whether there is anything here that this person may change. */
  const mayNow = useMemo(() => !!mine || (!!all && mayChange.length > 0 && all.pages.some(p => p.path === place.path) ? settled(all, () => all.facts.on(place.path, place.entry).some(id => mayChange.includes(id)))?.said : false), [mine, all, place.path, place.entry, mayChange]), may = useKept(mayNow, place.key) ?? false;
  const now = editing ? (chosen?.on === place.key && mayChange.includes(chosen.entry) ? chosen.entry : mine) : null, collectionOf = (id: string) => structure?.collections.find(c => c.id === content?.entries[id]?.collection);
  active.current = now;
  useEffect(() => {
    const c = now && collectionOf(now);
    if (now && c && !drafts.get(now)) { drafts.open(now, c.id, kindOf(c).schema.fields); opened(person.id, now); }
  }, [now, drafts, structure]);
  const draft = now ? drafts.get(now) : undefined, collection = draft && structure?.collections.find(c => c.id === draft.collection), whole_ = useMemo(() => collection ? kindOf(collection).schema : NO_SCHEMA, [collection]);
  const session = draft?.session ?? NO_DRAFT, live = useSyncExternalStore(session.subscribe, session.get), design: Json | undefined = live.body[PAGE.template], waiting_ = Object.keys({ ...live.conflicts, ...live.typed, ...live.issues }).sort().join(' ');
  /** As the editor has them: for a page, what its template shows. */
  const given = useMemo(() => collection?.part === 'pages' && structure ? pageSchema(whole_, structure.collections, design, waiting_.split(' ')) : whole_, [whole_, collection, structure, design, waiting_]);
  // What visitors have now is asked for as in the editor, for the word about it in each field’s menu.
  const releases = useMemo(() => releaseConnection(link), [link]), places = usePlaces(releases), stage = places && usual(places, null), several = !!places && (places.length > 1 || !!places[0]?.private), servedNow = useServed(releases, collection?.main || collection?.part ? now ?? '' : '', !!stage), served = stage ? servedNow : [];
  const servedAt = servedAtOf(served, structure?.collections.find(c => c.id === content?.entries[now ?? '']?.collection), now ?? '');
  const { tools, more, around } = useSiteFields({ code, collections: structure?.collections ?? [], store, state: store.get(), address: id => editAt(collectionOf(id), id), entry: now ?? '', schema: whole_, session, draft: live, servedAt, several });
  const root = useRef<HTMLDivElement>(null), { state, label, go, inside, visit, refuse, said: about, sheet, asks } = useFields({ session, choices: draft?.choices, schema: given, all: whole_.fields, tools, root });
  /** Its draft is there, or the answer that it can’t be had. */
  const known = !!draft && state.phase !== 'loading';

  /** Which page the frame has. A new frame has none. */
  const drawn = useRef<string | null>(null), newest = useRef(0), [title, setTitle] = useState(''), here = `${sight.frame} ${place.key}`;
  const stay = now ? content?.entries[now]?.body : undefined;
  const source = useMemo((): PreviewSource => !now ? looking : { kind: 'draft', body: known && Object.keys(state.saved).length ? state.body : stay ?? {} }, [now, known, state.body, state.saved, stay]), shownSource = useRef(source);
  shownSource.current = source;
  const around_ = useAround(code, structure?.collections ?? NONE, content ?? UNREAD, useMemo(() => editing && now && content?.entries[now] ? { id: now, collection: content.entries[now].collection } : null, [editing, now, now && content?.entries[now]?.collection]));
  /** Which pages show a field, with this one among them. It waits until that can be told. */
  const showing = useMemo((): PreviewAdapter['showing'] => ask => !now || !around_ ? new Promise(() => {}) : around_.around ? sitePreview({ code, collections: around_.collections, content: around_.content, pictures: store.pictures, entry: { id: now, collection: around_.content.entries[now]?.collection ?? '' }, lists: {}, address: id => id, served: () => Promise.reject(new Error('This shows only the draft')) }, around_.around).showing(ask) : Promise.resolve([]), [code, store, now, around_]);
  const shows = useRef(showing); shows.current = showing;
  /** The page on screen. The other one also says which pages show a field, for the fields beside it. */
  const adapter = useMemo((): PreviewAdapter => {
    const off = place.path === NOWHERE ? place.entry : undefined;
    const site = editing && from ? { ...from, pictures: store.pictures, entry: { id: now ?? '', collection: (now && from.content.entries[now]?.collection) || '' }, lists: sheet.lists, address: (id: string) => editAt(collectionOf(id), id), served: () => Promise.reject(new Error('This shows only the draft')) } : null;
    const page = async ({ source, still }: { source: PreviewSource; still?: () => boolean }) => site && source.kind === 'draft' ? await anyPage(site, place.path, source.body, { of: place.entry, off, still }) : null;
    return { pages: () => [], showing: async ask => (await shows.current(ask)).filter(l => l.path !== place.path), async render(ask) {
      // An editor’s page is also drawn with other words in it, to see how it prints them. That one is never on screen.
      if (site && ask.source !== shownSource.current) { const tried = await page(ask); if (!tried) throw new Error('there is no such page'); return tried; }
      const mine = ++newest.current, had = (key: string | null, title: string) => { if (mine === newest.current) { drawn.current = key; setTitle(title); } };
      try {
        if (!from) throw new Error('nothing to draw from');
        const r = await page(ask) ?? await lookAt({ ...from, pictures: store.pictures }, place.path, 'visitor', { of: place.entry, off, still: ask.still });
        had(here, titleIn(r.html));
        return r;
      } catch (error) {
        if (drawn.current === here) throw error; // What is on screen is this page, as it was before.
        had(null, '');
        return blank(error instanceof NoPlace ? NOT_NOW : STOPPED);
      }
    } };
  }, [code, from, place.path, place.entry, here, store, late, editing, now, sheet.lists]), everywhere = useMemo((): PreviewAdapter => ({ ...adapter, showing }), [adapter, showing]);
  useEffect(() => { const was = document.title; return () => { document.title = was; }; }, []);
  useEffect(() => { document.title = title ? `Draft · ${title}` : 'Draft'; }, [title]);

  const [focus, setFocus] = useState(0);
  const browse = (href: string) => {
    const to = leads(href, place.path === NOWHERE ? '/' : place.path);
    setSaid('');
    if (!to) return setSaid('That link goes nowhere a preview can go.');
    if ('out' in to) return away(to.out);
    const hash = draftAt(to.path, to.at);
    if (hash === location.hash) return setAt(was => ({ ...was, n: was.n + 1, back: false }));
    location.hash = hash;
  };

  // ---- Changing something ----
  const [pointing, setPointing] = useState<Pointing | null>(null), [panel, setAbove] = useState<{ entry: string; ids: string[] } | null>(null), above = panel && panel.entry === now ? panel.ids : null;
  /** The fields beside the page. On a computer they are as this person left them. On a phone they come from below, over the page, so they wait until they are asked for. */
  const narrow = useNarrow(), [aside, setAside] = useState(() => fieldsLeft(person.id)), [below, setBelow] = useState(false), fields = editing && (narrow ? below : aside), [tall, setTall] = useState(0), [reveal, setReveal] = useState(0), [arrive, setArrive] = useState(0), /** Whether they have found out by now what a click on the page does. */ [knows, setKnows] = useState(false);
  const turn = (on: boolean) => { if (!on && root.current!.querySelector('.wb-over')!.contains(document.activeElement)) setFocus(n => n + 1); if (narrow) setBelow(on); else { setAside(on); leaveFields(person.id, on); } };
  const { onDown, onCurrent } = useComing(useCallback((id: string) => { setPointing(was => was?.part === id ? was : was?.fieldIds.includes(id) ? { ...was, part: id } : { fieldIds: [id], part: id }); setReveal(n => n + 1); }, []));
  /** What was chosen in another entry, until the page has that entry’s areas and its draft is there. */
  const next = useRef<{ entry: string; at: Pointing; occurrence: string | null } | null>(null), [choose, setChoose] = useState<{ n: number; occurrence: string; part: string | null } | null>(null);
  const shut = useCallback((back: boolean) => {
    // Leaving the box is what uses a date that was typed, so leave it before it goes.
    const at = document.activeElement;
    if (at instanceof HTMLElement && at.closest('.wb-above')) at.blur();
    setAbove(null);
    if (back) setFocus(n => n + 1);
  }, []);
  /** Goes to the field of an area: beside it, or among the fields at the side if they are there and it is a text, as in the editor. A menu has room only there. */
  const point = ({ fieldIds, part }: Pointing) => {
    const ids = fieldIds.filter(id => given.fields.some(f => f.id === id)), at = part && ids.includes(part) ? part : ids[0], type = (id: string) => given.fields.find(f => f.id === id)!.type;
    setSaid('');
    if (!at) return setSaid(whyNot(true));
    const small = SMALL.includes(type(at)) && (!fields || !narrow && PICKED.includes(type(at)));
    setPointing({ fieldIds: ids, part: at }); setAbove(small ? { entry: now!, ids: type(at) === 'date' ? ids.filter(id => type(id) === 'date') : [at] } : null); go(at);
    if (!small) { if (narrow) setBelow(true); else setAside(true); setReveal(n => n + 1); }
  };
  /** The page that is in the frame now has the areas of the entry that is open. */
  const drawnWith = (a: PreviewAdapter) => {
    if (!editing || a !== adapter || (now && !known)) return;
    setMarked(true);
    const to = next.current;
    if (!to || to.entry !== now) return;
    next.current = null;
    // Back on the page’s own, the click does what it does there. For another entry, whose it is has to be said first.
    const { occurrence } = to;
    setKnows(true);
    if (now === own && occurrence !== null) setChoose(was => ({ n: (was?.n ?? 0) + 1, occurrence, part: to.at.part })); else point(to.at);
  };
  const begin = () => { setSaid(''); setEditing(true); setFocus(n => n + 1); };
  /** Goes to the fields of something else on the page, or back to the page’s own. */
  const openFields = (entry: string | null) => { shut(false); if (inside !== null) visit(null); next.current = null; setPointing(null); setSaid(''); setChosen(entry === null ? null : { on: place.key, entry }); setArrive(n => n + 1); };
  const finish = () => { shut(false); if (inside !== null) visit(null); next.current = null; setPointing(null); setSaid(''); setBelow(false); setArrive(0); setChosen(null); setMarked(false); setEditing(false); setFocus(n => n + 1); };
  // Another page, or nothing here to change any more.
  useEffect(() => { setAbove(null); setPointing(null); setChosen(null); setMarked(false); next.current = null; }, [place.key, sight.frame]);
  useEffect(() => { if (editing && all && mayNow === false && !now) finish(); }, [editing, !!all, mayNow, now]);
  const also = useKept(useMemo(() => editing && all ? settled(all, () => alsoOn(all, [...all.facts.on(place.path, place.entry), DESIGN].filter(id => mayChange.includes(id)), [now, own]))?.said : [], [editing, all, place.path, place.entry, mayChange, now, own]), place.key) ?? [];
  /** What a field is called here: with whose it is, unless that is the page’s own. */
  const whose = now && all && now !== own ? titleOf(known && all.entries[now] ? { ...all, entries: { ...all.entries, [now]: { ...all.entries[now], body: state.body } } } : all, now) : null, named = (ids: string[]) => label(ids) + (whose === null ? '' : `${now === DETAILS || now === DESIGN ? ' in' : ' of'} ${whose}`);
  const open = drafts.all(), word = stateOf(open);
  // A question someone may be reading stays, whatever another draft has to ask by then.
  const asked_ = useRef<string | null>(null), waiting = open.find(o => o.entry === asked_.current && waits(o)) ?? (draft && waits(draft) ? draft : open.find(waits));
  asked_.current = waiting?.entry ?? null;
  /** What was typed and can’t be used yet, such as half a date, where its field isn’t on screen. One at a time, and the one on screen stays. */
  const halves = open.flatMap(o => { const { typed, conflicts } = o.session.get(); return Object.entries(typed).filter(([id]) => !conflicts[id] && !(o === draft && (fields || above?.includes(id)))).map(([id, text]) => ({ key: `${o.entry} ${id}`, o, id, text })); });
  const read_ = useRef(''), half = halves.find(h => h.key === read_.current) ?? halves[0];
  read_.current = half?.key ?? '';
  const goOn = (entry: string, id: string) => {
    const at = { fieldIds: [id], part: id };
    if (editing && marked && entry === now) return point(at);
    next.current = { entry, at, occurrence: null }; if (entry !== now) setChosen({ on: place.key, entry }); setEditing(true);
  };
  void changed; // Their states are read above, at each change.

  const [shown, setShown] = useState(true), edit = useRef<HTMLButtonElement>(null), bar = useRef<HTMLElement>(null);
  const called = useRef(false), show = useCallback(() => { called.current = true; setShown(true); }, []);
  useEffect(() => { if (shown && called.current) (edit.current ?? bar.current?.querySelector<HTMLElement>('[tabindex]'))?.focus(); called.current = false; }, [shown]);
  const hide = useCallback(() => { setShown(false); setFocus(n => n + 1); }, []);
  const toggle = useRef(nothing); toggle.current = editing ? nothing : shown ? hide : show;
  const press = useRef(nothing); press.current = editing ? () => turn(!fields) : nothing;
  useEffect(() => { const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !e.defaultPrevented) toggle.current();
    // As in the editor, and never while someone types.
    if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !e.defaultPrevented && !(e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable],[role=dialog],dialog,[data-choice]'))) press.current();
  }; addEventListener('keydown', key); return () => removeEventListener('keydown', key); }, []);
  // The keyboard begins on the page, as on any site. A frame takes it only when it is asked to once it is there.
  useEffect(() => { if (from && !bar.current?.contains(document.activeElement)) setFocus(n => n + 1); }, [!from, sight.frame]);

  // Going to another screen in this tab ends every draft here, so what is on its way to the server gets there first.
  const unsaved = drafts.unsaved();
  useEffect(() => { if (leaving !== null && !unsaved) location.hash = leaving; }, [leaving, unsaved]);
  const leave = (href: string) => { shut(false); if (drafts.unsaved()) setLeaving(href); else location.hash = href; };
  /** Where the page is edited, or this entry. */
  const editor = (id = own ?? now): string => {
    const entry = id ? content?.entries[id] : undefined;
    if (id && entry) return editAt(structure?.collections.find(c => c.id === entry.collection), id);
    return all?.pages.some(p => p.path === place.path) ? `${LOOK}${place.path}` : PAGES;
  };
  const again = <button type="button" className="wb-button" onClick={() => void store.read()}>Try again</button>;
  const note = said || (failed ? 'Can’t reach Wiblet, so this may be out of date. It is asked again by itself.' : '');
  if (stored === null || structure === null) return <div className="wb-app wb-full"><main><Empty title="This server can’t show the draft full screen." action={<a className="wb-button" href="#/">Go to the admin</a>}>It is an older version of Wiblet.</Empty></main></div>;
  if (!from) return <div className="wb-app wb-full"><main>{failed ? <div role="alert"><Empty title="Can’t read the site." action={again}>The server didn’t answer. Nothing you wrote is lost.</Empty></div> : <p className="wb-loading" role="status">Reading the site…</p>}</main></div>;
  const kind = now ? collectionOf(now) : undefined, status = describeDraft(state), stopped = !!draft && ['unavailable', 'denied', 'missing'].includes(state.phase) && !Object.keys(state.body).length;
  /** The page itself, by its name. Its words can be in the site’s code, or not theirs to change. */
  const page = all?.pages.find(p => p.path === place.path), called_ = own && all ? titleOf(all, own) : page?.label ?? title;
  const about_ = now && now !== own ? 'It changes wherever it is shown.' : now ? 'Choose a dashed part of the page, or change it here.' : `${own ? 'You can look at the words of this page, but not change them.' : 'The words of this page are in the site’s code, so a developer changes them there.'}`;
  const sheetOf = (more: Pick<React.ComponentProps<typeof FieldSheet>, 'only' | 'onCurrent' | 'just' | 'elsewhere'>) => <FieldSheet key={draft!.entry} {...sheet} recordId={draft!.entry} served={served} preview={everywhere} path={place.path} current={pointing?.part ?? null} onLeave={() => { if (above) return shut(true); if (narrow) setBelow(false); setFocus(n => n + 1); }} onPage={to => { shut(false); location.hash = draftAt(to); }} {...more} />;
  const marks = pointing && given.fields.some(f => pointing.fieldIds.includes(f.id) && !UNSEEN.includes(f.type) && f.id !== PAGE.template) ? pointing : null;
  return <PictureLibrary value={choosingWith(link, () => draft?.choices, structure.mayChange || structure.collections.some(c => c.main && c.mayAdd))}><div className="wb-app wb-full" ref={root} data-room={narrow ? 'below' : 'beside'} data-fields={fields ? '' : undefined}><main>{around(<>
    <PreviewFrame key={sight.frame} adapter={adapter} recordId={place.key} path="" source={source} mode={editing && marked ? 'edit' : 'browse'} fit="fill" foot={narrow && fields ? tall + 12 : BUBBLE} title={title ? `Draft of ${title}` : 'Draft'} land={{ n: at.n, step: at.step, back: at.back, at: 'at' in route ? route.at : null }}
      failing="The newest change can’t be drawn, so this is the page from before it." nothing={mine ? 'Nothing on this page can be chosen. Use the fields instead.' : 'Nothing on this page can be changed here.'} pointing={marks} label={marks ? named(marks.fieldIds) : ''} nameFields={named} reveal={reveal} focus={focus} choose={choose} onDrawn={drawnWith}
      draft={draft && known ? { session: draft.session, schema: given } : undefined}
      above={above && draft ? { label: named(above), onAway: () => shut(false), onEscape: () => shut(true), children: <>{whose !== null && <p className="wb-whose">{whose}. It changes wherever it is shown.</p>}
        {sheetOf({ only: null, just: above, onCurrent: id => setPointing(was => was && { ...was, part: id }) })}</> } : undefined}
      onPoint={to => { setKnows(true); point(to); }} onType={to => { setKnows(true); setSaid(''); setAbove(null); setPointing(to); setBelow(false); visit(to.part); }} onTyped={id => { if (inside === id && document.activeElement?.closest<HTMLElement>('[data-field]')?.dataset.field !== id) visit(null); }} onRefuse={refuse}
      onOther={(o, where, occurrence) => { shut(false); setPointing(null); setSaid(''); next.current = { entry: o.entry!, at: where, occurrence }; setChosen({ on: place.key, entry: o.entry! }); }}
      onNothing={locked => { shut(false); setSaid(whyNot(locked)); }} onBrowse={browse} onKey={k => { if (k === 'Escape') toggle.current(); else press.current(); }} />
    {editing && <><i className="wb-ring" aria-hidden="true" />
      <FullFields shown={fields} title={now && all ? whose ?? (String(state.body[given.titleField] ?? '') || called_) : called_} kind={kind?.label ?? ''} back={now && now !== own ? { title: called_, onBack: () => openFields(null) } : null} about={about_} arrive={arrive} onHeight={setTall} onDown={onDown} onOpen={openFields} also={also} among={now ? 'Also on this page' : 'What you can change here'}
        more={[...more, { label: 'Open it in the editor', onSelect: () => leave(editor(now ?? own)) }]}>
        {!now ? null : stopped ? <div role="alert"><Empty title={status.short} action={status.retry && <button type="button" className="wb-button" onClick={() => session.retry()}>{status.retry}</button>}>{status.detail}</Empty></div>
          : known ? sheetOf({ only: null, elsewhere: above, onCurrent }) : <p className="wb-loading" role="status">Opening the draft…</p>}
      </FullFields></>}
    <div role="status">{leaving !== null ? null : note ? <p className="wb-float">{note}{said && <> <button type="button" onClick={() => setSaid('')}>Close</button></>}</p> : editing && marked && !fields && !knows && <p className="wb-float">Choose a dashed part of the page to change it.</p>}</div>
    {(waiting || about || half || leaving !== null) && <Decisions key={(waiting ?? draft)?.entry} {...(waiting && waiting !== draft ? asked(waiting, structure, all) : asks)} leaving={leaving !== null} first={<>{about}{leaving !== null ? <Leaving open={open} nameOf={(o, id) => nameIn(o, id, structure, o.entry === own ? null : all)} onStay={() => { setLeaving(null); setFocus(n => n + 1); }} onLeave={() => { location.hash = leaving; }} /> : half && <Notice key={half.key} actions={<><button type="button" className="wb-button" onClick={() => goOn(half.o.entry, half.id)}>Go on with it</button><button type="button" className="wb-button" data-quiet="" onClick={() => { half.o.session.hold(half.id, null); setFocus(n => n + 1); }}>Drop it</button></>}><strong>{nameIn(half.o, half.id, structure, half.o.entry === own ? null : all)} isn’t saved.</strong> You typed “{half.text}”, which can’t be used as it is.</Notice>}</>} onReturn={id => { if (above?.includes(id) || (fields && id && (waiting ?? draft) === draft)) go(id); else setFocus(n => n + 1); }} />}
    <aside ref={bar} className="wb-draft" aria-label="This preview">
      {!shown && !editing ? <button type="button" className="wb-recall" aria-label={may ? 'Draft. Show the button to edit' : 'Draft. Show this again'} onClick={show}>Draft</button>
        : editing ? <div><span role="status"><Status tone={word === 0 ? 'stop' : word === 1 ? 'busy' : word === 3 ? 'ok' : 'draft'}><Words of={STATES} show={word} /></Status></span><button type="button" className="wb-button" data-quiet="" aria-expanded={fields} onClick={() => { shut(false); turn(!fields); }}><Words of={['Show fields', 'Hide fields']} show={fields ? 1 : 0} /></button><button type="button" className="wb-button" data-main="" onClick={finish}>Done</button></div>
          : <div tabIndex={-1} title="This is the draft. Esc hides this, and brings it back."><Status tone="draft">Draft</Status>{/* It has its room before it is known, and on a page without it, so that nothing beside it moves. */}{(may || mayChange.length > 0) && <button ref={may ? edit : undefined} type="button" className="wb-button" style={may ? undefined : { visibility: 'hidden' }} aria-label="Edit this page here" onClick={begin}><Icon name="edit" />Edit</button>}</div>}
    </aside></>, everywhere)}
  </main></div></PictureLibrary>;
}
/** Asked where someone goes to another screen before everything here is saved. If saving finishes, they go by themselves. */
function Leaving({ open, nameOf, onStay, onLeave }: { open: OpenDraft[]; nameOf(o: OpenDraft, fieldId: string): string; onStay(): void; onLeave(): void }) {
  const left = open.filter(o => o.session.get().unsaved.length), states = left.map(o => o.session.get()), names = left.flatMap(o => o.session.get().unsaved.map(id => nameOf(o, id))), kept = states.every(s => s.kept);
  const unsure = states.some(s => s.unsaved.some(id => Object.hasOwn(s.unsure, id))), saving = !unsure && states.every(s => ['waiting', 'saving'].includes(s.phase) && !Object.keys(s.typed).length);
  return <Notice actions={<><button type="button" className="wb-button" onClick={onStay}>Stay here</button><button type="button" className="wb-button" onClick={onLeave}>{kept ? 'Leave anyway' : 'Leave and lose it'}</button></>}>
    {saving ? <strong>Saving what you changed before you leave…</strong> : <><strong>{names.join(', ')} {unsure ? 'may not be' : names.length > 1 ? 'aren’t' : 'isn’t'} saved.</strong> {kept ? 'If you leave, it is kept in this tab and comes back when you open the same thing again. Closing the tab or signing out loses it.' : 'This browser can’t keep a copy, so leaving loses it.'}</>}</Notice>;
}
const nameIn = ({ entry, collection }: OpenDraft, id: string, structure: Structure, all: Everything | null) => { const f = structure.collections.find(c => c.id === collection)?.fields.find(f => f.id === id); return `${f?.label ?? id}${all ? ` of ${titleOf(all, entry)}` : ''}`; };
/** What `Decisions` needs of a draft that isn’t the one on screen. Its fields are named with whose they are. */
function asked({ entry, collection, session, choices }: OpenDraft, structure: Structure, all: Everything | null): Pick<React.ComponentProps<typeof Decisions>, 'schema' | 'session' | 'state' | 'lists' | 'onReadList' | 'chosen' | 'onDrop'> {
  const c = structure.collections.find(x => x.id === collection), { fields, ...schema } = c ? kindOf(c).schema : NO_SCHEMA, whose = all ? titleOf(all, entry) : '';
  return { schema: { ...schema, fields: fields.map(f => ({ ...f, label: `${f.label} of ${whose}` })) }, session, state: session.get(), lists: choices.get(), onReadList: async id => { await choices.read(id); }, chosen: null, onDrop: nothing };
}
/** A link out of the site gets a tab that knows nothing of this one. */
function away(href: string): void {
  const link = document.createElement('a');
  Object.assign(link, { href, target: '_blank', rel: 'noopener noreferrer' });
  link.click();
}
function titleIn(html: string): string {
  const end = html.search(/<\/title/i);
  return end < 0 ? '' : new DOMParser().parseFromString(html.slice(0, end), 'text/html').title;
}
