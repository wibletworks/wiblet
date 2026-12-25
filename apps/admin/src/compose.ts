import type { Json, RecordSchema } from './contracts.ts';
import { isDate } from './dates.ts';
import { same } from './json.ts';
import type { Change, Comparison, Difference } from './release-contracts.ts';

/** A ticked change and the value it goes out with. `decided` is the release whose correction someone chose to replace; it doesn’t cover a later one. */
export interface Pick { value: Json; decided?: string }
export const keyOf = (c: { recordId: string; fieldId: string }) => `${c.recordId}.${c.fieldId}`;

type Row = { kind?: string | undefined; drawn?: string | undefined };
/** An entry that goes out only as a name, because the page design doesn’t draw it by itself. A menu counts as one here. */
export const onlyNamed = (d: Row): boolean => d.kind !== undefined && d.drawn === undefined;
/** Whether this is the name of an entry that something else can link to, and not another field of one. */
export const isName = (d: Row & { fieldId: string }): boolean => d.kind !== undefined && (d.drawn === undefined || d.drawn === d.fieldId);

export interface ComposeInput {
  comparison: Comparison;
  picks: { [key: string]: Pick };
  schema: RecordSchema;
  /** Fields with unsent work or two values, by record. */
  unsettled: { [recordId: string]: { [fieldId: string]: 'unsaved' | 'conflict' } };
  /** The new page design goes in too, which is enough to send by itself. */
  design?: boolean;
}
export interface Composed { changes: Change[]; leftOut: Difference[]; problems: { key: string | null; message: string }[] }

/**
 * What stays ticked when a newer comparison arrives. A tick covers the value the person saw: if the draft’s value moved on, or
 * the difference is gone, it comes off and is listed in `untick`. A value chosen on purpose, or being typed, stays.
 */
export function carry(was: Comparison, now: Comparison, picks: ComposeInput['picks'], typing: { [key: string]: boolean }): { picks: ComposeInput['picks']; untick: Difference[] } {
  const kept: ComposeInput['picks'] = {}, untick: Difference[] = [];
  for (const d of was.differences) {
    const key = keyOf(d), pick = picks[key], next = now.differences.find(x => keyOf(x) === key);
    if (!pick) continue;
    const followed = same(pick.value, d.draft) && !typing[key];
    if (next && !d.away !== !next.away) untick.push(d); // A tick meant something else before it was put away, or brought back.
    else if (next && (!followed || same(next.draft, d.draft))) kept[key] = pick;
    else untick.push(d);
  }
  return { picks: kept, untick };
}

/** Builds a release from what is live plus the ticked values. Catches early what the server will refuse anyway. */
export function compose({ comparison, picks, schema, unsettled, design = false }: ComposeInput): Composed {
  const label = (id: string) => schema.fields.find(f => f.id === id)?.label ?? id;
  const problems: Composed['problems'] = [];
  const changes: Change[] = [];
  const leftOut: Difference[] = [];
  const results = structuredClone(comparison.records);
  const place = comparison.destination.label;
  for (const d of comparison.differences) {
    const key = keyOf(d), pick = picks[key], say = (message: string) => problems.push({ key, message });
    if (!pick) { leftOut.push(d); continue; }
    const state = d.away ? undefined : unsettled[d.recordId]?.[d.fieldId]; // Whatever the draft has in it doesn’t go out.
    if (state === 'conflict') say(`Choose between the two values for ${label(d.fieldId)} first.`);
    else if (state === 'unsaved') say(`${label(d.fieldId)} isn’t saved to the draft yet.`);
    if (d.corrected && pick.decided !== d.corrected.releaseId) say(`${label(d.fieldId)} was corrected on ${place} in ${d.corrected.releaseId}, after this draft value was written. Choose which one goes out.`);
    else if (same(pick.value, d.live)) say(`${place} already has this value for ${label(d.fieldId)}.`);
    // A link to an entry that isn’t out yet can’t go without its name.
    const first = comparison.differences.find(x => isName(x) && x.recordId === pick.value && x.live === null && !picks[keyOf(x)]);
    if (first) say(`${first.recordTitle} isn’t on ${place} yet. Tick that name too, or leave ${label(d.fieldId)} out.`);
    for (const b of comparison.blockers) if (keyOf(b) === key) say(b.message);
    changes.push({ recordId: d.recordId, fieldId: d.fieldId, value: pick.value, ...(d.away ? { away: true as const } : {}), ...(d.corrected && pick.decided === d.corrected.releaseId ? { replaces: pick.decided } : {}) });
    results[d.recordId] = { ...results[d.recordId], [d.fieldId]: pick.value };
  }
  for (const [recordId, body] of Object.entries(results)) {
    for (const f of schema.fields) {
      if (f.type !== 'date' || !f.notBefore) continue;
      const [start, end] = [body[f.notBefore], body[f.id]];
      const touched = changes.find(c => c.recordId === recordId && (c.fieldId === f.id || c.fieldId === f.notBefore));
      if (touched && isDate(start) && isDate(end) && end < start) problems.push({ key: keyOf(touched), message: `${f.label} would be before ${label(f.notBefore)} on ${place}.` });
    }
  }
  if (!changes.length && !design) problems.push({ key: null, message: 'Choose at least one change.' });
  return { changes, leftOut, problems };
}
