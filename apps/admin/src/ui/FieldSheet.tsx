import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Body, Field, Json, PageLink, PreviewAdapter, RecordSchema, Served } from '../contracts.ts';
import { choiceNote, namedBy, type ChoiceList, type ChoiceState } from '../choice-lists.ts';
import { formatDate, isDate } from '../dates.ts';
import { accessOf, unsureOf, type DraftSession, type SessionState } from '../draft-session.ts';
import { same } from '../json.ts';
import { describeDraft } from '../status.ts';
import { DateField } from './DateField.tsx';

export function showValue(field: Field, value: Json | undefined): string {
  if (value === undefined || value === null || value === '') return 'Empty';
  if (field.type === 'date') return formatDate(String(value));
  if (field.type === 'choice') return field.options.find(o => o.value === value)?.label ?? 'A choice we can’t show';
  if (field.type === 'image') {
    const v = value as { asset?: string; alt?: string };
    return `${v.asset ? field.options.find(o => o.value === v.asset)?.label ?? 'An image we can’t show' : 'No image'}, ${v.alt ? `described as “${v.alt}”` : 'with no description'}`;
  }
  return String(value);
}

/** What to say when two values can’t be named, or read the same. It must never suggest that someone can tell them apart when they can’t. */
export function comparisonNote(field: Field, { mine, theirs, by, phase, kept }: { mine: Json | undefined; theirs: Json | undefined; by?: string | undefined; phase?: ChoiceList['phase'] | undefined; /** Whether this device holds a copy of mine. */ kept: boolean }): { text: string; unnamed: boolean; retry: boolean } | null {
  const named = (v: Json | undefined) => { const id = namedBy(field, v); return !id || !('options' in field) || field.options.some(o => o.value === id); };
  const missing = [mine, theirs].filter(v => !named(v)).length, alike = showValue(field, mine) === showValue(field, theirs);
  if (!missing && !alike) return null;
  const which = missing === 2 ? 'either of these' : 'one of these', whose = by ? `${by}’s` : 'theirs';
  const why = !missing ? '' : phase === 'reading' ? `Reading what ${missing === 2 ? 'these are' : 'one of these is'}…`
    : phase === 'failed' ? `Can’t show ${which} now. The server didn’t answer.` : `Can’t show ${which}. It may have been removed, or isn’t available to you.`;
  const text = [why, alike && `Nothing here tells yours and ${whose} apart.`,
    `${by ? whose : 'Theirs'} is in the draft${kept ? ' and yours is kept in this tab, so you can choose later.' : '. Yours is only on this screen, so stay here until you choose.'}`].filter(Boolean).join(' ');
  return { text, unnamed: missing > 0, retry: missing > 0 && phase === 'failed' };
}

/** Things worth saying before anyone sends this for review. They don’t stop a draft being saved. */
export function draftWarning(field: Field, body: Body, schema: RecordSchema): string | null {
  if (field.type === 'image') {
    const v = body[field.id] as { asset?: string; alt?: string } | null | undefined;
    return !v?.alt && field.options.some(o => o.value === v?.asset) ? 'Describe this image for people who can’t see it.' : null;
  }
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
  /** What the server says each field may point at. The schema already has the same options. */
  lists: ChoiceState;
  onReadList(fieldId: string): Promise<void>;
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
  // Nothing is said about a field this person can’t see, not even what is served.
  const open = shown.find(f => f.id === p.current && accessOf(p.state, f.id) !== 'none');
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
  const access = accessOf(state, field.id);
  const locked = access === 'read';
  const conflict = locked ? undefined : state.conflicts[field.id];
  const live = p.served?.[0];
  const who = state.changedBy[field.id]?.name;
  const changed = live && !same(state.body[field.id], live.body[field.id]);
  const unsure = unsureOf(state, field.id), newer = unsure === 'newer';
  const mark = conflict ? 'Two values' : state.issues[field.id] ? 'Refused' : state.unsaved.includes(field.id) ? unsure && !newer ? 'Not confirmed' : 'Not saved' : locked ? 'Locked' : changed ? `Changed${who ? ` by ${who}` : ''}` : null;
  const note = state.issues[field.id] ?? draftWarning(field, state.body, p.schema);
  const set = (v: Json) => session.edit(field.id, v);
  const list = conflict ? undefined : p.lists[field.id];
  // A refusal already says it isn’t available.
  const about = list && !(state.issues[field.id] && list.phase === 'ready') && choiceNote(list, namedBy(field, value), locked);
  const unsureId = useId(), listId = useId(), missing = list?.phase === 'reading' || list?.phase === 'failed' ? 'Can’t show it now' : 'Not available';
  const [discarded, setDiscarded] = useState(0);
  // A lock or a second value can land while someone is in the field, or go again. If that takes their control away, stay in this field.
  const root = useRef<HTMLElement>(null), inside = useRef(false);
  useLayoutEffect(() => {
    const at = document.activeElement as HTMLSelectElement | null;
    if (inside.current && (at === document.body || at?.disabled)) root.current?.querySelector<HTMLElement>(access === 'edit' ? '[data-focus]' : '[data-lock]')?.focus();
  }, [access, !conflict]);
  const watch = {
    onFocus: () => { inside.current = true; p.onCurrent(field.id); },
    onBlur: (e: React.FocusEvent<HTMLElement>) => { if (document.activeElement !== e.target && !(e.target as HTMLSelectElement).disabled && e.target.isConnected) inside.current = false; },
  };
  if (access === 'none') return (
    <section ref={root} className="wb-cell" hidden={hidden} data-field={field.id} data-type={field.type} aria-labelledby={labelId} {...watch}>
      <header><span id={labelId}>{field.label}</span></header>
      <p tabIndex={-1} data-focus="" data-lock="">Not available to you</p>
      <p className="wb-note">You can’t see this field, or it has no value yet.</p>
    </section>);
  const mine = state.typed[field.id] ?? showValue(field, value);
  const describedBy = [noteId, unsure && unsureId, about && listId].filter(Boolean).join(' ');
  const common = {
    'data-focus': '', 'aria-labelledby': labelId, 'aria-describedby': describedBy,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); p.onLeave(field.id); } },
  };
  return (
    <section ref={root} className="wb-cell" hidden={hidden} data-field={field.id} data-type={field.type} data-current={p.current === field.id ? '' : undefined}
      aria-labelledby={labelId} {...watch}>
      <header><span id={labelId}>{field.label}</span>{mark && <span className="wb-mark" data-stop={conflict || state.issues[field.id] ? '' : undefined}>{mark}</span>}</header>
      {conflict
        ? <Choice field={field} mine={conflict.mine} theirs={conflict.theirs} by={conflict.by} phase={p.lists[field.id]?.phase} kept={state.kept} onRead={() => p.onReadList(field.id)} onKeep={k => { session.resolve(field.id, k); p.onReturn(field.id); }} />
        : field.type === 'date' ? (
          <DateField key={discarded} label={field.label} labelId={labelId} describedBy={describedBy} value={typeof value === 'string' ? value : ''} {...otherEnd(p.schema, field, state.body)}
            readOnly={locked} onCommit={set} typed={state.typed[field.id]} onHold={t => session.hold(field.id, t)} onLeave={() => p.onLeave(field.id)} />
        ) : field.type === 'choice' ? (
          <select {...common} disabled={locked} value={String(value ?? '')} onChange={e => set(e.currentTarget.value)}>
            {!field.options.some(o => o.value === value) && <option value={String(value ?? '')}>{value ? missing : 'Choose'}</option>}
            {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ) : field.type === 'image' ? (
          <ImageValue field={field} value={value} missing={missing} locked={locked} common={common} set={set} />
        ) : field.type === 'long-text' ? (
          <textarea {...common} readOnly={locked} value={String(value ?? '')} onChange={e => set(e.currentTarget.value)} />
        ) : (
          <input {...common} type="text" className={field.display === 'title' ? 'wb-title' : undefined} readOnly={locked} value={String(value ?? '')} onChange={e => set(e.currentTarget.value)} />
        )}
      {locked && state.unsaved.includes(field.id) && <div className="wb-kept"><p tabIndex={-1} data-lock="">You can’t change this now{unsure && !newer ? '. Yours may or may not be saved' : ', so your value isn’t saved'}: {mine}. {unsure ? 'The last value confirmed in the draft is' : 'The draft has'} {showValue(field, state.saved[field.id])}.</p>
        <button type="button" className="wb-plain" onClick={() => { session.discard(field.id); setDiscarded(n => n + 1); p.onReturn(field.id); }}>Discard my change</button></div>}
      <p className="wb-note" id={noteId} {...(locked ? { tabIndex: -1, 'data-lock': '' } : {})}>{note ?? (locked ? 'You can read this but not change it.' : field.help ?? '')}</p>
      {unsure && <p className="wb-note" id={unsureId}>{newer ? 'The server hasn’t said whether your last save reached the draft. What is here now isn’t sent yet.' : 'The server hasn’t said whether this reached the draft.'}</p>}
      {about && <p className="wb-note"><span id={listId}>{about.text}</span>{about.retry && <> <button type="button" className="wb-plain" onClick={() => void p.onReadList(field.id)}>Try again</button></>}</p>}
    </section>
  );
}

function otherEnd(schema: RecordSchema, field: Field, body: Body): { other?: string } {
  const start = field.type === 'date' ? field.notBefore : undefined;
  const id = start ?? schema.fields.find(f => f.type === 'date' && f.notBefore === field.id)?.id;
  const v = id ? body[id] : undefined;
  return isDate(v) ? { other: v } : {};
}

function ImageValue({ field, value, missing, locked, common, set }: { field: Field & { type: 'image' }; value: Json | undefined; /** What to call an image we can’t find. */ missing: string; locked: boolean; common: object; set(v: Json): void }) {
  const v = (value ?? {}) as { asset?: string; alt?: string };
  const altId = useId();
  // A description belongs to one image, or to the first one chosen if it was typed before. Arrowing through the list must not carry it over, or lose it.
  const written = useRef<{ [asset: string]: string }>({});
  const replace = (asset: string) => {
    if (v.asset && v.alt !== undefined) written.current[v.asset] = v.alt;
    const { alt: _, ...rest } = v, alt = written.current[asset] ?? (v.asset ? undefined : v.alt);
    set({ ...rest, asset, ...(alt === undefined ? {} : { alt }) });
  };
  const chosen = field.options.find(o => o.value === v.asset);
  return (
    <div className="wb-image">
      {chosen ? <img src={chosen.src} alt="" /> : <span className="wb-noimage">{v.asset ? missing : 'No image'}</span>}
      <div>
        <select {...common} disabled={locked} value={v.asset ?? ''} onChange={e => replace(e.currentTarget.value)}>
          {!chosen && <option value={v.asset ?? ''}>{v.asset ? missing : 'Choose an image'}</option>}
          {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label htmlFor={altId}>Description for people who can’t see it</label>
        <input id={altId} type="text" readOnly={locked} value={v.alt ?? ''} onChange={e => set({ ...v, alt: e.currentTarget.value })} />
      </div>
    </div>
  );
}

function Choice({ field, mine, theirs, by, phase, kept, onRead, onKeep }: { field: Field; mine: Json | undefined; theirs: Json | undefined; by: string | undefined; phase: ChoiceList['phase'] | undefined; kept: boolean; onRead(): Promise<void>; onKeep(k: 'mine' | 'theirs'): void }) {
  const name = by ?? 'Someone else', aboutId = useId(), whyId = useId();
  const why = comparisonNote(field, { mine, theirs, by, phase, kept }), unnamed = !!why?.unnamed, retry = !!why?.retry;
  // The draft can move on while someone compares. Say so, or they could replace a value they never heard.
  const seen = useRef(theirs), [news, setNews] = useState<'moved' | 'asking' | 'unanswered' | 'named' | null>(null);
  useEffect(() => { if (!same(seen.current ?? null, theirs ?? null)) { seen.current = theirs; setNews('moved'); } }, [theirs]);
  // Names can arrive by themselves too. Only words about what is here now are ever said.
  const was = useRef(unnamed);
  useEffect(() => { if (was.current && !unnamed) setNews('named'); was.current = unnamed; }, [unnamed]);
  const again = async () => { if (news === 'asking') return; setNews('asking'); await onRead(); setNews(n => n === 'asking' ? 'unanswered' : n); };
  const said = news === 'moved' ? `${name} changed this again. The draft now has ${showValue(field, theirs)}.`
    : news === 'asking' ? 'Asking again…' : news === 'unanswered' && retry ? `Still no answer.${kept ? ' Your change is safe.' : ''}`
      : news === 'named' && !unnamed ? `These can be shown now. Yours is ${showValue(field, mine)}. The draft has ${showValue(field, theirs)}.` : '';
  useEffect(() => { if (!retry) setNews(n => n === 'unanswered' ? null : n); }, [retry, news]); // It has answered, to this question or a later one.
  const group = useRef<HTMLDivElement>(null), onRetry = useRef(false);
  useLayoutEffect(() => { if (!retry && onRetry.current && document.activeElement === document.body) group.current?.focus(); if (!retry) onRetry.current = false; }, [retry]);
  // The group takes focus, not a button: a key meant for the control it replaced must not choose.
  return (
    <div ref={group} className="wb-choice" role="group" tabIndex={-1} data-focus="" aria-label={`Two values for ${field.label}`} aria-describedby={why ? `${aboutId} ${whyId}` : aboutId}>
      <p id={aboutId}>You and {by ?? 'someone else'} both changed this. The draft has {by ? `${by}’s` : 'their'} value until you choose.</p>
      {why && <p id={whyId}>{why.text}</p>}
      <button type="button" aria-describedby={why ? whyId : undefined} onClick={() => onKeep('mine')}><strong>{showValue(field, mine)}</strong><span>Use yours</span></button>
      <button type="button" aria-describedby={why ? whyId : undefined} onClick={() => onKeep('theirs')}><strong>{showValue(field, theirs)}</strong><span>Keep {by ? `${name}’s` : 'theirs'}, already in the draft</span></button>
      {retry && <button type="button" aria-disabled={news === 'asking'} onFocus={() => { onRetry.current = true; }} onBlur={e => { if (e.target.isConnected) onRetry.current = false; }} onClick={() => void again()}>Try again</button>}
      <p role="status">{said}</p>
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
  // A save with no answer may be stored. Then neither value can be called the draft’s, only the last one confirmed.
  const unsure = unsureOf(state, field.id), newer = unsure === 'newer';
  const different = first && !same(first.body[field.id], state.body[field.id]);
  return (
    <div className="wb-standing">
      <table>
        <caption className="wb-vh">Where {field.label} stands</caption>
        <tbody>
          <tr><th scope="row"><Dot tone={unsaved ? 'stop' : 'draft'} />Draft</th><td>{showValue(field, state.saved[field.id])}</td><td>{unsaved ? `last confirmed, r${state.revision}` : `saved, r${state.revision}`}</td></tr>
          {newer && <tr><th scope="row"><Dot tone="stop" />Last save</th><td>{showValue(field, state.unsure[field.id])}</td><td>may be in the draft</td></tr>}
          {!state.conflicts[field.id] && (unsure || !same(state.saved[field.id], state.body[field.id])) && <tr><th scope="row"><Dot tone="stop" />On this screen</th><td>{(newer && state.typed[field.id]) || showValue(field, state.body[field.id])}</td><td>{newer ? 'not sent yet' : unsure ? 'may be in the draft' : describeDraft(state).short.toLowerCase()}</td></tr>}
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
          {accessOf(state, field.id) === 'edit' && <button type="button" className="wb-plain" onClick={() => p.session.edit(field.id, first.body[field.id] ?? null)}>Put back what {first.destination.label} serves</button>}</div>
      )}
    </div>
  );
}

export const Dot = ({ tone }: { tone: 'ok' | 'draft' | 'busy' | 'stop' }) => <span className="wb-dot" data-tone={tone} aria-hidden="true" />;
