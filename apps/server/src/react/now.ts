// SPDX-License-Identifier: MIT
import type { DrawnEntry, Occurrence, Request } from './contract.ts';

/** Something in the project’s code that a page goes on without. `wiblet check` tells, and nobody who looks at the site is stopped by it. */
export interface LeftOut { says: string; fix: string; stack: string | undefined }
/** The drawing that is going on. A page is drawn in one go, so there is never more than one. */
export interface Now extends Request {
  occurrences: Occurrence[];
  /** What usePage() says of it. */
  title: string;
  reading?: Reading;
  /** The IDs of what was drawn, or decided something, since the template loaded. */
  used: Set<string>;
  /** Whether Wiblet keeps what is written in this one. One that it never found has only the words of the code. */
  knows(of: { id: string }): boolean;
  addressOf(entry: string): string;
  /** What there is of a collection made in the admin. */
  entriesOf(collection: Named, at: () => Error): DrawnEntry[];
  /** On the page of an entry, which one it is and which of its fields is its name. */
  own?: { id: string; field: string; title: unknown } | undefined;
  /** Whether the code asked for this field of that collection, as this kind, when the template loaded. */
  has(collection: string, field: string, kind: object): boolean;
  /** Notes what the page goes on without. */
  leave(what: LeftOut): void;
}
/** A collection that the code names. */
export interface Named { readonly id: string; readonly label: string; readonly plural: string; readonly at: Error }
/** While the template loads, each page is drawn to find what people can edit in it. `used` is for one that is printed, or that decides something. */
export interface Reading { component(catalogue: readonly string[], placement: string): void; /** Whether there is something in everything this time. */ full: boolean; note(of: { id: string }, used: boolean): void; /** Someone asks for the address of an entry that has no page. */ nowhere(of: string, at: Error): void }

let now: Now | undefined;
export function use(now: Now | undefined, of: { id: string }, used: boolean): void { if (used) now?.used.add(of.id); now?.reading?.note(of, used); }
export const current = (): Now | undefined => now;
export function during<T>(next: Now, run: () => T): T { const before = now; now = next; try { return run(); } finally { now = before; } }

/** Where something was written, for a message about it. */
export function here(made: Function): Error { const at = new Error('here'); (Error as { captureStackTrace?: (at: Error, made: Function) => void }).captureStackTrace?.(at, made); return at; }
/** Stops with a message that leads to where it was written. `cause` is another place that it is about. */
export function stop(says: string, fix: string, at: Error, cause?: Error): never { throw Object.assign(new Error(says, cause && { cause }), { fix, stack: at.stack }); }
const WAITS = Symbol.for('react.suspense'), LAZY = Symbol.for('react.lazy');
/** Refuses what can’t be drawn as a component, before React does with a number and a link to its website. */
export function drawable(type: unknown, at: () => Error): void {
  if (type === undefined || type === null) stop('Something is drawn here that isn’t a component.', 'check the name in its import. A const has to stand above site(…).', at());
  if (type === WAITS || Object(type).$$typeof === LAZY) stop('Something on the page waits for data, and a page is drawn in one go.', `take ${type === WAITS ? '<Suspense>' : 'lazy(…)'} out. It would also hide what goes wrong inside it.`, at());
  if (typeof type === 'function' && type.constructor.name === 'AsyncFunction') stop(`${type.name || 'This component'} is async, and a page is drawn in one go.`, 'take the async out. What a page shows comes from what is in Wiblet.', at());
}
