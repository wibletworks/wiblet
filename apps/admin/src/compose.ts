import type { Body, Json, RecordSchema } from './contracts.ts';
import { isDate } from './dates.ts';
import { same } from './json.ts';
import type { Change, Comparison, Difference } from './release-contracts.ts';

/** A ticked change and the value it goes out with. `decided` records a deliberate choice over a later live correction. */
export interface Pick { value: Json; decided?: boolean }
export const keyOf = (c: { recordId: string; fieldId: string }) => `${c.recordId}.${c.fieldId}`;

export interface ComposeInput {
  comparison: Comparison;
  picks: { [key: string]: Pick };
  schema: RecordSchema;
  /** Fields with unsent work or two values, by record. */
  unsettled: { [recordId: string]: { [fieldId: string]: 'unsaved' | 'conflict' } };
  /** What is served now, for checks that need a whole record. */
  live: { [recordId: string]: Body };
}
export interface Composed { changes: Change[]; leftOut: Difference[]; problems: { key: string | null; message: string }[] }

/** Builds a release from what is live plus the ticked values. Catches early what the server will refuse anyway. */
export function compose({ comparison, picks, schema, unsettled, live }: ComposeInput): Composed {
  const label = (id: string) => schema.fields.find(f => f.id === id)?.label ?? id;
  const problems: Composed['problems'] = [];
  const changes: Change[] = [];
  const leftOut: Difference[] = [];
  const results = structuredClone(live);
  const place = comparison.destination.label;
  for (const d of comparison.differences) {
    const key = keyOf(d), pick = picks[key], say = (message: string) => problems.push({ key, message });
    if (!pick) { leftOut.push(d); continue; }
    const state = unsettled[d.recordId]?.[d.fieldId];
    if (state === 'conflict') say(`Choose between the two values for ${label(d.fieldId)} first.`);
    else if (state === 'unsaved') say(`${label(d.fieldId)} isn’t saved to the draft yet.`);
    if (d.corrected && !pick.decided) say(`${place} was corrected in ${d.corrected.releaseId}, after this draft value was written. Choose which one goes out.`);
    else if (same(pick.value, d.live)) say(`${place} already has this value for ${label(d.fieldId)}.`);
    for (const b of comparison.blockers) if (keyOf(b) === key) say(b.message);
    changes.push({ recordId: d.recordId, fieldId: d.fieldId, value: pick.value });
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
  if (!changes.length) problems.push({ key: null, message: 'Choose at least one change.' });
  return { changes, leftOut, problems };
}
