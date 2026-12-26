import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { Icon } from '../../src/index.ts';
import { Worker } from '../../src/ui/brand.tsx';
import { HOME, PRACTICE } from './at.ts';
import type { Tour } from './progress.ts';
import { ENOUGH, goOn, type Step } from './steps.ts';

const toWork = () => document.getElementById('wb-main')?.focus();
const counted = ['no', 'one', 'two', 'three', 'four', 'five'];

/** The step that is on screen, if one is. */
export const stepOf = ({ kept }: Tour, steps: Step[]): Step | undefined => kept && kept !== 'unknown' && kept.state === 'going' && steps.length ? goOn(steps, kept.step) : undefined;

/**
 * The first look round, in a corner over the sheet. It covers nothing that can’t be scrolled clear of it, holds nobody up and changes nothing
 * but how far this person is. Each step goes to a place of theirs, and everything there works as always.
 */
export function TourPanel({ tour, steps, at }: { tour: Tour; steps: Step[]; /** The address that is open. */ at: string }) {
  const step = stepOf(tour, steps), id = useId(), title = useRef<HTMLHeadingElement>(null), pressed = useRef(false), panel = useRef<HTMLElement>(null);
  const asks = !step && tour.kept === null && at === HOME && steps.length >= ENOUGH, up = step ? at !== PRACTICE /* It leads back by itself. */ : asks;
  // After a press the words are new, so the keyboard goes to them and they are read out. It isn’t taken from anyone who only opened Wiblet.
  useEffect(() => { if (pressed.current) { pressed.current = false; title.current?.focus(); } });
  // The work under it gets this much room at its foot, so that all of it can be scrolled clear, however large the letters are.
  useLayoutEffect(() => {
    const it = panel.current, app = it?.parentElement; if (!it || !app) return;
    const say = () => app.style.setProperty('--tour', `${Math.ceil(it.offsetHeight) + 32}px`), seen = new ResizeObserver(say); say(); seen.observe(it);
    return () => { seen.disconnect(); app.style.removeProperty('--tour'); };
  }, [up]);
  const go = (to: Step) => { pressed.current = true; tour.set({ state: 'going', step: to.id }); location.hash = to.href; };
  const put = (state: 'left' | 'done') => { tour.set({ state, step: state === 'left' && step ? step.id : null }); toWork(); };
  if (!up) return null;
  if (!step) return <aside ref={panel} className="wb-tour" aria-labelledby={id} data-asks="">
      <div><h2 id={id}>Take a look round?</h2>
        <p>{counted[steps.length]![0]!.toUpperCase() + counted[steps.length]!.slice(1)} short steps show you where things are. Nothing on the site changes. You can also take it later, under Help.</p>
        <div className="wb-actions"><button type="button" className="wb-button" onClick={() => go(steps[0]!)}>Show me round</button><button type="button" className="wb-button" data-quiet="" onClick={() => put('left')}>Not now</button></div></div>
      <Worker name="lamplighter" /></aside>;
  const n = steps.indexOf(step), next = steps[n + 1], before = steps[n - 1];
  return <aside ref={panel} className="wb-tour" aria-label="Tour" onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); put('left'); } }}>
    <header><span className="wb-small">{n + 1} of {steps.length}</span><button type="button" className="wb-square" aria-label="Leave the tour" title="Leave the tour. It stays under Help." onClick={() => put('left')}><Icon name="close" /></button></header>
    {/* Every step keeps the room of the longest one, so that no button moves from one to the next. */}
    <div className="wb-tour-steps">{steps.map(s => s === step
      ? <div key={s.id}><h2 ref={title} tabIndex={-1} aria-describedby={id}>{s.title}</h2><p id={id}>{s.says}{s.onPhone && <span className="wb-tour-menu"> {s.onPhone}</span>}</p>{s.practice && <a className="wb-link" href={PRACTICE}>Practise on a made-up page</a>}</div>
      : <div key={s.id} data-off="" aria-hidden="true"><h2>{s.title}</h2><p>{s.says}{s.onPhone && <span className="wb-tour-menu"> {s.onPhone}</span>}</p>{s.practice && <span className="wb-link">Practise on a made-up page</span>}</div>)}</div>
    <div className="wb-actions"><button type="button" className="wb-button" data-quiet="" style={before ? undefined : { visibility: 'hidden' }} onClick={() => before && go(before)}>Back</button>
      <button type="button" className="wb-button" onClick={() => next ? go(next) : put('done')}>{next ? 'Next' : 'Finish'}</button></div>
  </aside>;
}
