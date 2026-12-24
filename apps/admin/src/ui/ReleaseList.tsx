import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { RecoveryStore } from '../contracts.ts';
import type { Destination, PastRelease, ReleaseGateway, ReleaseHistory, RestorePart, RestoreRequest, WaitingCopy } from '../release-contracts.ts';
import { Dialog, Empty, More, Notice, Notices, PageHead, Row, Rows, Said, Status, Waiting, Words } from './parts.tsx';
import { Icon } from './icons.tsx';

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
  const here = useRef(true), asked = useRef(0), shown = useRef(0), heading = useRef<HTMLHeadingElement>(null), body = useRef<HTMLDivElement>(null), all = useRef<HTMLDivElement>(null);
  const chosen = useRef(choice);
  chosen.current = choice;
  const id = useId();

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
    if (was && !(next?.some(r => r.current && r.generation === was.over) && next.some(r => JSON.stringify(r) === JSON.stringify(was.release)))) { setChoice(null); setAgreed(false); setTrouble(`${destination.label} has changed since you chose. Look again.`); }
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
  // A button can go once it is answered. If it had the keyboard, hand that to what is served now, or to the list if nothing is.
  const held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (held.current && !held.current.isConnected) { held.current = null; if (document.activeElement === document.body) (heading.current ?? body.current)?.focus({ preventScroll: true }); }
    // React hears nothing when a window that closes hands the keyboard back.
    if (all.current!.contains(document.activeElement)) held.current = document.activeElement as HTMLElement;
  });

  const now = list?.find(r => r.current);
  const removes = choice?.part === 'all' ? choice.release.removes : [];
  const pick = (next: Choice | null) => { setChoice(next); setAgreed(false); setNote(''); setTrouble(''); };
  const make = async () => {
    if (!choice || !now || busy) return;
    if (removes.length && !agreed) return setTrouble(`Agree to taking ${removes.length === 1 ? 'the page' : 'the pages'} off first.`);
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

  const earlier = list?.filter(r => !r.current) ?? [], asking = !!choice && !!now && !lost, off = busy || !!lost;
  const again = <button type="button" className="wb-button" onClick={() => void read()}>Try again</button>;
  const said = (words: string, note: string) => <span className="wb-in-full">{words}{note && <q>{note}</q>}</span>;
  const outdated = `Can’t read what ${place} has served.${list ? ' What you see may be out of date.' : ''}`;
  const published = (r: PastRelease) => said(`${r.by} published it, ${when(r.at)}.${r.otherDesign ? ' It has another page design.' : ''}`, r.note);
  return <div ref={all} className="wb-whole" onFocus={e => { held.current = e.target; }} onBlur={e => { if (document.activeElement !== e.target) held.current = null; }}><PageHead title={`Releases of ${place}`} />
    <div className="wb-body" tabIndex={-1} ref={body}>
      {!list ? list === null ? <Empty title={`You can’t see the releases of ${place}.`}>Ask a site administrator if you need to.</Empty>
        : unread ? <div role="alert"><Empty title={`Can’t read what ${place} has served.`} action={again}>The server didn’t answer. Nothing has been lost.</Empty></div> : <Waiting label="Reading the releases…" rows={4} />
        : <>
          {/* Always there and as tall as one with a short note, so that the first copy to arrive moves nothing. */}
          <div className="wb-waits"><Rows label="Waiting to go out">{waiting.length ? waiting.map(c => <Row key={c.candidateId} href={`#/releases/${c.candidateId}`} title={`Copy ${c.candidateId}`}
            detail={said(`${c.preparedBy} made it, ${when(c.preparedAt)}. ${c.changes === 0 ? 'It changes no fields' : c.changes === 1 ? '1 change' : `${c.changes} changes`}.`, c.note)}
            status={<Status tone={c.approved ? 'ok' : 'busy'}>{c.approved ? 'Approved' : 'Waiting for approval'}</Status>} />) : <li className="wb-row"><div><small>Nothing is waiting.</small></div></li>}</Rows></div>
          {now && <Rows label={`${place} serves ${now.releaseId}`} at={heading}><Row title={now.releaseId} detail={published(now)} status={<Status tone="ok">Served now</Status>} /></Rows>}
          {earlier.length > 0 ? <Rows label="Earlier releases">{earlier.map(r => <Row key={r.generation} title={r.releaseId} detail={published(r)}
            actions={mayPrepare && now && <><button type="button" className="wb-button" aria-disabled={off} onClick={() => { if (!off) pick({ release: r, part: 'all', over: now.generation }); }}>Bring back {r.releaseId}</button>
              <span className="wb-room">{r.otherDesign && <More label={r.releaseId} items={[{ label: `Use only the page design of ${r.releaseId}`, disabled: off, onSelect: () => pick({ release: r, part: 'design', over: now.generation }) }]} />}</span></>} />)}</Rows>
            : !list.length && <Empty title={`Nothing has been published to ${place} yet.`} />}
        </>}
    </div>
    <Notices>
      {trouble && !asking && <Notice actions={<button type="button" className="wb-square" aria-label="Close" onClick={() => setTrouble('')}><Icon name="close" /></button>}>{trouble}</Notice>}
      {lost && <Notice actions={<button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) void settle(lost); }}><Words of={['Find out', 'Looking it up…']} show={busy ? 1 : 0} /></button>}>The reply was lost, so the copy may or may not have been made.</Notice>}
      {unread && list !== undefined && <Notice actions={again}>{outdated}</Notice>}
    </Notices>
    {asking && <Dialog title={choice.part === 'all' ? `Bring back ${choice.release.releaseId}` : `Use the page design of ${choice.release.releaseId}`} busy={busy} onClose={() => pick(null)}
      detail={choice.part === 'all' ? `Every page goes back to how it was in ${choice.release.releaseId}. The copy shows you exactly what that changes.` : `The content stays as ${place} has it now. Only the design of the pages goes back.`}>
      <form className="wb-ask" onSubmit={e => { e.preventDefault(); void make(); }}>
        {removes.length > 0 && <><p id={`${id}-gone`}>These pages didn’t exist then, so visitors would get “Page not found”:</p><ul>{removes.map(r => <li key={r.path}>{r.label} <code>{r.path}</code></li>)}</ul>
          <label className="wb-agree"><input type="checkbox" checked={agreed} aria-describedby={`${id}-gone`} onChange={e => { setAgreed(e.currentTarget.checked); setTrouble(''); }} />Take {removes.length === 1 ? 'this page' : 'these pages'} off {place}</label></>}
        <label>Note for the reviewer (optional)<textarea value={note} onChange={e => setNote(e.currentTarget.value)} /></label>
        <p className="wb-small">This makes a fixed copy, which needs approval like any other. It replaces {now.releaseId} only once it is approved and published. No draft changes.</p>
        <Said>{trouble || (unread && outdated)}</Said>
        <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) pick(null); }}>Cancel</button>
          <button className="wb-button" data-main="" aria-disabled={busy}><Words of={['Make a fixed copy for approval', 'Making a fixed copy…']} show={busy ? 1 : 0} /></button></div>
      </form></Dialog>}
  </div>;
}
