import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { addDays, addMonths, formatDate, isDate, monthGrid, monthName, parseDate, today, weekday } from '../dates.ts';
import { CalendarIcon, NextIcon, PreviousIcon } from './icons.tsx';

export interface DateFieldProps {
  label: string;
  labelId: string;
  value: string;
  /** Other end of a range, shaded in the calendar. */
  other?: string;
  order?: 'dmy' | 'mdy';
  disabled?: boolean;
  /** Shown and copyable, but not to be changed. What was typed before stays. */
  readOnly?: boolean;
  describedBy?: string;
  onCommit(iso: string): void;
  /** Unfinished text from before, restored when the control is built again. */
  typed?: string | undefined;
  /** Someone is typing it in another box, so this one shows what they type. */
  follows?: boolean;
  /** Text in the box that isn’t the stored value, or null when there is none. */
  onHold(text: string | null): void;
  onLeave?(): void;
  /** Takes why the text can’t be used, or null, to show beside the field’s name. Then it is only read out here, and nothing under the field moves. */
  onWrong?: ((why: string | null) => void) | undefined;
}

export function DateField({ label, labelId, value, other, order = 'dmy', disabled, readOnly, describedBy, typed, follows = false, onCommit, onHold, onLeave, onWrong }: DateFieldProps) {
  const [text, setText] = useState<string | null>(typed ?? null);
  const [calendar, setCalendar] = useState(false);
  const followed = useRef(follows);
  // Once more when that is over, for what became of it.
  useLayoutEffect(() => { if (follows || followed.current) setText(typed ?? null); followed.current = follows; }, [follows, typed]);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const near = isDate(value) ? value : today();
  const parsed = text === null ? null : text.trim() === '' && value === '' ? null : parseDate(text, { near, order });

  const type = (next: string | null) => { setText(next); onHold(next === formatDate(value) ? null : next); };
  /** The value first: whoever keeps it has to know that it comes from what was typed. */
  const commit = (iso: string) => { if (iso !== value) onCommit(iso); type(null); };
  const finish = () => {
    if (text === null || readOnly) return;
    if (text === formatDate(value)) type(null);
    else if (parsed?.ok) commit(parsed.iso);
  };
  // select() also takes the keyboard in Chromium, so leave it alone once the person has moved on.
  const reselect = () => requestAnimationFrame(() => { if (document.activeElement === input.current) input.current?.select(); });
  const failed = parsed && !parsed.ok ? parsed : null;
  const [left, setLeft] = useState(false);
  const problem = failed && left ? `${failed.reason} Still ${formatDate(value) || 'empty'}.` : null;
  const tell = useRef(onWrong);
  tell.current = onWrong;
  useEffect(() => { tell.current?.(problem); }, [problem]);
  useEffect(() => () => tell.current?.(null), []);

  return (
    <div className="wb-date" ref={box}>
      <input
        ref={input} data-focus="" type="text" autoComplete="off" spellCheck={false} disabled={disabled} readOnly={readOnly}
        aria-labelledby={labelId} aria-invalid={problem ? true : undefined}
        aria-describedby={[!(problem && onWrong) && hintId, describedBy].filter(Boolean).join(' ')}
        value={text ?? formatDate(value)}
        onFocus={e => { setLeft(false); e.currentTarget.select(); }}
        onChange={e => type(e.currentTarget.value)}
        onBlur={() => { setLeft(true); finish(); }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') {
            e.preventDefault(); setLeft(true); finish();
            reselect();
          } else if (e.key === 'ArrowDown') { e.preventDefault(); if (!readOnly) setCalendar(true); }
          else if (e.key === 'Escape') {
            e.preventDefault(); e.stopPropagation();
            if (text !== null && !readOnly) { type(null); reselect(); } else onLeave?.();
          }
        }}
      />
      <button type="button" className="wb-square" disabled={disabled || readOnly} aria-label={`Choose ${label} from a calendar`}
        aria-haspopup="dialog" aria-expanded={calendar} onClick={() => setCalendar(c => !c)}><CalendarIcon /></button>
      <p className={onWrong ? 'wb-vh' : problem ? 'wb-hint wb-problem' : 'wb-hint'} id={hintId} role={problem ? 'alert' : undefined}>
        {problem ?? (parsed?.ok && !readOnly ? `${formatDate(parsed.iso)}. Enter to use it.` : '')}
      </p>
      {calendar && !readOnly && <Calendar label={label} value={parsed?.ok ? parsed.iso : near} other={other} anchor={box}
        onClose={() => { setCalendar(false); input.current?.focus(); }}
        onDismiss={() => setCalendar(false)}
        onPick={iso => { setCalendar(false); commit(iso); input.current?.focus(); }} />}
    </div>
  );
}

interface CalendarProps {
  label: string; value: string; other: string | undefined; anchor: React.RefObject<HTMLElement | null>;
  onPick(iso: string): void; onClose(): void; onDismiss(): void;
}

function Calendar({ label, value, other, anchor, onPick, onClose, onDismiss }: CalendarProps) {
  const [day, setDay] = useState(value);
  const panel = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLTableElement>(null);
  const titleId = useId();
  const moveFocus = useRef(true);
  const [low, high] = [value, other ?? value].sort() as [string, string];

  useLayoutEffect(() => {
    const el = panel.current!;
    el.showPopover?.();
    const place = () => {
      const a = anchor.current!.getBoundingClientRect(), p = el.getBoundingClientRect();
      const below = a.bottom + 4 + p.height <= innerHeight;
      el.style.left = `${Math.max(8, Math.min(a.left, innerWidth - p.width - 8))}px`;
      el.style.top = `${Math.max(8, below ? a.bottom + 4 : a.top - p.height - 4)}px`;
    };
    place();
    addEventListener('scroll', place, true); addEventListener('resize', place);
    return () => { removeEventListener('scroll', place, true); removeEventListener('resize', place); };
  }, [anchor]);
  useEffect(() => {
    if (moveFocus.current) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    moveFocus.current = true;
  }, [day]);
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!anchor.current!.contains(e.target as Node)) onDismiss(); };
    addEventListener('pointerdown', outside); addEventListener('blur', onDismiss);
    return () => { removeEventListener('pointerdown', outside); removeEventListener('blur', onDismiss); };
  });

  const page = (months: number) => { moveFocus.current = false; setDay(d => addMonths(d, months)); };
  const keys = (e: React.KeyboardEvent) => {
    const weekStart = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
    const next: { [key: string]: () => string } = {
      ArrowLeft: () => addDays(day, -1), ArrowRight: () => addDays(day, 1), ArrowUp: () => addDays(day, -7), ArrowDown: () => addDays(day, 7),
      Home: () => addDays(day, -weekStart), End: () => addDays(day, 6 - weekStart),
      PageUp: () => addMonths(day, e.shiftKey ? -12 : -1), PageDown: () => addMonths(day, e.shiftKey ? 12 : 1),
    };
    if (next[e.key]) { e.preventDefault(); setDay(next[e.key]!()); }
  };
  return (
    <div ref={panel} popover="manual" className="wb-calendar" role="dialog" aria-labelledby={titleId}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}
      onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) onDismiss(); }}>
      <div className="wb-calendar-head">
        <h3 id={titleId} aria-live="polite">{label}: {monthName(day)}</h3>
        <button type="button" className="wb-square" aria-label="Previous month" onClick={() => page(-1)}><PreviousIcon /></button>
        <button type="button" className="wb-square" aria-label="Next month" onClick={() => page(1)}><NextIcon /></button>
      </div>
      <table ref={grid} role="grid" aria-labelledby={titleId} onKeyDown={keys}>
        <thead><tr>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <th key={d} scope="col">{d}</th>)}</tr></thead>
        <tbody>{monthGrid(day).map(week => (
          <tr key={week[0]}>{week.map(d => (
            <td key={d} aria-selected={d === value} data-range={other && d >= low && d <= high ? '' : undefined} data-outside={d.slice(0, 7) !== day.slice(0, 7) ? '' : undefined}>
              <button type="button" tabIndex={d === day ? 0 : -1} aria-label={`${weekday(d)} ${formatDate(d).slice(4)}`} onClick={() => onPick(d)}>{Number(d.slice(8))}</button>
            </td>))}</tr>))}
        </tbody>
      </table>
    </div>
  );
}
