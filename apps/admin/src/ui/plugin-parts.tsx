import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './icons.tsx';
import { Caution, SettingRow, Words } from './parts.tsx';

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
export function Records({ label, name, columns, lines, current, picked, onPick, order, onOrder, time = 'Received' }: {
  label: string; /** What the first column is called. */ name: string; columns: RecordColumn[]; lines: RecordLine[]; current?: string | undefined;
  /** Left out for someone who may only read. */
  picked?: ReadonlySet<string>; onPick?(ids: string[], on: boolean): void;
  order: 'newest' | 'oldest'; onOrder(order: 'newest' | 'oldest'): void; /** What the time is called. */ time?: string;
}) {
  const all = useRef<HTMLInputElement>(null), some = picked ? lines.filter(l => picked.has(l.id)).length : 0;
  useLayoutEffect(() => { if (all.current) all.current.indeterminate = some > 0 && some < lines.length; });
  return <table role="table" className="wb-table wb-records" aria-label={label}>
    <thead role="rowgroup"><tr role="row">
      {picked && <th role="columnheader" scope="col" data-col="pick"><input ref={all} type="checkbox" aria-label={`Pick all ${lines.length}`} checked={some > 0 && some === lines.length} onChange={() => onPick?.(lines.map(l => l.id), some < lines.length)} /></th>}
      <th role="columnheader" scope="col" data-col="title">{name}</th>
      {columns.map(c => <th key={c.key} role="columnheader" scope="col" data-col="field" data-spare={c.spare ? '' : undefined} data-wide={c.wide ? '' : undefined}>{c.label}</th>)}
      <th role="columnheader" scope="col" data-col="state">State</th>
      <th role="columnheader" scope="col" data-col="last" aria-sort={order === 'newest' ? 'descending' : 'ascending'}><button type="button" onClick={() => onOrder(order === 'newest' ? 'oldest' : 'newest')}>{time}<Icon name="down" /></button></th></tr></thead>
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
      <th role="rowheader" scope="row" data-col="title"><div><span className="wb-named"><a href={l.href}>{l.name}</a></span></div></th>
      {columns.map((c, n) => <td key={c.key} role="cell" data-col="field" data-number={c.number} data-spare={c.spare ? '' : undefined}>{l.cells[n]}{c.number && l.cells[n] ? <span> {c.label.toLowerCase()}</span> : null}</td>)}
      <td role="cell" data-col="state">{l.state}</td></tr>)}</tbody></table>;

/** One of them in a `Card`, on the way to its own settings: where it is, what it does its own way, and how it is now. */
export const ThingRow = ({ href, name, detail, differs, state }: { href: string; name: string; detail?: React.ReactNode; /** Such as who is told. Left out where it follows the settings of all. */ differs?: React.ReactNode; state?: React.ReactNode }) =>
  <a className="wb-thing" href={href}><span><b>{name}</b><small>{detail}</small></span><small>{differs}</small>{state}<Icon name="next" /></a>;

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

export interface MenuItem { label: string; href: string; icon?: IconName; count?: number | undefined; /** One quiet word where a number would be, such as Closed. */ word?: string | undefined; current?: boolean }
export interface PluginMenu {
  /** What the plugin is called in the sidebar. */
  name: string;
  /** Without a label, a group is just a list. One without items isn’t drawn. */
  groups: { label?: string; items: MenuItem[] }[];
  /** At the bottom of the same list, such as the settings. */
  foot?: MenuItem[];
  /** Which stage everything here is about. Left out where a site has only one. */
  stage?: { value: string; of: string[]; onPick(stage: string): void } | undefined;
}
const Second = createContext<{ name: string; at: string; open: boolean; toggle(): void; button: React.RefObject<HTMLButtonElement | null> } | null>(null);
/**
 * A plugin’s own menu, on the sheet beside its screens. The sidebar stays as it is, so going to a plugin and back moves nothing there. Where
 * there is little room, and on a phone, it opens over the screen from a button with the plugin’s name.
 */
export function WithMenu({ menu, start = false, children }: { menu: PluginMenu; /** Open at first, where it opens over the screen. */ start?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(start), [text, setText] = useState(''), button = useRef<HTMLButtonElement>(null), side = useRef<HTMLElement>(null), long = menu.groups.reduce((n, g) => n + g.items.length, 0) > 12;
  useEffect(() => { if (open) (side.current?.querySelector<HTMLElement>('[aria-current]') ?? side.current?.querySelector<HTMLElement>('a'))?.focus(); }, [open]);
  const at = [...menu.groups.flatMap(g => g.items), ...(menu.foot ?? [])].find(i => i.current)?.label ?? menu.name;
  const fits = (i: MenuItem) => i.label.toLowerCase().includes(text.trim().toLowerCase());
  const list = (items: MenuItem[]) => <ul>{items.map(i => <li key={i.href}><a href={i.href} aria-current={i.current ? 'page' : undefined}>{i.icon && <Icon name={i.icon} />}<b title={i.label}>{i.label}</b>{i.count ? <span>{i.count}</span> : i.word && <small>{i.word}</small>}</a></li>)}</ul>;
  return <Second.Provider value={{ name: menu.name, at, open, toggle: () => setOpen(o => !o), button }}><div className="wb-two" data-open={open ? '' : undefined}>
    <nav id="wb-second" ref={side} className="wb-second" aria-label={menu.name} onKeyDown={e => { if (e.key === 'Escape' && open) { setOpen(false); button.current?.focus(); } }} onClick={e => { if ((e.target as Element).closest('a')) setOpen(false); }}>
      <header><h2>{menu.name}</h2>{menu.stage && <select aria-label="Stage" value={menu.stage.value} data-other={menu.stage.value === menu.stage.of[0] ? undefined : ''} onChange={e => menu.stage!.onPick(e.currentTarget.value)}>{menu.stage.of.map(s => <option key={s}>{s}</option>)}</select>}</header>
      <div>{menu.groups.filter(g => g.items.length).map((g, n) => <section key={g.label ?? n} aria-label={g.label}>{g.label && <h3>{g.label}</h3>}
        {g.label && long && <input type="search" aria-label={`Find in ${g.label}`} placeholder="Find" value={text} onChange={e => setText(e.currentTarget.value)} />}{list(g.label && long ? g.items.filter(fits) : g.items)}</section>)}</div>
      {menu.foot && <footer>{list(menu.foot)}</footer>}</nav>
    <div className="wb-two-in">{children}</div></div></Second.Provider>;
}

/** The top row of a plugin’s screen, as `PageHead` draws it. Where the menu has no room beside it, a button with what is chosen in it stands here, in place of the same words as a title. */
export function PluginHead({ title, crumb, state, actions }: { title: string; crumb?: { label: string; href: string } | undefined; state?: string | undefined; actions?: React.ReactNode }) {
  const menu = useContext(Second);
  return <div className="wb-bar"><nav aria-label="Where you are" data-same={menu?.at === title ? '' : undefined}>{menu && <button ref={menu.button} type="button" className="wb-button wb-second-open" aria-label={`${menu.at}. Menu of ${menu.name}`} aria-expanded={menu.open} aria-controls="wb-second" onClick={menu.toggle}><span>{menu.at}</span><Icon name="down" /></button>}
    {crumb && <><a href={crumb.href}>{crumb.label}</a><span aria-hidden="true">/</span></>}<h1>{title}</h1></nav>{state !== undefined && <span className="wb-state" role="status">{state}</span>}{actions && <div className="wb-act">{actions}</div>}</div>;
}
