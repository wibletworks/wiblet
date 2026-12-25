// What passes between the pages of a stage and its live side when a visitor sends something. Both read it, and neither knows about one kind of form.

export type Fields = { [name: string]: string };
/** One attempt. Whoever sends the same again uses the same key. */
export interface Attempt { form: string; /** Of the form as it was in the page. */ digest: string; key: string; /** Where it came from, if addresses can be told apart. */ from: string | null; fields: Fields }
/** One field of the form that comes back to be corrected. */
export interface Shown { name: string; label: string; long?: boolean; wrong?: string }
export interface Taken { receipt: string; form: string; at: string }
export type Told =
  /** Kept, now or before. Only this may be shown as received. */
  | ({ is: 'received' } & Taken)
  /** Something else was sent with this key. That stays, and this isn’t kept. */
  | ({ is: 'other' } & Taken)
  | { is: 'wrong'; form: Shown[] }
  /** Not kept, for now. The same can be sent again. */
  | { is: 'closed' | 'away' };

export const FORM = /^[a-z][a-z0-9-]{0,60}$/, KEY = /^[\w-]{16,64}$/, DIGEST = /^[0-9a-f]{8,64}$/;
export const MOST_FIELDS = 50, LONGEST = 5000;
