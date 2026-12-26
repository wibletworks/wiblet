import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, SettingRow, room } from '../../src/index.ts';
import { draftAt } from '../draft-address.ts';
import { openAt, prepares, RELEASES, reviewAt, usual } from '../places.ts';
import { useChanges, usePlaces, type Answered } from '../release-area.tsx';
import { releaseConnection, type Line, type Place } from '../release-connection.ts';

/** What is known of the place that this person’s changes go to. */
export interface Known {
  /** Undefined until the server has said where they take part. */
  places: Place[] | undefined;
  /** That has taken too long. It is still asked for. */
  late?: boolean;
  /** Where their changes went last, in this tab. */
  last?: string | null;
  /** What the newest comparison said, and how many entries differ. Undefined until the first, and again from the moment something came in until one asked for after that. */
  answer?: Answered | undefined; differ?: number | undefined;
}
export interface Step { title: string; detail: string; /** Left out while there is nothing to press. */ go?: { label: string; href: string; /** In a window of its own. */ out?: true } }

/** How far the site’s newest files have got towards visitors, and the one thing to do next. It never says that something is there before the server has. */
export function stepOf({ places, late, last = null, answer, differ }: Known): Step {
  if (!places) return late ? { title: 'Can’t tell what is published', detail: 'The server didn’t answer. This tries again by itself.' } : { title: 'Reading what is published…', detail: '' };
  const place = usual(places, last), several = places.length > 1 || !!place?.private;
  if (!place) return { title: 'You can’t publish from here yet', detail: 'Publishing isn’t on, or you have no part in it. General shows which. Whoever runs this Wiblet can change it.', go: { label: 'Open General', href: '#/installation' } };
  const where = place.label, next = places[places.indexOf(place) + 1], after = next ? ` After that, Releases shows how ${next.label} stands beside it.` : '';
  if (!prepares(place)) return { title: `Others send changes to ${where}`, detail: 'You can’t prepare a release there. Releases has the copies that you may see.', go: { label: 'Releases', href: RELEASES } };
  const review = { label: place.alone ? 'Review and publish' : 'Review changes', href: reviewAt(null, undefined, several ? place.id : undefined) };
  const its = answer?.of === place.id ? answer : undefined;
  if (its?.lost) return { title: `Can’t compare the drafts with ${where}`, detail: 'The server didn’t answer. This tries again by itself.', go: review };
  if (its && its.serving === undefined) return { title: `You can’t compare the drafts with ${where} any more`, detail: 'What you may do there has changed. Releases has the copies that you may see.', go: { label: 'Releases', href: RELEASES } };
  if (!its || differ === undefined) return { title: `Comparing the drafts with ${where}…`, detail: '' };
  const things = differ === 1 ? '1 thing in the drafts isn’t there yet, or has changed since.' : `${differ} things in the drafts aren’t there yet, or have changed since.`;
  // An empty stage has the design of the moment it was set up, and the first release keeps that one unless the newer is ticked.
  if (!its.serving) return { title: `Nothing is on ${where} yet`, detail: its.design ? `Tick “Use the new page design” when you review. Without it, the first release goes out with an earlier one.${after}` : `The first release takes the newest page design with it.${after}`, go: review };
  if (its.design) return { title: `The newest page design isn’t on ${where} yet`, detail: `Tick “Use the new page design” when you review. It is never ticked for you, because it can change every page.${after}`, go: review };
  if (differ) return { title: `${where} has the newest page design`, detail: `${things}${after}`, go: review };
  return { title: `${where} has everything`, detail: next ? `Releases shows how ${next.label} stands beside it.` : 'What comes in next shows here.', go: next ? { label: 'Releases', href: RELEASES } : { label: `Open ${where}`, href: openAt(place), out: true } };
}

/** On Source, under what changed there: where to look at what came in, and how it gets to visitors. It only reads, and leads to the screens that do it. `when` changes when something came in, and what was compared before that no longer counts. */
export function OnItsWay({ line, when }: { line: Line; when: string }) {
  const now = useRef(when), about = useRef(when); now.current = when;
  const releases = useMemo(() => { const r = releaseConnection(line); return { ...r, async compare(asked: Parameters<typeof r.compare>[0]) { const at = now.current; try { return await r.compare(asked); } finally { about.current = at; } } }; }, [line]), places = usePlaces(releases), [last] = useState(() => line.keep('place').load('changes')), [late, setLate] = useState(false), [said, setSaid] = useState<Answered & { when: string }>();
  useEffect(() => { const enough = setTimeout(() => setLate(true), 3000); return () => clearTimeout(enough); }, []);
  const place = places && usual(places, last), heard = useChanges(releases, place && prepares(place) ? place.id : null, when, say => { const at = about.current; setSaid(was => ({ ...say(was), when: at })); }), answer = said?.when === when ? said : undefined;
  const { title, detail, go } = stepOf({ places, late, last, answer, differ: heard && heard.of === place?.id ? heard.changes.size : undefined });
  return <Card title="On its way to visitors" detail="What you bring in goes out like any other change.">
    <SettingRow title="In the drafts" detail="Every page as it is now, with what people wrote. Visitors don’t see it."><a className="wb-button" href={draftAt('/')} target="_blank" rel="noopener">Look at the pages<span className="wb-vh"> in a new tab</span></a></SettingRow>
    {/* Room for the longest of these, and on a phone for the button under it, so that an answer moves nothing. The button keeps its place too. */}
    <div className="wb-next" style={{ minHeight: `calc(${room(5, 10)} + 20px)` }}><SettingRow title={title} detail={detail}>{go && <a className="wb-button" href={go.href} {...(go.out ? { target: '_blank', rel: 'noreferrer' } : {})}>{go.label}{go.out && <span className="wb-vh"> in a new tab</span>}</a>}</SettingRow></div>
  </Card>;
}
