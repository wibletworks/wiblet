import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { Icon } from './icons.tsx';
import { Caution, Empty, Notice, SettingRow, Words } from './parts.tsx';

// The pieces that a plugin’s screens are drawn from, beside those in parts.tsx. ../../plugin-parts.md says when to use which.
// They hold no data and ask no server. A plugin says what it has, and Wiblet draws it with these.

type Ids = { 'aria-labelledby': string; 'aria-describedby'?: string };

/** Something that is on or off, and counts at once. Its word stands beside it, so that nobody has to read a colour. Not for anything that can’t be undone. */
export const Switch = ({ on, words = ['Off', 'On'], disabled, onTurn, ...ids }: Partial<Ids> & { on: boolean; /** What off and on are called, such as Closed and Open. */ words?: [string, string]; disabled?: boolean; onTurn(on: boolean): void }) =>
  <button type="button" role="switch" className="wb-onoff" aria-checked={on} aria-disabled={disabled} {...ids} onClick={() => { if (!disabled) onTurn(!on); }}><Words of={words} show={on ? 1 : 0} /><i aria-hidden="true" /></button>;

export interface Choice { value: string; label: string }
export interface RecordColumn { key: string; label: string; /** It gives way first where there is little room. */ spare?: boolean; /** It takes what the others leave. */ wide?: boolean }
export interface RecordLine {
  id: string; href: string; name: string;
  /** Under the name, such as an address. */
  under?: string;
  /** One for each column. */
  cells: string[]; state: React.ReactNode; at: string; /** The whole time, for a tip. */ when: string;
  /** Nobody has dealt with it yet. */
  fresh?: boolean; caution?: React.ReactNode;
}
/**
 * What a plugin keeps, a line each. It never changes its shape: one that is opened lies over its right side, one that was dealt with
 * stays where it is until the list is opened again, and what can be done with several comes over its foot.
 */
export function Records({ label, name, columns, lines, current, picked, onPick, order = 'newest', onOrder, time = 'Received' }: {
  label: string; /** What the first column is called. */ name: string; columns: RecordColumn[]; lines: RecordLine[]; current?: string | undefined;
  /** Left out for someone who may only read. */
  picked?: ReadonlySet<string>; onPick?(ids: string[], on: boolean): void;
  order?: 'newest' | 'oldest'; /** Left out where the server has only one order, which is the newest first. */ onOrder?(order: 'newest' | 'oldest'): void; /** What the time is called. */ time?: string;
}) {
  const table = useRef<HTMLTableElement>(null), was = useRef(current);
  // Whoever closes one goes on from its line, if nothing else has the keyboard by then.
  useEffect(() => { if (was.current && !current && document.activeElement === document.body) table.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(was.current)}"] a`)?.focus({ preventScroll: true }); was.current = current; }, [current]);
  const all = useRef<HTMLInputElement>(null), some = picked ? lines.filter(l => picked.has(l.id)).length : 0;
  useLayoutEffect(() => { if (all.current) all.current.indeterminate = some > 0 && some < lines.length; });
  return <table ref={table} role="table" className="wb-table wb-records" aria-label={label}>
    <thead role="rowgroup"><tr role="row">
      {picked && <th role="columnheader" scope="col" data-col="pick"><input ref={all} type="checkbox" aria-label={`Pick all ${lines.length}`} checked={some > 0 && some === lines.length} onChange={() => onPick?.(lines.map(l => l.id), some < lines.length)} /></th>}
      <th role="columnheader" scope="col" data-col="title">{name}</th>
      {columns.map(c => <th key={c.key} role="columnheader" scope="col" data-col="field" data-spare={c.spare ? '' : undefined} data-wide={c.wide ? '' : undefined}>{c.label}</th>)}
      <th role="columnheader" scope="col" data-col="state">State</th>
      <th role="columnheader" scope="col" data-col="last" aria-sort={order === 'newest' ? 'descending' : 'ascending'}>{onOrder ? <button type="button" onClick={() => onOrder(order === 'newest' ? 'oldest' : 'newest')}>{time}<Icon name="down" /></button> : time}</th></tr></thead>
    <tbody role="rowgroup">{lines.map(l => <tr key={l.id} role="row" data-id={l.id} data-fresh={l.fresh ? '' : undefined} aria-current={l.id === current ? 'true' : undefined}
      onClick={e => { if (!(e.target as Element).closest('a,button,input,[popover]') && !getSelection()?.toString()) e.currentTarget.querySelector('a')!.click(); }}>
      {picked && <td role="cell" data-col="pick"><label><input type="checkbox" aria-label={`Pick ${l.name}, ${l.at}`} checked={picked.has(l.id)} onChange={e => onPick?.([l.id], e.currentTarget.checked)} /></label></td>}
      <th role="rowheader" scope="row" data-col="title"><div><span className="wb-from"><span><a href={l.href}><bdi>{l.name}</bdi></a><Caution id={`wb-record-${l.id}`} about={l.name}>{l.caution}</Caution></span><small><bdi>{l.under}</bdi></small></span></div></th>
      {columns.map((c, n) => <td key={c.key} role="cell" data-col="field" data-spare={c.spare ? '' : undefined} data-wide={c.wide ? '' : undefined} title={l.cells[n] || undefined}><span className="wb-vh">{c.label} </span><bdi>{l.cells[n]}</bdi></td>)}
      <td role="cell" data-col="state">{l.state}</td><td role="cell" data-col="last" title={l.when}>{l.at}</td></tr>)}</tbody></table>;
}

/** What can be done with those that are picked, over the foot of the list. It comes and goes without moving a row. The keyboard stays where it is, so what it says is read out. With more than `most` it says so in place of what can be done, because the server takes no more at once and would refuse them all. */
export const Picked = ({ count, most = 25, what, children, onNone }: { count: number; most?: number; /** One and several, such as entry and entries. */ what: [string, string]; children: React.ReactNode; onNone(): void }) =>
  <div className="wb-picked-room"><p className="wb-vh" role="status">{count > 0 ? `${count} ${what[count === 1 ? 0 : 1]} picked${count > most ? `. ${most} can be done at a time` : ''}` : ''}</p>
    {count > 0 && <div className="wb-picked" role="group" aria-label={`With the ${count} picked`}><b>{count} picked</b>{count > most ? <span>{most} can be done at a time.</span> : children}<button type="button" className="wb-square" aria-label="Pick none" onClick={onNone}><Icon name="close" /></button></div>}</div>;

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
  const step = (to: string | undefined, label: string, icon: 'previous' | 'next') => to ? <a className="wb-square" href={to} aria-label={label} onClick={e => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); location.replace(to); } /* In the place of this one, so that Back closes it. */ }}><Icon name={icon} /></a> : <span className="wb-square" aria-hidden="true" data-none=""><Icon name={icon} /></span>;
  return <section className="wb-pane" aria-labelledby={id} onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); } }}>
    <header><div><h2 id={id} ref={head} tabIndex={-1} dir="auto">{title}</h2>{under && <small>{under}</small>}</div>{step(previous, 'The one before', 'previous')}{step(next, 'The one after', 'next')}<button type="button" className="wb-square" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
    <div className="wb-pane-act">{state}<span>{actions}</span></div>
    <div className="wb-pane-in">{children}</div></section>;
}

export interface Answer { question: string; answer: string; /** Someone wrote at length, so it is set to be read. */ long?: boolean }
/** What was asked and what was answered, in the order of the form. Questions stay as they were when it was sent. */
export const Answers = ({ of }: { of: Answer[] }) => <dl className="wb-answers">{of.map((a, n) => <div key={n} data-long={a.long ? '' : undefined}><dt dir="auto">{a.question}</dt><dd dir="auto">{a.answer || <i>Not answered</i>}</dd></div>)}</dl>;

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

/** What someone notes beside one of them, for the others who can read it. */
export const Note = ({ label, value, onChange, onLeave }: { label: string; value: string; onChange(value: string): void; onLeave?(): void }) => {
  const id = useId();
  return <div className="wb-noted"><label htmlFor={id}>{label}</label><textarea id={id} value={value} onChange={e => onChange(e.currentTarget.value)} onBlur={onLeave} /></div>;
};

export interface ThingColumn { key: string; label: string; /** Figures, set to the right. Those that wait for someone are `strong`. */ number?: 'strong' | 'quiet'; /** Left out on a phone. */ spare?: boolean }
export interface ThingLine { id: string; href: string; name: string; /** One for each column. Nothing where there is none, so that no row says 0. */ cells: React.ReactNode[]; state: React.ReactNode }
/** The things a plugin has several of, such as forms or calendars, and how each one is now. The whole line leads to it. */
export const Things = ({ label, name, columns, lines }: { label: string; /** What the first column is called. */ name: string; columns: ThingColumn[]; lines: ThingLine[] }) =>
  <table role="table" className="wb-table wb-things" aria-label={label}><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col" data-col="title">{name}</th>
    {columns.map(c => <th key={c.key} role="columnheader" scope="col" data-col="field" data-number={c.number} data-spare={c.spare ? '' : undefined}>{c.label}</th>)}<th role="columnheader" scope="col" data-col="state">State</th></tr></thead>
    <tbody role="rowgroup">{lines.map(l => <tr key={l.id} role="row" onClick={e => { if (!(e.target as Element).closest('a') && !getSelection()?.toString()) e.currentTarget.querySelector('a')!.click(); }}>
      <th role="rowheader" scope="row" data-col="title"><div><span className="wb-named"><a href={l.href}><bdi>{l.name}</bdi></a></span></div></th>
      {columns.map((c, n) => <td key={c.key} role="cell" data-col="field" data-number={c.number} data-spare={c.spare ? '' : undefined}>{l.cells[n]}{c.number && l.cells[n] ? <span> {c.label.toLowerCase()}</span> : null}</td>)}
      <td role="cell" data-col="state">{l.state}</td></tr>)}</tbody></table>;

/** One of them in a `Card`, on the way to its own settings: where it is, what it does its own way, and how it is now. */
export const ThingRow = ({ href, name, detail, differs, state }: { href: string; name: string; detail?: React.ReactNode; /** Such as who is told. Left out where it follows the settings of all. */ differs?: React.ReactNode; state?: React.ReactNode }) =>
  <a className="wb-thing" href={href}><span><b><bdi>{name}</bdi></b><small>{detail}</small></span><small>{differs}</small>{state}<Icon name="next" /></a>;

/** Two or three ways to look at the same, or to do it. */
export const Either = ({ label, of, value, onPick }: { label: string; of: Choice[]; value: string; onPick(value: string): void }) =>
  <span className="wb-segment" role="group" aria-label={label}>{of.map(o => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => { if (o.value !== value) onPick(o.value); }}>{o.label}</button>)}</span>;

/** A `Card` with something at the right of its name, such as `Either`. */
export function HeadedCard({ title, detail, end, children }: { title: string; detail?: React.ReactNode; end: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  return <section className="wb-set wb-headed" aria-labelledby={id}><div><h2 id={id}>{title}</h2>{end}</div>{detail && <p>{detail}</p>}<div className="wb-card">{children}</div></section>;
}

/**
 * Settings that one thing takes from all, or has for itself. While it follows, the same rows stand there as plain words, so what counts can be
 * read here and choosing its own moves nothing. Its own begin as what it followed. `all` is such as “As every form”.
 */
export const OwnCard = ({ title, detail, all, own, onOwn, children }: { title: string; detail?: React.ReactNode; all: string; own: boolean; onOwn(own: boolean): void; children: React.ReactNode }) =>
  <HeadedCard title={title} detail={detail} end={<Either label={`${title}: whose`} value={own ? 'own' : 'all'} of={[{ value: 'all', label: all }, { value: 'own', label: 'Its own' }]} onPick={v => onOwn(v === 'own')} />}>
    <fieldset className="wb-follows" disabled={!own}>{children}</fieldset></HeadedCard>;

/** A longer text among settings. Its name and what it is for stand above it. `after` is what Wiblet puts behind it by itself. */
export const LongSetting = ({ title, detail, caution, after, value, onChange, onLeave }: { title: string; detail?: React.ReactNode; caution?: React.ReactNode; after?: React.ReactNode; value: string; onChange(value: string): void; onLeave?(): void }) =>
  <div className="wb-area"><SettingRow {...{ title, detail, caution }}>{ids => <><textarea {...ids} value={value} onChange={e => onChange(e.currentTarget.value)} onBlur={onLeave} />{after && <p>{after}</p>}</>}</SettingRow></div>;

/** What became of things that went out or ran, a line each in a `HeadedCard`. */
export const OutcomeRow = ({ title, detail, state, at, act }: { title: string; detail: React.ReactNode; state: React.ReactNode; at: string; act?: React.ReactNode }) =>
  <div className="wb-outcome"><SettingRow title={title} detail={detail}><span className="wb-acts">{act}{state}<small className="wb-end">{at}</small></span></SettingRow></div>;

/** The next ones of a list that comes in parts. It keeps its place and its width while they are read, and the keyboard stays on it. */
export const ShowMore = ({ busy, onMore }: { busy: boolean; onMore(): void }) => <p className="wb-after"><button type="button" className="wb-button" aria-disabled={busy || undefined} onClick={() => { if (!busy) onMore(); }}><Words of={['Show more', 'Reading more…']} show={busy ? 1 : 0} /></button></p>;

/** What lists hold, one and several, such as submission and submissions. */
export type What = [one: string, several: string];
/**
 * In place of a list that has nothing to show, in the same words for every plugin. `first` is for before there was anything, `filter` for a tab
 * with nothing under it, `search` for words that nothing has, `failed` for no answer, and `forbidden` for what this person may not read.
 */
export function NoList({ why, what, text = '', says, other, onAgain, onClear }: {
  why: 'first' | 'filter' | 'search' | 'failed' | 'forbidden'; what: What; /** What was looked for, or the tab that is empty. */ text?: string;
  /** What will be here, and how it comes to be. */ says?: React.ReactNode; /** Another tab that may have something. */ other?: { label: string; href: string }; onAgain?(): void; onClear?(): void;
}) {
  const press = (label: string, on?: () => void) => on && <button type="button" className="wb-button" onClick={on}>{label}</button>;
  if (why === 'failed') return <div role="alert"><Empty title={`Can’t read the ${what[1]}.`} action={press('Try again', onAgain)}>Where they are kept didn’t answer. Nothing is lost.</Empty></div>;
  if (why === 'forbidden') return <Empty title={`You can’t see the ${what[1]}`}>An owner of this site decides who can. Ask one if you need to.</Empty>;
  if (why === 'search') return <Empty whole spot="search" title={`No ${what[0]} here has “${text}”.`} action={press('Clear the search', onClear)}>{says}</Empty>;
  if (why === 'filter') return <Empty whole spot="search" title={`Nothing is ${text.toLowerCase()} here.`} action={other && <a className="wb-button" href={other.href}>{other.label}</a>}>{says}</Empty>;
  return <Empty whole spot="nothing" title={`There are no ${what[1]} yet`}>{says}</Empty>;
}
/** Over a list that stays although it can’t be gone on with: the server says that it changed, or doesn’t answer. Nothing goes from the screen by itself. */
export const OldList = ({ what, changed, onAgain }: { what: What; /** It answered, and something is different there. */ changed: boolean; onAgain(): void }) => <Notice actions={<button type="button" className="wb-button" onClick={onAgain}>{changed ? 'Show it as it is now' : 'Try again'}</button>}>
  {changed ? <><strong>This list has changed since.</strong> What you see is from before.</> : <><strong>Can’t read what is new.</strong> The {what[1]} you see are from before.</>}</Notice>;
