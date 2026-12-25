import React, { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import Link from '@docusaurus/Link';
import { useHistory, useLocation } from '@docusaurus/router';
import type { Reader } from '../../../guides.ts';
import { extract, search, type Section } from '../../search.ts';

const READERS = { home: 'Start', use: 'Use', build: 'Build', agents: 'Agents', maintain: 'Maintain' };
const SHOWN = 30;
let loading: Promise<Section[]> | undefined; // Once per visit, when search is first opened.
let chosen = false; // Outside the component, because another page can bring another one.

export default function SearchBar(): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null), list = useRef<HTMLOListElement>(null);
  const [sections, setSections] = useState<Section[]>(), [failed, setFailed] = useState(false);
  const [query, setQuery] = useState(''), [ticked, setTicked] = useState<boolean>();
  const history = useHistory(), location = useLocation(), title = useId(), part = location.pathname.split('/')[1];
  const near: Reader = part === 'build' || part === 'agents' || part === 'maintain' ? part : 'use';
  // Whoever maintains Wiblet wants the plans. Elsewhere they wait for a tick, which then holds everywhere.
  const everything = ticked ?? near === 'maintain';

  const load = () => {
    setFailed(false);
    loading ??= fetch('/search.json').then(answer => { if (!answer.ok) throw new Error(String(answer.status)); return answer.json(); });
    loading.then(setSections, () => { loading = undefined; setFailed(true); });
  };
  const open = () => {
    if (!dialog.current || dialog.current.open) return;
    load();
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

  // Closing gives the focus back to where it was. A chosen result is somewhere else, so go on from there.
  const leave = () => { chosen = true; dialog.current?.close(); };
  useEffect(() => {
    if (!chosen) return;
    chosen = false;
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1))) ?? document.querySelector<HTMLElement>('main h1');
    if (!target) return;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [location]);

  const { found, partly } = search(sections ?? [], query, { everything, near }), shown = found.slice(0, SHOWN);
  const status = failed ? 'Search didn’t load.' : !query.trim() ? 'Try a task, a word on your screen or an error message.' : !sections ? 'Loading…'
    : !found.length ? `Nothing found${everything ? '' : ' in the guides'}.`
    : `${partly ? 'No section has all of those words. ' : ''}${found.length > SHOWN ? `The best ${SHOWN} of ${found.length}` : found.length} ${found.length === 1 ? 'result' : 'results'}${partly ? ' with some of them' : ''}.`;

  // Up and down move between the box and the results. Tab works as everywhere else.
  const move = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const stops = [input.current!, ...Array.from(list.current!.querySelectorAll('a'))] as HTMLElement[], at = stops.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    stops[Math.max(0, Math.min(stops.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };

  return <>
    <button type="button" className="search-open" aria-haspopup="dialog" aria-keyshortcuts="/ Control+K Meta+K" onClick={open}>Search <kbd aria-hidden="true">/</kbd></button>
    <dialog ref={dialog} className="search" aria-labelledby={title} onKeyDown={move} onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div className="search-inside">
        <form role="search" onSubmit={event => { event.preventDefault(); if (shown[0]) { leave(); history.push(shown[0].url); } }}>
          <div className="search-top"><label id={title} htmlFor={`${title}-words`}>Search the guides</label><button type="button" onClick={() => dialog.current?.close()}>Close</button></div>
          {/* Not type="search": there Escape only empties the box, and the dialog stays. */}
          <input ref={input} id={`${title}-words`} type="text" role="searchbox" inputMode="search" autoComplete="off" spellCheck={false} value={query} onChange={event => setQuery(event.target.value)} />
          <label className="search-all"><input type="checkbox" checked={everything} onChange={event => setTicked(event.target.checked)} /> Include plans and records for maintainers</label>
        </form>
        <p role="status">{status} {failed && <button type="button" onClick={load}>Try again</button>}</p>
        <ol ref={list}>{shown.map(entry => <li key={entry.url}><Link to={entry.url} onClick={event => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) leave(); }}>
          <span className="search-where">{READERS[entry.reader]} · {entry.title}{entry.preview && ' · Offline preview'}</span>
          <strong>{entry.heading || entry.title}</strong>
          <span>{extract(entry.text, query).map((piece, at) => piece.hit ? <mark key={at}>{piece.text}</mark> : piece.text)}</span>
        </Link></li>)}</ol>
      </div>
    </dialog>
  </>;
}
