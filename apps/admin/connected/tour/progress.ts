import { useEffect, useMemo, useState } from 'react';
import type { Connection } from '../connection.ts';
import { STEPS, type StepId } from './steps.ts';

/** `going`: it is on screen. `left`: put away before its end, or never begun. `done`: gone through. */
export interface Kept { state: 'going' | 'left' | 'done'; step: StepId | null }
/** Undefined while it is read, and null for someone who was never asked. `unknown`: the server didn’t say, so nobody is asked anything, or can begin. */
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

/** What names one press at the server. Undefined if the answer doesn’t say, and null where nobody was asked yet. */
const markIn = (answer: unknown): string | null | undefined => !plain(answer) || !('tour' in answer) ? undefined : answer.tour === null ? null : plain(answer.tour) && typeof answer.tour.mark === 'string' ? answer.tour.mark : undefined;

/**
 * What is so on this screen, and at the server once it answers. In one tab the last press wins, so quick ones are one wish. Nothing waits for
 * it: it is only how far someone is. Every press says which one it was made on, and the server takes it only if that is still the last. So what
 * is sent late, or again after no answer, never undoes what another tab did: this one goes on from there instead.
 */
export function progress(ask: Ask, first = 5000) {
  let now: Known, owed: Kept & { mark: string } | null = null, busy = false, told = 0, looks = 0, latest = 0, wait = first, timer: ReturnType<typeof setTimeout> | undefined, ended = false;
  /** The press that the server had last, as far as this tab knows. Undefined until it said. Then this tab’s own that it may have, although no answer came. */
  let base: string | null | undefined; const tried = new Set<string>();
  const heard = new Set<() => void>(), say = (next: Known) => { if (JSON.stringify(next) !== JSON.stringify(now)) { now = next; heard.forEach(f => f()); } };
  const later = () => { clearTimeout(timer); if (!ended) timer = setTimeout(() => void line.again(), wait); wait = Math.min(wait * 2, 60_000); };
  const send = async () => {
    if (busy) return;
    busy = true;
    while (owed) {
      const sent = owed; tried.add(sent.mark);
      let answer: unknown, has: string | null | undefined; try { answer = await ask('/api/tour', { ...sent, after: base }); has = markIn(answer); } catch { /* As if it said nothing. */ }
      if (has === undefined) { later(); break; }
      told++; wait = first; base = has;
      if (has === sent.mark) { tried.clear(); if (owed === sent) owed = null; }
      // An earlier press of this tab, of which the answer was lost, is no other tab. The last one goes on from it.
      else if (has === null || !tried.has(has)) { owed = null; tried.clear(); say(keptIn(answer)); if (now === 'unknown') later(); }
    }
    busy = false;
  };
  const line = {
    get: () => now, subscribe: (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; },
    /** Does nothing before the server has said how far they are: nobody can tell then what it would undo. */
    set(next: Kept) { if (base === undefined) return; told++; owed = { ...next, mark: crypto.randomUUID() }; say(next); void send(); },
    async read() {
      // Whoever did something meanwhile is further, and so is a look that began later and answered first.
      const mine = told, look = ++looks;
      try {
        const answer = await ask('/api/tour'), has = markIn(answer), is = keptIn(answer); if (has === undefined) throw new Error('It says nothing of the tour'); // That is no answer.
        if (mine !== told || look <= latest) return;
        latest = look; base = has; say(is); if (is === 'unknown') later(); else wait = first;
      } catch { if (now === undefined || now === 'unknown') { say('unknown'); later(); } }
    },
    /** On coming back to the window, and a while after no answer. */
    again: () => owed ? send() : line.read(),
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
