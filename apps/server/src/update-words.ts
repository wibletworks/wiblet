export { lower } from '../../admin/connected/words.ts';
import type { Body, Json } from '../../admin/src/contracts.ts';

// How an update’s plan names fields, entries and values, for update.ts and update-parts.ts.
export const textual = (type: string) => type === 'text' || type === 'long-text', alike = (a: string, b: string) => a === b || (textual(a) && textual(b));
export const TYPES: { [type: string]: string } = { text: 'one line of text', 'long-text': 'long text', date: 'a date', choice: 'a choice', image: 'a picture', document: 'a document', video: 'a film', option: 'one of a few options', colour: 'a colour' };
export const filled = (v: Json | undefined): boolean => v !== undefined && v !== null && v !== '' && !(typeof v === 'object' && !Array.isArray(v) && !v.asset && !v.file && !v.from);
/** What fields can link to that no project or owner named. */
export const OWN_KINDS = ['asset', '_file'];
export const few = (names: string[], most = 3) => names.length > most ? `${names.slice(0, most).join(', ')} and ${names.length - most} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
/** People’s own words go to the operator’s terminal here. A character that isn’t shown could move its cursor or hide a line. */
export const clean = (words: string) => words.replace(/[\s\p{C}]+/gu, ' ');
export const short = (words: string, most: number) => { const all = [...clean(words)]; return all.length > most ? `${all.slice(0, most - 1).join('')}…` : all.join(''); };
export const nameIn = (body: Body, titleField: string) => { const name = body[titleField]; return typeof name === 'string' ? short(clean(name).trim(), 60) : ''; };
