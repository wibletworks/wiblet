import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Dialog, Empty, Icon, Notice, Notices, PageHead, Row, Rows, Waiting, Words } from '../src/index.ts';
import type { Connection } from './connection.ts';
import { fileOf, KINDS, sized, type Document, type Documents, type Removed, type Shelf } from './document-connection.ts';
import { AddPictures, DOCUMENTS, libraryOf, MediaFilters, under, useDrop, useLibrary, useOrder, usedIn, type Typed } from './picture-library.tsx';
import { titled } from './picture-replace.tsx';
import { Correct, type Place } from './pictures.tsx';
import { onDay, when } from './when.ts';

export const ORDERS = { new: 'Newest first', name: 'By name', unused: 'Not used first', large: 'Largest first' } as const;
type Order = keyof typeof ORDERS;
/** The server gives them by name, and those that are alike stay so. */
export const arranged = (all: readonly Document[], order: Order): Document[] => { const by = { new: (d: Document) => Date.parse(d.at), name: () => 0, unused: (d: Document) => -d.uses.length, large: (d: Document) => d.bytes }[order]; return [...all].sort((a, b) => by(b) - by(a)); };
/** Every word has to be somewhere in its name, its kind or the name of something that uses it. */
export function found(all: readonly Document[], words: string): Document[] {
  const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(), wanted = plain(words).split(/\s+/).filter(Boolean);
  return all.filter(d => { const said = plain([d.label, kindOf(d), ...d.uses.map(u => u.title)].join(' ')); return wanted.every(w => said.includes(w)); });
}
export const kindOf = (d: Document) => KINDS[d.type] ?? d.type.toUpperCase();

/** What this person may use, read again on coming back and whenever one was added. */
export function useShelf(link: Connection) {
  const held = libraryOf(link), { documents, uploads, names } = held, queue = useSyncExternalStore(uploads.subscribe, uploads.get, uploads.get);
  const [shelf, setShelf] = useState<Shelf | null>(held.shelf ?? null), [unread, setUnread] = useState(false), turn = useRef(0);
  const read = useCallback(async (): Promise<Shelf | null> => {
    const mine = ++turn.current;
    try { const now = await documents.list(); if (mine === turn.current) { setShelf(held.shelf = now); setUnread(false); for (const id of names.keys()) if (!now.documents.some(d => d.id === id)) names.delete(id); /* Nobody can write to it now. */ } return now; }
    catch { if (mine === turn.current) setUnread(true); return null; }
  }, [held, documents, names]);
  const added = queue.filter(u => u.state === 'added' && u.document).length;
  useEffect(() => { void read(); }, [read, added]);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') void read(); };
    addEventListener('focus', look);
    return () => { turn.current++; removeEventListener('focus', look); };
  }, [read]);
  return { documents, shelf, unread, read };
}

type State = '' | 'Saving' | 'Saved' | 'Not saved';
/** Every document this person may use on the site, with the one that the address names beside them. The server decides everything. This only asks. */
export function DocumentsScreen({ link, at, adds, place }: { link: Connection; at: string; adds: boolean; place: Place }) {
  const { uploads, queue, library } = useLibrary(link), { names } = libraryOf(link), { documents, shelf, unread, read } = useShelf(link), id = at.slice(DOCUMENTS.length + 1).split('/')[0] ?? '';
  const [words, setWords] = useState(''), [by, setBy] = useState<Order>(() => { const kept = link.keep('media').load('documents'); return kept !== null && Object.hasOwn(ORDERS, kept) ? kept as Order : 'new'; }), [, setKept] = useState(0), [adding, setAdding] = useState(false), [state, setState] = useState<State>(''), [done, setDone] = useState(''), last = useRef(''), side = useRef<HTMLHeadingElement>(null), list = useRef<HTMLDivElement>(null);
  const kept = useOrder(shelf?.documents, all => arranged(all, by)), { all } = kept, one = all.find(d => d.id === id), shown = useMemo(() => found(all, words), [all, words]), mayAdd = shelf?.mayAdd ?? adds;
  const drop = useDrop(files => { if (shelf?.mayAdd) { uploads.add(files, true); setAdding(true); } });
  useEffect(() => {
    setState(names.has(id) ? 'Not saved' : '');
    if (id) setDone('');
  }, [id]);
  // The keyboard goes to the document’s details, and back to where it was. After the screen’s own move to the top.
  // The cached shelf may be older than the newly opened address; wait for the chosen document, not just any shelf.
  useEffect(() => {
    const from = last.current; last.current = id;
    if (id ? !one : !from) return;
    const frame = requestAnimationFrame(() => (id ? side.current : list.current?.querySelector<HTMLElement>(`a[href="${DOCUMENTS}/${from}"]`) ?? list.current)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [id, !!one]);
  const { open, now } = under(queue), again = <button type="button" className="wb-button" onClick={() => void read()}>Try again</button>;
  const nothing = !all.length ? <Empty whole away={!!id || unread} spot={shelf?.mayAdd ? 'nothing' : undefined} title="No documents yet" action={shelf?.mayAdd && <button type="button" className="wb-button" onClick={() => setAdding(true)}>Add media</button>}>{shelf?.mayAdd ? 'Price lists, forms and programmes go here, such as a PDF. Choose files, or drop them on this page.' : 'There are none that you can use. An owner can give you some.'}</Empty>
    : <Empty whole away={!!id || unread} spot="search" title={`Nothing matches “${words.trim()}”`} action={<button type="button" className="wb-button" onClick={() => setWords('')}>Clear the search</button>}>Search looks in names, kinds and the names of what uses them.</Empty>;
  return <>
    <PageHead title="Media" state={open ? `Adding ${now} of ${queue.length}` : state} actions={mayAdd && <button type="button" className="wb-button" data-main="" aria-disabled={!shelf} onClick={() => { if (shelf) setAdding(true); }}><Icon name="add" />Add media</button>} />
    <div className="wb-sift"><MediaFilters pictures={library} documents={shelf} at="documents" />
      <select className="wb-by" aria-label="Order" value={by} onChange={e => { const to = e.currentTarget.value as Order; setBy(to); kept.anew(); list.current!.scrollTop = 0; try { link.keep('media').store('documents', to); } catch { /* It holds until this closes. */ } }}>{Object.entries(ORDERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <input type="search" className="wb-search" aria-label="Search by name, kind or use" placeholder="Search" autoComplete="off" value={words} onChange={e => setWords(e.currentTarget.value)} /></div>
    <p className="wb-vh" role="status">{shelf ? `${shown.length} of ${all.length} shown` : unread ? '' : 'Reading the documents…'}</p>
    <div className="wb-library" data-one={id ? '' : undefined}>
      <div className="wb-shots-in" ref={list} tabIndex={-1} {...drop}>{!shelf ? unread ? <Empty title="Can’t read the documents" action={again}>The server didn’t answer. Nothing was changed.</Empty> : <Waiting label="Reading the documents…" rows={4} />
        : shown.length ? <Rows>{shown.map(d => <Row key={d.id} title={d.label} detail={`${kindOf(d)}, ${sized(d.bytes)}`} status={<Said>{names.has(d.id) && d.id !== id ? 'New name not saved' : usedIn(d)}</Said>} end={<small>{onDay(d.at)}</small>} href={`${DOCUMENTS}/${d.id}`} current={d.id === id} />)}</Rows> : nothing}</div>
      <aside className="wb-one" aria-label="The chosen document">{one ? <One key={id} {...{ documents, names, place, read, one }} heading={side} mayName={shelf!.mayAdd} onState={setState} onKept={() => setKept(n => n + 1)} onGone={() => { names.delete(one.id); if (location.hash === `${DOCUMENTS}/${one.id}`) { setDone(`${one.label} is out of Media.`); location.hash = DOCUMENTS; } }} />
        : <p className="wb-after">{!id || !shelf ? all.length ? 'Choose a document to open it, correct its name or see where it is used.' : '' : <>You can’t see a document at this address. It may not be there. <a href={DOCUMENTS}>Close</a></>}</p>}</aside>
    </div>
    <Notices done={done} onClose={() => setDone('')}>{unread && shelf && <Notice actions={again}><strong>Can’t read the documents.</strong> What you see may be out of date.</Notice>}</Notices>
    {adding && <AddPictures uploads={uploads} onClose={() => { setAdding(false); if (kept.added(unread ? [] : queue.flatMap(u => u.state === 'added' && u.document ? [u.id!] : []))) list.current!.scrollTop = 0; }} />}
  </>;
}

const Said = ({ children }: { children: string }) => <small title={children}>{children}</small>;
/** A document as the form for a picture’s words has one. It has a name and nothing else. */
const wordsOf = ({ id, label, revision }: Document) => ({ id, label, revision, credit: '', alt: '' });
const NAME = { label: { label: 'Name', hint: 'What it is called here, and the name of the file that visitors get.' } };
interface About { documents: Documents; one: Document; read(): Promise<Shelf | null> }
function One({ documents, names, one, place, read, heading, mayName, onState, onKept, onGone }: About & { names: Map<string, Typed>; onKept(): void; place: Place; heading: React.RefObject<HTMLHeadingElement | null>; mayName: boolean; onState(s: State): void; onGone(): void }) {
  const [asking, setAsking] = useState(false), used = one.uses.length > 0 || one.used, why = useId(), pdf = one.type === 'pdf';
  return <>
    <header><h2 ref={heading} tabIndex={-1}>{one.label}</h2><a className="wb-square" href={DOCUMENTS} aria-label={`Close ${one.label}`}><Icon name="close" /></a></header>
    <p><a className="wb-button" href={fileOf(one.id)} {...(pdf ? { target: '_blank', rel: 'noopener' } : { download: '' })}>{pdf ? <>Open the PDF<span className="wb-vh"> in a new tab</span></> : 'Download it'}</a></p>
    {(mayName || names.has(one.id)) && <Correct typed={names} picture={wordsOf(one)} fields={NAME} {...{ onState, onKept }} correct={(base, { label }) => documents.rename(one.id, base, label)} fresh={async () => { const now = (await read())?.documents.find(d => d.id === one.id); return now && wordsOf(now); }} />}
    <dl className="wb-facts"><div><dt>File</dt><dd>{kindOf(one)}, {sized(one.bytes)}</dd></div><div><dt>Added</dt><dd>{when(one.at)}{one.by ? `, by ${one.by}` : ''}</dd></div></dl>
    {one.uses.length ? <Rows label="Used in" count={one.uses.length}>{one.uses.map(u => { const { href, field, kind } = place(u); return <Row key={`${u.id} ${u.field}`} title={titled(u)} detail={u.away ? 'in something that is put away' : `${field}, ${kind}`} href={href} />; })}</Rows> : (one.used || !one.mayRemove) && <p className="wb-after">{one.used ? 'Something that you can’t see uses it.' : 'Nothing you can see uses it now.'}</p>}
    {one.mayRemove && <div className="wb-after"><button type="button" className="wb-button" data-stop="" aria-disabled={used} aria-describedby={why} onClick={() => { if (!used) setAsking(true); }}>Remove from Media</button>
      <p id={why} className="wb-after">{used ? 'It can go once no draft uses it.' : 'No draft uses it, so it can go.'}</p></div>}
    {asking && <Remove {...{ documents, one, read, place }} onClose={() => setAsking(false)} onGone={onGone} />}
  </>;
}

/** Asks before it takes one out, because that can’t be undone. */
function Remove({ documents, one, read, place, onClose, onGone }: About & { place: Place; onClose(): void; onGone(): void }) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<Removed | null>(null), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const run = async () => {
    if (busy) return;
    setBusy(true); setSaid(null);
    const now = await documents.remove(one.id), list = await read();
    // Also when the answer was lost on its way, or a colleague was first.
    if (now.status === 'removed' || list && now.status !== 'used' && !list.documents.some(d => d.id === one.id)) return onGone();
    if (here.current) { setSaid(now); setBusy(false); }
  };
  const over = said?.status === 'used' || said?.status === 'denied';
  return <Dialog title={`Remove ${one.label}?`} detail="It leaves Media for good. This can’t be undone. Pages that are published already keep it, and so does every earlier release." busy={busy} onClose={onClose}>
    <div role="alert" className="wb-said">{said?.status === 'used' ? <span>Not removed. A draft uses it now: {said.uses.map((u, n) => <span key={`${u.id} ${u.field}`}>{n ? ', ' : ''}<a href={place(u).href} onClick={onClose}>{titled(u)}</a></span>)}{said.more || !said.uses.length ? `${said.uses.length ? ', and ' : ''}one that you can’t see` : ''}.</span>
      : said?.status === 'denied' ? <span>Not removed. Only an owner or whoever added it can do that.</span> : said ? <span>The server didn’t give a clear answer. Trying again is safe.</span> : null}</div>
    <div className="wb-actions"><button type="button" className="wb-button" autoFocus onClick={() => { if (!busy) onClose(); }}><Words of={['Keep it', 'Close']} show={over ? 1 : 0} /></button>
      <button type="button" className="wb-button" data-stop="" aria-disabled={busy || over} onClick={() => { if (!over) void run(); }}><Words of={['Remove document', 'Removing…', 'Try again']} show={busy ? 1 : said?.status === 'unknown' ? 2 : 0} /></button></div>
  </Dialog>;
}
