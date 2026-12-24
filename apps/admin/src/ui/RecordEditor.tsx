import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PreviewAdapter, PreviewSource, RecordSchema, Served } from '../contracts.ts';
import { namedBy, withChoices, type ChoiceLists, type ChoiceState } from '../choice-lists.ts';
import { accessOf, unsureOf, type DraftSession } from '../draft-session.ts';
import { describeDraft } from '../status.ts';
import { FieldSheet } from './FieldSheet.tsx';
import { PreviewFrame, type Fit, type Pointing } from './PreviewFrame.tsx';

/** `beside`: the page keeps 560px next to its fields. `narrow`: it switches to its phone layout. `compact`: fields come up from the bottom. */
type Room = 'beside' | 'narrow' | 'compact';

export interface RecordEditorProps {
  recordId: string;
  schema: RecordSchema;
  session: DraftSession;
  preview: PreviewAdapter;
  /** The server’s lists for fields that point at something. Leave out to use the schema’s own options. */
  choices?: ChoiceLists | undefined;
  /** Undefined while being read, null when it can’t be. */
  served: Served[] | null | undefined;
  listing: { label: string; href: string };
  /** Collection records usually open in the sheet, pages in the page. */
  initialView?: 'page' | 'sheet';
  onView?(view: 'page' | 'sheet'): void;
  actions?: React.ReactNode;
  onReview?(fieldId: string): void;
}

const noLists: ChoiceState = {};
const none = { subscribe: () => () => {}, get: () => noLists };

export function RecordEditor(p: RecordEditorProps) {
  const { session, preview, recordId, choices } = p;
  const lists = useSyncExternalStore((choices ?? none).subscribe, (choices ?? none).get, (choices ?? none).get);
  const schema = useMemo(() => withChoices(p.schema, lists), [p.schema, lists]);
  const state = useSyncExternalStore(session.subscribe, session.get, session.get);
  // The draft can name something newer than the list, and a refused choice means the list is out of date.
  useEffect(() => {
    for (const f of p.schema.fields) for (const from of [state.body, state.saved, { [f.id]: state.conflicts[f.id]?.theirs ?? null }]) choices?.see(f.id, namedBy(f, from[f.id]));
  }, [choices, lists, p.schema, state.body, state.saved, state.conflicts]);
  const refused = state.phase === 'held' || state.phase === 'rejected';
  useEffect(() => { if (refused) void choices?.read(); }, [choices, refused]);
  // When a field goes out of sight, start the page afresh. Drawing it again can be slow or fail, and the old page would still show it.
  const keys = Object.keys(state.saved).sort().join('\n');
  const [sight, setSight] = useState({ keys, frame: 0 });
  if (sight.keys !== keys) setSight({ keys, frame: sight.frame + Number(sight.keys !== '' && sight.keys.split('\n').some(k => !Object.hasOwn(state.saved, k))) });
  const pages = useMemo(() => preview.pages(recordId), [preview, recordId]);
  const [view, setView] = useState<'page' | 'sheet'>(pages.length ? p.initialView ?? 'page' : 'sheet');
  const [fields, setFields] = useState(true);
  const [path, setPath] = useState(pages[0]?.path ?? '');
  const [mode, setMode] = useState<'edit' | 'browse'>('edit');
  const [showing, setShowing] = useState('draft');
  const [fit, setFit] = useState<Fit | null>(null);
  const [pointing, setPointing] = useState<Pointing | null>(null);
  const [everything, setEverything] = useState(true); // On a phone, only choosing an area on the page narrows the fields to its own.
  const [reveal, setReveal] = useState(0);
  const [pageFocus, setPageFocus] = useState(0);
  const [fieldFocus, setFieldFocus] = useState<{ id: string; n: number } | null>(null);
  const [notice, setNotice] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room>('beside');

  useLayoutEffect(() => {
    const fits = (w: number): Room => (w >= 1000 ? 'beside' : w > 700 ? 'narrow' : 'compact');
    // With little room the page comes first and the fields wait to be asked for.
    if (fits(root.current!.clientWidth) !== 'beside') setFields(false);
    const watch = new ResizeObserver(([e]) => setRoom(fits(e!.contentRect.width)));
    watch.observe(root.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!fieldFocus) return;
    root.current!.querySelector<HTMLElement>(`[data-field="${CSS.escape(fieldFocus.id)}"] [data-focus]`)?.focus();
  }, [fieldFocus]);

  // Leaving with unsent work is worth a question; the browser words it.
  const unsent = state.unsaved.length > 0;
  useEffect(() => {
    if (!unsent) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [unsent]);

  const label = (ids: string[]) => ids.map(id => schema.fields.find(f => f.id === id)?.label ?? id).join(', ');
  const current = pointing ? pointing.part ?? pointing.fieldIds[0]! : null;
  const go = useCallback((id: string) => setFieldFocus(f => ({ id, n: (f?.n ?? 0) + 1 })), []);

  const point = useCallback((to: Pointing) => {
    const known = to.fieldIds.filter(id => schema.fields.some(f => f.id === id));
    if (!known.length) return;
    const part = to.part && known.includes(to.part) ? to.part : known[0]!;
    setPointing({ fieldIds: known, part }); setEverything(false); setFields(true); go(part);
    setReveal(r => r + 1);
  }, [schema, go]);
  const enter = useCallback((id: string) => {
    setPointing(was => was?.part === id ? was : was?.fieldIds.includes(id) ? { ...was, part: id } : { fieldIds: [id], part: id });
    setReveal(r => r + 1);
  }, []);
  // Opening a field’s detail moves what is below it. Wait for the press to finish so the click lands where it was aimed.
  const press = useRef<{ down: boolean; next: string | null }>({ down: false, next: null });
  useEffect(() => {
    const up = () => setTimeout(() => { const { next } = press.current; press.current = { down: false, next: null }; if (next) enter(next); });
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    return () => { removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  }, [enter]);

  const toggle = useCallback(() => {
    if (view === 'page') { setFields(f => !f); setEverything(true); } else if (pages.length) { setView('page'); setFields(false); }
  }, [view, pages.length]);
  const leave = useCallback(() => {
    if (view === 'sheet' && room === 'compact') return;
    if (room !== 'beside' && view === 'page') setFields(false);
    setPageFocus(n => n + 1);
  }, [view, room]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable],[role=dialog],[role=group][data-focus]');
      if (e.key.toLowerCase() === 'p' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !e.defaultPrevented) toggle();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [toggle]);

  const status = describeDraft(state);
  const servedFrom = p.served?.find(s => s.destination.id === showing);
  const source = useMemo<PreviewSource>(() => servedFrom ? { kind: 'served', destinationId: servedFrom.destination.id } : { kind: 'draft', body: state.body }, [servedFrom, state.body]);
  const ready = !['loading', 'unavailable', 'denied', 'missing'].includes(state.phase) || (state.phase === 'missing' && Object.keys(state.body).length > 0);
  useEffect(() => { if (ready) choices?.recover(); }, [choices, ready]); // The draft opened, so the server is back.
  const away = schema.fields.filter(f => accessOf(state, f.id) === 'none').map(f => f.id);
  const title = away.includes(schema.titleField) ? schema.label : String(state.body[schema.titleField] ?? '') || `Untitled ${schema.label.toLowerCase()}`;
  const showSheet = view === 'sheet' || fields;
  const showPage = pages.length > 0 && !(view === 'sheet' && room !== 'beside');
  const group = room === 'compact' && view === 'page' && pointing && !everything ? pointing.fieldIds : null;
  const actualFit = fit ?? (room === 'compact' ? 'fill' : view === 'sheet' || (room === 'narrow' && fields) ? 'phone' : 'desktop');

  return (
    <div className="wb-editor" ref={root} data-room={room} data-view={view} data-fields={showSheet ? '' : undefined}>
      <div className="wb-bar">
        <nav aria-label="Where you are"><a href={p.listing.href}>{p.listing.label}</a><span aria-hidden="true">/</span><h1>{ready ? title : schema.label}</h1></nav>
        {ready && pages.length > 0 && <div className="wb-segment" role="group" aria-label="View">
          {(['page', 'sheet'] as const).map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); p.onView?.(v); if (v === 'page') setFields(room === 'beside'); }}>{v === 'page' ? 'Page' : 'Sheet'}</button>)}
        </div>}
        {ready && p.actions && <div className="wb-wide">{p.actions}</div>}
      </div>
      {status.tone === 'stop' && <div className="wb-strip" role="alert"><p><strong>{status.short}.</strong> {status.detail}{state.phase === 'conflict' && ` Find them in ${label(Object.keys(state.conflicts))}.`}</p>
        {status.retry && <button type="button" className="wb-button" onClick={() => session.retry()}>{status.retry}</button>}</div>}
      {state.lostCopy && <div className="wb-strip" role="alert"><p><strong>Some earlier work couldn’t be restored.</strong> This browser kept unsaved changes from your last visit, but the copy is damaged. Check the fields you were working on.</p>
        <button type="button" className="wb-button" onClick={() => session.dismissLostCopy()}>OK</button></div>}
      {state.withdrawn.length > 0 && <div className="wb-strip" role="alert"><p><strong>You can no longer see {label(state.withdrawn)}.</strong> Your unsaved change to {label(state.withdrawn)} was removed from this screen.</p>
        <button type="button" className="wb-button" onClick={() => session.dismissWithdrawn()}>OK</button></div>}
      {state.uncleared && state.phase !== 'denied' && <div className="wb-strip" role="alert"><p><strong>Part of this draft may still be in this browser.</strong> You can no longer see all of it, but the browser didn’t let us remove its copy. Close this tab and clear its site data.</p></div>}
      {!ready ? (state.phase === 'loading' && <p className="wb-loading" role="status">Opening the draft…</p>) : (
        <div className="wb-work">
          {pages.length > 0 && <section className="wb-page" aria-label="Page" hidden={!showPage}>
            <div className="wb-tools">
              <select aria-label="Page to show" value={path} onChange={e => setPath(e.currentTarget.value)}>{pages.map(l => <option key={l.path} value={l.path}>{l.label}</option>)}</select>
              <select aria-label="Version to show" value={servedFrom ? showing : 'draft'} onChange={e => setShowing(e.currentTarget.value)}>
                <option value="draft">Showing: draft</option>
                {p.served?.map(s => <option key={s.destination.id} value={s.destination.id}>Showing: {s.destination.label}</option>)}
              </select>
              <div className="wb-segment" role="group" aria-label="What a click does">
                <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>Edit</button>
                <button type="button" aria-pressed={mode === 'browse'} onClick={() => setMode('browse')}>Browse</button>
              </div>
              <select aria-label="Page size" className="wb-wide" value={actualFit} onChange={e => setFit(e.currentTarget.value as Fit)}>
                <option value="desktop">Desktop, fit</option><option value="desktop-actual">Desktop, actual size</option><option value="phone">Phone</option><option value="fill">Fill this space</option>
              </select>
              {view === 'page' && <button type="button" className="wb-button" aria-expanded={fields} onClick={toggle}>{fields ? 'Hide fields' : 'Show fields'} <kbd className="wb-wide">P</kbd></button>}
            </div>
            <p className="wb-version">{servedFrom ? `What ${servedFrom.destination.label} serves now, ${servedFrom.releaseId}` : `Draft r${state.revision}${Object.keys(state.unsure).length ? ' is the last confirmed. A later save has no answer yet' + (state.unsaved.some(f => unsureOf(state, f) !== 'sent') ? ', and some changes aren’t sent yet' : '') : unsent ? ', with changes that aren’t saved yet' : ''}${away.length ? `. Leaves out ${label(away)}, which you can’t see or which has no value yet` : ''}`}</p>
            <PreviewFrame key={sight.frame} adapter={preview} recordId={recordId} path={path} source={source} mode={mode} fit={actualFit}
              pointing={pointing} label={pointing ? label(pointing.fieldIds) : ''} nameFields={label} reveal={reveal} focus={pageFocus}
              onPoint={point} onKey={k => { if (k === 'p') toggle(); else if (room !== 'beside') setFields(false); }}
              onBrowse={href => {
                const target = pages.find(l => l.path === href);
                if (target) { setPath(href); setNotice(''); } else setNotice(`${href} isn’t part of this preview.`);
              }} />
            {notice && <p className="wb-float" role="status">{notice} <button type="button" onClick={() => setNotice('')}>Close</button></p>}
          </section>}
          <section className="wb-fields" aria-label="Fields" hidden={!showSheet}
            onPointerDownCapture={() => { press.current = { down: true, next: null }; }}>
            {view === 'page' && room !== 'beside' && <header>
              <h2>{group ? label(group) : 'All fields'}</h2>
              {pointing && room === 'compact' && <button type="button" className="wb-plain" onClick={() => setEverything(e => !e)}>{group ? 'All fields' : `Only ${label(pointing.fieldIds)}`}</button>}
              <button type="button" className="wb-button" onClick={leave}>Done</button>
            </header>}
            <div className="wb-scroll">
              <FieldSheet recordId={recordId} schema={schema} session={session} state={state} served={p.served} preview={preview} path={path}
                lists={lists} onReadList={async id => { await choices?.read(id); }}
                current={current} only={group}
                onCurrent={id => { if (press.current.down) press.current.next = id; else enter(id); }}
                onLeave={leave} onReturn={go} onReview={p.onReview}
                onPage={(to, id) => { setPath(to); setView('page'); setPointing({ fieldIds: [id], part: id }); setReveal(r => r + 1); }} />
            </div>
          </section>
        </div>)}
    </div>
  );
}
