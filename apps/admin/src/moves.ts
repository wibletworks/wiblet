import type { Body, DrawnCollection, Json } from './contracts.ts';
import { drawn, inAddress } from './entry-pages.ts';

/** One value of an entry, as it is now where it is published and as it would be. `drawn` is as in a difference. */
export interface Moved { recordId: string; drawn?: string | undefined; fieldId: string; was: Json; next: Json }
const blank = (v: Json | undefined) => typeof v !== 'string' || !v.trim();
/**
 * Where the page of an entry goes that answers at `path` now, when its address is made from its name or from a field that the site’s code says. Null
 * for one that goes, and when it can’t be told. `known` has more of what is published of an entry, by its ID, where that was read.
 */
export function movesAway(draws: DrawnCollection[] | undefined, path: string, rows: Moved[], known: { [recordId: string]: Body } = {}): string | null {
  const paged = (draws ?? []).filter(d => d.path !== undefined);
  for (const recordId of paged.length ? new Set(rows.flatMap(r => r.drawn === undefined ? [] : r.recordId)) : []) {
    const its = rows.filter(r => r.recordId === recordId), name = its.find(r => r.drawn !== undefined)!.drawn!;
    const was: Body = { ...known[recordId], ...Object.fromEntries(its.map(r => [r.fieldId, r.was])) }, next: Body = { ...was, ...Object.fromEntries(its.map(r => [r.fieldId, r.next])) };
    const at = (d: DrawnCollection, body: Body) => blank(body[name]) && (d.address === undefined || inAddress(String(body[d.address] ?? '')) === '') ? null : drawn(d, { name, entries: { [recordId]: body } })[0]!.path;
    if (Object.hasOwn(next, name) && blank(next[name])) continue; // Without its name it isn’t out at all.
    const from = paged.find(d => at(d, was) === path), to = from && at(from, next);
    if (to && to !== path) return to;
  }
  return null;
}
