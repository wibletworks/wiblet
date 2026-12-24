import { keyOf, type ComposeInput } from './compose.ts';
import type { Comparison, Difference } from './release-contracts.ts';

type Picks = ComposeInput['picks'];
type Given = Pick<ComposeInput, 'comparison' | 'unsettled'>;

/** Everyone but this person whose work a difference has. One with no known author counts as somebody’s. */
export const partners = (d: Difference): string[] => d.mine ? [] : d.others ?? [d.changedBy ?? 'someone'];
export const allPartners = (rows: Difference[]) => [...new Set(rows.flatMap(partners))];

/** Whether a change can go with the others in one act. One that is blocked, unsaved, in dispute or older than a live correction needs a look of its own, so nothing ticks it for anyone. */
export const ready = ({ comparison, unsettled }: Given, d: Difference) =>
  !d.corrected && !unsettled[d.recordId]?.[d.fieldId] && !comparison.blockers.some(b => keyOf(b) === keyOf(d));

/** `picks` with every one of `rows` that is ready. What was ticked already keeps the value chosen for it. */
export function include(given: Given, picks: Picks, rows: Difference[]): Picks {
  return { ...Object.fromEntries(rows.filter(d => ready(given, d)).map(d => [keyOf(d), { value: d.draft }])), ...picks };
}

/** Names of entries that these picks link to and that aren’t out yet. Without its name such a link can’t go. */
export const missingNames = ({ comparison }: Given, picks: Picks): Difference[] =>
  comparison.differences.filter(n => n.kind && n.live === null && !picks[keyOf(n)] && comparison.differences.some(d => picks[keyOf(d)]?.value === n.recordId));
