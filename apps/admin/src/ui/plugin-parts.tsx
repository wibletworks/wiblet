import { useId, useLayoutEffect, useRef } from 'react';
import { Icon } from './icons.tsx';
import { Caution, Words } from './parts.tsx';

// The pieces that a plugin’s screens are drawn from, beside those in parts.tsx. ../../plugin-parts.md says when to use which.
// They hold no data and ask no server. A plugin says what it has, and Wiblet draws it with these.

type Ids = { 'aria-labelledby': string; 'aria-describedby'?: string };

/** Something that is on or off, and counts at once. Its word stands beside it, so that nobody has to read a colour. Not for anything that can’t be undone. */
export const Switch = ({ on, words = ['Off', 'On'], disabled, onTurn, ...ids }: Partial<Ids> & { on: boolean; /** What off and on are called, such as Closed and Open. */ words?: [string, string]; disabled?: boolean; onTurn(on: boolean): void }) =>
  <button type="button" role="switch" className="wb-onoff" aria-checked={on} aria-disabled={disabled} {...ids} onClick={() => { if (!disabled) onTurn(!on); }}><Words of={words} show={on ? 1 : 0} /><i aria-hidden="true" /></button>;

export interface Choice { value: string; label: string }
/** Which of several one is looking at, such as one form of many. With one there is nothing to choose, so it isn’t drawn. */
export const Picker = ({ label, value, of, onPick }: { label: string; value: string; of: Choice[]; onPick(value: string): void }) =>
  of.length < 2 ? null : <select className="wb-by" aria-label={label} value={value} onChange={e => onPick(e.currentTarget.value)}>{of.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;

export interface RecordColumn { key: string; label: string; /** It gives way first where there is little room. */ spare?: boolean; /** It takes what the others leave. */ wide?: boolean }
export interface RecordLine {
  id: string; href: string; name: string;
  /** Under the name, such as an address. */
  under?: string; /** Where it is from, when that isn’t Production. */ stage?: string | undefined;
  /** One for each column. */
  cells: string[]; state: React.ReactNode; at: string; /** The whole time, for a tip. */ when: string;
  /** Nobody has dealt with it yet. */
  fresh?: boolean; caution?: React.ReactNode;
}
/**
 * What a plugin keeps, a line each. It never changes its shape: one that is opened lies over its right side, one that was dealt with
 * stays where it is until the list is opened again, and what can be done with several comes over its foot.
 */
export function Records({ label, name, columns, lines, current, picked, onPick, order, onOrder }: {
  label: string; /** What the first column is called. */ name: string; columns: RecordColumn[]; lines: RecordLine[]; current?: string | undefined;
  /** Left out for someone who may only read. */
  picked?: ReadonlySet<string>; onPick?(ids: string[], on: boolean): void;
  order: 'newest' | 'oldest'; onOrder(order: 'newest' | 'oldest'): void;
}) {
  const all = useRef<HTMLInputElement>(null), some = picked ? lines.filter(l => picked.has(l.id)).length : 0;
  useLayoutEffect(() => { if (all.current) all.current.indeterminate = some > 0 && some < lines.length; });
  return <table role="table" className="wb-table wb-records" aria-label={label}>
    <thead role="rowgroup"><tr role="row">
      {picked && <th role="columnheader" scope="col" data-col="pick"><input ref={all} type="checkbox" aria-label={`Pick all ${lines.length}`} checked={some > 0 && some === lines.length} onChange={() => onPick?.(lines.map(l => l.id), some < lines.length)} /></th>}
      <th role="columnheader" scope="col" data-col="title">{name}</th>
      {columns.map(c => <th key={c.key} role="columnheader" scope="col" data-col="field" data-spare={c.spare ? '' : undefined} data-wide={c.wide ? '' : undefined}>{c.label}</th>)}
      <th role="columnheader" scope="col" data-col="state">State</th>
      <th role="columnheader" scope="col" data-col="last" aria-sort={order === 'newest' ? 'descending' : 'ascending'}><button type="button" onClick={() => onOrder(order === 'newest' ? 'oldest' : 'newest')}>Received<Icon name="down" /></button></th></tr></thead>
    <tbody role="rowgroup">{lines.map(l => <tr key={l.id} role="row" data-fresh={l.fresh ? '' : undefined} aria-current={l.id === current ? 'true' : undefined}
      onClick={e => { if (!(e.target as Element).closest('a,button,input,[popover]') && !getSelection()?.toString()) e.currentTarget.querySelector('a')!.click(); }}>
      {picked && <td role="cell" data-col="pick"><label><input type="checkbox" aria-label={`Pick ${l.name}, ${l.at}`} checked={picked.has(l.id)} onChange={e => onPick?.([l.id], e.currentTarget.checked)} /></label></td>}
      <th role="rowheader" scope="row" data-col="title"><div><span className="wb-from"><span><a href={l.href}>{l.name}</a>{l.stage && <small>{l.stage}</small>}<Caution id={`wb-record-${l.id}`} about={l.name}>{l.caution}</Caution></span><small>{l.under}</small></span></div></th>
      {columns.map((c, n) => <td key={c.key} role="cell" data-col="field" data-spare={c.spare ? '' : undefined} data-wide={c.wide ? '' : undefined} title={l.cells[n] || undefined}><span className="wb-vh">{c.label} </span>{l.cells[n]}</td>)}
      <td role="cell" data-col="state">{l.state}</td><td role="cell" data-col="last" title={l.when}>{l.at}</td></tr>)}</tbody></table>;
}

/** What can be done with those that are picked, over the foot of the list. It comes and goes without moving a row. The keyboard stays where it is, so what it says is read out. */
export const Picked = ({ count, what, children, onNone }: { count: number; /** One and several, such as entry and entries. */ what: [string, string]; children: React.ReactNode; onNone(): void }) =>
  <div className="wb-picked-room"><p className="wb-vh" role="status">{count > 0 ? `${count} ${what[count === 1 ? 0 : 1]} picked` : ''}</p>
    {count > 0 && <div className="wb-picked" role="group" aria-label={`With the ${count} picked`}><b>{count} picked</b>{children}<button type="button" className="wb-square" aria-label="Pick none" onClick={onNone}><Icon name="close" /></button></div>}</div>;

/** Holds a list and what is opened from it. */
export const Under = ({ children, open }: { children: React.ReactNode; open: React.ReactNode }) => <div className="wb-under"><div className="wb-body wb-entries">{children}</div>{open}</div>;

/**
 * One of a list, over its right side. The list stays where it is and can still be used, so the next one is a press away. On a phone it
 * has the whole sheet. Escape closes it, and the keyboard goes back to its row.
 */
export function Pane({ title, under, state, actions, previous, next, onClose, children }: {
  title: string; under?: React.ReactNode; state: React.ReactNode; actions: React.ReactNode;
  /** Addresses of the ones beside it. */
  previous?: string | undefined; next?: string | undefined; onClose(): void; children: React.ReactNode;
}) {
  const id = useId(), head = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, [title]);
  const step = (to: string | undefined, label: string, icon: 'previous' | 'next') => to ? <a className="wb-square" href={to} aria-label={label}><Icon name={icon} /></a> : <span className="wb-square" aria-hidden="true" data-none=""><Icon name={icon} /></span>;
  return <section className="wb-pane" aria-labelledby={id} onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); } }}>
    <header><div><h2 id={id} ref={head} tabIndex={-1}>{title}</h2>{under && <small>{under}</small>}</div>{step(previous, 'The one before', 'previous')}{step(next, 'The one after', 'next')}<button type="button" className="wb-square" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
    <div className="wb-pane-act">{state}<span>{actions}</span></div>
    <div className="wb-pane-in">{children}</div></section>;
}

export interface Answer { question: string; answer: string; /** Someone wrote at length, so it is set to be read. */ long?: boolean }
/** What was asked and what was answered, in the order of the form. Questions stay as they were when it was sent. */
export const Answers = ({ of }: { of: Answer[] }) => <dl className="wb-answers">{of.map(a => <div key={a.question} data-long={a.long ? '' : undefined}><dt>{a.question}</dt><dd>{a.answer || <i>Not answered</i>}</dd></div>)}</dl>;

/** A few facts, a line each. */
export const Facts = ({ label, of }: { label: string; of: { name: string; value: React.ReactNode }[] }) => <section className="wb-known"><h3>{label}</h3><dl>{of.map(f => <div key={f.name}><dt>{f.name}</dt><dd>{f.value}</dd></div>)}</dl></section>;

/** What happened to something, the newest first. `trouble` marks what went wrong, and `act` puts it right. */
export const Happened = ({ label, of }: { label: string; of: { what: React.ReactNode; at: string; trouble?: boolean; act?: React.ReactNode }[] }) =>
  <section className="wb-known"><h3>{label}</h3><ol>{of.map((h, n) => <li key={n} data-trouble={h.trouble ? '' : undefined}><span>{h.what}</span>{h.act}<time>{h.at}</time></li>)}</ol></section>;

/** One stage in a `Card`: how it is there now, what that means, and the choice. Every part has its place, whatever is chosen. */
export function StageRow({ stage, state, detail, caution, tone, children, more }: { stage: string; state: React.ReactNode; detail: React.ReactNode; caution?: React.ReactNode; tone?: 'caution' | 'stop' | 'help'; children(ids: Ids): React.ReactNode; more: React.ReactNode }) {
  const id = useId(), about = [`${id}-more`, caution && `${id}-wrong`].filter(Boolean).join(' ');
  return <div className="wb-stage" role="group" aria-labelledby={id}><div><span><b id={id}>{stage}</b> <Caution id={`${id}-wrong`} about={stage} tone={tone}>{caution}</Caution></span>{state}</div>
    <small id={`${id}-more`}>{detail}</small>{children({ 'aria-labelledby': id, 'aria-describedby': about })}<span className="wb-room">{more}</span></div>;
}
