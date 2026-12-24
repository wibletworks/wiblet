import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { inTurn, unlessOut } from '../in-turn.ts';
import type { Between, Destination, PastRelease, ReleaseHistory, StageGateway } from '../release-contracts.ts';
import { checkedWords, standing } from '../stage-status.ts';
import { Card, Notice, Notices, PageHead, SettingRow, room } from './parts.tsx';
import { when } from './ReleaseList.tsx';

export interface Stage {
  destination: Destination;
  /** Whether only those who take part may look. Left out when that isn’t known. */
  private?: boolean | undefined;
  /** Where it is opened. For a private one, the link that lets this person in. */
  open: string;
  /** Where all of its releases are. */
  releases: string;
  /** Where its work is brought to the next one. Left out for someone who can’t prepare a copy there. */
  bring?: string | undefined;
}
export interface StageListProps {
  /** In the order work moves through them. */
  stages: Stage[];
  gateway: Pick<ReleaseHistory, 'releases' | 'waiting'> & Pick<StageGateway, 'between'>;
}
/** What one stage has. `list` is undefined until first read, and null for no access. */
interface Now { list?: PastRelease[] | null; waiting: number; unread: boolean }
/** Two stages after each other, and which release each served when that was last read. */
interface Pair { id: string; from: string; to: string; key: string }

const lists = new Intl.ListFormat('en-GB');
const served = (list: PastRelease[]) => list.find(r => r.current)?.generation ?? 0;
const keyOf = (from: number, to: number) => `${from}>${to}`;

/** Every stage beside the others: what it serves, whether that was checked, what waits there, and how it stands to the next. */
export function StageList({ stages, gateway }: StageListProps) {
  const [now, setNow] = useState<{ [id: string]: Now }>({});
  /** What comparing two of them gave, and for which releases. Undefined in `said` when there was no answer. */
  const [stands, setStands] = useState<{ [pair: string]: { key: string; said: Between | null | undefined } }>({});
  const heading = useRef<HTMLHeadingElement>(null), ids = stages.map(s => s.destination.id).join(' ');

  const read = useRef<() => void>(() => {});
  useEffect(() => {
    let here = true;
    const ask = unlessOut(id => Promise.all([gateway.releases(id), gateway.waiting(id)]).then(([list, copies]) => { if (here) setNow(was => ({ ...was, [id]: { list, waiting: copies?.length ?? 0, unread: false } })); },
      () => { if (here) setNow(was => ({ ...was, [id]: { waiting: 0, ...was[id], unread: true } })); }));
    read.current = () => ask(ids.split(' '));
    const look = () => { if (document.visibilityState === 'visible') read.current(); };
    read.current();
    const every = setInterval(look, 4000);
    addEventListener('focus', look);
    return () => { here = false; clearInterval(every); removeEventListener('focus', look); };
  }, [gateway, ids]);

  const pairs = stages.slice(1).flatMap((next, n): Pair[] => {
    const from = stages[n]!.destination.id, to = next.destination.id, [a, b] = [now[from]?.list, now[to]?.list];
    // A stage that serves nothing has nothing to bring.
    return a && b && served(a) > 0 ? [{ id: `${from}>${to}`, from, to, key: keyOf(served(a), served(b)) }] : [];
  });
  // Comparing takes a moment on a large site. So it is asked for on opening, when either serves something else and on coming back, one after the other.
  const known = useRef({ pairs, stands }), turns = useRef<ReturnType<typeof inTurn>>(undefined), asking = useRef('');
  known.current = { pairs, stands };
  useEffect(() => {
    let here = true;
    const t = turns.current = inTurn(async id => {
      const p = known.current.pairs.find(x => x.id === id);
      if (!p) return true;
      asking.current = p.id + p.key;
      const said = await gateway.between({ from: p.from, to: p.to }).catch(() => undefined);
      asking.current = '';
      if (here) setStands(was => ({ ...was, [id]: { key: said ? keyOf(said.from.generation, said.to.generation) : p.key, said } }));
      return said !== undefined;
    });
    const back = () => t.want(known.current.pairs.map(p => p.id));
    addEventListener('focus', back);
    return () => { here = false; t.end(); removeEventListener('focus', back); };
  }, [gateway]);
  useEffect(() => {
    turns.current!.want(known.current.pairs.filter(p => known.current.stands[p.id]?.key !== p.key && asking.current !== p.id + p.key).map(p => p.id));
  }, [gateway, pairs.map(p => p.id + p.key).join()]);

  // Try again goes once it has worked. If it had the keyboard, that goes to the heading.
  const held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!held.current || held.current.isConnected) return;
    held.current = null;
    if (document.activeElement === document.body) heading.current?.focus();
  });
  /** Room for what is said next is kept, so that no answer moves anything. */
  const kept = (words: React.ReactNode, onPhone: number, lines = 1) => <span style={{ display: 'block', minHeight: room(lines, onPhone) }}>{words}</span>;
  const silent = stages.filter(s => now[s.destination.id]?.unread).map(s => s.destination.label);
  return <>
    <PageHead title="Releases" />
    <div className="wb-body"><div className="wb-column">
      <div><h2 className="wb-heading" tabIndex={-1} ref={heading}>Stages</h2></div>
      <p>Each stage serves a release of its own. The drafts are the same for all of them.</p>
      {stages.map(({ destination: { id, label }, ...s }, n) => {
        const { list, waiting = 0 } = now[id] ?? {}, live = list?.find(r => r.current), next = stages[n + 1]?.destination, pair = next && pairs.find(p => p.to === next.id), stand = pair && stands[pair.id];
        const beside = !next ? '' : list === null || now[next.id]?.list === null ? 'You can’t see all of both, so nothing can be said about it.' : list && !live ? `There is nothing here yet that ${next.label} could get.`
          : !pair || !stand || stand.key !== pair.key ? `Comparing with ${next.label}…` : stand.said === undefined ? 'The server didn’t answer. It is asked again in a moment.' : stand.said ? standing(stand.said) : 'You can’t see all of both, so nothing can be said about it.';
        return <Card key={id} title={label} detail={s.private === undefined ? undefined : s.private ? 'Only for people who take part. This lets you in.' : 'Anyone at its address can look.'}>
          <SettingRow title={list === undefined ? 'Reading what it serves…' : list === null ? 'You can’t see what it serves' : live ? `Serves ${live.releaseId}` : 'Nothing published yet'}
            detail={kept(live ? `${live.by} published it, ${when(live.at)}. ${checkedWords(live.check)}` : list ? 'It is empty until something is published.' : '', 3)}>
            <a className="wb-button" href={s.open} target="_blank" rel="noreferrer" aria-label={`Open ${label}`}>Open</a></SettingRow>
          <SettingRow title="Waiting to go out" detail={kept(!list ? '' : waiting === 0 ? 'No copy is waiting.' : waiting === 1 ? '1 copy is waiting.' : `${waiting} copies are waiting.`, 1)}>
            <a className="wb-button" href={s.releases} aria-label={`Releases of ${label}`}>Releases</a></SettingRow>
          {next && <SettingRow title={`Beside ${next.label}`} detail={kept(beside, 4, 2)}>
            {/* Without a release there is nothing to bring. Its place stays, so that nothing moves when there is. */}
            {s.bring && <a className="wb-button" {...(live ? { href: s.bring } : { role: 'link', 'aria-disabled': true })} aria-label={`Bring ${label} to ${next.label}`}>Bring to {next.label}</a>}</SettingRow>}
        </Card>; })}
    </div></div>
    <Notices>{silent.length > 0 && <Notice actions={<button type="button" className="wb-button" onFocus={e => { held.current = e.currentTarget; }} onBlur={e => { if (document.activeElement !== e.currentTarget) held.current = null; }} onClick={() => read.current()}>Try again</button>}>Can’t read what {lists.format(silent)} {silent.length === 1 ? 'serves' : 'serve'}. What you see of {silent.length === 1 ? 'it' : 'them'} may be out of date.</Notice>}</Notices></>;
}
