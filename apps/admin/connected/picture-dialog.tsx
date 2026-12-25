import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, Said, type ChoiceLists, type PictureLibrary } from '../src/index.ts';
import type { Connection } from './connection.ts';
import { choosingDocument } from './document-dialog.tsx';
import { Failed } from './failed.tsx';
import { AddOne, found, many, Search, Thumb, usedIn, useLibrary } from './picture-library.tsx';

export interface Picked { id: string; label: string; alt: string }
interface Choosing { link: Connection; /** The one there now. */ chosen: string | undefined; onPick(p: Picked): void | Promise<void> }

/** A button that opens the library over whatever someone was doing. Closing it gives the keyboard back to the button. */
export function ChoosePicture({ children, label, ...choosing }: Choosing & { children: string; /** Beside `children`, for someone who can’t see what it is for. */ label?: string }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="wb-button" aria-haspopup="dialog" aria-label={label} onClick={() => setOpen(true)}>{children}</button>
    {open && <PictureDialog {...choosing} onClose={() => setOpen(false)} />}</>;
}

/** What an editor puts beside a list of pictures or documents. The entry’s own list is read first, so that what was picked, perhaps added a moment ago, has its name and picture at once. */
export const choosingWith = (link: Connection, choices: () => ChoiceLists | undefined, adds: boolean): NonNullable<React.ContextType<typeof PictureLibrary>> => ({ kind, field, chosen, onPick }) => kind === 'document' ? choosingDocument(link, choices, adds, { field, chosen, onPick }) :
  <ChoosePicture link={link} chosen={chosen} onPick={async p => { choices()?.see(field, p.id); await choices()?.read(field); onPick(p.id, p.alt || undefined); }}>{adds ? 'Choose or add a picture' : 'Choose a picture'}</ChoosePicture>;

/** The library as a grid to choose from. It is drawn beside the editor rather than in it, whose keys and field styles are not for this. */
export function PictureDialog({ link, chosen, onPick, onClose }: Choosing & { onClose(): void }) {
  const { pictures, uploads, library, unread, read } = useLibrary(link), [words, setWords] = useState('');
  const [taking, setTaking] = useState(''), [said, setSaid] = useState({ words: '', wrong: false });
  const pick = async (p: Picked) => {
    if (taking) return;
    setTaking(p.label);
    await onPick(p);
    onClose();
  };
  const all = library?.pictures.length ?? 0, shown = useMemo(() => found(library?.pictures ?? [], words), [library, words]);
  return createPortal(<div style={{ display: 'contents' }} onKeyDown={e => e.stopPropagation()}><Dialog title="Choose a picture" busy={!!taking} onClose={onClose}>
    <div className="wb-choosing">
      <div className="wb-sift"><Search {...{ words }} onWords={setWords} />{/* Its room is there before it is known whether they may add one. */}<span data-off={library?.mayAdd ? undefined : ''}><AddOne uploads={uploads} onOne={(id, label) => void pick({ id, label, alt: '' })} onSaid={setSaid} /></span></div>
      <div className="wb-shots-in">{library ? shown.length ? <ul className="wb-shots">{shown.map(p => <li key={p.id}><button type="button" aria-pressed={p.id === chosen} aria-disabled={!!taking} onClick={() => void pick(p)}><Thumb id={p.id} pictures={pictures} /><b>{p.label}</b><small>{p.id === chosen ? 'Chosen now' : p.credit || usedIn(p)}</small></button></li>)}</ul>
        : <p className="wb-after">{all ? <>No picture matches “{words.trim()}”. <button type="button" className="wb-plain" onClick={() => setWords('')}>Clear the search</button></> : 'There are no pictures for you to use yet.'}</p> : unread ? <Failed what="the pictures" read={() => void read()} /> : <p className="wb-after" role="status">Reading the pictures…</p>}</div>
      {said.wrong ? <Said>{said.words}</Said> : <p role="status" className="wb-said">{taking ? `Using ${taking}…` : said.words || (!library ? '' : shown.length === all ? many(all) : `${shown.length} of ${many(all)}`)}</p>}
      <div className="wb-actions"><button type="button" className="wb-button" onClick={onClose}>Cancel</button></div>
    </div></Dialog></div>, document.querySelector('.wb-app')!);
}
