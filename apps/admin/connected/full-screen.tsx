import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import './full-screen.css';
import { addressIn, Empty, Icon, PAGE, PreviewFrame, Status, type PreviewAdapter, type PreviewSource } from '../src/index.ts';
import type { Connection, Person, SiteContent, Structure } from './connection.ts';
import { draftAt, draftRoute, leads, type DraftRoute } from './draft-address.ts';
import { Elsewhere } from './elsewhere.ts';
import { LOOK, PAGES, useSite } from './pages.tsx';
import { asVisitor, blank, NOWHERE, recordOf, visited, type Everything, type Template } from './site-preview.ts';

/** What is on screen. `key` stays the same while it is the same page, also at another address. `entry` is whose page it is, for one that is edited here. */
export interface Place { path: string; key: string; entry?: string }
/** The page an address means. `was` is the page before, which is followed if it has moved. */
export function placeOf(all: Everything, route: DraftRoute, was: Place | null): Place {
  const own = (entry: string) => all.pages.find(p => p.entry === entry)?.path;
  if ('entry' in route) {
    const { entry } = route, path = own(entry) ?? (Object.hasOwn(all.records, entry) ? addressIn(all.pages, entry) : undefined);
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

const LOOK_AGAIN = 2000, SHOWN = 8000, nothing = () => {}, source: PreviewSource = { kind: 'draft', body: {} };
const STOPPED = 'This page can’t be drawn. The site’s template stopped, and whoever looks after its code has to correct that.';

export interface FullScreenProps { person: Person; link: Connection; template: Template; /** Where an entry is edited. */ editAt(collection: Structure['collections'][number] | undefined, id: string): string }
/** The draft of the whole site in the whole window, as a visitor would have it. It follows what is saved, and what this person types in another tab. */
export function FullScreen({ person, link, template, editAt }: FullScreenProps) {
  const { store, state: { content: stored, failed } } = useSite(link, true, LOOK_AGAIN);
  const late = useSyncExternalStore(store.pictures.subscribe, store.pictures.count, store.pictures.count);
  const [structure, setStructure] = useState<Structure | null>(), [tries, setTries] = useState(0);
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
  const typed = elsewhere.current?.count() ?? 0, content = useMemo(() => stored && (elsewhere.current?.over(stored) ?? stored), [stored, typed]);

  // An old drawing must not stay when a right to read something ended, whatever becomes of the next one.
  const [sight, setSight] = useState({ stored, frame: 0 });
  if (sight.stored !== stored) setSight({ stored, frame: sight.frame + Number(hides(sight.stored ?? undefined, stored ?? undefined)) });

  const [said, setSaid] = useState('');
  /** The address, how often someone went somewhere, and at which step that is. */
  const [at, setAt] = useState(() => ({ hash: location.hash, n: 1, ...step() }));
  useEffect(() => {
    const go = () => { const here = step(); setAt(was => ({ hash: location.hash, n: was.n + 1, ...here })); setSaid(''); };
    addEventListener('hashchange', go);
    return () => removeEventListener('hashchange', go);
  }, []);
  const route = useMemo(() => draftRoute(at.hash) ?? { path: '/', at: null }, [at.hash]);
  const from = useMemo(() => content && structure ? { template, collections: structure.collections, content } : null, [template, structure, content]);
  const all = useMemo(() => { try { return from && visited(from); } catch { return null; } }, [from]);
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

  /** Which page the frame has. A new frame has none. */
  const drawn = useRef<string | null>(null), newest = useRef(0), [title, setTitle] = useState(''), here = `${sight.frame} ${place.key}`;
  const adapter = useMemo((): PreviewAdapter => ({ pages: () => [], showing: async () => [], async render() {
    const mine = ++newest.current, had = (key: string | null, title: string) => { if (mine === newest.current) { drawn.current = key; setTitle(title); } };
    try {
      if (!from) throw new Error('nothing to draw from');
      const off = place.path === NOWHERE ? place.entry : undefined, now = off === undefined ? visited(from) : visited(from, off);
      const page = off !== undefined && Object.hasOwn(now.entries, off) && now.entries[off]!.body[PAGE.template] !== undefined && !now.pages.some(p => p.path === NOWHERE) ? blank('Choose a template to see this page.') : await asVisitor(now, from.content, store.pictures, place.path);
      had(here, titleIn(page.html));
      return page;
    } catch (error) {
      if (drawn.current === here) throw error; // What is on screen is this page, as it was before.
      had(null, '');
      return blank(STOPPED);
    }
  } }), [from, place.path, here, store, late]);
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

  const [shown, setShown] = useState(true), [held, setHeld] = useState(false), edit = useRef<HTMLAnchorElement>(null), bar = useRef<HTMLElement>(null);
  const called = useRef(false), show = useCallback(() => { called.current = true; setShown(true); }, []);
  useEffect(() => { if (shown && called.current) edit.current?.focus(); called.current = false; }, [shown]);
  const hide = useCallback(() => { setShown(false); setHeld(false); setFocus(n => n + 1); }, []);
  useEffect(() => { if (!shown || held) return; const soon = setTimeout(() => setShown(false), SHOWN); return () => clearTimeout(soon); }, [shown, held]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) (shown ? hide : show)(); }; addEventListener('keydown', key); return () => removeEventListener('keydown', key); }, [shown, show, hide]);
  // The keyboard begins on the page, as on any site. A frame takes it only when it is asked to once it is there.
  useEffect(() => { if (from && !bar.current?.contains(document.activeElement)) setFocus(n => n + 1); }, [!from, sight.frame]);

  const editing = (): string => {
    const id = place.entry ?? (all && recordOf(all, place.path)), entry = id ? content?.entries[id] : undefined;
    if (id && entry) return editAt(structure?.collections.find(c => c.id === entry.collection), id);
    return all?.pages.some(p => p.path === place.path) ? `${LOOK}${place.path}` : PAGES;
  };
  const again = <button type="button" className="wb-button" onClick={() => void store.read()}>Try again</button>;
  const note = said || (failed ? 'Can’t reach Wiblet, so this may be out of date. It is asked again by itself.' : '');
  if (stored === null || structure === null) return <div className="wb-app wb-full"><main><Empty title="This server can’t show the draft full screen." action={<a className="wb-button" href="#/">Go to the admin</a>}>It is an older version of Wiblet.</Empty></main></div>;
  if (!from) return <div className="wb-app wb-full"><main>{failed ? <div role="alert"><Empty title="Can’t read the site." action={again}>The server didn’t answer. Nothing you wrote is lost.</Empty></div> : <p className="wb-loading" role="status">Reading the site…</p>}</main></div>;
  return <div className="wb-app wb-full"><main>
    <PreviewFrame key={sight.frame} adapter={adapter} recordId={place.key} path="" source={source} mode="browse" fit="fill" title={title ? `Draft of ${title}` : 'Draft'} land={{ n: at.n, step: at.step, back: at.back, at: 'at' in route ? route.at : null }}
      failing="The newest change can’t be drawn, so this is the page from before it." pointing={null} label="" nameFields={() => ''} reveal={0} focus={focus} onPoint={nothing} onBrowse={browse} onKey={k => { if (k === 'Escape') (shown ? hide : show)(); }} />
    <div role="status">{note && <p className="wb-float">{note}{said && <> <button type="button" onClick={() => setSaid('')}>Close</button></>}</p>}</div>
    <aside ref={bar} className="wb-draft" aria-label="About this preview" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(!!bar.current?.contains(document.activeElement))} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {shown ? <div><Status tone="draft">Draft</Status><span className="wb-wide">It follows each change. <kbd>Esc</kbd> brings this back.</span>
        <a ref={edit} className="wb-button" href={editing()}>Edit this page</a><button type="button" className="wb-square" aria-label="Hide this" onClick={hide}><Icon name="close" /></button></div>
        : <button type="button" className="wb-recall" aria-label="Draft. About this preview" onClick={show}>Draft</button>}
    </aside>
  </main></div>;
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
