import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, Said, type ChoiceLists } from '../src/index.ts';
import type { Connection } from './connection.ts';
import { sized } from './document-connection.ts';
import { found, kindOf, useShelf } from './documents.tsx';
import { Failed } from './failed.tsx';
import { AddOne, libraryOf, Search } from './picture-library.tsx';

interface Choosing { link: Connection; chosen: string | undefined; onPick(id: string): void | Promise<void> }
/** A button that opens the documents over whatever someone was doing. Closing them gives the keyboard back to the button. */
export function ChooseDocument({ adds, ...choosing }: Choosing & { adds: boolean }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="wb-button" aria-haspopup="dialog" onClick={() => setOpen(true)}>{adds ? 'Choose or add a document' : 'Choose a document'}</button>
    {open && <DocumentDialog {...choosing} onClose={() => setOpen(false)} />}</>;
}
/** As `choosingWith` does for pictures: the entry’s own list is read first, so that what was picked has its name at once. */
export const choosingDocument = (link: Connection, choices: () => ChoiceLists | undefined, adds: boolean, { field, chosen, onPick }: { field: string; chosen: string | undefined; onPick(id: string): void }) =>
  <ChooseDocument link={link} chosen={chosen} adds={adds} onPick={async id => { choices()?.see(field, id); await choices()?.read(field); onPick(id); }} />;

const many = (n: number) => n === 1 ? '1 document' : `${n} documents`;
function DocumentDialog({ link, chosen, onPick, onClose }: Choosing & { onClose(): void }) {
  const { uploads } = libraryOf(link), { shelf, unread, read } = useShelf(link), [words, setWords] = useState(''), [taking, setTaking] = useState(''), [said, setSaid] = useState({ words: '', wrong: false });
  const pick = async (id: string, label: string) => { if (taking) return; setTaking(label); await onPick(id); onClose(); };
  const all = shelf?.documents.length ?? 0, shown = useMemo(() => found(shelf?.documents ?? [], words), [shelf, words]);
  return createPortal(<div style={{ display: 'contents' }} onKeyDown={e => e.stopPropagation()}><Dialog title="Choose a document" busy={!!taking} onClose={onClose}>
    <div className="wb-choosing">
      <div className="wb-sift"><Search {...{ words }} onWords={setWords} /><span data-off={shelf?.mayAdd ? undefined : ''}><AddOne documents uploads={uploads} onOne={(id, label) => void pick(id, label)} onSaid={setSaid} /></span></div>
      <div className="wb-shots-in">{shelf ? shown.length ? <ul className="wb-files">{shown.map(d => <li key={d.id}><button type="button" aria-pressed={d.id === chosen} aria-disabled={!!taking} onClick={() => void pick(d.id, d.label)}><b>{d.label}</b><small>{d.id === chosen ? 'Chosen now' : `${kindOf(d)}, ${sized(d.bytes)}`}</small></button></li>)}</ul>
        : <p className="wb-after">{all ? <>No document matches “{words.trim()}”. <button type="button" className="wb-plain" onClick={() => setWords('')}>Clear the search</button></> : 'There are no documents for you to use yet.'}</p> : unread ? <Failed what="the documents" read={() => void read()} /> : <p className="wb-after" role="status">Reading the documents…</p>}</div>
      {said.wrong ? <Said>{said.words}</Said> : <p role="status" className="wb-said">{taking ? `Using ${taking}…` : said.words || (!shelf ? '' : shown.length === all ? many(all) : `${shown.length} of ${many(all)}`)}</p>}
      <div className="wb-actions"><button type="button" className="wb-button" onClick={onClose}>Cancel</button></div>
    </div></Dialog></div>, document.querySelector('.wb-app')!);
}
