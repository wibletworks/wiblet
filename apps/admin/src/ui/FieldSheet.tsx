import { useEffect, useId, useState } from 'react';
import type { Body, Field, Json, PageLink, PreviewAdapter, RecordSchema, Served } from '../contracts.ts';
import { formatDate, isDate } from '../dates.ts';
import type { DraftSession, SessionState } from '../draft-session.ts';
import { same } from '../json.ts';
import { describeDraft } from '../status.ts';
import { DateField } from './DateField.tsx';

export function showValue(field: Field, value: Json | undefined): string {
  if (value === undefined || value === null || value === '') return 'Empty';
  if (field.type === 'date') return formatDate(String(value));
  if (field.type === 'choice') return field.options.find(o => o.value === value)?.label ?? String(value);
  if (field.type === 'image') {
    const v = value as { asset?: string; alt?: string };
    return `${field.options.find(o => o.value === v.asset)?.label ?? 'No image'}, described as “${v.alt ?? ''}”`;
  }
  return String(value);
}

/** Things worth saying before anyone sends this for review. They don’t stop a draft being saved. */
export function draftWarning(field: Field, body: Body, schema: RecordSchema): string | null {
  if (field.type !== 'date' || !field.notBefore) return null;
  const [a, b] = [body[field.notBefore], body[field.id]];
  return isDate(a) && isDate(b) && b < a ? `This is before ${schema.fields.find(f => f.id === field.notBefore)?.label ?? 'the start'}, ${formatDate(a)}.` : null;
}

export interface FieldSheetProps {
  recordId: string;
  schema: RecordSchema;
  session: DraftSession;
  state: SessionState;
  /** Undefined while being read, null when it can’t be. The first destination is the one compared with. */
  served: Served[] | null | undefined;
  preview: PreviewAdapter;
  current: string | null;
  /** When set, only these fields are visible. The others stay mounted so half-typed text survives. */
  only: string[] | null;
  path: string;
  onCurrent(fieldId: string): void;
  onLeave(fieldId: string): void;
  /** Put keyboard focus back in a field whose controls were just replaced. */
  onReturn(fieldId: string): void;
  onPage(path: string, fieldId: string): void;
  /** Take only this field on to review. Leave out where releases aren’t available. */
  onReview?: ((fieldId: string) => void) | undefined;
}

export function FieldSheet(p: FieldSheetProps) {
  const cells: React.ReactNode[] = [];
  const shown = p.schema.fields.filter(f => !p.only || p.only.includes(f.id));
  const open = shown.find(f => f.id === p.current);
  // Two dates share a row, so their detail opens under the pair.
  const paired = (f: Field, i: number) => f.type === 'date' && shown[i + 1]?.type === 'date';
  let after = -1;
  shown.forEach((f, i) => { if (f === open) after = f.type === 'date' && paired(f, i) ? i + 1 : i; });
  for (const f of p.schema.fields) {
    const i = shown.indexOf(f);
    cells.push(<Cell key={f.id} {...p} field={f} hidden={i < 0} />);
    if (open && i === after) cells.push(<Standing key="standing" {...p} field={open} />);
  }
  return <div className="wb-sheet">{cells}</div>;
}

function Cell({ field, hidden, ...p }: FieldSheetProps & { field: Field; hidden: boolean }) {
  const { session, state } = p;
  const labelId = useId(), noteId = useId();
  const value = state.body[field.id];
  const conflict = state.conflicts[field.id];
  const live = p.served?.[0];
  const who = state.changedBy[field.id]?.name;
  const changed = live && !same(state.body[field.id], live.body[field.id]);
  const mark = conflict ? 'Two values' : state.issues[field.id] ? 'Refused' : state.unsaved.includes(field.id) ? 'Not saved' : changed ? `Changed${who ? ` by ${who}` : ''}` : null;
  const locked = state.phase === 'read-only';
  const note = state.issues[field.id] ?? draftWarning(field, state.body, p.schema);
  const set = (v: Json) => session.edit(field.id, v);
  const common = {
    'data-focus': '', 'aria-labelledby': labelId, 'aria-describedby': noteId,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); p.onLeave(field.id); } },
  };
  return (
    <section className="wb-cell" hidden={hidden} data-field={field.id} data-type={field.type} data-current={p.current === field.id ? '' : undefined}
      aria-labelledby={labelId} onFocus={() => p.onCurrent(field.id)}>
      <header><span id={labelId}>{field.label}</span>{mark && <span className="wb-mark" data-stop={conflict || state.issues[field.id] ? '' : undefined}>{mark}</span>}</header>
      {conflict
        ? <Choice field={field} mine={conflict.mine} theirs={conflict.theirs} by={conflict.by} onKeep={k => { session.resolve(field.id, k); p.onReturn(field.id); }} />
        : field.type === 'date' ? (
          <DateField label={field.label} labelId={labelId} describedBy={noteId} value={typeof value === 'string' ? value : ''} {...otherEnd(p.schema, field, state.body)}
            disabled={locked} onCommit={set} typed={state.typed[field.id]} onHold={t => session.hold(field.id, t)} onLeave={() => p.onLeave(field.id)} />
        ) : field.type === 'choice' ? (
          <select {...common} disabled={locked} value={String(value ?? '')} onChange={e => set(e.currentTarget.value)}>
            {!field.options.some(o => o.value === value) && <option value={String(value ?? '')}>{value ? `Unknown: ${String(value)}` : 'Choose'}</option>}
            {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ) : field.type === 'image' ? (
          <ImageValue field={field} value={value} locked={locked} common={common} set={set} />
        ) : field.type === 'long-text' ? (
          <textarea {...common} readOnly={locked} value={String(value ?? '')} onChange={e => set(e.currentTarget.value)} />
        ) : (
          <input {...common} type="text" className={field.display === 'title' ? 'wb-title' : undefined} readOnly={locked} value={String(value ?? '')} onChange={e => set(e.currentTarget.value)} />
        )}
      <p className="wb-note" id={noteId}>{note ?? field.help ?? ''}</p>
    </section>
  );
}

function otherEnd(schema: RecordSchema, field: Field, body: Body): { other?: string } {
  const start = field.type === 'date' ? field.notBefore : undefined;
  const id = start ?? schema.fields.find(f => f.type === 'date' && f.notBefore === field.id)?.id;
  const v = id ? body[id] : undefined;
  return isDate(v) ? { other: v } : {};
}

function ImageValue({ field, value, locked, common, set }: { field: Field & { type: 'image' }; value: Json | undefined; locked: boolean; common: object; set(v: Json): void }) {
  const v = (value ?? {}) as { asset?: string; alt?: string };
  const altId = useId();
  const chosen = field.options.find(o => o.value === v.asset);
  return (
    <div className="wb-image">
      {chosen ? <img src={chosen.src} alt="" /> : <span className="wb-noimage">No image</span>}
      <div>
        <select {...common} disabled={locked} value={v.asset ?? ''} onChange={e => set({ ...v, asset: e.currentTarget.value })}>
          {!chosen && <option value={v.asset ?? ''}>Choose an image</option>}
          {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label htmlFor={altId}>Description for people who can’t see it</label>
        <input id={altId} type="text" readOnly={locked} value={v.alt ?? ''} onChange={e => set({ ...v, alt: e.currentTarget.value })} />
      </div>
    </div>
  );
}

function Choice({ field, mine, theirs, by, onKeep }: { field: Field; mine: Json | undefined; theirs: Json | undefined; by: string | undefined; onKeep(k: 'mine' | 'theirs'): void }) {
  const name = by ?? 'Someone else';
  return (
    <div className="wb-choice" role="group" aria-label={`Two values for ${field.label}`}>
      <p>You and {by ?? 'someone else'} both changed this. The draft has {by ? `${by}’s` : 'their'} value until you choose.</p>
      <button type="button" data-focus="" onClick={() => onKeep('mine')}><strong>{showValue(field, mine)}</strong><span>Use yours</span></button>
      <button type="button" onClick={() => onKeep('theirs')}><strong>{showValue(field, theirs)}</strong><span>Keep {by ? `${name}’s` : 'theirs'}, already in the draft</span></button>
    </div>
  );
}

/** Where the current field stands: the draft, every destination, and the pages that show it. */
function Standing({ field, ...p }: FieldSheetProps & { field: Field }) {
  const { state } = p;
  const [pages, setPages] = useState<PageLink[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    p.preview.showing({ recordId: p.recordId, fieldId: field.id, body: state.body }).then(r => { if (live) setPages(r); }, () => { if (live) { setPages(null); setFailed(true); } });
    return () => { live = false; };
  }, [p.preview, p.recordId, field.id, state.body]);
  const first = p.served?.[0];
  const unsaved = state.unsaved.includes(field.id);
  const different = first && !same(first.body[field.id], state.body[field.id]);
  return (
    <div className="wb-standing">
      <table>
        <caption className="wb-vh">Where {field.label} stands</caption>
        <tbody>
          <tr><th scope="row"><Dot tone={unsaved ? 'stop' : 'draft'} />Draft</th><td>{showValue(field, state.saved[field.id])}</td><td>{unsaved ? 'stored value' : `saved, r${state.revision}`}</td></tr>
          {!state.conflicts[field.id] && !same(state.saved[field.id], state.body[field.id]) && <tr><th scope="row"><Dot tone="stop" />On this screen</th><td>{showValue(field, state.body[field.id])}</td><td>{describeDraft(state).short.toLowerCase()}</td></tr>}
          {p.served?.map(s => (
            <tr key={s.destination.id}><th scope="row"><Dot tone={s.check === 'matched' ? 'ok' : 'stop'} />{s.destination.label}</th><td>{showValue(field, s.body[field.id])}</td><td>served now, {s.releaseId}</td></tr>
          ))}
        </tbody>
      </table>
      {p.served === null && <p>Can’t read what is being served now.</p>}
      {failed ? <p>Can’t work out which pages show this.</p> : pages && (pages.length
        ? <div className="wb-pages"><h3>{pages.length === 1 ? 'Shown on 1 page' : `Shown on ${pages.length} pages. One change updates them all.`}</h3>
            {pages.map(l => <button key={l.path} type="button" aria-current={l.path === p.path ? 'page' : undefined} onClick={() => p.onPage(l.path, field.id)}>{l.label}</button>)}</div>
        : <p>No page shows this field.</p>)}
      {different && state.phase !== 'read-only' && !state.conflicts[field.id] && (
        <div className="wb-actions">
          {p.onReview && <button type="button" className="wb-button" data-main="" disabled={unsaved} onClick={() => p.onReview!(field.id)}>Review just this change</button>}
          <button type="button" className="wb-plain" onClick={() => p.session.edit(field.id, first.body[field.id] ?? null)}>Put back what {first.destination.label} serves</button></div>
      )}
    </div>
  );
}

export const Dot = ({ tone }: { tone: 'ok' | 'draft' | 'busy' | 'stop' }) => <span className="wb-dot" data-tone={tone} aria-hidden="true" />;
