import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Connection } from './connection.ts';
import { AddPictures, Find, Thumb, useLibrary } from './picture-library.tsx';

export interface Picked { id: string; label: string; alt: string }
interface Choosing { link: Connection; /** The one there now. */ chosen: string | undefined; onPick(p: Picked): void | Promise<void>; children: string; /** Beside `children`, for someone who can’t see what it is for. */ label?: string }

/** A button that opens the library over whatever someone was doing. Closing it gives the keyboard back to the button. */
export function ChoosePicture({ link, chosen, onPick, children, label }: Choosing) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="wb-button" aria-haspopup="dialog" aria-label={label} onClick={() => setOpen(true)}>{children}</button>
    {open && createPortal(<PictureDialog {...{ link, chosen, onPick }} onClose={() => setOpen(false)} />, document.querySelector('.wb-app')!)}</>;
}

function PictureDialog({ link, chosen, onPick, onClose }: Omit<Choosing, 'children' | 'label'> & { onClose(): void }) {
  const { pictures, uploads, library, unread, read } = useLibrary(link), box = useRef<HTMLDialogElement>(null), title = useId();
  const [taking, setTaking] = useState('');
  useEffect(() => { const at = box.current!; at.showModal(); return () => at.close(); }, []);
  const pick = async (p: Picked) => {
    if (taking) return;
    setTaking(p.label);
    await onPick(p);
    box.current?.close(); // This tells onClose, and the browser puts the keyboard back.
  };
  // The role is there by itself, but the editor’s shortcuts look for the attribute.
  return <dialog ref={box} role="dialog" className="wb-chooser" aria-labelledby={title} onClose={onClose}>
    <header><h2 id={title}>Choose a picture</h2><button type="button" className="wb-button" onClick={() => box.current?.close()}>Close</button></header>
    <div>
      <p role="status">{taking ? `Using ${taking}…` : library || unread ? '' : 'Reading the pictures…'}</p>
      {unread && <p role="alert">Can’t read the pictures.{library ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void read()}>Try again</button></p>}
      {library?.mayAdd && <AddPictures uploads={uploads} onOne={(id, label) => void pick({ id, label, alt: '' })} />}
      {library && <Find library={library} tile={p => <button type="button" aria-pressed={p.id === chosen} aria-disabled={!!taking} onClick={() => void pick(p)}><Thumb id={p.id} pictures={pictures} /><strong>{p.label}</strong>{p.credit && <span>{p.credit}</span>}{p.id === chosen && <span>Chosen now</span>}</button>} />}
    </div>
  </dialog>;
}
