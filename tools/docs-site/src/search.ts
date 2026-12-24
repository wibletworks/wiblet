import type { Reader } from '../guides.ts';

export type Section = { url: string; reader: Reader; title: string; heading: string; text: string };
export type Found = Section & { score: number };

// Keeps the length, so a place in the folded text is the same place in the original.
export const fold = (text: string) => Array.from({ length: text.length }, (_, at) => {
  const plain = text[at]!.normalize('NFD')[0]!.toLowerCase()[0]!;
  return plain === '’' || plain === '‘' ? "'" : plain === '“' || plain === '”' ? '"' : plain;
}).join('');

const COMMON = new Set('a an and are as at be by can do does for from has have how i if in is it its my of on or the this to was what when where which who why will with you your'.split(' '));

/** The words worth looking for. "How do I publish" is about publishing. */
export function terms(query: string): string[] {
  const all = [...new Set(fold(query).split(/\s+/).map(word => word.replace(/^[^\p{L}\p{N}/.-]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean))];
  const rare = all.filter(word => !COMMON.has(word));
  return rare.length ? rare : all;
}

// "Publishing" also finds "publish" and "published".
const stem = (word: string) => { const short = word.replace(/(ing|ed|es|s|e)$/, ''); return short.length >= 4 ? short : word; };

const letter = (character: string | undefined) => !!character && /[\p{L}\p{N}]/u.test(character);

/** Where a word is in folded text: whole, or the start of a longer one if it has four letters. "No" isn't "not". */
function place(text: string, term: string, from = 0): number {
  for (let at = text.indexOf(term, from); at >= 0; at = text.indexOf(term, at + 1)) if (!(letter(text[at - 1]) && letter(term[0])) && (term.length > 3 || !letter(text[at + term.length]))) return at;
  return -1;
}

/** The word as typed is worth more than its stem. */
function spot(text: string, term: string, from = 0): { at: number; length: number; worth: number } {
  const whole = place(text, term, from), short = stem(term);
  return whole >= 0 ? { at: whole, length: term.length, worth: 1 } : { at: place(text, short, from), length: short.length, worth: .7 };
}

// Folding a long guide takes longer than searching it, so once is enough.
const kept = new WeakMap<Section, { title: string; heading: string; text: string }>();
function folded(section: Section) {
  const before = kept.get(section);
  if (before) return before;
  const now = { title: fold(section.title), heading: fold(section.heading), text: fold(section.text) };
  kept.set(section, now);
  return now;
}

const exact = (query: string) => fold(query).trim().replace(/\s+/g, ' ');

// What a screen says is looked up more often than how it is made. A plan never comes before a guide that fits as well.
const WEIGHT: Partial<Record<Reader, number>> = { use: 1.25, maintain: .5 };

/** Best first. Sections with every word come before any with only some, which are offered only if nothing has them all. */
export function search(sections: Section[], query: string, everything: boolean): { found: Found[]; partly: boolean } {
  const wanted = terms(query), phrase = exact(query);
  if (!wanted.length) return { found: [], partly: false };
  const scored = sections.filter(section => everything || section.reader !== 'maintain').map(section => {
    const { title, heading, text } = folded(section);
    let score = 0, matched = 0;
    for (const term of wanted) {
      const worth = ([[heading, 12], [title, 6], [text, 3]] as const).reduce((sum, [where, points]) => { const hit = spot(where, term); return hit.at < 0 ? sum : sum + points * hit.worth; }, 0);
      if (worth) { score += worth; matched++; }
    }
    if (wanted.length > 1) score += place(heading || title, phrase) >= 0 ? 40 : place(text, phrase) >= 0 ? 30 : 0;
    return { section, matched, score: score * (WEIGHT[section.reader] ?? 1) };
  }).filter(entry => entry.matched);
  const most = Math.max(0, ...scored.map(entry => entry.matched)), partly = most < wanted.length;
  const perPage = new Map<string, number>();
  const found = scored.filter(entry => entry.matched === most).sort((a, b) => b.score - a.score).map(entry => ({ ...entry.section, score: entry.score }))
    // One long guide shouldn't push out the others.
    .filter(entry => { const page = entry.url.split('#', 1)[0]!, seen = perPage.get(page) ?? 0; perPage.set(page, seen + 1); return seen < 5; });
  return { found, partly };
}

/** The text around the first match, in pieces, with the matches marked. An exact error message is shown before stray words from it. */
export function extract(text: string, query: string, size = 160): { text: string; hit: boolean }[] {
  const plain = fold(text), wanted = terms(query), whole = place(plain, exact(query));
  const first = whole >= 0 ? whole : Math.min(...wanted.map(term => spot(plain, term).at).filter(at => at >= 0));
  let from = Number.isFinite(first) ? Math.max(0, first - 50) : 0;
  if (from) from = Math.min(plain.indexOf(' ', from) + 1 || from, first);
  let to = Math.min(text.length, from + size);
  if (to < text.length) to = Math.max(text.lastIndexOf(' ', to), Math.min(from + 1, to));
  const pieces: { text: string; hit: boolean }[] = from ? [{ text: '… ', hit: false }] : [];
  for (let at = from; at < to;) {
    const hit = wanted.map(term => spot(plain, term, at)).filter(found => found.at >= 0).sort((a, b) => a.at - b.at || b.length - a.length)[0];
    const next = Math.min(to, hit?.at ?? to);
    if (next > at) pieces.push({ text: text.slice(at, next), hit: false });
    let end = Math.min(to, next + (hit?.length ?? 0));
    while (end < to && letter(plain[end - 1]) && letter(plain[end])) end++;
    if (end > next) pieces.push({ text: text.slice(next, end), hit: true });
    at = Math.max(end, at + 1);
  }
  if (to < text.length) pieces.push({ text: ' …', hit: false });
  return pieces;
}
