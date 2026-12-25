import { isName, keyOf, onlyNamed, type ComposeInput, type Pick as Choice } from './compose.ts';
import { same } from './json.ts';
import type { Json } from './contracts.ts';
import type { Comparison, Difference } from './release-contracts.ts';
import { DESIGN, DETAILS, MENUS, PAGE } from './site.ts';

type Picks = ComposeInput['picks'];
type Given = Pick<ComposeInput, 'comparison' | 'unsettled'>;

/** Everyone but this person whose work a difference has. One with no known author counts as somebody’s. */
export const partners = (d: Difference): string[] => d.mine ? [] : d.others ?? [d.changedBy ?? 'someone'];
export const allPartners = (rows: Difference[]) => [...new Set(rows.flatMap(partners))];

/** Whether a change can go with the others in one act. One that is blocked, unsaved, in dispute or older than a live correction needs a look of its own, so nothing ticks it for anyone. */
export const ready = ({ comparison, unsettled }: Given, d: Difference) =>
  !d.corrected && (d.away || !unsettled[d.recordId]?.[d.fieldId]) && !comparison.blockers.some(b => keyOf(b) === keyOf(d));

/** `picks` with every one of `rows` that is ready. What was ticked already keeps the value chosen for it. */
export function include(given: Given, picks: Picks, rows: Difference[]): Picks {
  return { ...Object.fromEntries(rows.filter(d => ready(given, d)).map(d => [keyOf(d), { value: d.draft }])), ...picks };
}

/** Names of entries that these picks link to and that aren’t out yet. Without its name such a link can’t go. */
export const missingNames = ({ comparison }: Given, picks: Picks): Difference[] =>
  comparison.differences.filter(n => isName(n) && n.live === null && !picks[keyOf(n)] && comparison.differences.some(d => picks[keyOf(d)]?.value === n.recordId));

const bare = (v: Json | undefined) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
/** Pages, menus and settings that aren’t out at all, while something of them isn’t ticked. A page design that is made for them draws an empty menu, a page without its opening words, or no such page. One row for each. */
export const missingParts = (given: Given, picks: Picks): Difference[] => {
  const { comparison } = given, rows = (id: string) => comparison.differences.filter(d => d.recordId === id);
  return comparison.differences.filter((d, n, all) => all.findIndex(x => x.recordId === d.recordId) === n && rows(d.recordId).every(x => bare(x.live)) && rows(d.recordId).some(x => ready(given, x) && !picks[keyOf(x)])
    && (d.recordId === DETAILS || d.recordId === DESIGN || d.recordId.startsWith(MENUS) || rows(d.recordId).some(x => x.fieldId === PAGE.path && !bare(x.draft))));
};

/**
 * What is ticked for someone who came to send one entry: their own work in it, and the names it needs that are theirs too. Nothing in
 * another entry, because they came for this one. With null they came to all of their changes, so it is all of their own work, but
 * nothing in the entries of `away`, where the draft may be older than what they wrote. A new name goes only with something that links to it.
 * Nothing a colleague had a part in, either way: they may not be finished, and this person may not have looked.
 */
export function ownWork(given: Given, recordId: string | null, away: string[] = []): Picks {
  const mine = include(given, {}, given.comparison.differences.filter(d => d.mine && (recordId === null ? !away.includes(d.recordId) && !(onlyNamed(d) && d.live === null) : d.recordId === recordId)));
  return include(given, mine, missingNames(given, mine).filter(d => d.mine && !away.includes(d.recordId)));
}

/** What someone had chosen on a review when they left it. `saw` is the draft’s value then: a tick covers what the person saw. */
export interface Chosen { picks: { [key: string]: Choice & { saw: Json; /** It was put away then, and the tick took it off. */ away?: true } }; /** Ticks they took off themselves. */ outs: string[]; note: string; design: string | null }

export function chosen({ differences }: Comparison, picks: Picks, outs: string[]): Pick<Chosen, 'picks' | 'outs'> {
  return { outs, picks: Object.fromEntries(differences.flatMap(d => { const pick = picks[keyOf(d)]; return pick ? [[keyOf(d), { ...pick, saw: d.draft, ...(d.away ? { away: true as const } : {}) }]] : []; })) };
}

/**
 * The same choices in a newer comparison. A tick comes back if its value hasn’t moved, if another value was chosen for it on purpose, or
 * if only this person has worked on it since: going back to correct something mustn’t take it out. Any other is in `untick`, to be looked at
 * again. In an entry of `away` only a value chosen on purpose stays, because the draft may be older than what they wrote. `fresh` is what would be ticked for a first visit, for changes they hadn’t seen.
 */
export function recall(given: Given, was: Pick<Chosen, 'picks' | 'outs'>, fresh: Picks, away: string[] = []): { picks: Picks; untick: Difference[] } {
  const picks: Picks = {}, untick: Difference[] = [];
  for (const d of given.comparison.differences) {
    const key = keyOf(d), kept = was.picks[key];
    if (!kept) { if (fresh[key] && !was.outs.includes(key)) picks[key] = fresh[key]; continue; }
    const { saw, away: off, ...pick } = kept;
    if (!off !== !d.away) untick.push(d); // It was put away since, or brought back, and the tick meant something else.
    else if (!same(pick.value, saw)) picks[key] = pick;
    else if (away.includes(d.recordId)) continue;
    else if (same(saw, d.draft)) picks[key] = pick;
    else if (d.mine && ready(given, d)) picks[key] = { value: d.draft };
    else untick.push(d);
  }
  // What a new name was there for may be gone. Alone it can’t go out.
  for (const d of given.comparison.differences) if (onlyNamed(d) && d.live === null && !Object.values(picks).some(p => p.value === d.recordId)) delete picks[keyOf(d)];
  return { picks, untick };
}
