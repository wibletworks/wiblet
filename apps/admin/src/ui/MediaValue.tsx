import { useContext, useEffect, useId, useRef, useState } from 'react';
import { filmAt, isFilm, pageOf, PLAYERS, type Film } from '../../../../internal/publishing/players.ts';
import type { Field, Json } from '../contracts.ts';
import type { ControlProps } from './field-tools.ts';
import { PictureLibrary } from './ImageValue.tsx';

type Control = Omit<ControlProps, 'field' | 'typed' | 'hold' | 'finish' | 'onWrong'>;
/** One use of a document: which one, and what the link to it says here. */
export function DocumentValue({ field, value, missing, locked, common, set }: Control & { field: Field & { type: 'document' }; missing: string }) {
  const { file, words } = Object(value) as { file?: string; words?: string }, id = useId(), library = useContext(PictureLibrary), chosen = field.options.find(o => o.value === file);
  // The words are about one document, or about the first one chosen if they were there before it.
  const replace = (to: string) => set(to ? { file: to, ...(words && !file ? { words } : {}) } : null), pick = useRef(replace);
  pick.current = replace; // The value can change while a library is open.
  return <div className="wb-media">
    <select {...common} data-focus="" disabled={locked} value={file ?? ''} onChange={e => replace(e.currentTarget.value)}>
      <option value={chosen || !file ? '' : file}>{chosen || !file ? 'No document' : missing}</option>
      {field.options.map(o => <option key={o.value} value={o.value}>{o.label}{o.about && ` (${o.about})`}</option>)}
    </select>
    {!locked && library?.({ kind: 'document', field: field.id, chosen: file, onPick: to => pick.current(to) })}
    <label htmlFor={`${id}-words`}>What the link says</label>
    <input id={`${id}-words`} type="text" maxLength={200} readOnly={locked} disabled={!file} placeholder={chosen?.label} value={words ?? ''} onKeyDown={common.onKeyDown} onChange={e => { const { value: now } = e.currentTarget; set({ file: file!, ...(now ? { words: now } : {}) }); }} />
  </div>;
}

/** A film that stays with YouTube or Vimeo. Its address is kept as it was typed until it is one, and never saved before that. */
export function FilmValue({ value, typed, locked, common, set, finish: use, hold, onWrong }: ControlProps) {
  const film = isFilm(value) ? value : null, stored = film ? pageOf(film) : '', text = typed ?? stored, id = useId(), [left, setLeft] = useState(typed !== undefined);
  const read = (now: string) => now.trim() ? filmAt(now) : null, found = read(text), wrong = left && typed !== undefined && typeof found === 'string' ? found : null, tell = useRef(onWrong);
  tell.current = onWrong;
  useEffect(() => { tell.current(wrong); }, [wrong]);
  useEffect(() => () => tell.current(null), []);
  /** The title is about one film. Pasting the same one again keeps it. */
  const take = (now: string) => { const at = read(now); if (typeof at === 'string') return; use(at && { ...at, title: film && pageOf(at) === stored ? film.title : '' } as Json); };
  const done = () => { setLeft(true); if (!locked && typed !== undefined) take(typed); };
  return <div className="wb-media">
    <input {...common} data-focus="" type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Paste an address from YouTube or Vimeo" readOnly={locked} value={text} aria-invalid={wrong ? true : undefined}
      onChange={e => { setLeft(false); hold(e.currentTarget.value === stored ? null : e.currentTarget.value); }} onPaste={e => { const at = e.clipboardData.getData('text'), { selectionStart: a, selectionEnd: b, value: was } = e.currentTarget; if (a === 0 && b === was.length && typeof filmAt(at) !== 'string') { e.preventDefault(); if (!locked) take(at); } }}
      onBlur={done} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); done(); } else common.onKeyDown(e); }} />
    <label htmlFor={`${id}-title`}>Title, which visitors see before it plays</label>
    <input id={`${id}-title`} type="text" maxLength={200} readOnly={locked} disabled={!film} value={film?.title ?? ''} onKeyDown={common.onKeyDown} onChange={e => set({ ...film as Film, title: e.currentTarget.value } as unknown as Json)} />
    <small>{film ? <a href={stored} target="_blank" rel="noopener noreferrer">Look at it on {PLAYERS[film.from].called}<span className="wb-vh"> in a new tab</span></a> : 'It stays with YouTube or Vimeo, and loads when a visitor presses play.'}</small>
  </div>;
}
