import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Field, PreviewAdapter, PreviewSource, RecordSchema, Served } from '../contracts.ts';
import type { ChoiceLists } from '../choice-lists.ts';
import { accessOf, type DraftSession } from '../draft-session.ts';
import { describeDraft, stateWord } from '../status.ts';
import { Decisions } from './Decisions.tsx';
import { FieldSheet, type FieldSheetProps } from './FieldSheet.tsx';
import { Icon } from './icons.tsx';
import { Caution, Empty, More, Notice, PageHead, Words, type MoreItem } from './parts.tsx';
import { PreviewFrame, whyNot, type Fit, type Pointing } from './PreviewFrame.tsx';
import { useComing, useFields } from './use-fields.tsx';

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
  /** Why the entry has no page of its own, and what to do. It is said where the page would be, or beside the title where there is no room for that or another page is shown. */
  noPage?: NoPageHere | null | undefined;
  /** Its page is still on its way. Where the page has a place beside the fields, that is laid out as with it, so that nothing moves when it comes. */
  pageLater?: boolean | undefined;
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
  /** The word beside the title where nothing is stored, such as while someone practises. Otherwise it says how saving stands. */
  standing?: string | undefined;
}

/** What is said where there is no page: what is so, and what puts it right. One thing can be offered with it: the fields to fill in, of which the first can be gone to, or a screen. */
export interface NoPageHere { title: string; says: string; fix: string; /** Nothing is wrong with the site itself, so a page would be here. */ spot?: 'pages'; fields?: string[]; link?: { label: string; href: string } }

/** Fields that a page can’t have an area for: it is only different with another value. */
const NOWHERE = ['address', 'option', 'colour', 'menu'];
export function RecordEditor(p: RecordEditorProps) {
  const { session, preview, recordId, choices } = p, root = useRef<HTMLDivElement>(null);
  const { schema, state, label, go, inside, visit, notes, refuse, said, ...edited } = useFields({ session, choices, schema: p.schema, all: p.all, root });
  // When a field goes out of sight, start the page afresh. Drawing it again can be slow or fail, and the old page would still show it.
  const keys = Object.keys(state.saved).sort().join('\n');
  const [sight, setSight] = useState({ keys, frame: 0 });
  if (sight.keys !== keys) setSight({ keys, frame: sight.frame + Number(sight.keys !== '' && sight.keys.split('\n').some(k => !Object.hasOwn(state.saved, k))) });
  const pages = useMemo(() => preview.pages(recordId), [preview, recordId]);
  const [asIs, setView] = useState<'page' | 'sheet'>(pages.length || p.pageLater ? p.initialView ?? 'page' : 'sheet');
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
  const [notice, setNotice] = useState<{ says: string; href?: string } | null>(null);
  const [room, setRoom] = useState<Room>('beside'), view = pages.length || room === 'beside' ? asIs : 'sheet';

  useLayoutEffect(() => {
    const fits = (w: number): Room => (w >= 1000 ? 'beside' : w > 700 ? 'narrow' : 'compact');
    // With little room the page comes first and the fields wait to be asked for.
    const now = fits(root.current!.clientWidth);
    if (now !== 'beside') setFields(false);
    setRoom(now);
    const watch = new ResizeObserver(([e]) => setRoom(fits(e!.contentRect.width)));
    watch.observe(root.current!);
    return () => watch.disconnect();
  }, []);
  // Leaving with unsent work is worth a question; the browser words it.
  const unsent = state.unsaved.length > 0;
  useEffect(() => {
    if (!unsent) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [unsent]);

  const current = pointing ? pointing.part ?? pointing.fieldIds[0]! : null;
  // A date, a choice or a picture isn’t printed as it is stored, so there is nothing to type on. Its field comes up beside it, above the page.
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
    if (room !== 'compact' && draftShown && ['date', 'choice', 'image', 'document', 'video'].includes(kind(part))) {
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
  const { onDown, onCurrent } = useComing(enter); // The page follows the field someone comes to.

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

  /** The field someone was in last. */
  const last = useRef('');
  if (inside !== null) last.current = inside;
  const status = describeDraft(state), leftOutId = useId(), noneId = useId();
  const look = (to: 'page' | 'sheet') => { setView(to); p.onView?.(to); if (to === 'page') setFields(room === 'beside'); };
  const wrong = schema.fields.filter(f => notes[f.id] && notes[f.id]!.tone !== 'help' && !notes[f.id]!.waits).map(f => f.id);
  const servedFrom = p.served?.find(s => s.destination.id === showing);
  const source = useMemo<PreviewSource>(() => servedFrom ? { kind: 'served', destinationId: servedFrom.destination.id } : { kind: 'draft', body: state.body }, [servedFrom, state.body]);
  const ready = !['loading', 'unavailable', 'denied', 'missing'].includes(state.phase) || (state.phase === 'missing' && Object.keys(state.body).length > 0);
  useEffect(() => { if (ready) choices?.recover(); }, [choices, ready]); // The draft opened, so the server is back.
  const away = schema.fields.filter(f => accessOf(state, f.id) === 'none').map(f => f.id);
  const title = away.includes(schema.titleField) ? schema.label : String(state.body[schema.titleField] ?? '') || (schema.titleField ? `Untitled ${schema.label.toLowerCase()}` : schema.label);
  const showSheet = view === 'sheet' || fields;
  // Without a page the fields are all there is, so hidden ones come back: beside its place, or with less room in all of it, until a page comes.
  if (!pages.length && !fields) setFields(true);
  // With less room a page that comes later doesn’t take the place of the fields that someone is in by now.
  if (!pages.length && p.pageLater && room !== 'beside' && asIs === 'page') setView('sheet');
  const none = p.noPage ?? null, fill = none?.fields?.[0], may = (none?.fields ?? []).every(id => accessOf(state, id) === 'edit'), fix = may ? none?.fix : 'You can’t change that here. Ask a site administrator.', bare = !pages.length && !!none && room === 'beside';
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
    ...edited.sheet,
    recordId,
    served: p.served,
    preview,
    path,
    current,
    onLeave: leave,
    onReview: p.onReview,
    onPage: (to, id) => { setPath(to); setView('page'); setPointing({ fieldIds: [id], part: id }); setReveal(r => r + 1); },
  };

  return (
    <div className="wb-editor" ref={root} data-room={room} data-view={view} data-fields={showSheet ? '' : undefined}>
      <PageHead crumb={p.listing} title={ready ? title : schema.label} state={p.standing ?? stateWord(state)} actions={ready && <>
        {/* First, so that nothing beside it moves when it goes. */}
        {none && !bare && <Caution id={noneId} about="The page">{none.title}. {none.says} {fix}</Caution>}
        {/* Keeps its place while there is nothing to say. */}
        <button type="button" className="wb-button" data-quiet="" style={wrong.length ? undefined : { visibility: 'hidden' }} onClick={() => { setFields(true); setEverything(true); go(wrong[0]!, true); }}>
          <Words of={['99 to fix', `${wrong.length} to fix`]} show={1} /></button>
        {views.length > 0 ? <More label={`this ${schema.label.toLowerCase()}`} items={views} /> : p.pageLater && <i className="wb-gap" />}
        {p.actions}</>} />
      {/* Before the fields, so that Tab gets here from the top. It is drawn over the foot of the sheet. */}
      {(ready || p.ask) && <Decisions {...edited.asks} leaving={!!p.ask} first={(p.ask || said) && <>{p.ask}{said}</>} onReturn={id => { if (showSheet) go(schema.fields.find(f => f.id === (id || last.current))?.id ?? schema.fields[0]!.id); else root.current!.querySelector<HTMLElement>('.wb-tools :is(.wb-button,select)')?.focus(); }} />}
      {!ready ? state.phase === 'loading' ? <p className="wb-loading" role="status">Opening the draft…</p>
        : <div role="alert"><Empty title={status.short} action={status.retry && <button type="button" className="wb-button" onClick={() => session.retry()}>{status.retry}</button>}>{status.detail}</Empty></div> : (
        <div className="wb-work">
          {bare && <section className="wb-page" aria-label="Page"><Empty {...(none.spot ? { spot: none.spot } : {})} title={none.title} action={fill !== undefined ? may && <button type="button" className="wb-button" onClick={() => go(fill)}>Go to {label([fill])}</button> : none.link && <a className="wb-button" href={none.link.href}>{none.link.label}</a>}>{none.says} {fix}</Empty></section>}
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
              onType={to => { setNotice(null); type(to); visit(to.part); }} onTyped={id => { if (inside === id && document.activeElement?.closest<HTMLElement>('[data-field]')?.dataset.field !== id) visit(null); }} onRefuse={refuse} onPoint={to => { setNotice(null); point(to); }} onOther={o => { shut(false); setNotice({ says: `${o.says} is changed on a screen of its own.`, href: o.href }); }} onNothing={locked => { shut(false); setNotice({ says: whyNot(locked) }); }} onKey={k => { if (k === 'p') toggle(); else if (room !== 'beside') setFields(false); }}
              onBrowse={href => {
                const target = pages.find(l => l.path === href) ?? preview.reach?.(href);
                if (target) { setPath(href); setNotice(null); } else setNotice({ says: `${href} isn’t part of this preview.` });
              }} />
            {notice && <p className="wb-float" role="status">{notice.says} {notice.href && <a href={notice.href}>Open it</a>} <button type="button" onClick={() => setNotice(null)}>Close</button></p>}
          </section>}
          <section className="wb-fields" aria-label="Fields" hidden={!showSheet}
            onPointerDownCapture={onDown}>
            {view === 'page' && room !== 'beside' && <header>
              <h2>{group ? label(group) : 'All fields'}</h2>
              {pointing && room === 'compact' && <button type="button" className="wb-plain" onClick={() => setEverything(e => !e)}>{group ? 'All fields' : 'Only this part'}</button>}
              <button type="button" className="wb-button" onClick={leave}>Done</button>
            </header>}
            <div className="wb-scroll">
              <FieldSheet {...sheet} only={group} elsewhere={above} onCurrent={onCurrent} />
            </div>
          </section>
        </div>)}
    </div>
  );
}
