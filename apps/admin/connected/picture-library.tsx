import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Connection } from './connection.ts';
import { pictureConnection, type Library, type Picture, type Pictures } from './picture-connection.ts';
import { prepare } from './shrink.ts';
import { Uploads } from './uploads.ts';

/** One for each connection, so what is on its way stays while someone looks at another screen. */
const libraries = new WeakMap<Connection, { pictures: Pictures; uploads: Uploads }>();
export function libraryOf(link: Connection): { pictures: Pictures; uploads: Uploads } {
  let found = libraries.get(link);
  if (!found) { const pictures = pictureConnection(link); libraries.set(link, found = { pictures, uploads: new Uploads({ pictures, prepare }) }); }
  return found;
}

/** What this person may use, read again on coming back and whenever one was added. */
export function useLibrary(link: Connection) {
  const { pictures, uploads } = libraryOf(link), queue = useSyncExternalStore(uploads.subscribe, uploads.get, uploads.get);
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
  return { pictures, uploads, queue, library, unread, read };
}

/** A picture, asked for once it is nearly in sight. Its name is beside it, so it says nothing by itself. */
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

/** Search and filter above a grid of pictures. `tile` makes each one a link or a button. */
export function Find({ library, tile }: { library: Library; tile(p: Picture): React.ReactNode }) {
  const [words, setWords] = useState(''), [unused, setUnused] = useState(false);
  const shown = useMemo(() => found(library.pictures, words, unused), [library, words, unused]), all = library.pictures.length;
  return <>
    <div className="wb-find" role="search">
      <label>Search by name, credit or description<input type="search" autoComplete="off" value={words} onChange={e => setWords(e.currentTarget.value)} /></label>
      <label className="wb-tick"><input type="checkbox" checked={unused} onChange={e => setUnused(e.currentTarget.checked)} />Not used anywhere you can see</label>
    </div>
    <p role="status">{!all ? 'There are no pictures for you to use yet.' : shown.length === all ? `${all} ${all === 1 ? 'picture' : 'pictures'}` : `${shown.length} of ${all} ${all === 1 ? 'picture' : 'pictures'}`}</p>
    {shown.length > 0 && <ul className="wb-pictures">{shown.map(p => <li key={p.id}>{tile(p)}</li>)}</ul>}
  </>;
}
/** Every word has to be somewhere in what is said about the picture. */
export function found(pictures: Picture[], words: string, unused = false): Picture[] {
  const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(), wanted = plain(words).split(/\s+/).filter(Boolean);
  return pictures.filter(p => { const said = plain(`${p.label} ${p.credit} ${p.alt}`); return wanted.every(w => said.includes(w)) && !(unused && p.uses.length); });
}

const isFiles = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');
/** Chooses files, or takes them when they are dropped, and says how each is getting on. With `onOne`, only one, which is then used at once. */
export function AddPictures({ uploads, onOne }: { uploads: Uploads; onOne?: (id: string, name: string) => void }) {
  const queue = useSyncExternalStore(uploads.subscribe, uploads.get, uploads.get), input = useRef<HTMLInputElement>(null), hint = useId();
  const [mine, setMine] = useState<string[]>([]), [over, setOver] = useState(false), used = useRef(false);
  const list = onOne ? queue.filter(u => mine.includes(u.key)) : queue;
  const take = (files: File[]) => { if (files.length) { const keys = uploads.add(onOne ? files.slice(0, 1) : files); setMine(was => [...was, ...keys]); } };
  const done = onOne && list.find(u => u.state === 'added');
  useEffect(() => { if (done && !used.current) { used.current = true; onOne?.(done.id!, done.name); } }, [done, onOne]);
  const added = list.filter(u => u.state === 'added').length, open = list.filter(u => ['waiting', 'preparing', 'sending'].includes(u.state)).length, trouble = list.length - added - open;
  const said = !list.length ? '' : open ? `Adding ${list.length - open + 1} of ${list.length}. Keep this tab open.` : `${added} of ${list.length} added.${trouble ? ' See below for the rest.' : ''}`;
  return <section className="wb-drop" aria-label={onOne ? 'Add a picture' : 'Add pictures'} data-over={over ? '' : undefined}
    onDragOver={e => { if (isFiles(e)) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={e => { if (isFiles(e)) { e.preventDefault(); setOver(false); take([...e.dataTransfer.files]); } }}>
    <input ref={input} type="file" accept="image/*" multiple={!onOne} hidden aria-label={onOne ? 'Picture to add' : 'Pictures to add'} onChange={e => { const files = [...e.currentTarget.files ?? []]; e.currentTarget.value = ''; take(files); }} />
    <button type="button" className="wb-button" data-main={onOne ? undefined : ''} aria-describedby={hint} onClick={() => input.current!.click()}>{onOne ? 'Add a new picture' : 'Add pictures'}</button>
    <p id={hint}>{onOne ? 'Choose a file, or drop it here.' : 'Choose one or more files, or drop them here.'} A large one is made smaller. The camera’s own details, such as where it was taken, are left out.</p>
    <p role="status">{said}</p>
    {list.length > 0 && <ul className="wb-uploads">{list.map(u => <li key={u.key}><strong>{u.name}</strong>{' '}
      {u.state === 'refused' ? <span role="alert">Not added. {u.problem}</span>
        : u.state === 'unclear' ? <span role="alert">The server didn’t give a clear answer, so this may or may not have been added. Trying again can’t add it twice.{' '}
          <button type="button" className="wb-button" onClick={() => uploads.again(u.key)}>Try again</button></span>
        : u.state === 'added' ? onOne ? 'Added' : <a href={`${PICTURES}/${u.id}`}>Added. Describe it</a>
          : { waiting: 'Waiting', preparing: 'Getting it ready…', sending: 'Sending…' }[u.state]}</li>)}</ul>}
    {!onOne && !open && list.some(u => u.state !== 'unclear') && <button type="button" className="wb-plain" onClick={() => { uploads.clear(); input.current?.parentElement?.querySelector('button')?.focus(); }}>Clear this list</button>}
  </section>;
}
export const PICTURES = '#/pictures';
