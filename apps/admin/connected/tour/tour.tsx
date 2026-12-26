import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { Icon } from '../../src/index.ts';
import { Worker } from '../../src/ui/brand.tsx';
import { HOME, PRACTICE } from './at.ts';
import type { Tour } from './progress.ts';
import { counted, ENOUGH, goOn, type Step } from './steps.ts';

const toWork = () => document.getElementById('wb-main')?.focus();
/** The sidebar is behind a button on a phone, and only one of the two sentences shows. */
const said = ({ list }: Step) => list && <><span className="wb-tour-beside"> {list.beside}</span><span className="wb-tour-menu"> {list.behind}</span></>;
const first = (word: string) => word[0]!.toUpperCase() + word.slice(1);

/** When someone pressed, here or in Help. The keyboard then goes to the step’s words, so that they are read out. Later it is somewhere else for a reason. */
let pressed = 0;
/** Someone went on to work meanwhile. Then the keyboard stays there. Of a preview, which is a document of its own, it can’t be told whether they type or only read. */
const typing = () => !!document.activeElement?.matches('input, textarea, select, [contenteditable], iframe');
/** The keyboard was in a card that is just going. Only one that comes in its place, in the same moment, takes it over. */
let orphaned = false;
export const goTo = (tour: Tour, to: Step) => { pressed = Date.now(); tour.set({ state: 'going', step: to.id }); location.hash = to.href; };

/** The step that is on screen, if one is. While too little is left to show, the tour waits where it is. */
export const stepOf = ({ kept }: Tour, steps: Step[]): Step | undefined => kept && kept !== 'unknown' && kept.state === 'going' && steps.length >= ENOUGH ? goOn(steps, kept.step) : undefined;

/**
 * The first look round, in a corner over the sheet. It covers nothing that can’t be scrolled clear of it, holds nobody up and changes nothing
 * but how far this person is. Each step goes to a place of theirs, and everything there works as always.
 */
export function TourPanel({ tour, steps, at }: { tour: Tour; /** None until the server has said all that they go by, so that nobody is asked or led by half of it. */ steps: Step[]; /** The address that is open. */ at: string }) {
  const step = stepOf(tour, steps), id = useId(), title = useRef<HTMLHeadingElement>(null), panel = useRef<HTMLElement>(null);
  const asks = !step && tour.kept === null && at === HOME && steps.length >= ENOUGH, up = step ? at !== PRACTICE /* It leads back by itself. */ : asks;
  // The keyboard isn’t taken from anyone who only opened Wiblet.
  useEffect(() => { if (pressed && title.current) { if (Date.now() - pressed < 3000 && !typing()) title.current.focus(); pressed = 0; } });
  // The work under it gets this much room at its foot, so that all of it can be scrolled clear, however large the letters are.
  useLayoutEffect(() => {
    const it = panel.current, app = it?.parentElement; if (!it || !app) return;
    const say = () => app.style.setProperty('--tour', `${Math.ceil(it.offsetHeight) + 32}px`), seen = new ResizeObserver(say); say(); seen.observe(it);
    return () => { seen.disconnect(); app.style.removeProperty('--tour'); };
  }, [up]);
  // Some screens draw everything anew, this too. Then the keyboard, if it was here, goes to the words again.
  useLayoutEffect(() => {
    if (orphaned) { orphaned = false; pressed = Date.now(); }
    const it = panel.current;
    return () => { if (!it?.contains(document.activeElement)) return; orphaned = true; queueMicrotask(() => { if (orphaned && document.activeElement === document.body) toWork(); orphaned = false; }); };
  }, [up]);
  // Another tab may end it while the keyboard is in the card. Then it goes to the work, and not to nowhere.
  const inside = useRef(false);
  useLayoutEffect(() => { if (up) return; if (inside.current && document.activeElement === document.body) toWork(); inside.current = false; }, [up]);
  const holds = { onFocus: () => { inside.current = true; }, onBlur: (e: React.FocusEvent) => { if (e.relatedTarget) inside.current = false; } };
  const go = (to: Step) => goTo(tour, to);
  const put = (state: 'left' | 'done') => { tour.set({ state, step: state === 'left' && step ? step.id : null }); toWork(); };
  if (!up) return null;
  if (!step) return <aside ref={panel} className="wb-tour" aria-labelledby={id} data-asks="" {...holds}>
      <div><h2 id={id}>Take a look round?</h2>
        <p>{first(counted(steps.length))} short steps show you where things are. Nothing on the site changes. You can also take this tour later, under Help.</p>
        <div className="wb-actions"><button type="button" className="wb-button" onClick={() => go(steps[0]!)}>Show me round</button><button type="button" className="wb-button" data-quiet="" onClick={() => put('left')}>Not now</button></div></div>
      <Worker name="lamplighter" /></aside>;
  const n = steps.indexOf(step), next = steps[n + 1], before = steps[n - 1];
  return <aside ref={panel} className="wb-tour" aria-label="Tour" {...holds} onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); put('left'); } }}>
    <header><span id={`${id}-n`} className="wb-small">{n + 1} of {steps.length}</span><button type="button" className="wb-square" aria-label="Leave the tour" title="Leave the tour. It stays under Help." onClick={() => put('left')}><Icon name="close" /></button></header>
    {/* Every step keeps the room of the longest one, so that no button moves from one to the next. */}
    <div className="wb-tour-steps">{steps.map(s => s === step
      ? <div key={s.id}><h2 ref={title} tabIndex={-1} aria-describedby={`${id}-n ${id}`}>{s.title}</h2><p id={id}>{s.says}{said(s)}</p>{s.practice && <a className="wb-link" href={PRACTICE}>Practise on a made-up page</a>}</div>
      : <div key={s.id} data-off="" aria-hidden="true"><h2>{s.title}</h2><p>{s.says}{said(s)}</p>{s.practice && <span className="wb-link">Practise on a made-up page</span>}</div>)}</div>
    <div className="wb-actions"><button type="button" className="wb-button" data-quiet="" style={before ? undefined : { visibility: 'hidden' }} onClick={() => before && go(before)}>Back</button>
      <button type="button" className="wb-button" onClick={() => next ? go(next) : put('done')}>{next ? 'Next' : 'Finish'}</button></div>
  </aside>;
}
