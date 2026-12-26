import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { RecoveryStore } from '../contracts.ts';
import type { Destination, PastRelease, ReleaseGateway, ReleaseHistory, RestorePart, RestoreRequest, WaitingCopy } from '../release-contracts.ts';
import { notMade } from '../release-status.ts';
import { Card, Dialog, Empty, More, Notice, Notices, PageHead, Said, SettingRow, Status, Waiting, Words } from './parts.tsx';

export interface ReleaseListProps {
  destination: Destination;
  /** The way back to all stages, for someone who takes part in several. The buttons then say which one they are about. */
  back?: { label: string; href: string } | undefined;
  gateway: ReleaseHistory & Pick<ReleaseGateway, 'operation'>;
  /** Whether this person may prepare a release. The server checks again. */
  mayPrepare: boolean;
  onFrozen(candidateId: string): void;
  /** Remembers a request whose answer never came, so coming back asks about it instead of making a second copy. */
  recovery?: RecoveryStore;
  newId?: () => string;
  /** What comes last on this screen, below the releases. */
  children?: React.ReactNode;
}
/** `over` is the release served when it was chosen, which it would replace. */
type Choice = { release: PastRelease; part: RestorePart; over: number };

/** A moment with its year, because a history can be long. */
export const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d); };


/** What a destination has served, newest first, and a way back to any of it. Going back only makes a fixed copy. */
export function ReleaseList({ destination, back, gateway, mayPrepare, onFrozen, recovery, newId, children }: ReleaseListProps) {
  const place = destination.label, key = destination.id, on = back ? ` on ${place}` : '';
  /** Undefined until first read. Null: no access. */
  const [list, setList] = useState<PastRelease[] | null | undefined>(undefined);
  const [waiting, setWaiting] = useState<WaitingCopy[]>([]);
  const [unread, setUnread] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [lost, setLost] = useState<string | null>(null);
  const here = useRef(true), asked = useRef(0), shown = useRef(0), heading = useRef<HTMLHeadingElement>(null);
  const chosen = useRef(choice), open = useRef(lost);
  chosen.current = choice; open.current = lost;
  const noteId = useId(), agreeId = useId();

  const read = useCallback(async () => {
    const turn = ++asked.current;
    const [next, copies] = await Promise.all([gateway.releases(destination.id), gateway.waiting(destination.id)]).catch(() => [undefined, null] as const);
    // A slow answer still counts, unless a newer one is already shown.
    if (turn < shown.current || !here.current) return;
    if (next === undefined) return setUnread(true); // Also when others have been asked since: they may be slow for the same reason.
    shown.current = turn; setUnread(false);
    setList(next); setWaiting(copies ?? []);
    // The choice was about what is served now. If that moved on, it has to be looked at again.
    const was = chosen.current;
    if (was && !(next?.some(r => r.current && r.generation === was.over) && next.some(r => JSON.stringify(r) === JSON.stringify(was.release)))) {
      setChoice(null); setAgreed(false);
      // While a reply is missing there is only that question. If its answer has just come, that stays readable.
      if (!open.current) setTrouble(said => `${said.startsWith('The copy wasn’t made') ? 'The copy wasn’t made, and ' : ''}${destination.label} has changed since you chose. Look again.`);
    }
  }, [gateway, destination]);

  const forget = () => { try { recovery?.clear(key); } catch { /* Asking about it again is harmless. */ } };
  /** What the last request failed with. It is said once it is known that there is no copy. */
  const unmade = useRef<unknown>(undefined);
  const settle = async (operationId: string) => {
    setBusy(true);
    const r = await gateway.operation(operationId).catch(() => null);
    if (!here.current) return;
    setBusy(false);
    if (r?.status === 'applied') { forget(); return onFrozen(r.candidateId); }
    if (r?.status === 'not-applied') { forget(); setLost(null); setTrouble(notMade(unmade.current).text); return void read(); }
    setLost(operationId); setTrouble('');
  };
  useEffect(() => {
    here.current = true;
    void read();
    const look = () => { if (document.visibilityState === 'visible') void read(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', look);
    let kept: string | null = null;
    try { kept = recovery?.load(key) ?? null; } catch { /* Nothing to ask about. */ }
    if (kept) { setLost(kept); void settle(kept); }
    return () => { here.current = false; clearInterval(every); removeEventListener('focus', look); };
  }, [read]);
  // A button can go once it is answered. If it had the keyboard, hand that to the heading.
  const held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!held.current || held.current.isConnected) return;
    held.current = null;
    if (document.activeElement === document.body) heading.current?.focus();
  });

  /** A lost reply is asked about over the list, so nothing may cover that. What was chosen and written is kept, and the window is back if no copy was made. */
  const asking = !!choice && !lost && mayPrepare;
  // What opened the window can’t take the keyboard back while an answer is out.
  const had = useRef(false);
  useEffect(() => { if (had.current && !asking && document.activeElement === document.body) heading.current?.focus(); had.current = asking; }, [asking]);

  const now = list?.find(r => r.current);
  const removes = choice?.part === 'all' ? choice.release.removes : [];
  const pick = (next: Choice | null) => { setChoice(next); setAgreed(false); setNote(''); setTrouble(''); };
  const make = async () => {
    if (!choice || !now || busy) return;
    const request: RestoreRequest = { operationId: (newId ?? (() => crypto.randomUUID()))(), destinationId: destination.id, expectedGeneration: choice.over, releaseId: choice.release.releaseId, part: choice.part, removes: removes.map(r => r.path), note };
    try { recovery?.store(key, request.operationId); } catch { /* The server still has the operation. */ }
    setBusy(true); setTrouble('');
    unmade.current = undefined;
    const r = await gateway.restore(request).catch(error => { unmade.current = error; return null; });
    if (!here.current) return;
    setBusy(false);
    if (!r) return settle(request.operationId);
    forget();
    if (r.status === 'frozen') return onFrozen(r.candidateId);
    setTrouble(r.status === 'denied' ? 'You don’t have permission to bring this back, or you can’t see everything it would change.' : r.message);
    void read();
  };

  /** For what can go while it has the keyboard, wherever it is on the screen. */
  const track = { onFocus: (e: React.FocusEvent<HTMLElement>) => { held.current = e.target; }, onBlur: (e: React.FocusEvent<HTMLElement>) => { if (document.activeElement !== e.target) held.current = null; } };
  const button = (words: string, act: () => void, more: React.ComponentProps<'button'> = {}) => <button type="button" className="wb-button" onClick={act} {...more}>{words}</button>;
  return <>
    <PageHead {...(back ? { crumb: back } : {})} title={`Releases of ${place}`} />
    <div className="wb-body"><div className="wb-column" {...track}>
      <div><h2 className="wb-heading" tabIndex={-1} ref={heading}>{now ? `${place} serves ${now.releaseId}` : 'Releases'}</h2></div>
      <p>What visitors get now, what is waiting to go out, and what they had before.</p>
      {!!list && <Card title="Waiting to go out">{!waiting.length && <SettingRow title="No copy is waiting." />}{waiting.map(c => <SettingRow key={c.candidateId} title={`Copy ${c.candidateId}`} detail={<>{c.preparedBy} made it, {when(c.preparedAt)}. {c.changes === 0 ? 'It changes no fields' : c.changes === 1 ? '1 change' : `${c.changes} changes`}.{c.note && ` “${c.note}”`}</>}>
        <span className="wb-acts"><Status tone={c.approved ? 'ok' : 'busy'}>{c.approved ? 'Approved' : 'Waiting for approval'}</Status><a className="wb-button" href={`#/releases/${c.candidateId}`} aria-label={`Open copy ${c.candidateId}`}>Open</a></span></SettingRow>)}</Card>}
      {list === undefined ? !unread && <Waiting label="Reading the releases…" /> : list === null ? <p>You can’t see the releases of {place}.</p>
        : !list.length ? <Empty whole away={unread} spot={waiting.length ? undefined : 'publishing'} title={`Nothing has been published to ${place} yet`}>Each release is listed here once it is out, so that you can go back to it.</Empty>
          : <Card title="Earlier releases" detail="Bringing one back makes a fixed copy, which needs approval like any other. No draft changes, and nothing is published yet.">{list.map(r => {
            const choose = (part: RestorePart) => pick({ release: r, part, over: now!.generation });
            return <SettingRow key={r.generation} title={r.releaseId} detail={<>{r.by} published it, {when(r.at)}.{r.otherDesign ? ' It has another page design.' : ''}{r.note && ` “${r.note}”`}</>}>
              {r.current ? <Status tone="ok">Served now</Status> : mayPrepare && now && <span className="wb-acts">{r.otherDesign && <More label={r.releaseId} items={[{ label: `Use only the page design of ${r.releaseId}`, disabled: busy || !!lost, onSelect: () => choose('design') }]} />}
                {button('Bring back', () => choose('all'), { 'aria-label': `Bring back ${r.releaseId}${on}`, disabled: busy || !!lost })}</span>}</SettingRow>; })}</Card>}
      {children}
    </div></div>
    {asking && now && <Dialog title={choice.part === 'all' ? `Bring back ${choice.release.releaseId}` : `Use the page design of ${choice.release.releaseId}`} busy={busy} onClose={() => pick(null)}
      detail={choice.part === 'all' ? `Every page goes back to how it was in ${choice.release.releaseId}. The copy shows you exactly what that changes.` : `The content stays as ${place} has it now. Only the design of the pages goes back.`}>
      <div className="wb-create">
        {removes.length > 0 && <><p>Nothing was at these addresses then, so visitors would get “Page not found” there:</p><ul className="wb-plainlist">{removes.map(r => <li key={r.path}>{r.label} <code>{r.path}</code></li>)}</ul>
          <p><input id={agreeId} type="checkbox" checked={agreed} onChange={e => setAgreed(e.currentTarget.checked)} /> <label htmlFor={agreeId}>Take {removes.length === 1 ? 'this page' : 'these pages'} off {place}</label></p></>}
        <div className="wb-control"><label htmlFor={noteId}>Note for the reviewer (optional)</label><textarea id={noteId} value={note} onChange={e => setNote(e.currentTarget.value)} /></div>
        <Said>{trouble}</Said>
        <p>{removes.length > 0 && !agreed ? `Agree to taking ${removes.length === 1 ? 'the page' : 'the pages'} off first.` : `It replaces ${now.releaseId} only once it is approved and published.`}</p>
        <div className="wb-actions">{button('Cancel', () => pick(null), { disabled: busy, 'data-quiet': '' } as object)}
          <button type="button" className="wb-button" data-main="" aria-disabled={busy || (removes.length > 0 && !agreed)} onClick={() => { if (!removes.length || agreed) void make(); }}><Words of={[back ? `Make a copy for ${place}` : 'Make a fixed copy for approval', 'Making a fixed copy…']} show={busy ? 1 : 0} /></button></div>
      </div></Dialog>}
    <Notices>
      {lost && <Notice actions={<button type="button" className="wb-button" {...track} aria-disabled={busy} onClick={() => { if (!busy) void settle(lost); }}>Find out</button>}><strong>The reply was lost,</strong> so the copy may or may not have been made.</Notice>}
      {trouble && !asking && <Notice actions={button('OK', () => { setTrouble(''); heading.current?.focus(); }, track)}>{trouble}</Notice>}
      {unread && <Notice actions={button('Try again', () => void read(), track)}>Can’t read what {place} has served.{list ? ' What you see may be out of date.' : ''}</Notice>}
    </Notices></>;
}
