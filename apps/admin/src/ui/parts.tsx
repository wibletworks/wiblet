import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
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

/**
 * Beside the one thing that needs attention: what is wrong and what it stops. `caution` is for something still missing, which is
 * saved all the same. `stop` is for something refused. Point the control at `id` with `aria-describedby`. It isn’t announced by
 * itself, because it can come and go while someone types: a host that must interrupt puts it in an alert.
 */
export const Caution = ({ tone = 'caution', id, children, action }: { tone?: 'caution' | 'stop'; id?: string; children: React.ReactNode; action?: React.ReactNode }) =>
  <div className="wb-caution" data-tone={tone}><Icon name="caution" /><p id={id}>{children}</p>{action}</div>;

/** Ways to see less of a list. Each has its own address. */
export const Filters = ({ label, items }: { label: string; items: { label: string; href: string; count?: number; current?: boolean }[] }) =>
  <nav className="wb-filters" aria-label={label}>{items.map(i => <a key={i.href} href={i.href} aria-current={i.current ? 'page' : undefined}>{i.label}{i.count !== undefined && <span>{i.count}</span>}</a>)}</nav>;

/** A list of `Row`s. With a label it is a group, and several can follow each other. */
export function Rows({ label, count, children }: { label?: string; count?: number; children: React.ReactNode }) {
  const id = useId();
  return <div className="wb-group">{label && <h2 id={id}>{label}{count !== undefined && <span> {count}</span>}</h2>}<ul className="wb-rows" aria-labelledby={label ? id : undefined}>{children}</ul></div>;
}

/** One thing in a list. All of it opens `href`, except `actions`. */
export function Row({ title, detail, href, picture, icon, status, end, actions, level = 0 }: {
  title: string; detail?: React.ReactNode; href?: string;
  picture?: string; icon?: IconName;
  status?: React.ReactNode; end?: React.ReactNode;
  /** Buttons for this row. Each names it, as in “Remove Visit”. */
  actions?: React.ReactNode;
  /** How deep it sits under the rows above. */
  level?: number;
}) {
  const inside = <>{picture ? <img className="wb-pic" src={picture} alt="" /> : icon && <span className="wb-pic"><Icon name={icon} /></span>}
    <span className="wb-what"><b>{title}</b>{detail && <small>{detail}</small>}</span>{status}{end && <small className="wb-end">{end}</small>}</>;
  return <li className="wb-row" style={level ? { paddingInlineStart: 12 + level * 24 } : undefined}>{href ? <a href={href}>{inside}</a> : <div>{inside}</div>}{actions && <span className="wb-acts">{actions}</span>}</li>;
}

/** Choices that belong together. */
export function Card({ title, detail, children }: { title?: string; detail?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  return <section className="wb-set" aria-labelledby={title ? id : undefined}>{title && <h2 id={id}>{title}</h2>}{detail && <p>{detail}</p>}<div className="wb-card">{children}</div></section>;
}

/** One choice in a `Card`: its name, what it does, and its control. A control takes the two IDs, so that it is read out with both. */
export function SettingRow({ title, detail, children }: { title: string; detail?: React.ReactNode; children?: React.ReactNode | ((ids: { 'aria-labelledby': string; 'aria-describedby'?: string }) => React.ReactNode) }) {
  const id = useId();
  return <div className="wb-setting"><div><b id={id}>{title}</b>{detail && <small id={`${id}-more`}>{detail}</small>}</div>
    {children !== undefined && <div className="wb-control">{typeof children === 'function' ? children({ 'aria-labelledby': id, ...(detail ? { 'aria-describedby': `${id}-more` } : {}) }) : children}</div>}</div>;
}

/** In place of a list with nothing in it: what it is for, and how to begin. */
export const Empty = ({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) =>
  <div className="wb-empty"><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;

/**
 * For a few fields to begin something, or for what can’t be undone. The browser keeps the keyboard inside, and gives it back
 * to what opened it. Escape and Cancel both call `onClose`. Its own button says what it does.
 */
export function Dialog({ title, detail, onClose, busy, children }: { title: string; detail?: React.ReactNode; onClose(): void; /** While something can’t be stopped, Escape does nothing. */ busy?: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), id = useId();
  useLayoutEffect(() => { const d = box.current!, from = document.activeElement; if (!d.open) d.showModal(); return () => { d.close(); if (from instanceof HTMLElement && from.isConnected) from.focus(); }; }, []);
  return <dialog ref={box} className="wb-dialog" aria-labelledby={id} aria-describedby={detail ? `${id}-more` : undefined}
    onCancel={e => { if (e.target !== e.currentTarget) return; e.preventDefault(); if (!busy) onClose(); }}>
    <h2 id={id}>{title}</h2>{detail && <p id={`${id}-more`}>{detail}</p>}{children}</dialog>;
}

export interface MoreItem { label: string; onSelect(): void; disabled?: boolean; /** For what takes something away. */ stop?: boolean }
/** The rest of what can be done with one thing. `label` names that thing, as in “More for Visit”. */
export function More({ label, items, text }: { label: string; items: MoreItem[]; /** Words on the button, in place of the three dots. */ text?: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null), id = useId();
  const all = () => [...box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  useLayoutEffect(() => {
    if (!open) return;
    const el = box.current!;
    el.showPopover();
    const place = () => {
      const a = button.current!.getBoundingClientRect(), p = el.getBoundingClientRect();
      el.style.left = `${Math.max(8, Math.min(a.right - p.width, innerWidth - p.width - 8))}px`;
      el.style.top = `${Math.max(8, a.bottom + 4 + p.height <= innerHeight ? a.bottom + 4 : a.top - p.height - 4)}px`;
    };
    place(); all()[0]?.focus();
    addEventListener('scroll', place, true); addEventListener('resize', place);
    return () => { removeEventListener('scroll', place, true); removeEventListener('resize', place); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current!.contains(e.target as Node) && !button.current!.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', outside);
    return () => removeEventListener('pointerdown', outside);
  }, [open]);
  const shut = () => { setOpen(false); button.current?.focus(); };
  const keys = (e: React.KeyboardEvent) => {
    const now = all(), at = now.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: now.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); now[(to + now.length) % now.length]?.focus(); }
    // It is inside whatever screen opened it, and Escape is for this alone.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); }
  };
  return <span className="wb-more"><button ref={button} type="button" className={text ? 'wb-button' : 'wb-square'} data-quiet={text ? '' : undefined} aria-label={text ? undefined : `More for ${label}`} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(o => !o)}>{text ?? <Icon name="more" />}</button>
    {open && <div ref={box} id={id} popover="manual" className="wb-pop" role="group" aria-label={label} onKeyDown={keys} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== button.current) setOpen(false); }}>
      {items.map(i => <button key={i.label} type="button" disabled={i.disabled} data-stop={i.stop ? '' : undefined} onClick={() => { shut(); i.onSelect(); }}>{i.label}</button>)}</div>}</span>;
}
