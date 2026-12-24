import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { RecoveryStore } from '../contracts.ts';
import type { Destination, PastRelease, ReleaseGateway, ReleaseHistory, RestorePart, RestoreRequest, WaitingCopy } from '../release-contracts.ts';
import { Dot } from './FieldSheet.tsx';

export interface ReleaseListProps {
  destination: Destination;
  gateway: ReleaseHistory & Pick<ReleaseGateway, 'operation'>;
  /** Whether this person may prepare a release. The server checks again. */
  mayPrepare: boolean;
  onFrozen(candidateId: string): void;
  /** Remembers a request whose answer never came, so coming back asks about it instead of making a second copy. */
  recovery?: RecoveryStore;
  newId?: () => string;
}
/** `over` is the release served when it was chosen, which it would replace. */
type Choice = { release: PastRelease; part: RestorePart; over: number };

const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d); };

/** What a destination has served, newest first, and a way back to any of it. Going back only makes a fixed copy. */
export function ReleaseList({ destination, gateway, mayPrepare, onFrozen, recovery, newId }: ReleaseListProps) {
  const place = destination.label, key = destination.id;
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
  const here = useRef(true), asked = useRef(0), shown = useRef(0), panel = useRef<HTMLHeadingElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const chosen = useRef(choice);
  chosen.current = choice;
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
    if (was && !(next?.some(r => r.current && r.generation === was.over) && next.some(r => JSON.stringify(r) === JSON.stringify(was.release)))) { setChoice(null); setAgreed(false); setTrouble(`${destination.label} has changed since you chose. Look again.`); heading.current?.focus(); }
  }, [gateway, destination]);

  const forget = () => { try { recovery?.clear(key); } catch { /* Asking about it again is harmless. */ } };
  const settle = async (operationId: string) => {
    setBusy(true);
    const r = await gateway.operation(operationId).catch(() => null);
    if (!here.current) return;
    setBusy(false);
    if (r?.status === 'applied') { forget(); return onFrozen(r.candidateId); }
    if (r?.status === 'not-applied') { forget(); setLost(null); setTrouble('The copy wasn’t made. You can try again.'); return void read(); }
    setLost(operationId);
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
  useEffect(() => { if (choice) panel.current?.focus(); }, [choice]);
  // A button can go once it is answered. If it had the keyboard, hand that to the heading.
  const held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!held.current || held.current.isConnected) return;
    held.current = null;
    if (document.activeElement === document.body) heading.current?.focus();
  });

  const now = list?.find(r => r.current);
  const removes = choice?.part === 'all' ? choice.release.removes : [];
  const pick = (next: Choice | null) => { setChoice(next); setAgreed(false); setNote(''); setTrouble(''); if (!next) heading.current?.focus(); };
  const make = async () => {
    if (!choice || !now || busy) return;
    const request: RestoreRequest = { operationId: (newId ?? (() => crypto.randomUUID()))(), destinationId: destination.id, expectedGeneration: choice.over, releaseId: choice.release.releaseId, part: choice.part, removes: removes.map(r => r.path), note };
    try { recovery?.store(key, request.operationId); } catch { /* The server still has the operation. */ }
    setBusy(true); setTrouble('');
    const r = await gateway.restore(request).catch(() => null);
    if (!here.current) return;
    setBusy(false);
    if (!r) return settle(request.operationId);
    forget();
    if (r.status === 'frozen') return onFrozen(r.candidateId);
    setTrouble(r.status === 'denied' ? 'You don’t have permission to bring this back, or you can’t see everything it would change.' : r.message);
    void read();
  };

  return <div className="wb-release" onFocus={e => { held.current = e.target; }} onBlur={e => { if (document.activeElement !== e.target) held.current = null; }}><div className="wb-bar"><nav aria-label="Where you are"><h1>What {place} has served</h1></nav></div>
    <div className="wb-columns"><div className="wb-main">
      <h2 className="wb-heading" tabIndex={-1} ref={heading}>{now ? `${place} serves ${now.releaseId}` : 'Releases'}</h2>
      {waiting.length > 0 && <section aria-label="Copies waiting"><h3>Waiting to go out</h3><ul className="wb-changes">{waiting.map(c => <li key={c.candidateId}><span><Dot tone={c.approved ? 'ok' : 'busy'} /></span><div>
        <h3><a href={`#/releases/${c.candidateId}`}>Copy {c.candidateId}</a>, {c.approved ? 'approved' : 'waiting for approval'}</h3><p>{c.preparedBy} made it, {when(c.preparedAt)}. {c.changes === 0 ? 'It changes no fields' : c.changes === 1 ? '1 change' : `${c.changes} changes`}.</p>{c.note && <blockquote>{c.note}</blockquote>}</div></li>)}</ul></section>}
      <h3>Earlier releases</h3>
      <p className="wb-lede">Bringing one back makes a fixed copy, which needs approval like any other. No draft changes, and nothing is published yet.</p>
      {unread && <p className="wb-alert" role="alert">Can’t read what {place} has served.{list ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void read()}>Try again</button></p>}
      {lost && <div className="wb-alert" role="alert"><p>The reply was lost, so the copy may or may not have been made.</p><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) void settle(lost); }}>Find out</button></div>}
      {trouble && <p className="wb-alert" role="alert">{trouble}</p>}
      {list === undefined ? !unread && <p role="status">Reading the releases…</p> : list === null ? <p>You can’t see the releases of {place}.</p> : !list.length ? <p>Nothing has been published to {place} yet.</p>
        : <ul className="wb-changes">{list.map(r => <li key={r.generation}><span>{r.current && <Dot tone="ok" />}</span><div><h3>{r.releaseId}{r.current ? ', served now' : ''}</h3>
          <p>{r.by} published it, {when(r.at)}.{r.otherDesign ? ' It has another page design.' : ''}</p>{r.note && <blockquote>{r.note}</blockquote>}
          {mayPrepare && now && !r.current && !lost && <div className="wb-actions"><button type="button" className="wb-button" disabled={busy} onClick={() => pick({ release: r, part: 'all', over: now!.generation })}>Bring back {r.releaseId}</button>
            {r.otherDesign && <button type="button" className="wb-button" disabled={busy} onClick={() => pick({ release: r, part: 'design', over: now!.generation })}>Use only the page design of {r.releaseId}</button>}</div>}</div></li>)}</ul>}
    </div>
    {choice && now && <aside className="wb-rail" aria-label="Bring back a release"><section>
      <h2 tabIndex={-1} ref={panel}>{choice.part === 'all' ? `Bring back ${choice.release.releaseId}` : `Use the page design of ${choice.release.releaseId}`}</h2>
      <p>{choice.part === 'all' ? `Every page goes back to how it was in ${choice.release.releaseId}. The copy shows you exactly what that changes.` : `The content stays as ${place} has it now. Only the design of the pages goes back.`}</p>
      {removes.length > 0 && <><p>These pages didn’t exist then, so visitors would get “Page not found”:</p><ul>{removes.map(r => <li key={r.path}>{r.label} <code>{r.path}</code></li>)}</ul>
        <p><input id={agreeId} type="checkbox" checked={agreed} onChange={e => setAgreed(e.currentTarget.checked)} /> <label htmlFor={agreeId}>Take {removes.length === 1 ? 'this page' : 'these pages'} off {place}</label></p></>}
      <label htmlFor={noteId}>Note for the reviewer (optional)</label><textarea id={noteId} value={note} onChange={e => setNote(e.currentTarget.value)} />
      <button type="button" className="wb-button wb-block" data-main="" aria-disabled={busy || !!lost || (removes.length > 0 && !agreed)} onClick={() => { if (!lost && (!removes.length || agreed)) void make(); }}>{busy ? 'Making a fixed copy…' : 'Make a fixed copy for approval'}</button>
      <p className="wb-small">{removes.length > 0 && !agreed ? `Agree to taking ${removes.length === 1 ? 'the page' : 'the pages'} off first.` : `It replaces ${now.releaseId} only once it is approved and published.`}</p>
      <button type="button" className="wb-plain" disabled={busy} onClick={() => pick(null)}>Cancel</button>
    </section></aside>}
    </div></div>;
}
