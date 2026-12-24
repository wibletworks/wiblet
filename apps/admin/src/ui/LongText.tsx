import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Json } from '../contracts.ts';
import type { Arrival, DraftSession } from '../draft-session.ts';
import { follow } from '../text-merge.ts';

export interface LongTextProps {
  fieldId: string;
  value: Json | undefined;
  locked: boolean;
  session: DraftSession;
  arrival: Arrival | undefined;
  /** The browser’s undo was asked for, and would have taken out someone else’s words. */
  onRefuse(): void;
  /** Names, describes and leads out of the control, as for every field. */
  common: { [attribute: string]: unknown };
}

/** Asked for by a key, a menu or a gesture. Not every browser lets it be stopped before it happens, so it is ignored afterwards too. */
const undoes = (e: InputEvent) => e.inputType === 'historyUndo' || e.inputType === 'historyRedo';

/** Plain text that can change under the person typing in it, because someone else edits it too. */
export function LongText({ fieldId, value, locked, session, arrival, onRefuse, common }: LongTextProps) {
  const text = String(value ?? ''), box = useRef<HTMLTextAreaElement>(null);
  // React replaces the whole text, which sends the caret to the end. Note where it is before that, and put it back beside the same words.
  const before = useRef<{ text: string; from: number; to: number; way: 'forward' | 'backward' | 'none'; top: number } | null>(null);
  const e = box.current;
  before.current = e && document.activeElement === e ? { text: e.value, from: e.selectionStart, to: e.selectionEnd, way: e.selectionDirection, top: e.scrollTop } : null;
  useLayoutEffect(() => {
    const was = before.current;
    if (!was || was.text === text) return;
    const to = follow(was.text, text, was.to), from = was.from === was.to ? to : follow(was.text, text, was.from, true);
    box.current!.setSelectionRange(Math.min(from, to), to, was.way); box.current!.scrollTop = was.top;
  }, [text]);

  const [said, setSaid] = useState(''), seen = useRef(0);
  const name = arrival?.by ?? 'Someone else', both = `${name} also changed this. Both edits were put together here.`;
  // The same words again are not announced again, so someone who types for a while is mentioned once.
  useEffect(() => {
    if (!arrival || arrival.count === seen.current) return;
    seen.current = arrival.count;
    if (arrival.how === 'joined') setSaid(both);
    else if (arrival.how === 'alone' && document.activeElement === box.current) setSaid(was => was || `${name} changed this. The text here was updated.`);
  }, [arrival]);

  // The browser’s undo puts back the whole text as it was, without the other person’s words.
  const off = !!arrival && !locked, refuse = useRef(onRefuse);
  refuse.current = onRefuse;
  useEffect(() => {
    if (!off) return;
    const input = box.current!;
    const stop = (e: InputEvent) => { if (undoes(e)) { e.preventDefault(); refuse.current(); } };
    input.addEventListener('beforeinput', stop);
    return () => input.removeEventListener('beforeinput', stop);
  }, [off]);
  useEffect(() => () => session.compose(null), [session]);

  return <>
    <textarea {...common} ref={box} readOnly={locked} value={text}
      onChange={e => { if (off && undoes(e.nativeEvent as InputEvent)) refuse.current(); else session.edit(fieldId, e.currentTarget.value); }}
      onCompositionStart={() => session.compose(fieldId)} onCompositionEnd={() => session.compose(null)}
      onBlur={() => { session.compose(null); setSaid(''); }} />
    <p className="wb-vh" role="status">{said}</p>
  </>;
}
