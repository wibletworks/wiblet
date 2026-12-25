import type { Occurrence } from './contracts.ts';

/** The areas of a page that are the open entry’s own. The rest name another entry, so nothing can be typed in them and none is marked as chosen. */
export const ownAreas = (listed: Occurrence[]): Occurrence[] => listed.filter(o => !o.other);

/** What the frame is told of each area: what its fields are called, and which areas only lead elsewhere. */
export function toFrame(listed: Occurrence[], nameOf: (fieldId: string) => string): { names: { [occurrence: string]: { [fieldId: string]: string } }; others: string[] } {
  return { names: Object.fromEntries(listed.map(o => [o.id, Object.fromEntries(o.fieldIds.map(f => [f, o.other?.says ?? nameOf(f)]))])), others: listed.filter(o => o.other).map(o => o.id) };
}

/** What choosing an area on the page means. Null for one that wasn’t listed. */
export function choiceOn(listed: Occurrence[], occurrence: string, part: string | null): { fieldIds: string[]; part: string | null; other?: NonNullable<Occurrence['other']> } | null {
  const o = listed.find(x => x.id === occurrence);
  return !o ? null : { fieldIds: o.fieldIds, part: part && o.fieldIds.includes(part) ? part : null, ...(o.other ? { other: o.other } : {}) };
}
