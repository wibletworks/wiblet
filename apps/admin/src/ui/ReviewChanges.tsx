import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { DrawnCollection, PageLink, RecordSchema, RecoveryStore } from '../contracts.ts';
import { withFields, withNames } from '../choice-lists.ts';
import { carry, compose, isName, keyOf, onlyNamed, type ComposeInput, type Pick } from '../compose.ts';
import { movesAway } from '../moves.ts';
import { PAGE } from '../site.ts';
import type { Change, Comparison, Difference, FreezeRequest, ReleaseGateway } from '../release-contracts.ts';
import { allPartners, chosen, include, missingNames, missingParts, ownWork, partners, ready, recall, type Chosen } from '../selection.ts';
import { DateField } from './DateField.tsx';
import { Both, Card, Dialog, Empty, More, Notice, Notices, PageHead, SettingRow, TickRow, Words, room } from './parts.tsx';
import { entryName, notMade, valueName } from '../release-status.ts';
import { same } from '../json.ts';
import { showValue } from '../values.ts';

export interface ReviewChangesProps {
  /** The entry they came from, or null for someone who came to all of their changes. */
  recordId: string | null;
  destinationId: string;
  /** Under the title: a way to choose another destination. Left out for someone who has only one, and then no button needs to say which. */
  where?: React.ReactNode;
  schema: RecordSchema;
  gateway: ReleaseGateway;
  /** What the site’s code draws of collections made here. The address of one of those is made from what is in it. */
  draws?: DrawnCollection[] | undefined;
  /** Changes to tick at the start: one field, or the contents of a copy being rebuilt. Left out, it is everything wholly the person’s own: in this entry, or in every one. */
  initial?: { recordId: string; fieldId: string; value?: Change['value'] }[] | undefined;
  /** The page design of a copy being rebuilt. */
  initialDesign?: string | undefined;
  unsettled: ComposeInput['unsettled'];
  /** Changes whenever the draft is saved, so the comparison is read again. */
  draftRevision: number;
  /** Left out for someone who came to all of their changes. */
  back?: { label: string; href: string };
  /** Entries in which something of theirs is still in this browser only, so what is in the draft may be older. Nothing in them is ticked for them. For the entry they came from, `unsettled` names the fields. */
  kept?: { recordId: string; name: string; /** Left out for one they can’t open. */ href?: string | undefined }[];
  /** `publish` is true when they pressed Publish here and may do every part of it alone. It is never true for a copy found again later. */
  onFrozen(candidateId: string, publish: boolean): void;
  /** Remembers a request whose answer never came, so coming back asks about it instead of making a second copy. */
  recovery?: RecoveryStore;
  /** Where the ticks and the note wait while the person is on another screen. Keep it in memory, and end it with their session: it holds values from the draft. */
  memory?: { load(): Chosen | null; store(chosen: Chosen | null): void } | undefined;
  newId?: () => string;
}

/** All a notice needs once access has ended: which field, and nothing it said. */
const named = (d: { recordId: string; fieldId: string }) => ({ recordId: d.recordId, fieldId: d.fieldId, recordTitle: '' });
/** “Opens”, “Opens and Closes”, “Opens, Closes and 4 more”. */
const few = (names: string[], most = 3) => names.length > most + 1 ? `${names.slice(0, most).join(', ')} and ${names.length - most} more` : [names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' and ');
const changesOf = (n: number) => n === 1 ? '1 change' : `${n} changes`;
/** Someone who chooses another place sees this screen begin again. On a phone the button is then as wide as its empty place, so that the row above the places is as high before the list is there as after. */
const SEND = { minWidth: 'clamp(0px, (700px - 100vw) * 999, 9em)', minHeight: 'var(--tall)' };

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
  /** What was chosen on an earlier visit, until the first list says what still applies. */
  const [earlier] = useState(() => p.memory?.load() ?? null), waitingChoice = useRef(earlier);
  const outs = useRef<string[]>(earlier?.outs ?? []), sent = useRef(false);
  const [note, setNote] = useState(earlier?.note ?? '');
  /** Entries someone opened or closed. The others open by themselves once something in them needs a look, and stay open. */
  const [opened, setOpened] = useState<{ [recordId: string]: boolean }>({});
  const asking = useRef(new Set<string>());
  /** The design someone chose to include. A still newer one isn’t covered by that. */
  const [design, setDesign] = useState<string | null>(p.initialDesign ?? earlier?.design ?? null);
  const [busy, setBusy] = useState(false);
  /** The pages that the copy would take away, as the server named them, until someone agrees to it. `publish` is what they pressed. */
  const [taken, setTaken] = useState<{ pages: PageLink[]; publish: boolean } | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const problemsId = useId();
  const initial = useRef(p.initial), away = useRef((p.kept ?? []).map(k => k.recordId)), unsettled = useRef(p.unsettled);
  unsettled.current = p.unsettled;
  const here = useRef(true);
  const key = `${destinationId}:${recordId ?? ''}`;
  const forget = () => { try { p.recovery?.clear(key); } catch { /* Asking about it again is harmless. */ } };

  const compare = useCallback(async (): Promise<void> => {
    const turn = ++asked.current;
    setWaiting(true);
    const next = await gateway.compare({ ...(recordId === null ? {} : { recordId }), destinationId }).catch(() => undefined);
    const latest = turn === asked.current;
    // A later question is out, so this answer is old. A denial still counts, unless a later question has been answered.
    if (!latest && (next !== null || turn < answered.current)) return;
    // Asked before access was refused, so it may show what they could see then. Ask afresh.
    if (next && turn <= refusedAt.current) return compare();
    if (next !== undefined) answered.current = turn;
    if (next === null) refusedAt.current = asked.current;
    const theirs = latest && pressed.current;
    if (latest) { pressed.current = false; setTrying(0); setWaiting(false); }
    if (next === null) { setComparison(null); setPicks(null); seen.current = null; setUnticked(u => u.map(named)); waitingChoice.current = null; outs.current = []; ended.current++; unmade.current = undefined; setTaken(null); setTrouble(t => t?.quoted ? notMade() : t); }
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
    setMissing(was => (before ? was : initial.current ?? []).filter(i => !next.differences.some(x => keyOf(x) === keyOf(i))));
    if (!before) {
      // First list, or access is back. A notice still applies only if there is something left to look at.
      setUnticked(next.differences.filter(d => now.current.unticked.some(u => keyOf(u) === keyOf(d))).map(d => ({ ...named(d), recordTitle: d.recordTitle, kind: d.kind })));
      // Only the first list ticks anything. Values may have changed while access was gone, and what was seen isn’t kept to compare.
      const first = !begun.current;
      begun.current = true;
      const given = { comparison: next, unsettled: unsettled.current }, kept = first && waitingChoice.current;
      if (kept) {
        waitingChoice.current = null;
        const again = recall(given, kept, initial.current ? {} : ownWork(given, recordId, away.current), away.current);
        setUnticked(again.untick);
        return setPicks(again.picks);
      }
      if (first && !initial.current) return setPicks(ownWork(given, recordId, away.current));
      if (!first) outs.current = next.differences.map(keyOf); // Nothing is ticked for them now, so nothing is on a later visit either.
      const asked = (first ? initial.current! : []).flatMap(i => { const d = next.differences.find(x => keyOf(x) === keyOf(i)); return d ? [{ d, value: i.value === undefined ? d.draft : i.value }] : []; });
      // What was to go out can have been put away since. Taking it off is another wish, so it is left to them.
      const other = asked.filter(({ d, value }) => d.away && !same(value, null)).map(({ d }) => d);
      if (other.length) setUnticked(u => [...u, ...other]);
      return setPicks(Object.fromEntries(asked.filter(({ d }) => !other.includes(d)).map(({ d, value }) => [keyOf(d), { value }])));
    }
    const carried = carry(before, next, now.current.picks ?? {}, now.current.typing);
    setPicks(carried.picks);
    if (carried.untick.length) setUnticked(u => [...u.filter(d => !carried.untick.some(x => keyOf(x) === keyOf(d))), ...carried.untick]);
  }, [gateway, recordId, destinationId]);
  useEffect(() => { void compare(); }, [compare, p.draftRevision]);
  // What someone chose waits for them when they go and look at something else. Without access, only their own words do.
  const shut = stale?.why === 'no-access';
  useEffect(() => {
    if (sent.current || !p.memory) return;
    if (comparison && picks) p.memory.store({ ...chosen(comparison, picks, outs.current), note, design });
    else if (shut) p.memory.store({ picks: {}, outs: [], note, design: null });
  }, [comparison, picks, note, design, shut]);
  const frozen = (candidateId: string, publish: boolean) => { sent.current = true; p.memory?.store(null); p.onFrozen(candidateId, publish); };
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
    ((was.dataset.keep && find(`[data-keep="${was.dataset.keep}"]`)) || find(was.dataset.to ? '[data-sending]' : '.wb-heading, [data-sending]') || find('.wb-loading'))?.focus();
  });
  const watch = {
    ref: root,
    onFocus: (e: React.FocusEvent<HTMLElement>) => { held.current = e.target; },
    // Switching windows also blurs, but the control is still the one they come back to.
    onBlur: (e: React.FocusEvent<HTMLElement>) => { if (document.activeElement !== e.target) held.current = null; },
  };

  /** What the last request failed with. It is said once it is known that there is no copy. */
  const unmade = useRef<unknown>(undefined);
  /** `publish` only straight after the press it belongs to. Whoever asks later sees the copy first. */
  const settle = async (operationId: string, publish = false) => {
    setBusy(true);
    const r = await gateway.operation(operationId).catch(() => null);
    setBusy(false);
    if (!here.current) return; // Whoever left is asked again when they come back.
    if (r?.status === 'applied') { forget(); return frozen(r.candidateId, publish); }
    if (r?.status === 'not-applied') { forget(); setLost(null); setTrouble(notMade(unmade.current, true)); return void compare(); }
    setLost(operationId);
  };
  useEffect(() => {
    here.current = true;
    let kept: string | null = null;
    try { kept = p.recovery?.load(key) ?? null; } catch { /* Nothing to ask about. */ }
    if (kept) { setLost(kept); void settle(kept); }
    return () => { here.current = false; };
  }, []);

  const head = (actions?: React.ReactNode) => <><PageHead {...(p.back ? { crumb: p.back } : {})} title={recordId === null ? 'Changes' : 'Review changes'} actions={actions} />{p.where}</>;
  // Asked wherever the screen has got to: an open question matters more than the list.
  const to = comparison && picks ? 'sending' : undefined;
  const question = lost && <Notice actions={<button type="button" className="wb-button" data-keep="question" data-to={to} aria-disabled={busy} onClick={() => { if (!busy) void settle(lost); }}>Find out</button>}><strong>The reply was lost,</strong> so the copy may or may not have been made.{comparison?.alone && ' Nothing has been published.'}</Notice>;
  const refusal = trouble && <Notice actions={<button type="button" className="wb-button" data-to={to} onClick={() => setTrouble(null)}>OK</button>}>{trouble.text}</Notice>;
  // The notices lie over the foot of this.
  const frame = { ...watch, className: 'wb-release', style: { position: 'relative' as const } };
  if (!comparison || !picks) return <div {...frame}>{head(p.where && <span style={SEND} />)}<p className="wb-loading" role="status" tabIndex={-1}>{why ?? 'Comparing with what is served now…'} <button type="button" className="wb-button" data-keep="compare" onClick={compareAgain}>Try again</button></p>
    <Notices>{busy && !lost && <Notice>A copy was being made when access ended. It may still be made. We’re waiting for the answer.</Notice>}{refusal}{question}</Notices></div>;

  const place = comparison.destination.label, schema = withNames(withFields(p.schema, comparison.fields), comparison.names);
  const redesign = !!comparison.design && design === comparison.design.next;
  const { changes, problems } = compose({ comparison, picks, schema, unsettled: p.unsettled, design: redesign });
  const unfinished = Object.entries(typing).some(([k, on]) => on && picks[k]);
  const label = (id: string) => schema.fields.find(f => f.id === id)?.label ?? id;
  /** Not in the draft, so nothing else here would mention them. One that is ticked says so itself. */
  const unsent = recordId === null ? [] : Object.keys(p.unsettled[recordId] ?? {}).filter(f => !picks[keyOf({ recordId, fieldId: f })]);
  const given = { comparison, unsettled: p.unsettled };
  /** Ticks everything here that is ready, or takes every tick off. */
  const setAll = (rows: Difference[], on: boolean) => {
    const keys = new Set(rows.map(keyOf));
    setTrouble(null); setUnticked(u => u.filter(d => !keys.has(keyOf(d))));
    outs.current = [...outs.current.filter(k => !keys.has(k)), ...(on ? [] : keys)];
    setPicks(was => on ? include(given, was!, rows) : Object.fromEntries(Object.entries(was!).filter(([k]) => !keys.has(k))));
  };
  const set = (key: string, pick: Pick | null) => { setTrouble(null); outs.current = [...outs.current.filter(k => k !== key), ...(pick ? [] : [key])]; setUnticked(u => u.filter(d => keyOf(d) !== key)); setPicks(was => { const { [key]: _, ...rest } = was!; return pick ? { ...rest, [key]: pick } : rest; }); };
  const cannotSend = busy || waiting || !!stale || unfinished || problems.length > 0;
  const freeze = async (publish: boolean, removes?: string[]) => {
    const request: FreezeRequest = { ...(removes ? { removes } : {}), operationId: (p.newId ?? (() => crypto.randomUUID()))(), destinationId, expectedGeneration: comparison.serving.generation, changes, note, ...(redesign ? { design: design! } : {}) };
    try { p.recovery?.store(key, request.operationId); } catch { /* The server still has the operation. */ }
    const before = ended.current;
    setBusy(true); setTrouble(null);
    unmade.current = undefined;
    const r = await gateway.freeze(request).catch(error => { if (before === ended.current) unmade.current = error; return null; });
    if (!here.current) return;
    setBusy(false);
    if (!r) return settle(request.operationId, publish);
    forget();
    if (r.status === 'frozen') return frozen(r.candidateId, publish);
    if (r.status === 'changed' && r.removes?.length) setTaken({ pages: r.removes, publish }); // Not a mistake: they only have to say so.
    else if (r.status === 'denied') setTrouble({ text: 'You don’t have permission to prepare a release.' });
    else setTrouble(before === ended.current ? { text: r.message, quoted: true } : notMade());
    void compare(); // Either way what is shown may be old, or no longer theirs to see.
  };
  for (const x of problems) if (x.key) asking.current.add(comparison.differences.find(d => keyOf(d) === x.key)!.recordId);
  // A value that isn’t the draft’s, as from a copy being started again, is never folded away: the row alone wouldn’t show it.
  const apart = (d: Difference) => !!picks[keyOf(d)] && !same(picks[keyOf(d)]!.value, d.draft);
  for (const d of comparison.differences) if (apart(d)) asking.current.add(d.recordId);
  const going = comparison.differences.filter(d => picks[keyOf(d)]), shared = going.filter(d => !d.mine), names = missingNames(given, picks), parts = redesign ? missingParts(given, picks) : [];
  /** Where a page goes that answers at this address now, if what is ticked only moves it. */
  const movedTo = (path: string) => { const d = comparison.differences.find(d => d.fieldId === PAGE.path && d.live === path), to = d && picks[keyOf(d)]?.value; return typeof to === 'string' && to ? to : movesAway(p.draws, path, comparison.differences.map(d => ({ recordId: d.recordId, drawn: d.drawn, fieldId: d.fieldId, was: d.live, next: picks[keyOf(d)] ? picks[keyOf(d)]!.value : d.live })), comparison.records); };
  const nameOf = (d: Difference) => onlyNamed(d) ? valueName(d, label(d.fieldId)) : label(d.fieldId);
  /** This person may take it all the way. The server decides again at each step. */
  const alone = comparison.alone === true, count = changesOf(changes.length + Number(redesign));
  const gone = taken?.pages.length ?? 0, moving = taken?.pages.filter(l => movedTo(l.path)).length ?? 0, leaving = !moving ? 'goes' : moving === gone ? 'moves' : 'both';
  const records = [...new Set(comparison.differences.map(d => d.recordId))].sort((a, b) => Number(b === recordId) - Number(a === recordId));

  /** All that is here is the same as what visitors have. What was being made, or isn’t in the draft yet, still has to be seen to first. */
  const nothing = !comparison.differences.length && !comparison.design && !busy && !lost && !p.kept?.length && !unsent.length;
  // The button is named whole and shown short, so that there is room for it on a phone. Where it goes is in the first line.
  const still = busy || !!lost;
  const send = busy ? 'Making a fixed copy…' : alone ? `Publish ${count} to ${place}` : `Send ${count} for approval${p.where ? ` on ${place}` : ''}`, short = `${alone ? 'Publish' : 'Send'} ${changes.length + Number(redesign)}`;
  const asksAgain = trying > 0 && !stale, first = problems[0], where = first?.key && records.length > 1 ? `${entryName(comparison.differences.find(d => keyOf(d) === first.key)!)}: ` : '';
  const reason = lost ? 'Nothing else can be sent until we know about the last copy.' : stale ? 'Nothing can be sent until the list has been read again.' : waiting ? 'Reading the list again before anything else is sent…' : unfinished ? 'Finish the date you’re typing first.'
    : first ? `${where}${first.message}${problems.length > 1 ? ` Then ${problems.length - 1} more to look at.` : ''}`
    : (alone ? `This makes a fixed copy built on ${comparison.serving.releaseId}, records your approval of it, and publishes exactly that copy.` : `This makes a fixed copy built on ${comparison.serving.releaseId}. Nothing is published.`);

  return (
    <div {...frame}>
      {head(<button type="button" className="wb-button" data-main="" data-to="sending" style={p.where ? SEND : undefined} aria-label={send} aria-disabled={cannotSend || !!lost} aria-describedby={problemsId} onClick={() => { if (!cannotSend && !lost) void freeze(alone); }}>
        <Words of={['Making…', short]} show={busy ? 0 : 1} /></button>)}
      <div className="wb-scroll">{nothing ? <section id={problemsId} data-sending="" tabIndex={-1} aria-label="Changes"><Empty whole away={!!stale} spot="publishing" title={`Nothing here differs from ${place}`}><span role="status">{asksAgain && why}</span>{!asksAgain && <Words of={['What you change next is listed here until it is published.', 'Reading the list again…']} show={Number(waiting)} />}</Empty></section> : <div className="wb-column">
        <div><h2 className="wb-heading" tabIndex={-1}>Choose what goes in</h2></div>
        <p>This starts from what {place} serves now ({comparison.serving.releaseId}) and adds only what you tick. Everything else stays in the draft.{recordId === null && ' Work that is wholly yours starts ticked.'}</p>
        {/* Room is kept for the longest of these words and for Compare again, so that a tick below stays where it is while they change. */}
        <section data-sending="" tabIndex={-1} aria-label={alone ? 'Publish' : 'Send for approval'}>
          <p style={{ minHeight: room(2, 4) }}><span id={problemsId}><span role="status">{asksAgain && why}</span>{!asksAgain && reason}</span>
            {waiting && !stale && <> {/* As high as the words beside it, so that they stay where they are when it comes and goes. */}<button type="button" className="wb-plain" style={{ marginBlock: 'calc((1lh - var(--tall)) / 2)' }} data-keep="compare" data-to="sending" onClick={compareAgain}>Compare again</button></>}</p>
          {alone && <p><button type="button" className="wb-plain" data-to="sending" aria-disabled={cannotSend || !!lost} onClick={() => { if (!cannotSend && !lost) void freeze(false); }}>Look at the copy before publishing</button></p>}
        </section>
        {!!p.kept?.length && <p className="wb-alert">You have work that isn’t saved to the draft yet in {p.kept.map((k, n) => <Fragment key={k.recordId}>{n > 0 && ', '}{k.href ? <a href={k.href}>{k.name}</a> : k.name}</Fragment>)}. The draft may be older, so its values aren’t ticked for you there, and any you had ticked were taken off.{p.kept.some(k => k.href) && ` Open ${p.kept.length === 1 ? 'it' : 'each'}, wait until it is saved, then come back.`}</p>}
        {!comparison.differences.length && <p>The draft is the same as what {place} serves.</p>}
        {comparison.differences.length > 0 && <Card>
          {records.length > 1 && <Bundle name="Everything listed" rows={comparison.differences} picks={picks} given={given} label={d => valueName(d, label(d.fieldId))} disabled={still} onAll={on => setAll(comparison.differences, on)} />}
          {records.map(id => {
            const rows = comparison.differences.filter(d => d.recordId === id), first = rows[0]!, name = entryName(first), stuck = rows.filter(d => problems.some(x => x.key === keyOf(d))), look = stuck.length > 0 && `Look at ${few(stuck.map(d => label(d.fieldId)), 1)} first`, changed = rows.filter(apart);
            const midway = rows.some(d => typing[keyOf(d)] && picks[keyOf(d)]), open = midway || (opened[id] ?? asking.current.has(id));
            return <Bundle key={id} name={name} entry rows={rows} picks={picks} given={given} label={d => label(d.fieldId)} disabled={still} onAll={on => setAll(rows, on)} open={open} onOpen={() => { if (!midway) setOpened(o => ({ ...o, [id]: !open })); }}
              caution={look && `${look}.`} end={look}
              more={[changed.length > 0 && `Not as in the draft: ${few(changed.map(d => label(d.fieldId)))}.`, rows.some(d => isName(d) && d.live !== null && !Array.isArray(d.live)) && 'Every page that shows this name changes with it.'].filter(Boolean).join(' ')}>
              <Fields name={name} rows={rows} schema={schema} place={place} picks={picks} set={(d, x) => set(keyOf(d), x)} disabled={still} problems={d => problems.filter(x => x.key === keyOf(d)).map(x => x.message).join(' ')} onTyping={(d, on) => setTyping(t => ({ ...t, [keyOf(d)]: on }))} /></Bundle>;
          })}</Card>}
        {comparison.design && <Card title="Page design"><TickRow name="Use the new page design" title="Use the new page design" checked={redesign} disabled={still} onTick={on => setDesign(on ? comparison.design!.next : null)} />
          <div className="wb-opened"><p>The site’s code has a newer design than the one {place} serves. Including it can change every page. Left out, this copy keeps the design {place} has.{p.initialDesign && p.initialDesign !== comparison.design.next ? ' It has changed again since the copy you started from.' : ''}</p></div></Card>}
        <Card title="Note"><SettingRow title={alone ? 'Note for the history (optional)' : 'Note for the reviewer (optional)'} detail="It stays with the copy.">{ids => <textarea {...ids} value={note} onChange={e => setNote(e.currentTarget.value)} />}</SettingRow></Card>
      </div>}</div>
      <Notices>
        {question}
        {stale && <Notice actions={<button type="button" className="wb-button" data-keep="compare" data-to="sending" onClick={compareAgain}>Compare again</button>}>{why} This list may be out of date.</Notice>}
        {refusal}
        {names.length > 0 && <Notice actions={names.map(n => <button key={keyOf(n)} type="button" className="wb-button" data-to="sending" disabled={busy || !!lost} onClick={() => set(keyOf(n), { value: n.draft })}>Include {entryName(n)} too</button>)}>{few(names.map(entryName))} {names.length === 1 ? 'isn’t' : 'aren’t'} on {place} yet, and something you ticked links there.</Notice>}
        {parts.length > 0 && <Notice actions={<button type="button" className="wb-button" data-to="sending" disabled={busy || !!lost} onClick={() => setAll(comparison.differences.filter(d => parts.some(x => x.recordId === d.recordId)), true)}>Tick all of {parts.length === 1 ? 'it' : 'them'}</button>}>Not all of {few(parts.map(entryName))} is on {place} yet or ticked. The new page design may leave a gap there.</Notice>}
        {unticked.length > 0 && <Notice actions={<button type="button" className="wb-button" data-to="sending" onClick={() => setUnticked([])}>OK</button>}>These changed in the draft after you ticked them, so they were taken out: {unticked.map(d => valueName(d, label(d.fieldId))).join(', ')}. Look again and tick what should go.</Notice>}
        {shared.length > 0 && <Notice><strong>This includes work by {few(allPartners(shared))}:</strong> {few(shared.map(nameOf))}. {alone ? 'Publish' : 'Send'} it only if they’ve finished.</Notice>}
        {unsent.length > 0 && <Notice>{unsent.map(label).join(' and ')} {unsent.length === 1 ? 'has a change' : 'have changes'} that {unsent.length === 1 ? 'isn’t' : 'aren’t'} saved to the draft yet, so this list may not show {unsent.length === 1 ? 'it' : 'them'}.</Notice>}
        {missing.length > 0 && <Notice actions={<button type="button" className="wb-button" data-to="sending" onClick={() => setMissing([])}>OK</button>}>{missing.map(m => label(m.fieldId)).join(' and ')} {missing.length === 1 ? 'has' : 'have'} nothing to send. The draft has the same value as {place}.</Notice>}
      </Notices>
      {taken && <Dialog title={leaving === 'moves' ? `Move ${gone === 1 ? 'this page' : `${gone} pages`} on ${place}?` : leaving === 'both' ? `Let ${gone} addresses stop working on ${place}?` : gone === 1 ? `Take this page off ${place}?` : `Take ${gone} pages off ${place}?`} onClose={() => setTaken(null)}
        detail={`With what is ticked, visitors get “Page not found” at ${gone === 1 ? leaving === 'moves' ? 'the old address' : 'this address' : leaving === 'moves' ? 'the old addresses' : 'these addresses'} once it is published, and nothing sends them on.`}>
        <ul className="wb-plainlist">{taken.pages.map(l => <li key={l.path}>{l.label} <code>{l.path}</code>{movedTo(l.path) ? <> moves to <code>{movedTo(l.path)}</code></> : leaving === 'both' && ' goes off the site'}</li>)}</ul>
        <div className="wb-actions"><button type="button" className="wb-button" autoFocus onClick={() => setTaken(null)}>Cancel</button><button type="button" className="wb-button" data-stop="" aria-disabled={cannotSend} onClick={() => { if (cannotSend) return; const { pages, publish } = taken; setTaken(null); void freeze(publish, pages.map(l => l.path)); }}>{taken.publish ? 'Publish ' : 'Send '}{leaving === 'moves' ? gone === 1 ? 'the move' : 'the moves' : leaving === 'both' ? 'it like this' : gone === 1 ? 'without it' : 'without them'}</button></div></Dialog>}
    </div>
  );
}

/** One tick for several changes, and what it comes to in two lines, so nobody has to open it to know what goes and whose it is. */
function Bundle({ name, entry, rows, picks, given, label, disabled, onAll, caution, end, more, open, onOpen, children }: { name: string; entry?: boolean; rows: Difference[]; picks: ComposeInput['picks']; given: Parameters<typeof ready>[0]; label(d: Difference): string; disabled: boolean; onAll(on: boolean): void; caution?: React.ReactNode; /** In place of what goes out. */ end?: string | false; more?: string; open?: boolean; onOpen?(): void; children?: React.ReactNode }) {
  const going = rows.filter(d => picks[keyOf(d)]), left = rows.filter(d => !picks[keyOf(d)]), able = rows.filter(d => ready(given, d)), n = rows.length;
  const all = going.length === n || (going.length > 0 && !left.some(d => able.includes(d)));
  const by = (rows: Difference[]) => few(rows.map(d => `${label(d)}${d.away ? ' (put away)' : ''}${partners(d).length ? ` by ${few(partners(d))}` : ''}`));
  const row = <TickRow name={entry ? `Everything in ${name}` : name} title={name} checked={all || (going.length > 0 && 'some')} disabled={disabled || (!going.length && !able.length)} onTick={onAll} caution={caution}
    detail={<span style={{ display: 'block', minHeight: room(1, 2) }}>{left.length > 0 && going.length > 0 && 'Left out: '}{by(left.length ? left : rows)}.</span>} {...(onOpen ? { open: !!open, onOpen } : {})}
    end={end || (left.length === 0 ? n === 1 ? '1 change goes out' : `All ${n} changes go out` : going.length ? `${going.length} of ${n} changes go out` : `${changesOf(n)}, staying in the draft`)}>{children}</TickRow>;
  return entry ? <section aria-label={name}>{row}{more && <div className="wb-opened"><p>{more}</p></div>}</section> : row;
}

/** What one entry changes, field by field, beside what visitors have. What only some of them need is asked under it. */
function Fields({ name, rows, schema, place, picks, set, disabled, problems, onTyping }: { name: string; rows: Difference[]; schema: RecordSchema; place: string; picks: ComposeInput['picks']; set(d: Difference, pick: Pick | null): void; disabled: boolean; problems(d: Difference): string; onTyping(d: Difference, on: boolean): void }) {
  /** Dates being given a value of their own. */
  const [other, setOther] = useState<{ [key: string]: boolean }>({});
  const root = useRef<HTMLDivElement>(null), goTo = useRef<string | null>(null), id = useId();
  // The button just pressed is gone. Put the keyboard where the work went.
  useLayoutEffect(() => { if (goTo.current) root.current?.querySelector<HTMLElement>(goTo.current)?.focus(); goTo.current = null; });
  // Everything about a row goes by its key: rows come and go while someone is in another one.
  const known = rows.flatMap(d => { const field = schema.fields.find(f => f.id === d.fieldId); return field ? [{ d, field, pick: picks[keyOf(d)] ?? null, at: `${id}-${keyOf(d)}` }] : []; });
  const apart = (d: Difference, pick: Pick | null) => !!pick && !same(pick.value, d.draft), choosing = (d: Difference, pick: Pick | null) => !!pick && !d.away && (!!other[keyOf(d)] || apart(d, pick));
  const settle = (d: Difference, pick: Pick | null) => { setOther(o => ({ ...o, [keyOf(d)]: false })); onTyping(d, false); set(d, pick); };
  const tick = (d: Difference) => { goTo.current = `tr[data-row="${CSS.escape(keyOf(d))}"] input`; };
  // Without its tick a date goes back to the draft’s, however the tick came off.
  const over = Object.keys(other).filter(k => other[k] && !picks[k]);
  useEffect(() => { if (over.length) setOther(o => Object.fromEntries(Object.entries(o).filter(([k]) => !over.includes(k)))); });
  return <div ref={root}>
    <Both label={`Changes in ${name}`} head={[place, 'Draft']} rows={known.map(({ d, field, pick, at }) => ({
      key: keyOf(d), name: field.label, caution: problems(d) || undefined, was: showValue(field, d.live),
      now: d.away ? <>Put away{partners(d).length > 0 && <small> by {few(partners(d))}</small>}</> : <>{showValue(field, d.draft)}{partners(d).length > 0 && <small> with work by {few(partners(d))}</small>}{apart(d, pick) && <p>Going out: <strong>{showValue(field, pick!.value)}</strong></p>}</>,
      tick: { checked: !!pick, disabled, onTick: on => settle(d, on ? { value: d.draft } : null) },
      ...(field.type === 'date' && !d.away ? { more: <More label={field.label} items={[pick && choosing(d, pick) ? { label: 'Use the draft’s date', disabled, onSelect: () => { tick(d); settle(d, { ...pick, value: d.draft }); } }
        : { label: 'Send a different date, and keep the draft’s', disabled, onSelect: () => { goTo.current = `[id="${CSS.escape(at)}-other"] input`; if (!pick) set(d, { value: d.draft }); setOther(o => ({ ...o, [keyOf(d)]: true })); } }]} /> } : {}) }))} />
    {known.map(({ d, field, pick, at }) => pick && d.corrected && <Fragment key={at}><p id={`${at}-why`}>{field.label}: {place} was corrected in {d.corrected.releaseId}, after this draft value was written.</p>
      <div className="wb-choice" role="group" aria-labelledby={`${at}-why`}>
        <button type="button" disabled={disabled} onClick={() => { tick(d); settle(d, null); }}><strong>Leave {showValue(field, d.live)} on {place}</strong><span>This change stays in the draft</span></button>
        <button type="button" disabled={disabled} aria-pressed={pick.decided === d.corrected.releaseId} onClick={() => set(d, { ...pick, decided: d.corrected!.releaseId })}><strong>Replace it with {showValue(field, pick.value)}</strong><span>{pick.decided === d.corrected.releaseId ? 'Chosen' : 'Goes out with the rest'}</span></button></div></Fragment>)}
    {known.map(({ d, field, pick, at }) => choosing(d, pick) && <Sending key={at} id={`${at}-other`} onEnd={() => onTyping(d, false)}><span id={`${at}-label`}>{field.label} to send out</span>
      <DateField label={`${field.label} to send out`} labelId={`${at}-label`} value={String(pick!.value ?? '')} disabled={disabled} onHold={t => onTyping(d, t !== null)} onCommit={value => set(d, { ...pick!, value })} />
      <p className="wb-small">The draft keeps {showValue(field, d.draft)}.</p></Sending>)}</div>;
}

/** What is being typed goes with its box, whether the row vanished, was folded or lost its tick. */
function Sending({ id, onEnd, children }: { id: string; onEnd(): void; children: React.ReactNode }) {
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => () => end.current(), []);
  return <div id={id} className="wb-other">{children}</div>;
}
