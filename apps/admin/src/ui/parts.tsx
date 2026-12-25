import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Spot, WORKERS, Worker, type SpotName } from './brand.tsx';
import { Icon, type IconName } from './icons.tsx';

// The pieces every screen is made of. ../../ui-guide.md says when to use which. They hold no data and ask no server.

/** The top row of a screen: where you are, one word of state beside it, and what you can do at the right. The filled button comes last. */
export function PageHead({ title, crumb, state, actions }: {
  title: string; crumb?: { label: string; href: string };
  /** Such as Saved. Pass '' while there is nothing to say, so that the first word is announced too. Leave out where nothing is saved. */
  state?: string | undefined; actions?: React.ReactNode;
}) {
  return <div className="wb-bar"><nav aria-label="Where you are">{crumb && <><a href={crumb.href}>{crumb.label}</a><span aria-hidden="true">/</span></>}<h1>{title}</h1></nav>
    {state !== undefined && <span className="wb-state" role="status">{state}</span>}{actions && <div className="wb-act">{actions}</div>}</div>;
}

export type Tone = 'ok' | 'draft' | 'busy' | 'stop' | 'none';
/** What something is, in words. The dot repeats it for the eye and says nothing by itself. */
export const Status = ({ tone, children }: { tone: Tone; children: React.ReactNode }) => <span className="wb-word"><i className="wb-dot" data-tone={tone} aria-hidden="true" />{children}</span>;

/** Holds something small above the page beside `anchor`, where it moves nothing, until Escape, a press elsewhere or leaving the window. */
export function useAbove(open: boolean, anchor: RefObject<HTMLElement | null>, box: RefObject<HTMLElement | null>, side: 'start' | 'end' | 'beside', shut: (byKey: boolean) => void) {
  const last = useRef(shut), again = useRef<(() => void) | null>(null);
  useEffect(() => { last.current = shut; });
  useLayoutEffect(() => {
    if (!open) return;
    const el = box.current!, from = anchor.current!;
    el.showPopover();
    const place = () => {
      const a = from.getBoundingClientRect(), p = el.getBoundingClientRect(), left = side === 'beside' ? a.right + 6 : side === 'end' ? a.right - p.width : a.left - 8;
      el.style.left = `${Math.max(8, Math.min(left, innerWidth - p.width - 8))}px`;
      const under = a.bottom + 4, over = a.top - p.height - 4;
      // A menu goes under what opened it. A tip goes over it, so that it doesn’t cover the field it is about.
      el.style.top = `${Math.max(8, side === 'beside' ? Math.min(a.top + (a.height - p.height) / 2, innerHeight - p.height - 8) : side === 'end' ? (under + p.height <= innerHeight ? under : over) : over >= 8 ? over : under)}px`;
    };
    // A press on the page being edited doesn’t reach this window, but it takes the window’s focus.
    const away = () => last.current(false), outside = (e: PointerEvent) => { if (!el.contains(e.target as Node) && !from.contains(e.target as Node)) away(); };
    // It can be inside a dialog or an editor, and Escape is for this alone.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); last.current(true); } };
    again.current = place;
    addEventListener('scroll', place, true); addEventListener('resize', place); addEventListener('pointerdown', outside); addEventListener('blur', away); addEventListener('keydown', key, true);
    return () => { again.current = null; if (el.isConnected) el.hidePopover(); removeEventListener('scroll', place, true); removeEventListener('resize', place); removeEventListener('pointerdown', outside); removeEventListener('blur', away); removeEventListener('keydown', key, true); };
  }, [open]);
  // What it is beside can have moved with anything that was drawn, and its own words can be fewer.
  useLayoutEffect(() => again.current?.());
}

/**
 * A small sign beside a field’s name, with its words in a tip. `caution` is for something missing or odd, which is saved all the
 * same. `stop` is for what wasn’t accepted. `help` is for what a field is for. It always keeps its place, so leave it there with
 * nothing in it when there is nothing to say. Point the control at `id` with `aria-describedby`: the words are read out with it,
 * and it gets an outline in the colour of the sign. The tip opens for a pointer, the keyboard and a tap.
 */
export function Caution({ tone = 'caution', id, about, children }: { tone?: 'caution' | 'stop' | 'help'; id: string; /** The field’s name. */ about: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false), sign = useRef<HTMLButtonElement>(null), tip = useRef<HTMLSpanElement>(null), says = !!children;
  useAbove(open && says, sign, tip, 'start', () => setOpen(false));
  useEffect(() => { if (!says) setOpen(false); }, [says]);
  // Whatever points here is what needs correcting. It can be drawn anew at any time, so this looks each time.
  useLayoutEffect(() => {
    if (!says || tone === 'help') return;
    const about = document.querySelectorAll(`[aria-describedby~="${id}"]:not(.wb-sign)`);
    about.forEach(e => e.setAttribute('data-wrong', tone));
    return () => about.forEach(e => e.removeAttribute('data-wrong'));
  });
  return <span className="wb-caution" data-tone={tone} onPointerEnter={e => { if (e.pointerType === 'mouse') setOpen(true); }} onPointerLeave={e => { if (e.pointerType === 'mouse' && document.activeElement !== sign.current) setOpen(false); }}>
    {says && <><button ref={sign} type="button" className="wb-sign" aria-label={tone === 'help' ? `About ${about}` : `${about} ${tone === 'stop' ? 'wasn’t accepted' : 'needs attention'}`} aria-describedby={id}
      onClick={() => setOpen(true)} onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setOpen(true); }} onBlur={() => setOpen(false)}><Icon name={tone === 'help' ? 'help' : 'warning'} /></button>
      <span ref={tip} id={id} role="tooltip" popover="manual" className="wb-tip">{children}</span></>}</span>;
}

/** A height for words that can take so many lines, and more on a phone, so that what is under them stays where it is when they change. `below` is the width from which it is more. */
export const room = (lines: number, onPhone: number, below = 700) => `clamp(${lines}lh, (${below}px - 100vw) * 999, ${onPhone}lh)`;

/** The words on a button that change while it works, such as Save and Saving…. It is as wide as the longest, so nothing beside it moves. */
export const Words = ({ of, show }: { of: string[]; show: number }) => <span className="wb-words">{of.map((words, n) => <span key={words} data-off={n === show ? undefined : ''}>{words}</span>)}</span>;

/** In place of a list that is being read, as tall as its rows will be. It shows only after half a second, because most answers come sooner. */
export const Waiting = ({ label, rows = 3 }: { label: string; rows?: number }) => <div className="wb-waiting"><p className="wb-vh" role="status">{label}</p>
  <ul className="wb-rows" aria-hidden="true">{Array.from({ length: rows }, (_, n) => <li key={n} className="wb-row"><div><i className="wb-pic" /><i className="wb-bone" style={{ '--long': `${[220, 150, 190][n % 3]}px` } as React.CSSProperties} /></div></li>)}</ul></div>;

/** What a form as a whole has to say, such as why it wasn’t accepted, in a line that is kept for it above its button. Point the field it is about at `id`. */
export const Said = ({ id, children }: { id?: string; children?: React.ReactNode }) => <p id={id} className="wb-said" role="alert">{children && <><Icon name="warning" /><span>{children}</span></>}</p>;

/** For what someone must decide or know before going on. It lies over the foot of the sheet, inside `Notices`, and stays until it is settled. It is read out once. What is said about it later goes in `news`, which is read out by itself, and the values are read when someone comes to them. `choice` is for two values of which one stays. */
export const Notice = ({ children, news, actions, choice, box }: { children: React.ReactNode; /** More for its own element, such as a name for all of it. */ box?: React.ComponentProps<'div'> & { [data: `data-${string}`]: string }; news?: string; actions?: React.ReactNode; choice?: { label: string; of: { value: React.ReactNode; does: string; onSelect(): void; disabled?: boolean }[] } }) =>
  <div className="wb-notice" {...box}><p><span role="alert"><span>{children}</span></span>{news !== undefined && <span role="status">{news && ` ${news}`}</span>}</p>{actions}{choice && <div className="wb-choice" role="group" aria-label={choice.label}>{choice.of.map(c => <button key={c.does} type="button" aria-disabled={c.disabled} onClick={() => { if (!c.disabled) c.onSelect(); }}><strong>{c.value}</strong><span>{c.does}</span></button>)}</div>}</div>;
/** Where a screen puts its notices. Several stack up from the foot, so put the newest first. `done` says that something worked, until it is closed: it is there from the start, so that it is read out when it gets its words. */
export const Notices = ({ children, done, onClose }: { children?: React.ReactNode; done?: string; onClose?(): void }) => <div className="wb-notices">{children}
  {done !== undefined && <div className={done ? 'wb-notice' : undefined}><p role="status">{done}</p>{done && <button type="button" className="wb-square" aria-label="Close" onClick={onClose}><Icon name="close" /></button>}</div>}</div>;

/** Ways to see less of a list. Each has its own address. */
export const Filters = ({ label, digits = 2, items }: { label: string; /** How long a count can be. One that comes later has its room, so that nothing beside it moves. */ digits?: number | undefined; items: { label: string; href: string; count?: number; current?: boolean }[] }) =>
  <nav className="wb-filters" aria-label={label}>{items.map(i => <a key={i.href} href={i.href} aria-current={i.current ? 'page' : undefined}><bdi>{i.label}</bdi>{(i.count !== undefined || digits > 2) && <> <span style={digits > 2 ? { minWidth: `${digits}ch` } : undefined}>{i.count}</span></>}</a>)}</nav>;

/** A list of `Row`s. With a label it is a group, and several can follow each other. `note` is a word more about all of it, such as what its states are beside. */
export function Rows({ label, count, note, children }: { label?: string; count?: number; note?: string | undefined; children: React.ReactNode }) {
  const id = useId();
  return <div className="wb-group">{label && <h2 id={id}>{label}{count !== undefined && <span> {count}</span>}{note && <span>, {note}</span>}</h2>}<ul className="wb-rows" role="list" aria-labelledby={label ? id : undefined}>{children}</ul></div>;
}

/** One thing in a list. All of it opens `href`, except `actions`. */
export function Row({ title, detail, href, picture, icon, status, end, actions, level = 0, current }: {
  title: string; detail?: React.ReactNode; href?: string;
  picture?: string; icon?: IconName;
  status?: React.ReactNode; end?: React.ReactNode;
  /** Buttons for this row. Each names it, as in “Remove Visit”. */
  actions?: React.ReactNode;
  /** How deep it sits under the rows above. */
  level?: number;
  /** It is what is open beside the list. */
  current?: boolean;
}) {
  const inside = <>{picture ? <img className="wb-pic" src={picture} alt="" /> : icon && <span className="wb-pic"><Icon name={icon} /></span>}
    <span className="wb-what"><b>{title}</b>{detail && <small>{detail}</small>}</span>{status}{end && <small className="wb-end">{end}</small>}</>;
  return <li className="wb-row" style={level ? { paddingInlineStart: 12 + level * 24 } : undefined}>{href ? <a href={href} aria-current={current ? 'true' : undefined}>{inside}</a> : <div>{inside}</div>}{actions && <span className="wb-acts">{actions}</span>}</li>;
}

/** Choices that belong together. */
export function Card({ title, detail, children }: { title?: string; detail?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  return <section className="wb-set" aria-labelledby={title ? id : undefined}>{title && <h2 id={id}>{title}</h2>}{detail && <p>{detail}</p>}<div className="wb-card">{children}</div></section>;
}

/** The first of a long list in a `Card`, and the rest when someone asks. `what` says what they are, for whoever can’t see it. */
export function Several<T>({ of, what, first = 30, children }: { of: T[]; what: string; first?: number; children(some: T[]): React.ReactNode }) {
  const [all, setAll] = useState(false), rest = of.length - first;
  return <>{children(all || rest <= 0 ? of : of.slice(0, first))}{!all && rest > 0 && <SettingRow title={`${rest} more`}><button type="button" className="wb-button" aria-label={`Show ${rest} more, ${what}`} onClick={() => setAll(true)}>Show them</button></SettingRow>}</>;
}

type Ids = { 'aria-labelledby': string; 'aria-describedby'?: string };
/** One choice in a `Card`: its name, what it does, and its control. A control takes the IDs, so that it is read out with its name, what it does, and what is wrong with it. */
export function SettingRow({ title, detail, caution, tone, children }: { title: string; detail?: React.ReactNode; /** What is missing or wrong now. Its sign has a place of its own in every row. */ caution?: React.ReactNode; tone?: 'caution' | 'stop' | 'help'; children?: React.ReactNode | ((ids: Ids) => React.ReactNode) }) {
  const id = useId(), about = [caution && `${id}-wrong`, detail && `${id}-more`].filter(Boolean).join(' ');
  return <div className="wb-setting"><div><span><b id={id}>{title}</b> <Caution id={`${id}-wrong`} about={title} tone={tone}>{caution}</Caution></span>{detail && <small id={`${id}-more`}>{detail}</small>}</div>
    {children !== undefined && <div className="wb-control">{typeof children === 'function' ? children({ 'aria-labelledby': id, ...(about ? { 'aria-describedby': about } : {}) }) : children}</div>}</div>;
}

interface TickProps { name: string; checked: boolean | 'some'; disabled?: boolean | undefined; onTick(on: boolean): void; id?: string; about?: string | undefined }
/** One that can’t be changed keeps its place in the keyboard’s order, so that why can be read. */
function Tick({ name, checked, disabled, onTick, id, about }: TickProps) {
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { box.current!.indeterminate = checked === 'some'; });
  return <input ref={box} id={id} type="checkbox" aria-label={name} checked={checked === true} aria-disabled={disabled} aria-describedby={about} onChange={e => {
    e.currentTarget.indeterminate = checked === 'some'; // A press clears it, and nothing is drawn again if the press changes nothing.
    if (!disabled) onTick(checked !== true);
  }} />;
}

/** One thing in a `Card` that is included or not. What it holds opens under it, only when someone asks for it. */
export function TickRow({ name, title, detail, picture, checked, disabled, describedBy, onTick, caution, tone, end, open = false, onOpen, children }: Omit<TickProps, 'id' | 'about'> & {
  /** `name` is what the tick is called, such as “Include Visit”. */
  title: string; /** Up to two lines of words. Nothing in it can be pressed. */ detail?: React.ReactNode; picture?: string; describedBy?: string;
  /** What is missing or wrong now. Its sign has a place of its own in every row. */
  caution?: React.ReactNode; tone?: 'caution' | 'stop' | 'help';
  /** Quiet words, such as “3 changes”, or a button that puts something right. */
  end?: React.ReactNode;
  open?: boolean; onOpen?(): void; children?: React.ReactNode;
}) {
  const id = useId(), about = [caution && `${id}-wrong`, detail && `${id}-more`, describedBy].filter(Boolean).join(' ') || undefined;
  return <div className="wb-ticked"><div className="wb-tickline"><Tick {...{ name, checked, disabled, onTick, about }} id={`${id}-tick`} />
    {picture && <img className="wb-pic" src={picture} alt="" />}
    <div><span><label htmlFor={`${id}-tick`}>{title}</label> <Caution id={`${id}-wrong`} about={title} tone={tone}>{caution}</Caution></span>{detail && <small id={`${id}-more`}>{detail}</small>}</div>
    {end !== undefined && <small className="wb-end">{end}</small>}
    <span className="wb-room">{onOpen && <button type="button" className="wb-square" aria-label={`Show changes in ${title}`} aria-expanded={open} aria-controls={open ? `${id}-in` : undefined} onClick={onOpen}><Icon name="next" /></button>}</span></div>
    {open && <div id={`${id}-in`} className="wb-opened">{children}</div>}</div>;
}

/** Two values of each of several fields, beside each other. On a phone they are under each other, each with its head. */
export function Both({ label, head, rows }: {
  /** What the table is about, for someone who can’t see it. */
  label: string; head: [string, string];
  rows: { /** Needed when rows can come and go, so that the keyboard and what is open stay with their row. */ key?: string; name: string; was: React.ReactNode; now: React.ReactNode; tick?: Omit<TickProps, 'name' | 'id' | 'about'>; caution?: React.ReactNode; tone?: 'caution' | 'stop' | 'help'; more?: React.ReactNode }[];
}) {
  const id = useId(), more = rows.some(r => r.more);
  // The roles are written out because a phone lays the table out as blocks, and a browser then forgets that it is one.
  return <table className="wb-both" role="table" aria-label={label}><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Field</th>{head.map(h => <th key={h} role="columnheader" scope="col">{h}</th>)}{more && <th role="columnheader" scope="col"><span className="wb-vh">More</span></th>}</tr></thead>
    <tbody role="rowgroup">{rows.map((r, n) => { const wrong = `${id}-${r.key ?? n}`; return <tr key={wrong} role="row" data-row={r.key}>
      <th role="rowheader" scope="row" aria-labelledby={`${wrong}-name`}><div>{r.tick && <Tick {...r.tick} name={r.name} id={`${wrong}-tick`} about={r.caution ? wrong : undefined} />}<span><label id={`${wrong}-name`} htmlFor={r.tick && `${wrong}-tick`}>{r.name}</label> <Caution id={wrong} about={r.name} tone={r.tone}>{r.caution}</Caution></span></div></th>
      <td role="cell" data-head={head[0]}>{r.was}</td><td role="cell" data-head={head[1]}>{r.now}</td>{more && <td role="cell">{r.more}</td>}</tr>; })}</tbody></table>;
}

/** In place of a list with nothing in it: what it is for, and how to begin. `spot` is the drawing for what would be here, and `whole` says that this fills the page, so that a worker can stand there. Trouble has neither: `away` keeps the worker’s room, so that nothing moves, while something beside this can’t be read or can be deleted. */
export const Empty = ({ title, spot, whole, away, children, action }: { title: string; spot?: SpotName | undefined; whole?: boolean; away?: boolean; children?: React.ReactNode; action?: React.ReactNode }) =>
  <div className="wb-empty">{spot && (whole && WORKERS[spot] ? <Worker name={WORKERS[spot]} away={away} /> : <Spot name={spot} />)}<h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;

/**
 * For a few fields to begin something, or for what can’t be undone. The browser keeps the keyboard inside, and gives it back
 * to what opened it. Escape and Cancel both call `onClose`. Its own button says what it does.
 */
export function Dialog({ title, detail, onClose, busy, children }: { title: string; detail?: React.ReactNode; onClose(): void; /** While something can’t be stopped, Escape does nothing. */ busy?: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), id = useId();
  useLayoutEffect(() => { const d = box.current!, from = document.activeElement; if (!d.open) d.showModal(); return () => { d.close(); if (from instanceof HTMLElement && from.isConnected) from.focus(); }; }, []);
  // A browser lets a page refuse Escape only once, so while busy the key itself is stopped. If it closes some other way, it comes back or says so.
  return <dialog ref={box} className="wb-dialog" aria-labelledby={id} aria-describedby={detail ? `${id}-more` : undefined}
    onKeyDown={e => { if (busy && e.key === 'Escape') e.preventDefault(); }}
    onCancel={e => { if (e.target !== e.currentTarget) return; e.preventDefault(); if (!busy) onClose(); }}
    onClose={e => { if (e.target !== e.currentTarget || e.currentTarget.open) return; if (busy) e.currentTarget.showModal(); else onClose(); }}>
    <h2 id={id}>{title}</h2>{detail && <p id={`${id}-more`}>{detail}</p>}{children}</dialog>;
}

export interface MoreItem { label: string; onSelect(): void; disabled?: boolean; /** For what takes something away. */ stop?: boolean }
/** The rest of what can be done with one thing. `label` names that thing, as in “More for Visit”. */
export function More({ label, items, text, word, about }: { label: string; items: MoreItem[]; /** A quiet line or two above them, read out with them, such as who changed this last. */ about?: React.ReactNode; /** Words on the button, in place of the three dots. */ text?: string; /** For a button in a sentence. */ word?: boolean }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null), id = useId();
  const all = () => [...box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  const shut = () => { setOpen(false); button.current?.focus(); };
  useAbove(open, button, box, 'end', byKey => {
    if (byKey) return shut();
    setOpen(false);
    // Someone who only looked at another window comes back to where they were. One who pressed the page being edited stays there.
    setTimeout(() => { if (!document.hasFocus() && document.activeElement === document.body) button.current?.focus(); });
  });
  useLayoutEffect(() => { if (open) all()[0]?.focus(); }, [open]);
  const keys = (e: React.KeyboardEvent) => {
    const now = all(), at = now.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: now.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); now[(to + now.length) % now.length]?.focus(); }
  };
  return <span className="wb-more"><button ref={button} type="button" className={word ? 'wb-link' : text ? 'wb-button' : 'wb-square'} data-quiet={text && !word ? '' : undefined} aria-label={text ? undefined : `More for ${label}`} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(o => !o)}>{text ?? <Icon name="more" />}</button>
    {open && <div ref={box} id={id} popover="manual" className="wb-pop" role="group" aria-label={label} aria-describedby={about ? `${id}-about` : undefined} onKeyDown={keys} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== button.current) setOpen(false); }}>
      {about && <p id={`${id}-about`}>{about}</p>}{items.map((i, n) => <button key={`${n} ${i.label}`} type="button" disabled={i.disabled} data-stop={i.stop ? '' : undefined} onClick={() => { shut(); i.onSelect(); }}>{i.label}</button>)}</div>}</span>;
}
