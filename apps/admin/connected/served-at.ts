import { PAGE, type Body, type Served } from '../src/index.ts';
import type { Collection } from './connection.ts';
import { inOrder } from './places.ts';
import { madeAddress } from './site-preview.ts';

/** Where one stage has a page now. */
export interface ServedAt { path: string; place: string }
/** Where each stage has the page of this entry: at the address that is kept with it, or at the one that is made from what is in it there. `c` is its collection. */
export const servedAtOf = (served: Served[] | null | undefined, c: Collection | undefined, id: string): ServedAt[] => inOrder((served ?? []).map(({ destination: { id, label }, body }) => ({ id, place: label, body }))).flatMap(({ place, body }) => { const path = pathIn(c, id, body); return path ? [{ place, path }] : []; });
const pathIn = (c: Collection | undefined, id: string, body: Body): string | undefined => {
  if (typeof body[PAGE.path] === 'string') return body[PAGE.path] as string;
  const name = c?.drawn && c.nameField !== undefined ? body[c.nameField] : undefined;
  return typeof name === 'string' && name.trim() ? madeAddress(c, id, body)?.path : undefined; // Without its name it isn’t out.
};

const and = (words: string[]) => new Intl.ListFormat('en-GB').format(words);
/** Each address once, with the stages that have the page there. */
const byAddress = (at: ServedAt[]): [string, string[]][] => { const all = new Map<string, string[]>(); for (const { path, place } of at) all.set(path, [...all.get(path) ?? [], place]); return [...all]; };

/** Beside the address of a page: where it is now, on each stage that has it at another one than `path`. Null if none does. */
export function movedFrom(at: ServedAt[], path: string): string | null {
  const old = byAddress(at.filter(s => s.path !== path)), stages = old.flatMap(([, places]) => places).length;
  return !stages ? null : `${old.map(([from, places]) => `${and(places)} ${places.length === 1 ? 'has' : 'have'} this page at ${from}.`).join(' ')} ${
    stages === 1 ? 'That address stops working there once this is published.' : `${old.length === 1 ? 'That' : 'Each'} address stops working on a stage once this is published there.`}`;
}
/** Before a page is taken off the site: what visitors of each stage that has it will get. `several` says that there are more stages than one, so that they have to be named. */
export function goneFrom(at: ServedAt[], several: boolean): string {
  const old = byAddress(at).map(([path, places]) => several ? `${path} on ${and(places)}` : path);
  return !at.length ? '' : at.length === 1 ? `Once this is published, visitors get “Page not found” at ${old[0]}, and nothing sends them on.`
    : `Once this is published on a stage, its visitors get “Page not found” where the page was, and nothing sends them on. It is at ${and(old)}.`;
}
