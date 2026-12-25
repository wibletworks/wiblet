import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Field, MenuItem } from '../contracts.ts';
import { isAddress, isColour, itemFault, itemIssue, itemsOf, MOST_ITEMS, tidyAddress, tidyColour } from '../pages.ts';
import { FieldToolsContext, type ControlProps, type FieldTools } from './field-tools.ts';
import { Icon } from './icons.tsx';
import { FilmValue } from './MediaValue.tsx';
import { Caution } from './parts.tsx';

/** Whether a field has a control here. The fields of an entry of the site’s own have theirs in the sheet. */
export const hasSiteValue = (field: Field, tools: FieldTools) => !!tools.controls[field.id] || ['address', 'option', 'colour', 'menu', 'video'].includes(field.type);
export function SiteValue(p: ControlProps) {
  const Own = useContext(FieldToolsContext).controls[p.field.id];
  return Own ? <Own {...p} /> : p.field.type === 'option' ? <OptionValue {...p} field={p.field} /> : p.field.type === 'colour' ? <ColourValue {...p} /> : p.field.type === 'menu' ? <MenuValue {...p} /> : p.field.type === 'video' ? <FilmValue {...p} /> : <AddressValue {...p} />;
}

/** Text that becomes a value once it is right. It is kept as it was typed until then, and never saved half-typed. Why it isn’t right goes to the sign beside the field. */
function useText({ value, typed, finish: use, hold, onWrong }: ControlProps, tidy: (text: string) => string, issue: (text: string) => string | null) {
  const stored = typeof value === 'string' ? value : '', text = typed ?? stored, [left, setLeft] = useState(typed !== undefined);
  const type = (next: string) => { setLeft(false); hold(next === stored ? null : next); };
  /** True when it was taken. */
  const finish = (): boolean => { const meant = tidy(text); setLeft(true); if (issue(meant)) return false; if (typed !== undefined) use(meant || null); return true; };
  const wrong = left && typed !== undefined ? issue(tidy(text)) : null, tell = useRef(onWrong);
  tell.current = onWrong;
  useEffect(() => { tell.current(wrong); }, [wrong]);
  useEffect(() => () => tell.current(null), []);
  return { text, type, finish, wrong };
}

function AddressValue(p: ControlProps) {
  const { onEmpty } = useContext(FieldToolsContext), { field, locked, common } = p;
  const { text, type, finish, wrong } = useText(p, tidyAddress, t => t === '' || isAddress(t) ? null : 'Use letters, digits and dashes, as in /find-us.');
  const done = () => { if (locked) return; if (!text.trim() && p.value && onEmpty) { p.hold(null); return onEmpty(field.id); } finish(); };
  return <input {...common} data-focus="" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode="url" placeholder="Off the site" readOnly={locked} value={text} aria-invalid={wrong ? true : undefined}
    onChange={e => type(e.currentTarget.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); done(); } else common.onKeyDown(e); }} />;
}

function OptionValue({ field, value, locked, common, set }: ControlProps & { field: Field & { type: 'option' } }) {
  const known = field.of.some(o => o.value === value);
  return <select {...common} data-focus="" disabled={locked} value={String(value ?? '')} onChange={e => set(e.currentTarget.value || null)}>
    {!known && <option value={String(value ?? '')}>{value ? 'No longer offered' : 'Choose'}</option>}
    {field.of.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
}

function ColourValue(p: ControlProps) {
  const { field, value, locked, common } = p, now = typeof value === 'string' && isColour(value) ? value : null;
  /** What was there when the browser’s own window opened, or what was last picked in it. */
  const begun = useRef(value);
  const { text, type, finish, wrong } = useText(p, t => t.trim() === '' ? '' : tidyColour(t) ?? t, t => t === '' || isColour(t) ? null : 'Write a colour as # and six letters or digits, as in #1d2526.');
  return <span className="wb-with"><input type="color" aria-label={`Choose ${field.label}`} disabled={locked} value={now ?? '#808080'} data-none={now ? undefined : ''} onClick={() => { begun.current = value; }}
    onChange={e => { const picked = e.currentTarget.value; p.finish(picked, begun.current); begun.current = picked; }} />
    <input {...common} data-focus="" type="text" autoComplete="off" spellCheck={false} placeholder="Not set" readOnly={locked} value={text} aria-invalid={wrong ? true : undefined}
      onChange={e => type(e.currentTarget.value)} onBlur={() => { if (!locked) finish(); }} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!locked) finish(); } else common.onKeyDown(e); }} /></span>;
}

const ELSEWHERE = '#address';
/** The items of a menu, in order. While one is unfinished the whole list is kept as it is here, and the draft keeps the last one that was right. */
function MenuValue({ value, locked, typed, common, finish, hold }: ControlProps) {
  const { targets, unread } = useContext(FieldToolsContext), id = useId(), list = useRef<HTMLOListElement>(null), empty = useRef<HTMLButtonElement>(null);
  const items = typed === undefined ? itemsOf(value) : itemsOf(parsed(typed));
  /** Which item and which of its controls gets the keyboard once the list is drawn again. */
  const next = useRef<{ at: number; what: string } | null>(null), [said, setSaid] = useState(''), /** The item someone is in the middle of. */ [writing, setWriting] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!next.current) return;
    const { at, what } = next.current, row = list.current?.children[at];
    next.current = null;
    const to = [what, 'up', 'down', 'label'].map(w => row?.querySelector<HTMLElement>(`[data-what="${w}"]:not(:disabled)`)).find(e => e) ?? empty.current;
    to?.focus();
  });
  const change = (now: MenuItem[]) => { if (now.some(itemIssue)) hold(JSON.stringify(now)); else finish(now as { label: string; entry: string }[]); };
  const put = (at: number, item: MenuItem) => { setWriting(at); change(items.map((was, n) => n === at ? item : was)); };
  const move = (at: number, by: -1 | 1) => { const now = [...items]; now.splice(at + by, 0, ...now.splice(at, 1)); next.current = { at: at + by, what: by < 0 ? 'up' : 'down' }; setWriting(null); setSaid(`${items[at]!.label || 'This item'} is now ${at + by + 1} of ${items.length}.`); change(now); };
  const remove = (at: number) => { next.current = { at: Math.min(at, items.length - 2), what: 'remove' }; setWriting(null); setSaid(`${items[at]!.label || 'The item'} is out of the menu.`); change(items.filter((_, n) => n !== at)); };
  const nameOf = (entry: string) => targets.flatMap(g => g.of).find(t => t.value === entry)?.label;
  return <div className="wb-items" onKeyDown={e => { if (e.key === 'Escape') common.onKeyDown(e); }}>
    {items.length > 0 && <ol ref={list} aria-labelledby={common['aria-labelledby']}>{items.map((item, n) => {
      const name = item.label || `Item ${n + 1}`, wrong = writing === n ? null : itemIssue(item), at = wrong && itemFault(item), wrongId = `${id}-${n}`, known = !('entry' in item) || !item.entry || nameOf(item.entry) !== undefined;
      // Nothing is said of an item while someone is still writing it. Coming back to it to read why isn’t writing.
      return <li key={n} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setWriting(was => was === n ? null : was); }}>
        <input data-what="label" {...(n ? {} : { 'data-focus': '' })} type="text" aria-label={`What item ${n + 1} says`} aria-describedby={at === 'label' ? wrongId : undefined} placeholder="What it says" readOnly={locked} value={item.label} onChange={e => put(n, { ...item, label: e.currentTarget.value })} />
        <span className="wb-order"><Caution id={wrongId} about={name} tone="stop">{wrong && `${wrong} The menu isn’t saved until then.`}</Caution>
          <button type="button" className="wb-square" data-what="up" aria-label={`Move ${name} up`} disabled={locked || n === 0} onClick={() => move(n, -1)}><Icon name="down" /></button>
          <button type="button" className="wb-square" data-what="down" aria-label={`Move ${name} down`} disabled={locked || n === items.length - 1} onClick={() => move(n, 1)}><Icon name="down" /></button>
          <button type="button" className="wb-square" data-what="remove" aria-label={`Remove ${name}`} disabled={locked} onClick={() => remove(n)}><Icon name="remove" /></button></span>
        <select data-what="where" aria-label={`Where ${name} goes`} aria-describedby={at === 'where' ? wrongId : undefined} disabled={locked} value={'entry' in item ? item.entry : ELSEWHERE} onChange={e => {
          const to = e.currentTarget.value;
          put(n, to === ELSEWHERE ? { label: item.label, href: '' } : { label: item.label || nameOf(to) || '', entry: to });
        }}>
          {'entry' in item && !item.entry && <option value="">Choose a page</option>}
          {!known && <option value={(item as { entry: string }).entry}>{unread ? 'Can’t show it now' : 'A page you can’t see'}</option>}
          {targets.map(g => <optgroup key={g.label} label={g.label}>{g.of.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</optgroup>)}
          <option value={ELSEWHERE}>Another address…</option></select>
        {'href' in item && <input data-what="href" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label={`Address of ${name}`} aria-describedby={at === 'href' ? wrongId : undefined} placeholder="https://" readOnly={locked} value={item.href} onChange={e => put(n, { label: item.label, href: e.currentTarget.value.trim() })} />}
      </li>;
    })}</ol>}
    {!items.length && <p>Nothing in this menu yet.</p>}
    {!locked && <button ref={empty} type="button" className="wb-button" {...(items.length ? {} : { 'data-focus': '' })} disabled={items.length >= MOST_ITEMS} onClick={() => { next.current = { at: items.length, what: 'label' }; setSaid(''); setWriting(items.length); change([...items, { label: '', entry: '' }]); }}><Icon name="add" />Add an item</button>}
    <p className="wb-vh" role="status">{said}</p>
  </div>;
}
const parsed = (text: string) => { try { return JSON.parse(text); } catch { return null; } };
