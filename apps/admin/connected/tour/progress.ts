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

/** What is so on this screen, and at the server once it answers. The newest wins, so quick presses are one wish. Nothing waits for it: it is only how far someone is. */
export function progress(ask: Ask) {
  let now: Known, owed: Kept | null = null, busy = false, told = 0, looks = 0, latest = 0;
  const heard = new Set<() => void>(), say = (next: Known) => { if (JSON.stringify(next) !== JSON.stringify(now)) { now = next; heard.forEach(f => f()); } };
  const send = async () => {
    if (busy) return;
    busy = true;
    while (owed) { const sent: Kept = owed; try { await ask('/api/tour', sent); } catch { break; } if (owed === sent) owed = null; }
    busy = false;
  };
  return {
    get: () => now, subscribe: (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; },
    set(next: Kept) { told++; owed = next; say(next); void send(); },
    async read() {
      // Whoever did something meanwhile is further, and so is a look that began later and answered first.
      const mine = told, look = ++looks;
      try { const answer = keptIn(await ask('/api/tour')); if (mine === told && look > latest) { latest = look; say(answer); } } catch { if (now === undefined) say('unknown'); }
    },
    /** On coming back to the window: what the server hasn’t had yet goes first, and otherwise another tab may be further. Once it is over there is nothing to ask. */
    async again() { if (owed) return send(); if (now === null || now === 'unknown' || now?.state === 'going') return this.read(); },
  };
}
export type Progress = ReturnType<typeof progress>;
export interface Tour { kept: Known; set(next: Kept): void }

export function useTour(link: Pick<Connection, 'request'>): Tour {
  const line = useMemo(() => progress(link.request.bind(link)), [link]), [kept, setKept] = useState<Known>(undefined);
  useEffect(() => {
    const off = line.subscribe(() => setKept(line.get())), back = () => void line.again();
    void line.read(); addEventListener('focus', back);
    return () => { off(); removeEventListener('focus', back); };
  }, [line]);
  return useMemo(() => ({ kept, set: line.set }), [kept, line]);
}
