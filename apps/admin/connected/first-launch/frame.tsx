import { useEffect, useRef, useState } from 'react';
import { Lockup, Said, Words } from '../../src/index.ts';
import { CREW, Worker } from '../../src/ui/brand.tsx';
import type { Person } from '../connection.ts';
import { SourceCode } from '../source.tsx';
import type { Trouble } from './contract.ts';

/** Around every step: whose Wiblet it is at the top, one sheet that keeps its size, and the way back and on at its foot, always in the same place. */
export function Desk({ person, onSignOut, children }: { person: Person; onSignOut?: (() => void) | undefined; children: React.ReactNode }) {
  return <div className="wb-app wb-launch"><header><Lockup /><p><span>{person.name || person.email}</span>{onSignOut && <button type="button" className="wb-button" data-quiet="" onClick={onSignOut}>Sign out</button>}</p></header>
    <main>{children}</main><SourceCode /></div>;
}

export interface Going { /** What the button says, then what it says while it works. */ of: string[]; /** Which of them, where a step has several buttons in one place: it is as wide as the widest from the start. Otherwise the first, or the last while it works. */ show?: number; works?: boolean; /** It can’t be pressed yet. */ off?: boolean }
/**
 * One step: one idea, and one filled button. `trouble` has a line of its own above the foot. A step with one field puts `Say` under that field instead, and passes null.
 * A worker stands at the right for as long as nothing is wrong: `away` keeps its room.
 */
export function Step({ crumb, title, lead, worker, away, trouble, said, back, skip, main, note, onGo, children }: {
  crumb?: string | undefined; title: string; lead?: React.ReactNode; worker?: keyof typeof CREW; away?: boolean; trouble?: Trouble | undefined | null; /** The ID of that line, for a field that it is about. */ said?: string;
  back?: (() => void) | undefined; /** Out of Git, to a new site: beside Back at every step of it. */ skip?: (() => void) | undefined; main?: Going | undefined; /** Quiet words at the foot of a step that has no button. */ note?: string; onGo?(): void; children?: React.ReactNode;
}) {
  const say = trouble !== null && <Say {...(said ? { id: said } : {})} trouble={trouble} />;
  const head = useRef<HTMLHeadingElement>(null);
  // Someone who listens hears where they are now, and Tab goes on from there.
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [title]);
  return <form className="wb-sheet-step" method="post" data-with={worker ? '' : undefined} onSubmit={e => { e.preventDefault(); if (main && !main.works && !main.off) onGo?.(); }}>
    <div className="wb-step-in"><div className="wb-step-what"><p className="wb-step-crumb">{crumb}</p><h1 ref={head} tabIndex={-1}>{title}</h1>{lead && <p className="wb-step-lead">{lead}</p>}{children}{worker && say}</div>
      {worker && <Worker name={worker} away={away ?? !!trouble} />}</div>
    {!worker && say}
    <footer>{back && <button type="button" className="wb-button" data-quiet="" onClick={back}>Back</button>}{skip && <button type="button" className="wb-button" data-quiet="" onClick={skip} aria-label="Skip, start a new site"><span>Skip<span className="wb-wide">, start a new site</span></span></button>}
      {main && <button className="wb-button" data-main="" aria-disabled={main.works || main.off}><Words of={main.of} show={main.show ?? (main.works ? main.of.length - 1 : 0)} /></button>}{note && <p className="wb-small">{note}</p>}</footer>
  </form>;
}

/** What went wrong and what to do about it, in room that is always kept for it. */
export const Say = ({ id, trouble }: { id?: string; trouble?: Trouble | undefined }) => <div className="wb-say"><Said {...(id ? { id } : {})}>{trouble && <><strong>{trouble.says}</strong>{trouble.fix && ` ${trouble.fix}`}</>}</Said></div>;

/** One line to take elsewhere. */
export function Copyable({ text, label }: { text: string; label: string }) {
  const [said, setSaid] = useState<'' | 'done' | 'no'>(''), line = useRef<HTMLElement>(null);
  useEffect(() => { if (said !== 'done') return; const later = setTimeout(() => setSaid(''), 2500); return () => clearTimeout(later); }, [said]);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setSaid('done'); } catch { getSelection()?.selectAllChildren(line.current!); setSaid('no'); } };
  return <div className="wb-copyable"><code ref={line} role="group" aria-label={label} tabIndex={0}>{text}</code><button type="button" className="wb-button" onClick={() => void copy()} aria-label={`Copy ${label.toLowerCase()}`}><Words of={['Copy', 'Copied', 'Selected']} show={said === 'done' ? 1 : said === 'no' ? 2 : 0} /></button>
    <span className="wb-vh" role="status">{said === 'done' ? `${label} copied.` : said === 'no' ? 'Couldn’t copy. It is selected, so copy it yourself.' : ''}</span></div>;
}
