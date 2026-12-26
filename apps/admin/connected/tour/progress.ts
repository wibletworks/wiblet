import { useEffect, useMemo, useState } from 'react';
import type { Connection } from '../connection.ts';
import { STEPS, type StepId } from './steps.ts';

/** `going`: it is on screen. `left`: put away before its end, or never begun. `done`: gone through. */
export interface Kept { state: 'going' | 'left' | 'done'; step: StepId | null }
/** Undefined while it is read, and null for someone who was never asked. `unknown`: the server didn’t say, so nobody is asked anything. */
export type Known = Kept | null | undefined | 'unknown';
type Ask = Pick<Connection, 'request'>['request'];

const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A step or a state from another version is no reason to begin again: it is left as it was, and nobody is asked. */
export function keptIn(answer: unknown): Known {
  if (!plain(answer) || !('tour' in answer)) return 'unknown';
  const { tour } = answer;
  if (tour === null) return null;
  if (!plain(tour) || !['going', 'left', 'done'].includes(tour.state as string)) return 'unknown';
  const step = STEPS.includes(tour.step as StepId) ? tour.step as StepId : null;
  return { state: tour.state === 'going' && !step ? 'left' : tour.state as Kept['state'], step };
}

/**
 * What is so on this screen, and at the server once it answers. The last press wins, so quick ones are one wish. Nothing waits for it: it is only
 * how far someone is. What the server hasn't had is sent again by itself, unless another tab went on meanwhile.
 */
export function progress(ask: Ask, first = 5000) {
  let now: Known, owed: Kept | null = null, busy = false, told = 0, looks = 0, latest = 0, wait = first, timer: ReturnType<typeof setTimeout> | undefined, ended = false;
  /** What the server is known to have, and what may have reached it although no answer came. */
  let there: string | undefined; const tried = new Set<string>();
  const heard = new Set<() => void>(), say = (next: Known) => { if (JSON.stringify(next) !== JSON.stringify(now)) { now = next; heard.forEach(f => f()); } };
  const later = () => { clearTimeout(timer); if (!ended) timer = setTimeout(() => void line.again(), wait); wait = Math.min(wait * 2, 60_000); };
  const send = async () => {
    if (busy) return;
    busy = true;
    while (owed) {
      const sent: Kept = owed, said = JSON.stringify(sent); tried.add(said);
      try { await ask('/api/tour', sent); } catch { later(); break; }
      there = said; tried.clear(); wait = first; if (owed === sent) owed = null;
    }
    busy = false;
  };
  const line = {
    get: () => now, subscribe: (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; },
    set(next: Kept) { told++; owed = next; say(next); void send(); },
    async read() {
      // Whoever did something meanwhile is further, and so is a look that began later and answered first.
      const mine = told, look = ++looks;
      try { const answer = keptIn(await ask('/api/tour')); if (mine === told && look > latest) { latest = look; there = JSON.stringify(answer); say(answer); } } catch { if (now === undefined) say('unknown'); }
    },
    /** On coming back to the window, and a while after no answer. Another tab may be further, and then what this one still has to send is out of date. */
    async again() {
      if (!owed) { if (now === null || now === 'unknown' || now?.state === 'going') await line.read(); return; }
      if (busy) return;
      const mine = told, had = there, look = ++looks;
      try {
        const answer = keptIn(await ask('/api/tour')), is = JSON.stringify(answer); if (mine !== told || look <= latest) return;
        latest = look;
        if (had !== undefined && answer !== 'unknown' && is !== had && !tried.has(is)) { owed = null; there = is; tried.clear(); say(answer); } else await send();
      } catch { later(); }
    },
    end() { ended = true; clearTimeout(timer); },
  };
  return line;
}
export type Progress = ReturnType<typeof progress>;
export interface Tour { kept: Known; set(next: Kept): void }

export function useTour(link: Pick<Connection, 'request'>): Tour {
  const line = useMemo(() => progress(link.request.bind(link)), [link]), [kept, setKept] = useState<Known>(undefined);
  useEffect(() => {
    const off = line.subscribe(() => setKept(line.get())), back = () => void line.again();
    void line.read(); addEventListener('focus', back);
    return () => { off(); line.end(); removeEventListener('focus', back); };
  }, [line]);
  return useMemo(() => ({ kept, set: line.set }), [kept, line]);
}
