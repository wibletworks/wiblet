import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Dialog, Said, Status, Words as OneOf, type Tone } from '../src/index.ts';
import type { Connection } from './connection.ts';
import { pictureConnection, type Library, type Picture, type Pictures, type Words } from './picture-connection.ts';
import type { Part } from './picture-words.ts';
import { prepare } from './shrink.ts';
import { Uploads, type Upload } from './uploads.ts';

export const MEDIA = '#/media';
/** What was called Pictures has another address now. A kept link, and a tab that was open, still get there. */
export const renamed = (hash: string) => hash.replace(/^#\/pictures(?=\/|$)/, MEDIA);
/** What someone wrote about a picture and that isn’t saved, with what it was written over. That goes along, or saving it later would undo what a colleague did meanwhile. */
export interface Typed { words: Words; base: Words & { revision: number }; /** What a colleague wrote too, for this person to decide. */ clash: Part[] }
/** `typed` waits here while they look at something else. */
interface Held { pictures: Pictures; uploads: Uploads; typed: Map<string, Typed> }
/** One for each connection, so what is on its way stays while someone looks at another screen. */
const libraries = new WeakMap<Connection, Held>();
export function libraryOf(link: Connection): Held {
  let found = libraries.get(link);
  if (!found) { const pictures = pictureConnection(link); libraries.set(link, found = { pictures, uploads: new Uploads({ pictures, prepare }), typed: new Map() }); }
  return found;
}

/** Whether pictures are still on their way, or words about one aren’t saved. Signing out or closing the tab would lose those. */
export function unfinished(link: Connection): boolean {
  const held = libraries.get(link);
  return !!held && (held.typed.size > 0 || held.uploads.get().some(u => u.state !== 'added' && u.state !== 'refused'));
}

/** What this person may use, read again on coming back and whenever one was added. */
export function useLibrary(link: Connection) {
  const { pictures, uploads, typed } = libraryOf(link), queue = useSyncExternalStore(uploads.subscribe, uploads.get, uploads.get);
  const [library, setLibrary] = useState<Library | null>(null), [unread, setUnread] = useState(false), turn = useRef(0);
  const read = useCallback(async (): Promise<Library | null> => {
    const mine = ++turn.current;
    try { const now = await pictures.list(); if (mine === turn.current) { setLibrary(now); setUnread(false); } return now; }
    catch { if (mine === turn.current) setUnread(true); return null; }
  }, [pictures]);
  const added = queue.filter(u => u.state === 'added').length;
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
/** Where it is used, in a few words. */
export const usedIn = (p: Picture) => !p.uses.length ? 'Not used' : p.uses.length === 1 && p.uses[0]!.title ? `Used in ${p.uses[0]!.title}` : `Used in ${p.uses.length} ${p.uses.length === 1 ? 'place' : 'places'}`;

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
const HOW = 'Pictures: PNG, JPEG, WebP or SVG. A large photograph is made smaller, and the camera’s own details, such as where it was taken, are left out.';

/** Chooses files, or takes them when they are dropped, and says how each is getting on. Closing it stops nothing. */
export function AddPictures({ uploads, onClose }: { uploads: Uploads; onClose(): void }) {
  const list = useSyncExternalStore(uploads.subscribe, uploads.get, uploads.get), input = useRef<HTMLInputElement>(null), drop = useDrop(files => { uploads.add(files); });
  const { open, now, added } = under(list);
  // Those that are done go once this has been closed, so the next visit begins with an empty list. One without an answer stays.
  const shut = () => { if (!open) uploads.clear(); onClose(); };
  return <Dialog title="Add media" detail={HOW} onClose={shut}>
    <div className="wb-drop" {...drop}><input ref={input} type="file" accept="image/*" multiple hidden aria-label="Files to add" onChange={e => { const files = [...e.currentTarget.files ?? []]; e.currentTarget.value = ''; uploads.add(files); }} />
      {list.length ? <ul className="wb-uploads" aria-label="What is being added">{list.map(u => <li key={u.key}><b>{u.name}</b> <Status tone={STATES[u.state][0]}>{STATES[u.state][1]}</Status>
        {u.state === 'refused' && <span role="alert">{u.problem}</span>}
        {u.state === 'unclear' && <span role="alert">The server didn’t give a clear answer, so this may or may not have been added. Trying again can’t add it twice. <button type="button" className="wb-button" onClick={() => uploads.again(u.key)}>Try again</button></span>}
        {u.state === 'added' && u.note && <span role="note">{u.note}</span>}
        {u.state === 'added' && <a href={`${MEDIA}/${u.id}`} onClick={shut}>Describe it<span className="wb-vh"> {u.name}</span></a>}</li>)}</ul> : <p>Drop files here, or choose them.</p>}</div>
    <p role="status" className="wb-said">{!list.length ? '' : open ? `Adding ${now} of ${list.length}. Keep this tab open. You can close this and go on.` : `${added} of ${list.length} added.${added < list.length ? ' The rest say why.' : ''}`}</p>
    <div className="wb-actions"><button type="button" className="wb-button" onClick={shut}>Close</button><button type="button" className="wb-button" data-main="" autoFocus onClick={() => input.current!.click()}>Choose files</button></div>
  </Dialog>;
}

/** Adds one picture for the place someone is choosing it for, and hands it over once it is there. */
export function AddOne({ uploads, onOne, onSaid }: { uploads: Uploads; onOne(id: string, name: string): void; /** What to say about it, and what it says is wrong. */ onSaid(said: { words: string; wrong: boolean }): void }) {
  const queue = useSyncExternalStore(uploads.subscribe, uploads.get, uploads.get), input = useRef<HTMLInputElement>(null), used = useRef(false), [mine, setMine] = useState('');
  const u = queue.find(u => u.key === mine);
  useEffect(() => {
    if (!u) return;
    if (u.state === 'added' && !used.current) { used.current = true; onOne(u.id!, u.name); }
    onSaid(u.state === 'refused' ? { words: `${u.name} wasn’t added. ${u.problem}`, wrong: true } : u.state === 'unclear' ? { words: 'The server didn’t give a clear answer, so this may or may not have been added. Trying again can’t add it twice.', wrong: true } : { words: u.state === 'added' ? '' : `Adding ${u.name}…`, wrong: false });
  }, [u?.state]);
  const take = (files: File[]) => { if (files[0]) setMine(uploads.add([files[0]])[0]!); };
  return <><input ref={input} type="file" accept="image/*" hidden aria-label="Picture to add" onChange={e => { const files = [...e.currentTarget.files ?? []]; e.currentTarget.value = ''; take(files); }} />
    <button type="button" className="wb-button" title={HOW} onClick={() => u?.state === 'unclear' ? uploads.again(u.key) : input.current!.click()}><OneOf of={['Add a new picture', 'Try again']} show={u?.state === 'unclear' ? 1 : 0} /></button></>;
}
