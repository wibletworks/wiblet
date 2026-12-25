import type { Field } from '../../admin/src/contracts.ts';
import { isFilm } from '../../../internal/publishing/players.ts';

// What a manifest and its fixtures can hold, for project.ts and parts.ts.
export type Body = { [fieldId: string]: unknown };
export type Records = { [id: string]: Body };
export interface Target { kind: string; id: string; label: string; src?: string }
export const plain = (v: unknown): v is { [key: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isWords = (v: unknown): v is string => typeof v === 'string' && /^[^\p{C}\p{Zl}\p{Zp}]{1,200}$/u.test(v) && /[\p{L}\p{N}]/u.test(v);
export const isDay = (v: unknown) => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && v >= '0001' && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
export const isCrop = (v: unknown) => v === undefined || (plain(v) && Object.keys(v).sort().join() === 'x,y,zoom'
  && [[v.x, 0, 100], [v.y, 0, 100], [v.zoom, 100, 400]].every(([n, low, high]) => Number.isInteger(n) && (n as number) >= (low as number) && (n as number) <= (high as number)));

/** What stands for a document while a project is tried. Real ones are added in Media, on the site itself. */
export const SAMPLE_DOCUMENT = 'sample-document';
/** What is wrong with a value for a field, and how to mend it, or null. `kind` is what the field links to. `about` is whose it is. */
export function unfit(f: Field, v: unknown, kind: string | undefined, targets: Target[], about: string): { says: string; fix: string; at?: string } | null {
  if (v === null || v === '' && f.type !== 'colour' && f.type !== 'option') return null;
  const target = kind === 'asset' ? (plain(v) ? v.asset : undefined) : v;
  if (f.type === 'image' && (!plain(v) || Object.keys(v).some(k => !['asset', 'alt', 'crop'].includes(k)) || typeof v.asset !== 'string' || (v.alt !== undefined && typeof v.alt !== 'string') || !isCrop(v.crop)))
    return { says: `The ${f.id} of ${about} isn’t an image value.`, fix: 'write { "asset": <picture ID>, "alt": <words>, "crop": { "x": 0–100, "y": 0–100, "zoom": 100–400 } } with whole numbers. "alt" and "crop" can be left out.' };
  if (f.type === 'document') return plain(v) && v.file === SAMPLE_DOCUMENT && Object.keys(v).every(k => k === 'file' || k === 'words' && typeof v.words === 'string') ? null
    : { says: `The ${f.id} of ${about} isn’t a document that a project can have.`, fix: `write null, or { "file": "${SAMPLE_DOCUMENT}" } to try the pages with one. People add documents in Media, on the site itself.` };
  if (f.type === 'video') return isFilm(v) && v.title.trim() ? null : { says: `The ${f.id} of ${about} isn’t a film.`, fix: 'write { "from": "youtube", "id": <the eleven characters after watch?v=>, "title": <what it is> }, or "vimeo" with the number from its address.' };
  if (f.type === 'colour') return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? null : { says: `The ${f.id} of ${about} isn’t a colour.`, fix: 'write # and six hexadecimal digits, such as #1d2526.' };
  if (f.type === 'option') return f.of.some(o => o.value === v) ? null : { says: `The ${f.id} of ${about} isn’t one of its options.`, fix: `use one of ${f.of.map(o => o.value).join(', ')}.` };
  if (kind ? typeof target !== 'string' : typeof v !== 'string') return { says: `The ${f.id} of ${about} isn’t text.`, fix: 'put it in quotes.' };
  if (f.type === 'text' && /[\r\n\u2028\u2029]/.test((v as string).trim())) return { says: `The ${f.id} of ${about} has more than one line, and its field has one.`, fix: 'write it on one line, or make the field one for long text.' };
  if (kind && !targets.some(t => t.kind === kind && t.id === target)) return { says: `${about.replace(/^the /, 'The ')} names ${target}, which isn’t among this project’s ${kind === 'asset' ? 'pictures' : kind}.`, fix: `use one of ${targets.filter(t => t.kind === kind).map(t => t.id).join(', ') || 'them once there are any'}, or add it to wiblet.json.`, at: String(target) };
  if (f.type === 'date' && !isDay(v)) return { says: `The ${f.id} of ${about} isn’t a date.`, fix: 'write it as 2027-03-06.', at: String(v) };
  return null;
}
/** What an address of a page looks like. */
export const isAddress = (path: string) => /^\/([\w-]+(\/[\w-]+)*)?$/.test(path);
