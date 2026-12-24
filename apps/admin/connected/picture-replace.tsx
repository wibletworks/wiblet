import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, Words } from '../src/index.ts';
import type { Connection } from './connection.ts';
import type { Library, Picture, Pictures, PictureUse } from './picture-connection.ts';
import type { Picked } from './picture-dialog.tsx';
import { Thumb } from './picture-library.tsx';
import type { Place } from './pictures.tsx';
import { swap, type Swapped } from './replace.ts';

export const titled = (u: PictureUse) => u.title || 'One without a title';
const SAID: { [status in Swapped['status']]: string } = {
  saved: 'Replaced in the draft.', moved: 'Not replaced. Someone put another picture there meanwhile.', changed: 'Not replaced. Someone kept changing this draft. Try again in a moment.',
  denied: 'Not replaced. You can’t change this field, or can’t use the new picture in it.', unknown: 'The server didn’t give a clear answer, so this may or may not have been replaced. Trying again can’t do it twice.',
};
const key = (u: PictureUse) => `${u.id} ${u.field}`;

/** Puts another picture in the place of this one, in each draft by itself, as this person’s own edit. */
export function ReplaceDialog({ link, pictures, picture, uses, to, place, read, onClose }: { link: Connection; pictures: Pictures; picture: Picture; /** As they were when it was chosen. */ uses: PictureUse[]; to: Picked; place: Place; read(): Promise<Library | null>; onClose(): void }) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set()), [results, setResults] = useState<{ [use: string]: Swapped }>({}), [busy, setBusy] = useState(''), here = useRef(true), hint = useId();
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const chosen = uses.filter(u => !off.has(key(u))), left = chosen.filter(u => ['changed', 'unknown', undefined].includes(results[key(u)]?.status)), done = Object.keys(results).length > 0 && !busy;
  const count = Object.values(results).filter(r => r.status === 'saved').length, label = (n: number) => `Replace in ${n} ${n === 1 ? 'place' : 'places'}`;
  /** Every word this button will have, so that it is as wide from the start. */
  const words = [...new Set([label(chosen.length), label(uses.length), 'Replacing…', 'Try again', 'Replaced'])];
  const run = async () => {
    if (busy || !left.length) return;
    for (const u of left) { // One after another, because one entry can have the picture twice.
      setBusy(key(u));
      const before = results[key(u)], said = await swap(link.open(u.id, u.id).gateway, { entry: u.id, field: u.field, from: picture.id, to: to.id }, before?.status === 'unknown' ? before.again : undefined);
      if (!here.current) return;
      setResults(was => ({ ...was, [key(u)]: said }));
    }
    setBusy('');
    await read();
  };
  if (to.id === picture.id) return <Dialog title="That is the same picture" detail="Choose another one to put in its place." onClose={onClose}><div className="wb-actions"><button type="button" className="wb-button" data-main="" onClick={onClose}>Close</button></div></Dialog>;
  return <Dialog title={`Replace ${picture.label} with ${to.label}`} detail={<span id={hint}>Each change is saved to its draft as your own. The description written in each place stays, so check that it fits the new picture. The framing goes, because it was for the old one.</span>} busy={!!busy} onClose={onClose}>
    <div className="wb-swap" aria-hidden="true"><Thumb id={picture.id} pictures={pictures} /><span>becomes</span><Thumb id={to.id} pictures={pictures} /></div>
    <ul className="wb-uploads" aria-label="Where to replace it">{uses.map(u => { const { href, field } = place(u), result = results[key(u)];
      return <li key={key(u)}><label className="wb-tick"><input type="checkbox" checked={!off.has(key(u))} disabled={!!busy || !!result} onChange={e => { const on = e.currentTarget.checked; setOff(was => { const now = new Set(was); if (on) now.delete(key(u)); else now.add(key(u)); return now; }); }} /><span>{titled(u)}, {field}</span></label>
        <span role={result && result.status !== 'saved' ? 'alert' : undefined}>{result ? <>{SAID[result.status]} <a href={href} onClick={onClose}>Open<span className="wb-vh"> {titled(u)}</span></a></> : busy === key(u) ? 'Replacing…' : ''}</span></li>; })}</ul>
    <p role="status" className="wb-said">{done ? `Replaced in ${count} of ${chosen.length}. Visitors see it once a release includes it.` : ''}</p>
    <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={!!busy} onClick={() => { if (!busy) onClose(); }}><Words of={['Cancel', 'Close']} show={done ? 1 : 0} /></button>
      <button type="button" className="wb-button" data-main="" aria-disabled={!!busy || !left.length} aria-describedby={hint} onClick={() => void run()}><Words of={words} show={words.indexOf(busy ? 'Replacing…' : !done ? label(chosen.length) : left.length ? 'Try again' : 'Replaced')} /></button></div>
  </Dialog>;
}
