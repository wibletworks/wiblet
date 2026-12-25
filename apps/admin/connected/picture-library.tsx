import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Dialog, Filters, Said, Status, Words as OneOf, type Tone } from '../src/index.ts';
import type { Connection } from './connection.ts';
import { documentConnection, isDocument, KINDS, type Documents, type Shelf } from './document-connection.ts';
import { pictureConnection, type Library, type Picture, type Pictures, type Words } from './picture-connection.ts';
import type { Part } from './picture-words.ts';
import { prepare } from './shrink.ts';
import { Uploads, type Upload } from './uploads.ts';

export const MEDIA = '#/media';
/** An ID never has a ~, so no picture can be taken for this. */
export const DOCUMENTS = `${MEDIA}/~documents`;
/** What was called Pictures has another address now. A kept link, and a tab that was open, still get there. */
export const renamed = (hash: string) => hash.replace(/^#\/pictures(?=\/|$)/, MEDIA);
/** What someone wrote about a picture and that isn’t saved, with what it was written over. That goes along, or saving it later would undo what a colleague did meanwhile. */
export interface Typed { words: Words; base: Words & { revision: number }; /** What a colleague wrote too, for this person to decide. */ clash: Part[] }
/** `typed` and `names`, which is the same for documents, wait here while they look at something else. The lists are the last that were read, so that going from one screen to the other begins with what is known. */
interface Held { pictures: Pictures; documents: Documents; uploads: Uploads; typed: Map<string, Typed>; names: Map<string, Typed>; library?: Library; shelf?: Shelf }
/** One for each connection, so what is on its way stays while someone looks at another screen. */
const libraries = new WeakMap<Connection, Held>();
export function libraryOf(link: Connection): Held {
  let found = libraries.get(link);
  if (!found) { const pictures = pictureConnection(link), documents = documentConnection(link); libraries.set(link, found = { pictures, documents, uploads: new Uploads({ pictures, documents, prepare }), typed: new Map(), names: new Map() }); }
  return found;
}

/** Whether files are still on their way, or words about one aren’t saved. Signing out or closing the tab would lose those. */
export function unfinished(link: Connection): boolean {
  const held = libraries.get(link);
  return !!held && (held.typed.size > 0 || held.names.size > 0 || held.uploads.get().some(u => u.state !== 'added' && u.state !== 'refused'));
}

/** What this person may use, read again on coming back and whenever one was added. */
export function useLibrary(link: Connection) {
  const held = libraryOf(link), { pictures, uploads, typed } = held, queue = useSyncExternalStore(uploads.subscribe, uploads.get, uploads.get);
  const [library, setLibrary] = useState<Library | null>(held.library ?? null), [unread, setUnread] = useState(false), turn = useRef(0);
  const read = useCallback(async (): Promise<Library | null> => {
    const mine = ++turn.current;
    try { const now = await pictures.list(); if (mine === turn.current) { setLibrary(held.library = now); setUnread(false); } return now; }
    catch { if (mine === turn.current) setUnread(true); return null; }
  }, [held, pictures]);
  const added = queue.filter(u => u.state === 'added' && !u.document).length;
  useEffect(() => { void read(); }, [read, added]);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') void read(); };
    addEventListener('focus', look);
    return () => { turn.current++; removeEventListener('focus', look); };
  }, [read]);
  return { pictures, uploads, typed, queue, library, unread, read };
}

/** A picture in a box that is there before it is, asked for once it is nearly in sight. Its name is beside it, so it says nothing by itself. */
export function Thumb({ id, pictures }: { id: string; pictures: Pictures }) {
  const [src, setSrc] = useState<string | null>(null), at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let here = true;
    const watch = new IntersectionObserver(seen => {
      if (!seen.some(e => e.isIntersecting)) return;
      watch.disconnect();
      pictures.read(id).then(s => { if (here) setSrc(s); }, () => { if (here) setSrc(''); });
    }, { rootMargin: '200px' });
    setSrc(null); watch.observe(at.current!);
    return () => { here = false; watch.disconnect(); };
  }, [id, pictures]);
  return <span className="wb-tile" ref={at}>{src ? <img src={src} alt="" /> : src === '' ? 'Can’t show it now' : ''}</span>;
}

/** Fewer pictures: those without a description, or those that nothing this person can see uses. */
export type Show = 'no-description' | 'not-used';
const fits = (p: Picture, show: Show | undefined) => show === 'no-description' ? !p.alt.trim() : show === 'not-used' ? !p.uses.length : true;
/** Every word has to be somewhere in what is said about the picture, or in the name of something that uses it. */
export function found(pictures: Picture[], words: string, show?: Show): Picture[] {
  const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(), wanted = plain(words).split(/\s+/).filter(Boolean);
  return pictures.filter(p => { const said = plain([p.label, p.credit, p.alt, ...p.uses.map(u => u.title)].join(' ')); return fits(p, show) && wanted.every(w => said.includes(w)); });
}
const SHOWN: { show?: Show; label: string }[] = [{ label: 'Pictures' }, { show: 'no-description', label: 'No description' }, { show: 'not-used', label: 'Not used' }];
/** The same row on both screens. On a phone it can be wider than the screen, so the one they are at is brought into sight. */
export function MediaFilters({ pictures, documents, at }: { pictures: Library | null; documents: Shelf | null; at: Show | 'documents' | undefined }) {
  useEffect(() => { document.querySelector('.wb-sift .wb-filters [aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [at, !pictures, !documents]);
  return <Filters label="Which media" items={[
  ...SHOWN.map(f => ({ label: f.label, href: f.show ? `${MEDIA}/~${f.show}` : MEDIA, current: f.show === at, ...(pictures ? { count: found(pictures.pictures, '', f.show).length } : {}) })),
  { label: 'Documents', href: DOCUMENTS, current: at === 'documents', ...(documents ? { count: documents.documents.length } : {}) }]} />;
}
/** Where it is used, in a few words. */
export const usedIn = (p: { uses: { title: string }[] }) => !p.uses.length ? 'Not used' : p.uses.length === 1 && p.uses[0]!.title ? `Used in ${p.uses[0]!.title}` : `Used in ${p.uses.length} ${p.uses.length === 1 ? 'place' : 'places'}`;

/**
 * A list in the order that was asked for, in which each keeps its place while the screen is open, also when a new name or another use would put it elsewhere.
 * New ones come after the rest, until someone asks for an order or closes the box they added them in.
 */
export function useOrder<T extends { id: string }>(list: readonly T[] | undefined, arrange: (list: readonly T[]) => T[]) {
  const [asked, setAsked] = useState(0), order = useRef(new Map<string, number>()), /** Those that were put in order. The others came later, so they are at the end. */ sorted = useRef(new Set<string>()), /** Added in the box that was just closed, and perhaps not in the list yet. */ came = useRef<string[]>([]);
  const all = useMemo(() => { const at = order.current, now = arrange(list ?? []);
    if (came.current.length && came.current.every(id => now.some(p => p.id === id))) { came.current = []; at.clear(); }
    if (!at.size) sorted.current = new Set(now.map(p => p.id));
    for (const p of now) if (!at.has(p.id)) at.set(p.id, at.size); return [...now].sort((a, b) => at.get(a.id)! - at.get(b.id)!); }, [list, asked]);
  return { all, /** Puts all of them in order again. */ anew() { order.current.clear(); setAsked(n => n + 1); },
    /** After the box was closed on these. Says whether any is new. */ added(ids: string[]): boolean { came.current = ids.filter(id => !sorted.current.has(id)); setAsked(n => n + 1); return came.current.length > 0; },
    /** Nobody waits for them any more. */ forget() { came.current = []; } };
}

export const ORDERS = { new: 'Newest first', name: 'By name', used: 'Most used first', large: 'Largest first' } as const;
export type Order = keyof typeof ORDERS;
export const isOrder = (v: unknown): v is Order => typeof v === 'string' && Object.hasOwn(ORDERS, v);
/** The server gives them by name, and those that are alike stay so. One that came with the site’s project or from a file has no date or size here, so it comes after those that do. */
export function arranged(pictures: readonly Picture[], order: Order): Picture[] {
  const by = { new: (p: Picture) => p.at ? Date.parse(p.at) : 0, name: () => 0, used: (p: Picture) => p.uses.length, large: (p: Picture) => p.bytes ?? 0 }[order];
  return [...pictures].sort((a, b) => by(b) - by(a));
}
export const Search = ({ words, onWords }: { words: string; onWords(words: string): void }) =>
  <input type="search" className="wb-search" aria-label="Search by name, credit, description or use" placeholder="Search" autoComplete="off" value={words} onChange={e => onWords(e.currentTarget.value)} />;
export const many = (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'}`;

const STATES: { [state in Upload['state']]: [Tone, string] } = { waiting: ['none', 'Waiting'], preparing: ['busy', 'Getting it ready'], sending: ['busy', 'Sending'], added: ['ok', 'Added'], refused: ['stop', 'Not added'], unclear: ['stop', 'Not certain'] };
export const under = (list: readonly Upload[]) => { const open = list.filter(u => ['waiting', 'preparing', 'sending'].includes(u.state)).length; return { open, now: list.length - open + 1, added: list.filter(u => u.state === 'added').length }; };
const isFiles = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');
/** What makes an element take files that are dropped on it. */
export const useDrop = (take: (files: File[]) => void) => {
  const [over, setOver] = useState(false);
  return { 'data-over': over ? '' : undefined, onDragOver: (e: React.DragEvent) => { if (isFiles(e)) { e.preventDefault(); setOver(true); } }, onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { if (isFiles(e)) { e.preventDefault(); setOver(false); take([...e.dataTransfer.files]); } } };
};
const PAPERS = 'Use a PDF, or a Word, Excel, PowerPoint or OpenDocument file.', HOW = 'Pictures: PNG, JPEG, WebP or SVG. A large photograph is made smaller, and the camera’s own details, such as where it was taken, are left out.',
  BOTH = `${HOW} Documents such as PDF, Word, Excel or PowerPoint stay as they are, with everything written in them.`, TAKES = ['image/*', ...Object.keys(KINDS).map(k => `.${k}`)].join();

/** Chooses files, or takes them when they are dropped, and says how each is getting on. Closing it stops nothing. */
export function AddPictures({ uploads, onClose }: { uploads: Uploads; onClose(): void }) {
  const list = useSyncExternalStore(uploads.subscribe, uploads.get, uploads.get), input = useRef<HTMLInputElement>(null), drop = useDrop(files => { uploads.add(files, true); });
  const { open, now, added } = under(list);
  // Those that are done go once this has been closed, so the next visit begins with an empty list. One without an answer stays.
  const shut = () => { if (!open) uploads.clear(); onClose(); };
  return <Dialog title="Add media" detail={BOTH} onClose={shut}>
    <div className="wb-drop" {...drop}><input ref={input} type="file" accept={TAKES} multiple hidden aria-label="Files to add" onChange={e => { const files = [...e.currentTarget.files ?? []]; e.currentTarget.value = ''; uploads.add(files, true); }} />
      {list.length ? <ul className="wb-uploads" aria-label="What is being added">{list.map(u => <li key={u.key}><b>{u.name}</b> <Status tone={STATES[u.state][0]}>{STATES[u.state][1]}</Status>
        {u.state === 'refused' && <span role="alert">{u.problem}</span>}
        {u.state === 'unclear' && <span role="alert">The server didn’t give a clear answer, so this may or may not have been added. Trying again can’t add it twice. <button type="button" className="wb-button" onClick={() => uploads.again(u.key)}>Try again</button></span>}
        {u.state === 'added' && u.note && <span role="note">{u.note}</span>}
        {u.state === 'added' && <a href={`${u.document ? DOCUMENTS : MEDIA}/${u.id}`} onClick={shut}>{u.document ? 'Look at it' : 'Describe it'}<span className="wb-vh"> {u.name}</span></a>}</li>)}</ul> : <p>Drop files here, or choose them.</p>}</div>
    <p role="status" className="wb-said">{!list.length ? '' : open ? `Adding ${now} of ${list.length}. Keep this tab open. You can close this and go on.` : `${added} of ${list.length} added.${added < list.length ? ' The rest say why.' : ''}`}</p>
    <div className="wb-actions"><button type="button" className="wb-button" onClick={shut}>Close</button><button type="button" className="wb-button" data-main="" autoFocus onClick={() => input.current!.click()}>Choose files</button></div>
  </Dialog>;
}

/** Adds one picture, or one document, for the place someone is choosing it for, and hands it over once it is there. */
export function AddOne({ uploads, onOne, onSaid, documents = false }: { uploads: Uploads; documents?: boolean; onOne(id: string, name: string): void; /** What to say about it, and what it says is wrong. */ onSaid(said: { words: string; wrong: boolean }): void }) {
  const queue = useSyncExternalStore(uploads.subscribe, uploads.get, uploads.get), input = useRef<HTMLInputElement>(null), used = useRef(false), [mine, setMine] = useState('');
  const u = queue.find(u => u.key === mine);
  useEffect(() => {
    if (!u) return;
    if (u.state === 'added' && !used.current) { used.current = true; onOne(u.id!, u.name); }
    onSaid(u.state === 'refused' ? { words: `${u.name} wasn’t added. ${u.problem}`, wrong: true } : u.state === 'unclear' ? { words: 'The server didn’t give a clear answer, so this may or may not have been added. Trying again can’t add it twice.', wrong: true } : { words: u.state === 'added' ? '' : `Adding ${u.name}…`, wrong: false });
  }, [u?.state]);
  const take = (files: File[]) => { if (!files[0]) return; if (documents && !isDocument(files[0])) return onSaid({ words: `${files[0].name} isn’t a document that can be added. ${PAPERS}`, wrong: true }); used.current = false; setMine(uploads.add([files[0]], documents)[0]!); };
  return <><input ref={input} type="file" accept={documents ? Object.keys(KINDS).map(k => `.${k}`).join() : 'image/*'} hidden aria-label={documents ? 'Document to add' : 'Picture to add'} onChange={e => { const files = [...e.currentTarget.files ?? []]; e.currentTarget.value = ''; take(files); }} />
    <button type="button" className="wb-button" title={documents ? PAPERS : HOW} onClick={() => u?.state === 'unclear' ? uploads.again(u.key) : input.current!.click()}><OneOf of={[documents ? 'Add a new document' : 'Add a new picture', 'Try again']} show={u?.state === 'unclear' ? 1 : 0} /></button></>;
}
