import React, { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import Link from '@docusaurus/Link';
import { useHistory, useLocation } from '@docusaurus/router';
import { extract, search, type Section } from '../../search.ts';

const READERS = { home: 'Start', use: 'Use', build: 'Build', agents: 'Agents', maintain: 'Maintain' };
const SHOWN = 30;
let loading: Promise<Section[]> | undefined; // Once per visit, when search is first opened.

export default function SearchBar(): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null), list = useRef<HTMLOListElement>(null);
  const [sections, setSections] = useState<Section[]>(), [failed, setFailed] = useState(false);
  const [query, setQuery] = useState(''), [everything, setEverything] = useState(false);
  const history = useHistory(), here = useLocation().pathname, title = useId();

  const load = () => {
    setFailed(false);
    loading ??= fetch('/search.json').then(answer => { if (!answer.ok) throw new Error(String(answer.status)); return answer.json(); });
    loading.then(setSections, () => { loading = undefined; setFailed(true); });
  };
  const open = () => {
    if (!dialog.current || dialog.current.open) return;
    load();
    if (here.startsWith('/maintain/')) setEverything(true);
    dialog.current.showModal();
    input.current?.select();
  };
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable]');
      if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey || event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) { event.preventDefault(); latest.current(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  const { found, partly } = search(sections ?? [], query, everything), shown = found.slice(0, SHOWN);
  const status = failed ? 'Search didn’t load.' : !query.trim() ? 'Try a task, a word on your screen or an error message.' : !sections ? 'Loading…'
    : !found.length ? `Nothing found${everything ? '' : ' in the guides'}.`
    : `${partly ? 'No section has all of those words. ' : ''}${found.length > SHOWN ? `The best ${SHOWN} of ${found.length}` : found.length} ${found.length === 1 ? 'result' : 'results'}${partly ? ' with some of them' : ''}.`;

  // Up and down move between the box and the results. Tab works as everywhere else.
  const move = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const stops = [input.current, ...list.current?.querySelectorAll('a') ?? []] as HTMLElement[], at = stops.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    stops[Math.max(0, Math.min(stops.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };

  return <>
    <button type="button" className="search-open" aria-haspopup="dialog" aria-keyshortcuts="/ Control+K Meta+K" onClick={open}>Search <kbd aria-hidden="true">/</kbd></button>
    <dialog ref={dialog} className="search" aria-labelledby={title} onKeyDown={move} onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div className="search-inside">
        <form role="search" onSubmit={event => { event.preventDefault(); if (shown[0]) { dialog.current?.close(); history.push(shown[0].url); } }}>
          <div className="search-top"><label id={title} htmlFor={`${title}-words`}>Search the guides</label><button type="button" onClick={() => dialog.current?.close()}>Close</button></div>
          <input ref={input} id={`${title}-words`} type="search" autoComplete="off" spellCheck={false} value={query} onChange={event => setQuery(event.target.value)} />
          <label className="search-all"><input type="checkbox" checked={everything} onChange={event => setEverything(event.target.checked)} /> Include plans and records for maintainers</label>
        </form>
        <p role="status">{status} {failed && <button type="button" onClick={load}>Try again</button>}</p>
        <ol ref={list}>{shown.map(entry => <li key={entry.url}><Link to={entry.url} onClick={() => dialog.current?.close()}>
          <span className="search-where">{READERS[entry.reader]} · {entry.title}</span>
          <strong>{entry.heading || entry.title}</strong>
          <span>{extract(entry.text, query).map((piece, at) => piece.hit ? <mark key={at}>{piece.text}</mark> : piece.text)}</span>
        </Link></li>)}</ol>
      </div>
    </dialog>
  </>;
}
