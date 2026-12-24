import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { agreement, asAsked, choose, chooseDesign, common, compareAgain, designOf, dropped, loses, movedOn, movesTo, NOTHING, reasonOf, stillStands, takeOf, type Choosing } from '../bring.ts';
import type { RecordSchema, RecoveryStore } from '../contracts.ts';
import { withFields, withNames } from '../choice-lists.ts';
import type { Between, BringLine, BringRequest, Destination, ReleaseGateway, ReleaseHistory, StageGateway, Take } from '../release-contracts.ts';
import { entryName, valueName } from '../release-status.ts';
import { sideBySide } from '../values.ts';
import { Both, Card, Empty, More, Notice, Notices, PageHead, SettingRow, TickRow, Waiting, Words, room } from './parts.tsx';

export interface BringScreenProps {
  from: Destination;
  to: Destination;
  schema: RecordSchema;
  gateway: Pick<StageGateway, 'between' | 'bring'> & Pick<ReleaseGateway, 'operation'> & Pick<ReleaseHistory, 'releases'>;
  back: { label: string; href: string };
  onFrozen(candidateId: string): void;
  /** Remembers a request whose answer never came, so coming back asks about it instead of making a second copy. */
  recovery?: RecoveryStore;
  newId?: () => string;
}

const UNMADE = { text: 'The copy wasn’t made. You can try again.' };
/** How many of a long list are drawn before someone asks for the rest. */
const FIRST = 30;

/** What one stage would get from another, line by line. Whatever both changed waits for a choice, and any line can be turned round. It makes a fixed copy and publishes nothing. */
export function BringScreen({ from, to, schema: own, gateway, back, onFrozen, recovery, newId }: BringScreenProps) {
  /** Undefined until first read. Null: they can’t see all of both. */
  const [said, setSaid] = useState<Between | null | undefined>(undefined);
  const [choosing, setChoosing] = useState<Choosing>(NOTHING);
  /** The choices that `said` is about. While they differ, nothing can be made. */
  const [answered, setAnswered] = useState<Choosing | null>(null);
  const [unread, setUnread] = useState(false);
  const [news, setNews] = useState('');
  /** What they agreed to lose. Anything else is another question. */
  const [agreed, setAgreed] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  /** Why the last request didn’t go through. The server’s own reason (`quoted`) can repeat an entry, so it never outlasts the access it was given under. */
  const [trouble, setTrouble] = useState<{ text: string; quoted?: boolean } | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const here = useRef(true), out = useRef(false), more = useRef(false), last = useRef<Between | null | undefined>(undefined), failed = useRef(false), ended = useRef(0), asked = useRef(0), wanted = useRef(choosing), sending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null), whyId = useId(), key = `${from.id}>${to.id}`;
  const want = (next: Choosing) => { wanted.current = next; setChoosing(next); };

  /** One question at a time, because a large site takes a moment. What was chosen meanwhile is asked straight after. */
  const compare = useCallback(async () => {
    more.current = true;
    if (out.current) return;
    out.current = true;
    while (more.current && here.current) {
      more.current = false;
      const about = wanted.current, now = await gateway.between({ from: from.id, to: to.id, ...asAsked(about) }).catch(() => undefined), was = last.current;
      if (!here.current) break;
      asked.current = Date.now();
      setUnread(failed.current = now === undefined);
      if (now === undefined) continue;
      last.current = now;
      if (!now) { ended.current++; want(NOTHING); setSaid(null); setNews(''); setTrouble(t => t?.quoted ? UNMADE : t); continue; }
      const { choosing: kept, lost: gone } = stillStands(now, wanted.current, was);
      if (was) setNews(old => movedOn(was, now, gone) || old);
      if (kept !== wanted.current) want(kept);
      if (wanted.current !== about) more.current = true;
      setSaid(now); setAnswered(about);
    }
    out.current = false;
  }, [gateway, from.id, to.id]);

  const forget = () => { try { recovery?.clear(key); } catch { /* Asking about it again is harmless. */ } };
  const settle = async (operationId: string) => {
    setBusy(true);
    const r = await gateway.operation(operationId).catch(() => null);
    if (!here.current) return;
    setBusy(false);
    if (r?.status === 'applied') { forget(); return onFrozen(r.candidateId); }
    if (r?.status === 'not-applied') { forget(); setLost(null); setTrouble(UNMADE); return void compare(); }
    setLost(operationId); setTrouble(null);
  };
  useEffect(() => {
    here.current = true;
    void compare();
    let looking = false;
    // Only what each serves is asked every few seconds. The rest is compared again when that has moved, and now and then while there is nothing to go by.
    const look = async () => {
      if (looking || out.current || sending.current || document.visibilityState !== 'visible') return;
      looking = true;
      // Someone who can’t see it any more gets a number that nothing serves.
      const serves = async (id: string) => { const list = await gateway.releases(id); return list ? list.find(r => r.current)?.generation ?? 0 : -1; };
      const now = last.current && !failed.current ? await Promise.all([serves(from.id), serves(to.id)]).catch(() => null) : null;
      looking = false;
      if (here.current && compareAgain(last.current, failed.current, Date.now() - asked.current, now)) void compare();
    };
    const every = setInterval(() => void look(), 4000), focus = () => { if (!sending.current) void compare(); };
    addEventListener('focus', focus);
    let kept: string | null = null;
    try { kept = recovery?.load(key) ?? null; } catch { /* Nothing to ask about. */ }
    if (kept) { setLost(kept); void settle(kept); }
    return () => { here.current = false; clearInterval(every); removeEventListener('focus', focus); };
  }, [compare]);
  // A button can go once it is answered. If it had the keyboard, hand that to the heading.
  const held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!held.current || held.current.isConnected) return;
    held.current = null;
    if (document.activeElement === document.body) heading.current?.focus();
  });
  const track = { onFocus: (e: React.FocusEvent<HTMLElement>) => { held.current = e.target; }, onBlur: (e: React.FocusEvent<HTMLElement>) => { if (document.activeElement !== e.target) held.current = null; } };

  const settled = !!said && answered === choosing && !unread, chosen = answered ?? choosing, loss = said ? loses(said, chosen) : '';
  const reason = said && reasonOf(said, choosing, !loss || agreed === loss), able = settled && !!reason?.able && !busy && !lost;
  const words = lost ? 'Nothing else can be made until we know about the last copy.' : said === undefined ? `Comparing ${from.label} with ${to.label}…` : unread ? 'Nothing can be made until both have been read again.' : !settled ? 'Comparing again with what you chose…' : reason?.words;
  const make = async () => {
    if (!said || !able) return;
    const request: BringRequest = { operationId: (newId ?? (() => crypto.randomUUID()))(), from: from.id, releaseId: said.from.releaseId, to: to.id, expectedGeneration: said.to.generation, ...asAsked(choosing), drops: dropped(said), removes: said.removes.map(r => r.path), note };
    try { recovery?.store(key, request.operationId); } catch { /* The server still has the operation. */ }
    const before = ended.current;
    setBusy(true); setTrouble(null); sending.current = true;
    const r = await gateway.bring(request).catch(() => null);
    sending.current = false;
    if (!here.current) return;
    setBusy(false);
    if (!r) return settle(request.operationId);
    forget();
    if (r.status === 'frozen') return onFrozen(r.candidateId);
    setTrouble(r.status === 'denied' ? { text: `You don’t have permission to bring this to ${to.label}, or you can’t see everything it would change.` } : before === ended.current ? { text: r.message, quoted: true } : UNMADE);
    void compare();
  };

  const schema = withNames(withFields(own, said?.fields), said?.names), label = (id: string) => schema.fields.find(f => f.id === id)?.label ?? id, still = busy || !!lost;
  const nameOf = (l: BringLine) => l.fieldId === null ? entryName(l) : valueName(l, label(l.fieldId));
  const value = (l: BringLine, side: Take): string => {
    if (l.fieldId === null) return l.has === side ? 'All of it' : 'Not there';
    const field = schema.fields.find(f => f.id === l.fieldId);
    return field ? sideBySide(field, l.source, l.target, said?.names?.[field.id])[side === 'source' ? 0 : 1] : 'Something we can’t show';
  };
  const stage = { source: from.label, target: to.label };
  /** One value, and whether the copy gets it. The line for that is there on both sides, so nothing moves when it changes sides. */
  const under = (taken: boolean, more: React.ReactNode) => <small className="wb-small" style={{ display: 'block', minHeight: room(1, 1) }}>{more}{more && taken && ' '}{taken && 'In the copy.'}</small>;
  const cell = (l: BringLine, side: Take, pick: boolean) => {
    const taken = takeOf(said!, choosing, l) === side, shown = value(l, side), about = under(taken, side === 'target' ? l.since && `Changed in ${l.since}.` : l.unseen && taken && 'No page there shows it.');
    if (!pick) return <>{taken ? <strong>{shown}</strong> : shown}{about}</>;
    return <label className="wb-tick"><input type="radio" name={`${whyId}-${l.recordId}.${l.fieldId ?? ''}`} aria-label={`${nameOf(l)}: ${shown}, as ${stage[side]} has it`} checked={taken} aria-disabled={still} onChange={() => { if (!still) turn(l, side); }} /><span><strong>{shown}</strong>{about}</span></label>;
  };
  const turn = (l: BringLine, take: Take) => { setTrouble(null); want(choose(said!, choosing, l, take)); void compare(); };
  const table = (what: string, lines: BringLine[], pick = false) => <Several of={lines} what={what}>{some => <div className="wb-ticked"><div className="wb-opened"><Both label={what} head={[to.label, from.label]} rows={some.map(l => {
    const take = takeOf(said!, choosing, l), alike = l.fieldId !== null && value(l, 'source') === value(l, 'target');
    return { key: `${l.recordId}.${l.fieldId ?? ''}`, name: nameOf(l), was: cell(l, 'target', pick), now: cell(l, 'source', pick),
      caution: pick && !take ? 'Choose which one the copy gets.' : alike ? 'These read the same here and aren’t, as when a picture was replaced by another.' : undefined,
      ...(pick ? {} : { more: <More label={nameOf(l)} items={[take === 'source' ? { label: `Leave ${to.label} as it is here`, disabled: still, onSelect: () => turn(l, 'target') } : { label: `Use ${from.label}’s instead`, disabled: still, onSelect: () => turn(l, 'source') }]} /> }) };
  })} /></div></div>}</Several>;
  const design = said?.design, drawnBy = said ? designOf(said, choosing) : null, asDesign = (side: Take) => <label className="wb-tick"><input type="radio" name={`${whyId}-design`} aria-label={`Page design: the one ${stage[side]} has`} checked={drawnBy === side} aria-disabled={still} onChange={() => { if (!still && said) { setTrouble(null); want(chooseDesign(said, choosing, side)); void compare(); } }} />
    <span><strong>The one {stage[side]} has</strong>{under(drawnBy === side, side === 'target' && design?.since && `Changed in ${design.since}.`)}</span></label>;

  const head = <PageHead crumb={back} title={`Bring ${from.label} to ${to.label}`} actions={<button type="button" className="wb-button" data-main="" aria-disabled={!able} aria-describedby={whyId} onClick={() => void make()}>
    <Words of={[`Make a copy for ${to.label}`, 'Making the copy…']} show={busy && !lost ? 1 : 0} /></button>} />;
  const loseNothing = said && !said.drops.length && !said.removes.length;
  return <>
    {head}
    <div className="wb-body"><div className="wb-column" {...track}>
      <div><h2 className="wb-heading" tabIndex={-1} ref={heading}>What goes, and what stays</h2></div>
      <p style={{ minHeight: room(1, 3) }}>{said && `${from.label} serves ${said.from.releaseId}, and ${to.label} ${said.to.releaseId}. ${common(said)}`}</p>
      <p id={whyId} role="status" style={{ minHeight: room(2, 4) }}>{said === null ? '' : words}</p>
      {said === undefined ? !unread && <Waiting label={`Comparing ${from.label} with ${to.label}…`} rows={4} />
        : said === null ? <Empty title="You can’t bring this now">You need a part in both stages, and to be able to see everything they serve. Ask a site administrator.</Empty>
        : !said.goes.length && !said.kept.length && !said.choose.length && !design ? <Empty title={`${to.label} has everything that ${from.label} has`} action={<a className="wb-button" href={back.href}>{back.label}</a>}>There is nothing to bring.</Empty>
        : <>
          <Card title="Needs a choice" detail={`Both changed these, or nobody can say what they were before.`}>{said.choose.length ? table('Needs a choice', said.choose, true) : <SettingRow title="Nothing" />}</Card>
          {design && <Card title="Page design" detail={`${design.verdict === 'goes' ? `Only ${from.label} changed it.` : design.verdict === 'kept' ? `Only ${to.label} changed it.` : 'Both changed it, so choose one.'} It can change every page.`}>
            <div className="wb-ticked"><div className="wb-opened"><Both label="Page design" head={[to.label, from.label]} rows={[{ name: 'Page design', caution: drawnBy ? undefined : 'Choose which one the copy gets.', was: asDesign('target'), now: asDesign('source') }]} /></div></div></Card>}
          <Card title="Goes" detail={`Only ${from.label} changed these.`}>{said.goes.length ? table('Goes', said.goes) : <SettingRow title="Nothing" />}</Card>
          <Card title="Kept" detail={`Only ${to.label} changed these, so it keeps them.`}>{said.kept.length ? table('Kept', said.kept) : <SettingRow title="Nothing" />}</Card>
          <Card title="Note"><SettingRow title="Note for the reviewer (optional)" detail="It stays with the copy.">{ids => <textarea {...ids} value={note} onChange={e => setNote(e.currentTarget.value)} />}</SettingRow></Card>
          {/* Last, because it depends on every choice above and nothing may move when it changes. */}
          <Card title={`What ${to.label} loses`} detail="Visitors get “Page not found” where a page goes, or moves away from.">
            {loseNothing && <SettingRow title="Nothing" />}
            <Several of={said.removes} what="pages that go">{some => some.map(r => { const next = movesTo(said, chosen, r.path); return <SettingRow key={r.path} title={r.label} detail={<><code>{r.path}</code>{next && <> moves to <code>{next}</code></>}</>}>{next ? 'Stops working' : 'This page goes'}</SettingRow>; })}</Several>
            {dropped(said).map(f => <SettingRow key={f} title={label(f)} detail={`As in ${[...new Set(said.drops.filter(d => d.fieldId === f).map(d => d.recordTitle))].slice(0, 3).join(', ')}, where it isn’t empty. Nobody will see it there any more.`}>Stops showing</SettingRow>)}
            {!loseNothing && <TickRow name={agreement(said, chosen, label)} title={agreement(said, chosen, label)} checked={agreed === loss} disabled={still} onTick={on => setAgreed(on ? loss : '')} />}
          </Card>
        </>}
    </div></div>
    <Notices>
      {lost && <Notice actions={<button type="button" className="wb-button" {...track} aria-disabled={busy} onClick={() => { if (!busy) void settle(lost); }}>Find out</button>}><strong>The reply was lost,</strong> so the copy may or may not have been made.</Notice>}
      {trouble && <Notice actions={<button type="button" className="wb-button" {...track} onClick={() => setTrouble(null)}>OK</button>}>{trouble.text}</Notice>}
      {unread && <Notice actions={<button type="button" className="wb-button" {...track} onClick={() => void compare()}>Try again</button>}>Can’t compare {from.label} with {to.label} now.{said ? ' What you see may be out of date.' : ''}</Notice>}
      {news && <Notice actions={<button type="button" className="wb-button" {...track} onClick={() => setNews('')}>OK</button>}>{news}</Notice>}
      {said && settled && said.wrong.length > 0 && <Notice><strong>No copy can be made of this as it stands.</strong> {said.wrong.slice(0, 3).join(' ')}{said.wrong.length > 3 && ` And ${said.wrong.length - 3} more.`}</Notice>}
    </Notices></>;
}

/** The first of a long list, and the rest when someone asks. */
function Several<T>({ of, what, children }: { of: T[]; what: string; children(some: T[]): React.ReactNode }) {
  const [all, setAll] = useState(false), rest = of.length - FIRST;
  return <>{children(all || rest <= 0 ? of : of.slice(0, FIRST))}{!all && rest > 0 && <SettingRow title={`${rest} more`}><button type="button" className="wb-button" aria-label={`Show ${rest} more, ${what}`} onClick={() => setAll(true)}>Show them</button></SettingRow>}</>;
}
