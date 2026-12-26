export interface Entry { path: string; title: string; text: string; lang: string }
/** How often a word is on a page, and whether it is in its title. */
export interface Hit { page: number; times: number; title: boolean }
export interface Index { pages: Entry[]; /** In order, for a word that is only begun. */ terms: string[]; hits: Map<string, Hit[]> }
export interface Result { /** Its number in the index. */ page: number; path: string; title: string; /** Words of the page round the first match, looked for when they are shown. */ readonly about: string }
export interface Ask { query: string; page: string | null; path: string; /** What the site’s own page says on the place for results. */ words(attribute: string): string | null | undefined }
/** The file that names the others: each page with the file of its text, and each part of the words with the first word in it. */
export interface First { pages: [path: string, title: string, lang: string, text: string][]; words: [from: string, file: string][] }
/** Each word, and for each page that has it: which, how often, and 1 if it is in the title. */
export type Part = [term: string, flat: number[]][];

export const LONGEST_QUERY: number;
export function language(tag: string): string;
export function wordsOf(text: string): string[];
export function asking(query: string): string[];
export function search(index: Index, query: string, lang?: string): Result[];
export function safe(text: string): string;
export function cut(q: string): string;
export function some(all: Result[], wanted: string | null): { last: number; page: number; first: number; shown: Result[] };
export function told(all: Result[] | null, ask: Ask): string;
export function partly(first: string, query: string, get: (hash: string) => Promise<any>): Promise<{ files: string[]; index: Index }>;
export function start(at: string, first: string): Promise<void>;
