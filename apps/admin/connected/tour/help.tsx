import { Card, PageHead, SettingRow } from '../../src/index.ts';
import { PRACTICE } from './at.ts';
import type { Tour } from './progress.ts';
import { counted, ENOUGH, goOn, type Step } from './steps.ts';
import { goTo } from './tour.tsx';

/** What someone can come back to: the tour, and a page to practise on. The manual opens on this installation. */
export function HelpScreen({ tour, steps, why }: { tour: Tour; steps: Step[]; /** Why there is nothing to show yet. */ why?: string | undefined }) {
  const kept = tour.kept && tour.kept !== 'unknown' ? tour.kept : null, able = steps.length >= ENOUGH, known = tour.kept !== undefined && tour.kept !== 'unknown';
  const last = able && kept?.step && kept.state !== 'done' ? goOn(steps, kept.step) : undefined, half = last && steps.indexOf(last) > 0 ? last : undefined;
  const go = (to: Step) => { if (known) goTo(tour, to); };
  const says = !able ? why ?? (!steps.length ? 'It begins once somebody has shared something on this site with you.' : kept?.state === 'going' ? 'It goes on once you can use more of this site again.' : 'It begins once you can use more of this site.')
    : tour.kept === 'unknown' ? 'Wiblet hasn’t said how far you are with it. It asks again by itself.'
    : kept?.state === 'going' ? `You are at step ${steps.indexOf(last!) + 1} of ${steps.length}.`
      : half ? `You left at step ${steps.indexOf(half) + 1} of ${steps.length}, ${half.title}.` : `${counted(steps.length)[0]!.toUpperCase()}${counted(steps.length).slice(1)} short steps show you where things are. Nothing on the site changes.`;
  return <><PageHead title="Help" /><div className="wb-body"><div className="wb-column">
    <Card title="Find your way">
      <SettingRow title="Installation manual" detail="Search the guides for this version of Wiblet."><a className="wb-button" href="/docs" target="_blank" rel="noopener noreferrer">Open manual in a new tab</a></SettingRow>
      <SettingRow title="The tour" detail={says}>{able && <span className="wb-actions">
        {half && kept?.state === 'left' && <button type="button" className="wb-button" onClick={() => go(half)}>Carry on</button>}
        <button type="button" className="wb-button" aria-disabled={!known} onClick={() => go(steps[0]!)}>{half || kept?.state === 'going' ? 'Start again' : kept?.state === 'done' ? 'Take it again' : 'Start the tour'}</button></span>}</SettingRow>
      {steps.some(s => s.practice) && <SettingRow title="A page to practise on" detail="It is made up, and only in this tab. Nothing you do there is stored or sent."><a className="wb-button" href={PRACTICE}>Open it</a></SettingRow>}
    </Card></div></div></>;
}
