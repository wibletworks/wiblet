import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Field, PreviewAdapter, PreviewSource, RecordSchema, Served } from '../contracts.ts';
import { namedBy, withChoices, type ChoiceLists, type ChoiceState } from '../choice-lists.ts';
import { accessOf, type DraftSession } from '../draft-session.ts';
import { fieldNote, settleNotes, type FieldNotes } from '../field-note.ts';
import { describeDraft, stateWord } from '../status.ts';
import { Decisions } from './Decisions.tsx';
import { FieldSheet, type FieldSheetProps } from './FieldSheet.tsx';
import { FieldToolsContext } from './field-tools.ts';
import { Icon } from './icons.tsx';
import { Caution, Empty, More, Notice, PageHead, Words, type MoreItem } from './parts.tsx';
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
  /** Where the page on screen is shown in a whole window, as a visitor would have it. Left out where that can’t be. */
  full?: ((path: string) => string) | undefined;
  /** The list it is in. Left out for something there is only one of. */
  listing?: { label: string; href: string } | undefined;
  /** All of the entry’s fields, where `schema` has only some of them, such as those that a page’s design shows. */
  all?: Field[] | undefined;
  /** What else can be done with this entry, for the menu in its top row. */
  more?: MoreItem[] | undefined;
  /** Collection records usually open in the sheet, pages in the page. */
  initialView?: 'page' | 'sheet';
  onView?(view: 'page' | 'sheet'): void;
  actions?: React.ReactNode;
  /** A question of the screen around it, such as about leaving. It is asked where the editor asks its own. */
  ask?: React.ReactNode;
  onReview?(fieldId: string): void;
}

const noLists: ChoiceState = {};
const none = { subscribe: () => () => {}, get: () => noLists };

/** Fields that a page can’t have an area for: it is only different with another value. */
const NOWHERE = ['address', 'option', 'colour', 'menu'];
export function RecordEditor(p: RecordEditorProps) {
  const { session, preview, recordId, choices } = p, { warn } = useContext(FieldToolsContext);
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
  const [chosen, setPath] = useState(pages[0]?.path ?? '');
  // A link on the page can lead further than the pages listed, and a page’s own address can change while it is open.
  const further = pages.some(l => l.path === chosen) ? undefined : preview.reach?.(chosen), path = further || pages.some(l => l.path === chosen) ? chosen : pages[0]?.path ?? '';
  const [mode, setMode] = useState<'edit' | 'browse'>('edit');
  const [showing, setShowing] = useState('draft');
  const [fit, setFit] = useState<Fit | null>(null);
  const [pointing, setPointing] = useState<Pointing | null>(null);
  const [everything, setEverything] = useState(true); // On a phone, only choosing an area on the page narrows the fields to its own.
  const [reveal, setReveal] = useState(0);
  const [pageFocus, setPageFocus] = useState(0);
  const [fieldFocus, setFieldFocus] = useState<{ id: string; n: number; wrong: boolean } | null>(null);
  const [notice, setNotice] = useState<{ says: string; href?: string } | null>(null);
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
    const at = `[data-field="${CSS.escape(fieldFocus.id)}"]`, find = (what: string) => root.current!.querySelector<HTMLElement>(`${at} ${what}`);
    ((fieldFocus.wrong && find('[data-wrong]')) || find('[data-focus]:not(:disabled)') || find('[data-lock]'))?.focus();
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
  /** `wrong` goes to the part of the field that needs correcting. */
  const go = useCallback((id: string, wrong = false) => setFieldFocus(f => ({ id, n: (f?.n ?? 0) + 1, wrong })), []);

  // A date, a choice or a picture isn’t printed as it is stored, so there is nothing to type on. Its field comes up beside it, above the page.
  const leftPictures = useRef<FieldSheetProps['leftPictures']>({});
  const [above, setAbove] = useState<string[] | null>(null), draftShown = showing === 'draft';
  const shut = useCallback((back: boolean) => {
    // Leaving the box is what uses a date that was typed, so leave it before it goes.
    const at = document.activeElement;
    if (at instanceof HTMLElement && at.closest('.wb-above')) at.blur();
    setAbove(null);
    if (back) setPageFocus(n => n + 1);
  }, []);
  const point = useCallback((to: Pointing) => {
    const known = to.fieldIds.filter(id => schema.fields.some(f => f.id === id));
    if (!known.length) return;
    const part = to.part && known.includes(to.part) ? to.part : known[0]!;
    const kind = (id: string) => schema.fields.find(f => f.id === id)!.type;
    if (room !== 'compact' && draftShown && ['date', 'choice', 'image'].includes(kind(part))) {
      setPointing({ fieldIds: known, part }); setEverything(true); go(part);
      return setAbove(kind(part) === 'date' ? known.filter(id => kind(id) === 'date') : [part]);
    }
    setAbove(null);
    setPointing({ fieldIds: known, part }); setEverything(false); setFields(true); go(part);
    setReveal(r => r + 1);
  }, [schema, go, room, draftShown]);
  /** Typed on the page itself. The field is marked, and neither the page nor the keyboard moves. */
  const type = useCallback((to: Pointing) => { setAbove(null); setPointing(to); setEverything(true); if (root.current!.clientWidth <= 700) setFields(false); }, []);
  const draft = useMemo(() => ({ session, schema: p.schema }), [session, p.schema]);
  const enter = useCallback((id: string) => {
    setPointing(was => was?.part === id ? was : was?.fieldIds.includes(id) ? { ...was, part: id } : { fieldIds: [id], part: id });
    setReveal(r => r + 1);
  }, []);
  // The page follows the field someone comes to. Wait for the press to finish so the click lands where it was aimed.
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
    if (above) return shut(true);
    if (view === 'sheet' && room === 'compact') return;
    if (room !== 'beside' && view === 'page') setFields(false);
    setPageFocus(n => n + 1);
  }, [view, room, above, shut]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable],[role=dialog],dialog,[data-choice]');
      if (e.key.toLowerCase() === 'p' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !e.defaultPrevented) toggle();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [toggle]);

  // A newer version of the site can drop a field while someone is asked about it. Then nothing on screen could settle it.
  const names = useRef<{ [fieldId: string]: string }>({}), [gone, setGone] = useState<{ [label: string]: boolean }>({});
  useEffect(() => {
    for (const f of p.schema.fields) names.current[f.id] = f.label;
    const settled = Object.entries(session.retire([...new Set([...state.unsaved, ...Object.keys(state.conflicts), ...Object.keys(state.typed)])].filter(id => !(p.all ?? p.schema.fields).some(f => f.id === id))));
    if (settled.length) setGone(was => ({ ...was, ...Object.fromEntries(settled.map(([id, kept]) => [names.current[id] ?? 'one of its fields', kept])) }));
  }, [p.schema, p.all, session, state]);
  const status = describeDraft(state), leftOutId = useId(), readList = async (id: string) => { await choices?.read(id); };
  const look = (to: 'page' | 'sheet') => { setView(to); p.onView?.(to); if (to === 'page') setFields(room === 'beside'); };
  // The signs beside the fields. One that comes while someone is in that field waits until they leave it.
  const [inside, setInside] = useState<string | null>(null), [mistyped, setMistyped] = useState<{ [fieldId: string]: string | null }>({}), [dropped, setDropped] = useState<{ [fieldId: string]: number }>({});
  // How much of what others put into each text was there when this person last came to it, and when something of theirs was last put together with it.
  const joined = useRef<{ [fieldId: string]: number }>({});
  for (const [id, a] of Object.entries(state.arrivals)) if (a.how === 'joined') joined.current[id] = a.count;
  const [read, setRead] = useState<{ [fieldId: string]: number }>({}), [refusedUndo, setRefusedUndo] = useState<string | null>(null), last = useRef('');
  const visit = (id: string | null) => {
    if (id === inside) return;
    setInside(id);
    if (id !== null) { last.current = id; setRefusedUndo(was => was === id ? was : null); setRead(was => ({ ...was, [id]: state.arrivals[id]?.count ?? 0 })); }
  };
  const shownNotes = useRef<FieldNotes>({});
  const notes = useMemo(() => settleNotes(shownNotes.current, Object.fromEntries(schema.fields.flatMap((f): [string, FieldNotes[string]][] => {
    const why = accessOf(state, f.id) === 'edit' && mistyped[f.id], note = why ? { tone: 'stop' as const, text: `Not saved. ${why}` } : fieldNote(f, state, schema, lists[f.id], { inside: inside === f.id, unread: inside !== f.id && (joined.current[f.id] ?? 0) > (read[f.id] ?? 0), warn: warn(f.id, state.body) });
    return note ? [[f.id, note]] : [];
  })), inside), [schema, state, lists, mistyped, inside, read, warn]);
  useEffect(() => { shownNotes.current = notes; }, [notes]);
  // Someone who asks to choose is taken there, once it is on screen.
  const [asked, setAsked] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => { if (asked) root.current!.querySelector<HTMLElement>(`[data-choice="${CSS.escape(asked.id)}"]`)?.focus(); }, [asked]);
  const wrong = schema.fields.filter(f => notes[f.id] && notes[f.id]!.tone !== 'help' && !notes[f.id]!.waits).map(f => f.id);
  const servedFrom = p.served?.find(s => s.destination.id === showing);
  const source = useMemo<PreviewSource>(() => servedFrom ? { kind: 'served', destinationId: servedFrom.destination.id } : { kind: 'draft', body: state.body }, [servedFrom, state.body]);
  const ready = !['loading', 'unavailable', 'denied', 'missing'].includes(state.phase) || (state.phase === 'missing' && Object.keys(state.body).length > 0);
  useEffect(() => { if (ready) choices?.recover(); }, [choices, ready]); // The draft opened, so the server is back.
  const away = schema.fields.filter(f => accessOf(state, f.id) === 'none').map(f => f.id);
  const title = away.includes(schema.titleField) ? schema.label : String(state.body[schema.titleField] ?? '') || (schema.titleField ? `Untitled ${schema.label.toLowerCase()}` : schema.label);
  const showSheet = view === 'sheet' || fields;
  const showPage = pages.length > 0 && !(view === 'sheet' && room !== 'beside');
  const group = room === 'compact' && view === 'page' && pointing && !everything ? pointing.fieldIds : null;
  const actualFit = fit ?? (room === 'compact' ? 'fill' : view === 'sheet' || (room === 'narrow' && fields) ? 'phone' : 'desktop');

  const views = [
    ...(room === 'beside' && view === 'page' && pages.length ? [{ label: fields ? 'Hide fields' : 'Show fields', onSelect: toggle }] : []),
    ...(pages.length ? [view === 'page' ? { label: 'Put the fields first', onSelect: () => look('sheet') } : { label: 'Put the page first', onSelect: () => look('page') }] : []),
    ...(showPage ? [
      ...(p.served ?? []).filter(s => s.destination.id !== servedFrom?.destination.id).map(s => ({ label: `Show what ${s.destination.label} serves`, onSelect: () => setShowing(s.destination.id) })),
      ...(servedFrom ? [{ label: 'Show the draft', onSelect: () => setShowing('draft') }] : []),
      ...(actualFit === 'desktop-actual' ? [] : [{ label: 'Show at actual size', onSelect: () => setFit('desktop-actual') }]),
      ...(actualFit === 'fill' ? [] : [{ label: 'Fill the space', onSelect: () => setFit('fill') }]),
    ] : []),
    ...(state.phase === 'read-only' && !state.unsaved.length ? [{ label: 'Check again what I may change', onSelect: () => session.retry() }] : []),
    ...(p.more ?? []),
  ];

  // Something else on screen changed while a field was above the page. If the keyboard was there, it goes to the same field at the side.
  useEffect(() => {
    if (!above) return;
    const held = document.activeElement === document.body || document.activeElement?.closest('.wb-above');
    shut(false);
    if (!held) return;
    if (showSheet) go(current && above.includes(current) ? current : above[0]!);
    else { if (inside !== null) { session.leave(inside); visit(null); } setPageFocus(n => n + 1); }
  }, [sight.frame, room, view, path, mode, showing]);
  const sheet: Omit<FieldSheetProps, 'only' | 'onCurrent'> = {
    recordId,
    schema,
    session,
    state,
    served: p.served,
    preview,
    path,
    lists,
    onReadList: readList,
    notes,
    dropped,
    leftPictures: leftPictures.current,
    current,
    onInside: visit,
    onWrong: (id, why) => setMistyped(was => (was[id] ?? null) === why ? was : { ...was, [id]: why }),
    onLeave: leave,
    onReturn: go,
    onReview: p.onReview,
    onChoose: id => setAsked(was => ({ id, n: (was?.n ?? 0) + 1 })),
    onRefuse: setRefusedUndo,
    onPage: (to, id) => { setPath(to); setView('page'); setPointing({ fieldIds: [id], part: id }); setReveal(r => r + 1); },
  };

  return (
    <div className="wb-editor" ref={root} data-room={room} data-view={view} data-fields={showSheet ? '' : undefined}>
      <PageHead crumb={p.listing} title={ready ? title : schema.label} state={stateWord(state)} actions={ready && <>
        {/* Keeps its place while there is nothing to say. */}
        <button type="button" className="wb-button" data-quiet="" style={wrong.length ? undefined : { visibility: 'hidden' }} onClick={() => { setFields(true); setEverything(true); go(wrong[0]!, true); }}>
          <Words of={['99 to fix', `${wrong.length} to fix`]} show={1} /></button>
        {views.length > 0 && <More label={`this ${schema.label.toLowerCase()}`} items={views} />}
        {p.actions}</>} />
      {/* Before the fields, so that Tab gets here from the top. It is drawn over the foot of the sheet. */}
      {(ready || p.ask) && <Decisions chosen={asked} leaving={!!p.ask} first={(p.ask || refusedUndo !== null || Object.keys(gone).length > 0) && <>{p.ask}{refusedUndo !== null && <Notice actions={<button type="button" className="wb-button" onClick={() => setRefusedUndo(null)}>OK</button>}><strong>Nothing was undone.</strong> {label([refusedUndo])} may include someone else’s words. Change it by hand instead.</Notice>}{Object.entries(gone).map(([name, kept]) => <Notice key={name} actions={<button type="button" className="wb-button" onClick={() => setGone(({ [name]: _, ...rest }) => rest)}>OK</button>}><strong>This site no longer has {name}.</strong> {kept ? 'What you wrote there goes to the draft, and the other value is in its history.' : 'What wasn’t saved there has been dropped.'}</Notice>)}</>} schema={schema} session={session} state={state} lists={lists} onReadList={readList} onReturn={id => { if (showSheet) go(schema.fields.find(f => f.id === (id || last.current))?.id ?? schema.fields[0]!.id); else root.current!.querySelector<HTMLElement>('.wb-tools :is(.wb-button,select)')?.focus(); }} onDrop={id => setDropped(was => ({ ...was, [id]: (was[id] ?? 0) + 1 }))} />}
      {!ready ? state.phase === 'loading' ? <p className="wb-loading" role="status">Opening the draft…</p>
        : <div role="alert"><Empty title={status.short} action={status.retry && <button type="button" className="wb-button" onClick={() => session.retry()}>{status.retry}</button>}>{status.detail}</Empty></div> : (
        <div className="wb-work">
          {pages.length > 0 && <section className="wb-page" aria-label="Page" hidden={!showPage}>
            <div className="wb-tools">
              <select aria-label="Page to show" value={path} onChange={e => setPath(e.currentTarget.value)}>{[...pages, ...(further ? [further] : [])].map(l => <option key={l.path} value={l.path}>{l.label}</option>)}</select>
              {/* Always there, so that nothing moves when what is shown changes. */}
              <span className="wb-state" role="status">{servedFrom ? `${servedFrom.destination.label}, ${servedFrom.releaseId}` : 'Draft'}</span>
              <Caution id={leftOutId} about="the page" tone="help">{!servedFrom && away.length > 0 && `Leaves out ${label(away)}, which you can’t see or which has no value yet.`}</Caution>
              <div className="wb-segment" role="group" aria-label="What a click does">
                <button type="button" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')}>Edit</button>
                <button type="button" aria-pressed={mode === 'browse'} onClick={() => setMode('browse')}>Browse</button>
              </div>
              <div className="wb-segment wb-wide" role="group" aria-label="Page size">
                <button type="button" aria-pressed={actualFit === 'desktop' || actualFit === 'desktop-actual'} aria-label="Desktop" onClick={() => setFit('desktop')}><Icon name="desktop" /></button>
                <button type="button" aria-pressed={actualFit === 'phone'} aria-label="Phone" onClick={() => setFit('phone')}><Icon name="phone" /></button>
              </div>
              {p.full && <a className="wb-square" href={p.full(path)} target="_blank" rel="noopener" aria-label="Full screen preview, in a new tab" title="Full screen preview"><Icon name="full" /></a>}
              {room !== 'beside' && view === 'page' && <button type="button" className="wb-button" aria-expanded={fields} onClick={toggle}>{fields ? 'Hide fields' : 'Show fields'}</button>}
            </div>
            <PreviewFrame key={sight.frame} adapter={preview} recordId={recordId} path={path} source={source} mode={mode} fit={actualFit}
              pointing={pointing && schema.fields.some(f => pointing.fieldIds.includes(f.id) && !NOWHERE.includes(f.type)) ? pointing : null} label={pointing ? label(pointing.fieldIds) : ''} nameFields={label} reveal={reveal} focus={pageFocus}
              draft={draft}
              above={above ? { label: label(above), onAway: () => shut(false), onEscape: () => shut(true), children: <FieldSheet {...sheet} only={null} just={above} onCurrent={id => setPointing(was => was && { ...was, part: id })} /> } : undefined}
              onType={to => { setNotice(null); type(to); visit(to.part); }} onTyped={id => { if (inside === id && document.activeElement?.closest<HTMLElement>('[data-field]')?.dataset.field !== id) visit(null); }} onRefuse={setRefusedUndo} onPoint={to => { setNotice(null); point(to); }} onOther={o => { shut(false); setNotice({ says: `${o.says} is changed on a screen of its own.`, href: o.href }); }} onKey={k => { if (k === 'p') toggle(); else if (room !== 'beside') setFields(false); }}
              onBrowse={href => {
                const target = pages.find(l => l.path === href) ?? preview.reach?.(href);
                if (target) { setPath(href); setNotice(null); } else setNotice({ says: `${href} isn’t part of this preview.` });
              }} />
            {notice && <p className="wb-float" role="status">{notice.says} {notice.href && <a href={notice.href}>Open it</a>} <button type="button" onClick={() => setNotice(null)}>Close</button></p>}
          </section>}
          <section className="wb-fields" aria-label="Fields" hidden={!showSheet}
            onPointerDownCapture={() => { press.current = { down: true, next: null }; }}>
            {view === 'page' && room !== 'beside' && <header>
              <h2>{group ? label(group) : 'All fields'}</h2>
              {pointing && room === 'compact' && <button type="button" className="wb-plain" onClick={() => setEverything(e => !e)}>{group ? 'All fields' : 'Only this part'}</button>}
              <button type="button" className="wb-button" onClick={leave}>Done</button>
            </header>}
            <div className="wb-scroll">
              <FieldSheet {...sheet} only={group} elsewhere={above} onCurrent={id => { if (press.current.down) press.current.next = id; else enter(id); }} />
            </div>
          </section>
        </div>)}
    </div>
  );
}
