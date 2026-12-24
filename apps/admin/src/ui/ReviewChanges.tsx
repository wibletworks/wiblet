import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { RecordSchema, RecoveryStore } from '../contracts.ts';
import { withFields, withNames } from '../choice-lists.ts';
import { carry, compose, keyOf, type ComposeInput, type Pick } from '../compose.ts';
import type { Change, Comparison, Difference, FreezeRequest, ReleaseGateway } from '../release-contracts.ts';
import { DateField } from './DateField.tsx';
import { entryName, valueName } from '../release-status.ts';
import { showValue } from '../values.ts';

export interface ReviewChangesProps {
  recordId: string;
  destinationId: string;
  schema: RecordSchema;
  gateway: ReleaseGateway;
  /** Changes to tick at the start. Usually one field, or the contents of a copy being rebuilt. */
  initial: { recordId: string; fieldId: string; value?: Change['value'] }[];
  /** The page design of a copy being rebuilt. */
  initialDesign?: string | undefined;
  unsettled: ComposeInput['unsettled'];
  /** Changes whenever the draft is saved, so the comparison is read again. */
  draftRevision: number;
  back: { label: string; href: string };
  onFrozen(candidateId: string): void;
  /** Remembers a request whose answer never came, so coming back asks about it instead of making a second copy. */
  recovery?: RecoveryStore;
  newId?: () => string;
}

/** All a notice needs once access has ended: which field, and nothing it said. */
const named = (d: { recordId: string; fieldId: string }) => ({ recordId: d.recordId, fieldId: d.fieldId, recordTitle: '' });
const NOT_MADE = { text: 'The copy wasn’t made. You can try again.' };

export function ReviewChanges(p: ReviewChangesProps) {
  const { gateway, recordId, destinationId } = p;
  const [comparison, setComparison] = useState<Comparison | null>(null);
  /** Why the last request didn’t go through. Kept apart from `stale`, so a refresh can’t wipe it. */
  const [trouble, setTrouble] = useState<{ text: string; quoted?: boolean } | null>(null);
  /** Times access has ended. The server’s own reason (`quoted`) can repeat the draft, so it never outlasts the access it was given under. */
  const ended = useRef(0);
  /** Why what is shown may be old. Nothing is sent while this is set. */
  const [stale, setStale] = useState<{ why: 'no-answer' | 'no-access'; again: number; silent: boolean } | null>(null);
  /** How often someone has asked again while waiting. What they are told must differ each time, or a screen reader says nothing. */
  const [trying, setTrying] = useState(0);
  /** The latest comparison hasn’t answered, so what is shown may be old. Nothing is sent from it meanwhile. */
  const [waiting, setWaiting] = useState(true);
  const asked = useRef(0), pressed = useRef(false);
  /** The latest question that got a real answer, and the latest one already out when access was last refused. */
  const answered = useRef(0), refusedAt = useRef(0);
  const [picks, setPicks] = useState<{ [key: string]: Pick } | null>(null);
  const [typing, setTyping] = useState<{ [key: string]: boolean }>({});
  /** Rows whose tick came off because the draft changed under it. */
  const [unticked, setUnticked] = useState<{ recordId: string; fieldId: string; recordTitle: string; kind?: string | undefined }[]>([]);
  /** Asked for on arrival, but the draft and the destination have the same value. */
  const [missing, setMissing] = useState<{ recordId: string; fieldId: string }[]>([]);
  const seen = useRef<Comparison | null>(null);
  const begun = useRef(false);
  const now = useRef({ picks, typing, unticked });
  now.current = { picks, typing, unticked };
  const [note, setNote] = useState('');
  /** The design someone chose to include. A still newer one isn’t covered by that. */
  const [design, setDesign] = useState<string | null>(p.initialDesign ?? null);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState<string | null>(null);
  const noteId = useId(), problemsId = useId(), designId = useId();
  const initial = useRef(p.initial);
  const here = useRef(true);
  const key = `${destinationId}:${recordId}`;
  const forget = () => { try { p.recovery?.clear(key); } catch { /* Asking about it again is harmless. */ } };

  const compare = useCallback(async (): Promise<void> => {
    const turn = ++asked.current;
    setWaiting(true);
    const next = await gateway.compare({ recordId, destinationId }).catch(() => undefined);
    const latest = turn === asked.current;
    // A later question is out, so this answer is old. A denial still counts, unless a later question has been answered.
    if (!latest && (next !== null || turn < answered.current)) return;
    // Asked before access was refused, so it may show what they could see then. Ask afresh.
    if (next && turn <= refusedAt.current) return compare();
    if (next !== undefined) answered.current = turn;
    if (next === null) refusedAt.current = asked.current;
    const theirs = latest && pressed.current;
    if (latest) { pressed.current = false; setTrying(0); setWaiting(false); }
    if (next === null) { setComparison(null); setPicks(null); seen.current = null; setUnticked(u => u.map(named)); ended.current++; setTrouble(t => t?.quoted ? NOT_MADE : t); }
    if (!next) {
      return setStale(was => {
        // Getting no answer doesn’t give access back. Only a list does.
        const why = next === null || was?.why === 'no-access' ? 'no-access' : 'no-answer';
        return was?.why === why ? { why, again: was.again + Number(theirs), silent: theirs ? next === undefined : was.silent } : { why, again: 0, silent: next === undefined };
      });
    }
    setStale(null); setComparison(next);
    const before = seen.current;
    seen.current = next;
    setMissing(was => (before ? was : initial.current).filter(i => !next.differences.some(x => keyOf(x) === keyOf(i))));
    if (!before) {
      // First list, or access is back. A notice still applies only if there is something left to look at.
      setUnticked(next.differences.filter(d => now.current.unticked.some(u => keyOf(u) === keyOf(d))).map(d => ({ ...named(d), recordTitle: d.recordTitle, kind: d.kind })));
      // Only the first list ticks anything. Values may have changed while access was gone, and what was seen isn’t kept to compare.
      const first = !begun.current;
      begun.current = true;
      return setPicks(Object.fromEntries((first ? initial.current : []).flatMap(i => {
        const d = next.differences.find(x => keyOf(x) === keyOf(i));
        return d ? [[keyOf(d), { value: i.value === undefined ? d.draft : i.value }]] : [];
      })));
    }
    const carried = carry(before, next, now.current.picks ?? {}, now.current.typing);
    setPicks(carried.picks);
    if (carried.untick.length) setUnticked(u => [...u.filter(d => !carried.untick.some(x => keyOf(x) === keyOf(d))), ...carried.untick]);
  }, [gateway, recordId, destinationId]);
  useEffect(() => { void compare(); }, [compare, p.draftRevision]);
  const compareAgain = () => { pressed.current = true; setTrying(n => n + 1); void compare(); };
  const refused = stale?.why === 'no-access' && 'You can’t compare with this destination.';
  const why = trying ? [refused, 'Comparing again…', trying > 1 && `Asked ${trying} times.`].filter(Boolean).join(' ') : stale && [
    refused || 'Couldn’t compare with what is served now.',
    stale.again > 0 && `We tried again${stale.again > 1 ? ` ${stale.again} times` : ''} and ${stale.silent ? 'got no answer' : 'you still can’t'}.`,
  ].filter(Boolean).join(' ');

  // Answers nobody can time add and remove controls here. If one is removed while it has the keyboard, hand the keyboard to
  // its replacement (`data-keep`), or to where it led (`data-to`), or to the list. If they had moved on, leave them there.
  const root = useRef<HTMLDivElement>(null), held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const was = held.current;
    if (!was || was.isConnected) return;
    held.current = null;
    if (document.activeElement !== document.body) return;
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(selector);
    ((was.dataset.keep && find(`[data-keep="${was.dataset.keep}"]`)) || find(was.dataset.to ? '[data-sending]' : '.wb-heading') || find('.wb-loading'))?.focus();
  });
  const watch = {
    ref: root,
    onFocus: (e: React.FocusEvent<HTMLElement>) => { held.current = e.target; },
    // Switching windows also blurs, but the control is still the one they come back to.
    onBlur: (e: React.FocusEvent<HTMLElement>) => { if (document.activeElement !== e.target) held.current = null; },
  };

  const settle = async (operationId: string) => {
    setBusy(true);
    const r = await gateway.operation(operationId).catch(() => null);
    setBusy(false);
    if (!here.current) return; // Whoever left is asked again when they come back.
    if (r?.status === 'applied') { forget(); return p.onFrozen(r.candidateId); }
    if (r?.status === 'not-applied') { forget(); setLost(null); setTrouble(NOT_MADE); return void compare(); }
    setLost(operationId);
  };
  useEffect(() => {
    here.current = true;
    let kept: string | null = null;
    try { kept = p.recovery?.load(key) ?? null; } catch { /* Nothing to ask about. */ }
    if (kept) { setLost(kept); void settle(kept); }
    return () => { here.current = false; };
  }, []);

  const heading = <div className="wb-bar"><nav aria-label="Where you are"><a href={p.back.href}>{p.back.label}</a><span aria-hidden="true">/</span><h1>Review changes</h1></nav></div>;
  // Shown wherever the screen has got to: an open question matters more than the list.
  const to = comparison && picks ? 'sending' : undefined;
  const question = lost && <div className="wb-alert" role="alert"><p>The reply was lost, so the copy may or may not have been made.</p><button type="button" className="wb-button" data-keep="question" data-to={to} aria-disabled={busy} onClick={() => { if (!busy) void settle(lost); }}>Find out</button></div>;
  if (!comparison || !picks) return <div className="wb-release" {...watch}>{heading}<p className="wb-loading" role="status" tabIndex={-1}>{why ?? 'Comparing with what is served now…'} <button type="button" className="wb-button" data-keep="compare" onClick={compareAgain}>Try again</button></p>{busy && !lost && <p className="wb-alert" role="status">A copy was being made when access ended. It may still be made. We’re waiting for the answer.</p>}{trouble && <p className="wb-alert" role="alert">{trouble.text}</p>}{question}</div>;

  const place = comparison.destination.label, schema = withNames(withFields(p.schema, comparison.fields), comparison.names);
  const redesign = !!comparison.design && design === comparison.design.next;
  const { changes, leftOut, problems } = compose({ comparison, picks, schema, unsettled: p.unsettled, design: redesign });
  const unfinished = Object.entries(typing).some(([k, on]) => on && picks[k]);
  const label = (id: string) => schema.fields.find(f => f.id === id)?.label ?? id;
  /** Not in the draft, so nothing else here would mention them. One that is ticked says so itself. */
  const unsent = Object.keys(p.unsettled[recordId] ?? {}).filter(f => !picks[keyOf({ recordId, fieldId: f })]);
  const set = (key: string, pick: Pick | null) => { setTrouble(null); setUnticked(u => u.filter(d => keyOf(d) !== key)); setPicks(was => { const { [key]: _, ...rest } = was!; return pick ? { ...rest, [key]: pick } : rest; }); };
  const cannotSend = busy || waiting || !!stale || unfinished || problems.length > 0;
  const freeze = async () => {
    const request: FreezeRequest = { operationId: (p.newId ?? (() => crypto.randomUUID()))(), destinationId, expectedGeneration: comparison.serving.generation, changes, note, ...(redesign ? { design: design! } : {}) };
    try { p.recovery?.store(key, request.operationId); } catch { /* The server still has the operation. */ }
    const before = ended.current;
    setBusy(true); setTrouble(null);
    const r = await gateway.freeze(request).catch(() => null);
    if (!here.current) return;
    setBusy(false);
    if (!r) return settle(request.operationId);
    forget();
    if (r.status === 'frozen') return p.onFrozen(r.candidateId);
    if (r.status === 'denied') setTrouble({ text: 'You don’t have permission to prepare a release.' });
    else setTrouble(before === ended.current ? { text: r.message, quoted: true } : NOT_MADE);
    void compare(); // Either way what is shown may be old, or no longer theirs to see.
  };
  const records = [...new Set(comparison.differences.map(d => d.recordId))].sort((a, b) => Number(b === recordId) - Number(a === recordId));

  return (
    <div className="wb-release" {...watch}>
      {heading}
      <div className="wb-columns">
        <div className="wb-main">
          <h2 className="wb-heading" tabIndex={-1}>Choose what goes in</h2>
          <p className="wb-lede">This starts from what {place} serves now ({comparison.serving.releaseId}) and adds only what you tick. Everything else stays in the draft.</p>
          {unsent.length > 0 && <p className="wb-alert">{unsent.map(label).join(' and ')} {unsent.length === 1 ? 'has a change' : 'have changes'} that {unsent.length === 1 ? 'isn’t' : 'aren’t'} saved to the draft yet, so this list may not show {unsent.length === 1 ? 'it' : 'them'}.</p>}
          <div role="status">{unticked.length > 0 && <p className="wb-alert">These changed in the draft after you ticked them, so they were taken out: {unticked.map(d => valueName(d, label(d.fieldId))).join(', ')}. Look again and tick what should go.</p>}
            {missing.length > 0 && <p>{missing.map(m => label(m.fieldId)).join(' and ')} {missing.length === 1 ? 'has' : 'have'} nothing to send. The draft has the same value as {place}.</p>}</div>
          {comparison.design && <section aria-label="Page design"><h3>Page design</h3><ul className="wb-changes"><li data-picked={redesign ? '' : undefined}>
            <input id={designId} type="checkbox" checked={redesign} disabled={busy || !!lost} aria-describedby={`${designId}-help`} onChange={e => setDesign(e.currentTarget.checked ? comparison.design!.next : null)} />
            <div><label htmlFor={designId}>Use the new page design</label><p id={`${designId}-help`} className="wb-small">The site’s code has a newer design than the one {place} serves. Including it can change every page. Left out, this copy keeps the design {place} has.{p.initialDesign && p.initialDesign !== comparison.design.next ? ' It has changed again since the copy you started from.' : ''}</p></div></li></ul></section>}
          {!comparison.differences.length && <p>The draft is the same as what {place} serves.</p>}
          {records.map(id => {
            const rows = comparison.differences.filter(d => d.recordId === id);
            return <section key={id} aria-label={entryName(rows[0]!)}><h3>{entryName(rows[0]!)}</h3>{rows[0]!.kind && <p className="wb-small">Every page that shows this name changes with it.</p>}
              <ul className="wb-changes">{rows.map(d => <Row key={keyOf(d)} d={d} schema={schema} place={place} pick={picks[keyOf(d)] ?? null} set={x => set(keyOf(d), x)} disabled={busy || !!lost}
                problems={problems.filter(x => x.key === keyOf(d)).map(x => x.message)} onTyping={on => setTyping(t => ({ ...t, [keyOf(d)]: on }))} />)}</ul></section>;
          })}
        </div>
        <aside className="wb-rail" aria-label="This release">
          <section><h2>Going to {place}</h2>{changes.length || redesign ? <ul>{redesign && <li><strong>Page design</strong> new</li>}{changes.map(c => {
            const f = schema.fields.find(x => x.id === c.fieldId)!, d = comparison.differences.find(x => keyOf(x) === keyOf(c));
            return <li key={keyOf(c)}><strong>{d?.kind ? valueName(d, label(c.fieldId)) : label(c.fieldId)}</strong> {f.type === 'long-text' ? 'rewritten' : showValue(f, c.value)}</li>;
          })}</ul> : <p>Nothing yet.</p>}</section>
          <section><h2>Staying in the draft</h2>{leftOut.length ? <ul>{leftOut.map(d => <li key={keyOf(d)}>{valueName(d, label(d.fieldId))}{d.changedBy && <span> by {d.changedBy}</span>}</li>)}</ul> : <p>Nothing. Every difference is going in.</p>}</section>
          <section data-sending="" tabIndex={-1} aria-label="Send for approval">
            <label htmlFor={noteId}>Note for the reviewer (optional)</label>
            <textarea id={noteId} value={note} onChange={e => setNote(e.currentTarget.value)} />
            {stale && <div className="wb-alert" role="alert"><p>{why} This list may be out of date.</p><button type="button" className="wb-button" data-keep="compare" data-to="sending" onClick={compareAgain}>Compare again</button></div>}
            {trouble && <p className="wb-alert" role="alert">{trouble.text}</p>}
            {lost ? question
              : <button type="button" className="wb-button wb-block" data-main="" data-to="sending" aria-disabled={cannotSend} aria-describedby={problemsId} onClick={() => { if (!cannotSend) void freeze(); }}>
                {busy ? 'Making a fixed copy…' : `Send ${changes.length + Number(redesign) === 1 ? '1 change' : `${changes.length + Number(redesign)} changes`} for approval`}</button>}
            <p id={problemsId} className="wb-small">{waiting ? 'Reading the list again before anything else is sent…' : unfinished ? 'Finish the date you’re typing first.' : problems[0]?.message ?? `This makes a fixed copy built on ${comparison.serving.releaseId}. Nothing is published.`}</p>
            {/* Last, so that Send doesn’t move when this comes and goes. The out-of-date alert above still moves it, but holds it off too. */}
            <div role="status">{trying > 0 && !stale && <p>{why}</p>}</div>
            {waiting && !stale && <button type="button" className="wb-button" data-keep="compare" data-to="sending" onClick={compareAgain}>Compare again</button>}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Row({ d, schema, place, pick, set, problems, disabled, onTyping }: { d: Difference; schema: RecordSchema; place: string; pick: Pick | null; set(p: Pick | null): void; problems: string[]; disabled: boolean; onTyping(on: boolean): void }) {
  const field = schema.fields.find(f => f.id === d.fieldId);
  const id = useId(), valueId = useId();
  const [other, setOther] = useState(false);
  // A row can vanish mid-word. What was being typed goes with it.
  const row = useRef<HTMLLIElement>(null), goTo = useRef<string | null>(null);
  // The button just pressed is gone. Put the keyboard where the work went.
  useLayoutEffect(() => { if (goTo.current) row.current?.querySelector<HTMLElement>(goTo.current)?.focus(); goTo.current = null; });
  const typingEnds = useRef(onTyping);
  typingEnds.current = onTyping;
  useEffect(() => () => typingEnds.current(false), []);
  if (!field) return null;
  const custom = pick && (other || JSON.stringify(pick.value) !== JSON.stringify(d.draft));
  return (
    <li ref={row} data-picked={pick ? '' : undefined}>
      <input id={id} type="checkbox" checked={!!pick} disabled={disabled} onChange={e => { set(e.currentTarget.checked ? { value: d.draft } : null); setOther(false); onTyping(false); }} />
      <div>
        <label htmlFor={id}>{field.label}</label>{d.changedBy && <span className="wb-small"> changed by {d.changedBy}</span>}
        <dl>
          <div><dt>{place} now</dt><dd>{showValue(field, d.live)}</dd></div>
          <div><dt>Draft</dt><dd>{showValue(field, d.draft)}</dd></div>
          {pick && custom && <div><dt>Going out</dt><dd><strong>{showValue(field, pick.value)}</strong></dd></div>}
        </dl>
        {pick && d.corrected && <fieldset disabled={disabled}><legend>{place} was corrected in {d.corrected.releaseId}, after this draft value was written.</legend>
          <label><input type="radio" name={id} checked={false} onChange={() => { goTo.current = '[type=checkbox]'; set(null); setOther(false); }} /> Leave {showValue(field, d.live)} on {place}</label>
          <label><input type="radio" name={id} checked={pick.decided === d.corrected.releaseId} onChange={() => set({ ...pick, decided: d.corrected!.releaseId })} /> Replace it with {showValue(field, pick.value)}</label></fieldset>}
        {pick && field.type === 'date' && (custom
          ? <div className="wb-other"><span id={valueId}>Date to send out</span>
              <DateField label={`${field.label} to send out`} labelId={valueId} value={String(pick.value ?? '')} disabled={disabled} onHold={t => onTyping(t !== null)} onCommit={value => set({ ...pick, value })} />
              <p className="wb-small">The draft keeps {showValue(field, d.draft)}.</p>
              <button type="button" className="wb-plain" onClick={() => { goTo.current = '[type=checkbox]'; setOther(false); onTyping(false); set({ ...pick, value: d.draft }); }}>Use the draft’s date</button></div>
          : <button type="button" className="wb-plain" disabled={disabled} onClick={() => { goTo.current = '.wb-other input'; setOther(true); }}>Send a different date, and keep the draft’s</button>)}
        {problems.map(m => <p key={m} className="wb-alert">{m}</p>)}
      </div>
    </li>
  );
}
