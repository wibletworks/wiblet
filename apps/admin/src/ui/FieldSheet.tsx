import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Body, Field, Json, PageLink, PreviewAdapter, RecordSchema, Served } from '../contracts.ts';
import { choiceNote, namedBy, type ChoiceState } from '../choice-lists.ts';
import { isDate } from '../dates.ts';
import { accessOf, type DraftSession, type SessionState } from '../draft-session.ts';
import type { FieldNotes } from '../field-note.ts';
import { same } from '../json.ts';
import { MENU } from '../site.ts';
import { showValue } from '../values.ts';
import { DateField } from './DateField.tsx';
import { DocumentValue } from './MediaValue.tsx';
import { ImageValue, type LeftPictures } from './ImageValue.tsx';
import { LongText } from './LongText.tsx';
import { FieldToolsContext } from './field-tools.ts';
import { Caution, More, type MoreItem } from './parts.tsx';
import { hasSiteValue, SiteValue } from './SiteValue.tsx';

export interface FieldSheetProps {
  recordId: string;
  schema: RecordSchema;
  session: DraftSession;
  state: SessionState;
  /** Undefined while being read, null when it can’t be. The first destination is the one compared with. */
  served: Served[] | null | undefined;
  preview: PreviewAdapter;
  /** What the server says each field may point at. The schema already has the same options. */
  lists: ChoiceState;
  onReadList(fieldId: string): Promise<void>;
  /** What the sign beside each field says. */
  notes: FieldNotes;
  current: string | null;
  /** When set, only these fields are visible. The others stay mounted so half-typed text survives. */
  only: string[] | null;
  /** Draws nothing but these: for a few fields above the page, as well as all of them here. */
  just?: string[];
  /** These are in use somewhere else now. They follow it, and only that one is read out. */
  elsewhere?: string[] | null;
  path: string;
  /** Goes up when unsent work in a field was dropped, so that half-typed text in its control goes too. */
  dropped: { [fieldId: string]: number };
  /** What was said about pictures chosen before in each field, so that it comes back with them. Filled in here. */
  leftPictures: { [fieldId: string]: LeftPictures };
  onCurrent(fieldId: string): void;
  /** The field that has the keyboard, or null once it has gone elsewhere. */
  onInside(fieldId: string | null): void;
  /** Why what was typed in a date, an address or a colour can’t be used, or null. */
  onWrong(fieldId: string, why: string | null): void;
  /** An undo in this field was refused, because the text may hold someone else’s words. */
  onRefuse(fieldId: string): void;
  onLeave(fieldId: string): void;
  onReturn(fieldId: string): void;
  onPage(path: string, fieldId: string): void;
  /** Go to where someone chooses between two values. */
  onChoose(fieldId: string): void;
  /** Take only this field on to review. Leave out where releases aren’t available. */
  onReview?: ((fieldId: string) => void) | undefined;
}

export function FieldSheet(p: FieldSheetProps) {
  const shown = p.schema.fields.filter(f => !p.only || p.only.includes(f.id));
  return <div className="wb-sheet">{p.schema.fields.filter(f => !p.just || p.just.includes(f.id)).map(f => <Cell key={f.id} {...p} field={f} hidden={!shown.includes(f)} />)}</div>;
}

function Cell({ field, hidden, ...p }: FieldSheetProps & { field: Field; hidden: boolean }) {
  const { session, state } = p;
  const labelId = useId(), noteId = useId(), tools = useContext(FieldToolsContext);
  const value = state.body[field.id];
  const access = accessOf(state, field.id);
  const locked = access === 'read', list = p.lists[field.id], note = p.notes[field.id];
  const set = (v: Json) => session.edit(field.id, v);
  const away = !!p.elsewhere?.includes(field.id);
  const missing = list?.phase === 'reading' || list?.phase === 'failed' ? 'Can’t show it now' : 'Not available';
  const [over, setOver] = useState(false);
  // A lock can land while someone is in the field, or go again. If that takes their control away, stay in this field.
  const root = useRef<HTMLElement>(null), inside = useRef(false);
  useLayoutEffect(() => {
    const at = document.activeElement as HTMLSelectElement | null;
    if (inside.current && (at === document.body || at?.disabled)) root.current?.querySelector<HTMLElement>(access === 'edit' ? '[data-focus]' : '[data-lock]')?.focus();
  }, [access]);
  const watch = {
    onFocus: () => { inside.current = true; p.onInside(field.id); p.onCurrent(field.id); },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (document.activeElement === e.target || (e.target as HTMLSelectElement).disabled || !e.target.isConnected) return;
      inside.current = false;
      if (!root.current?.contains(e.relatedTarget)) { session.leave(field.id); p.onInside(null); }
    },
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') setOver(true); }, onPointerLeave: () => setOver(false),
  };
  const sign = <Caution id={noteId} about={field.label} tone={note?.tone ?? 'help'}>{note?.text}</Caution>;
  if (access === 'none') return (
    <section ref={root} className="wb-cell" hidden={hidden} data-field={field.id} data-type={field.type} aria-labelledby={labelId} {...watch}>
      <header><span id={labelId}>{field.label}</span>{sign}</header>
      <p tabIndex={-1} data-focus="" data-lock="" aria-describedby={noteId}>Not available to you</p>
    </section>);
  const describedBy = note ? noteId : '';
  const common = {
    'data-focus': '', 'aria-labelledby': labelId, 'aria-describedby': describedBy || undefined,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); p.onLeave(field.id); } },
  };
  return (
    <section ref={root} className="wb-cell" hidden={hidden} data-field={field.id} data-type={field.type} data-current={p.current === field.id ? '' : undefined} data-locked={locked ? '' : undefined} aria-hidden={away || undefined}
      aria-labelledby={labelId} {...watch}>
      <header {...(locked ? { tabIndex: -1, 'data-lock': '', 'aria-describedby': noteId } : {})}><span id={labelId}>{field.label}</span>{sign}</header>
      {hasSiteValue(field, tools) ? (
        <SiteValue key={p.dropped[field.id] ?? 0} {...{ field, value, locked, common, set }} typed={state.typed[field.id]} hold={t => session.hold(field.id, t)} finish={(v, begun) => session.finish(field.id, v, begun)} onWrong={why => { if (!away) p.onWrong(field.id, why); }} />
      ) : field.type === 'date' ? (
        <DateField key={p.dropped[field.id] ?? 0} follows={away} label={field.label} labelId={labelId} describedBy={describedBy} value={typeof value === 'string' ? value : ''} {...otherEnd(p.schema, field, state.body)}
          readOnly={locked} onCommit={v => session.finish(field.id, v)} typed={state.typed[field.id]} onHold={t => session.hold(field.id, t)} onLeave={() => p.onLeave(field.id)} onWrong={why => { if (!away) p.onWrong(field.id, why); }} />
      ) : field.type === 'choice' ? (
        <select {...common} disabled={locked} value={String(value ?? '')} onChange={e => set(e.currentTarget.value)}>
          {!field.options.some(o => o.value === value) && <option value={String(value ?? '')}>{value ? missing : 'Choose'}</option>}
          {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : field.type === 'image' ? (
        <ImageValue left={p.leftPictures[field.id] ??= {}} field={field} value={value} missing={missing} locked={locked} common={common} alt={note?.alt && noteId} set={set} />
      ) : field.type === 'document' ? (
        <DocumentValue {...{ field, value, missing, locked, common, set }} />
      ) : field.type === 'long-text' ? (
        <LongText fieldId={field.id} value={value} locked={locked} session={session} arrival={state.arrivals[field.id]} onRefuse={() => p.onRefuse(field.id)} common={common} />
      ) : (
        <input {...common} type="text" className={'display' in field && field.display === 'title' ? 'wb-title' : undefined} readOnly={locked} value={String(value ?? '')} onChange={e => set(e.currentTarget.value)} />
      )}
      <Rest {...p} field={field} near={p.current === field.id || over} />
    </section>
  );
}

function otherEnd(schema: RecordSchema, field: Field, body: Body): { other?: string } {
  const start = field.type === 'date' ? field.notBefore : undefined;
  const id = start ?? schema.fields.find(f => f.type === 'date' && f.notBefore === field.id)?.id;
  const v = id ? body[id] : undefined;
  return isDate(v) ? { other: v } : {};
}

/** The rest of what can be done with one field, and where it stands. It opens above the page, so nothing moves. */
function Rest({ field, near, ...p }: FieldSheetProps & { field: Field; /** Someone is at this field, so it is worth asking which pages show it. */ near: boolean }) {
  const { state, session } = p, id = field.id, may = accessOf(state, id) === 'edit';
  const [pages, setPages] = useState<PageLink[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!near) return;
    let live = true; // Nothing is set before the answer: that would draw this again for every letter, and React stops at fifty in one go.
    p.preview.showing({ recordId: p.recordId, fieldId: id, body: state.body, still: () => live }).then(r => { if (live) { setPages(r); setFailed(false); } }, () => { if (live) { setPages(null); setFailed(true); } });
    return () => { live = false; };
  }, [near, p.preview, p.recordId, id, state.body]);
  // What a menu is called here never goes out, so visitors have nothing to compare it with.
  const first = id === MENU.name ? undefined : p.served?.[0], conflict = state.conflicts[id], who = state.changedBy[id]?.name;
  const different = !!first && !same(first.body[id], state.body[id]), undo = field.type === 'long-text' ? undefined : state.undo[id];
  const list = conflict ? undefined : p.lists[id], retry = !!list && !!choiceNote(list, namedBy(field, state.body[id]), !may)?.retry;
  const items: MoreItem[] = [
    ...(conflict && may ? [{ label: 'Choose between the two values', onSelect: () => p.onChoose(id) }] : []),
    ...(undo ? [{ label: 'Undo my change', onSelect: () => { session.undo(id); if (undo.changed) p.onChoose(id); else p.onReturn(id); } }] : []),
    ...(different && !conflict && state.phase !== 'read-only' ? [
      ...(p.onReview ? [{ label: 'Review just this change', disabled: state.unsaved.includes(id), onSelect: () => p.onReview!(id) }] : []),
      ...(may ? [{ label: `Put back what ${first.destination.label} serves`, onSelect: () => { if (field.type !== 'date') session.hold(id, null); session.edit(id, first.body[id] ?? null); p.onReturn(id); } }] : []),
    ] : []),
    ...(retry ? [{ label: 'Read the list again', onSelect: () => { void p.onReadList(id); p.onReturn(id); } }] : []),
    ...(pages ?? []).filter(l => l.path !== p.path).map(l => ({ label: `Show it on ${l.label}`, onSelect: () => p.onPage(l.path, id) })),
  ];
  const about = [
    p.served === null ? 'Can’t read what is being served now.' : first && (different ? `${first.destination.label} has ${showValue(field, first.body[id])}.` : `${first.destination.label} has the same.`),
    who && different && `Last changed by ${who}.`,
    undo && (undo.changed ? `${undo.by ?? 'Someone else'} has changed this since you did. Undo shows you both values first.` : undo.was === undefined || undo.was === null || undo.was === '' ? 'Undo makes this empty again.' : `Undo puts back ${showValue(field, undo.was)}.`),
    failed ? 'Can’t work out which pages show this.' : pages && (pages.length ? `Shown on ${pages.length === 1 ? '1 page' : `${pages.length} pages`}.` : 'No page shows this field.'),
  ].filter(Boolean).join(' ');
  return <More label={field.label} items={items} about={about} />;
}

export const Dot = ({ tone }: { tone: 'ok' | 'draft' | 'busy' | 'stop' }) => <span className="wb-dot" data-tone={tone} aria-hidden="true" />;
