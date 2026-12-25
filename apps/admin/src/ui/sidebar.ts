/** Whether someone keeps the sidebar as icons only. It is about one person in one browser, and never leaves it. */
const KEPT = 'wiblet:sidebar:';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function sidebarCollapsed(person: string | undefined, storage?: Store): boolean { try { return !!person && (storage ?? localStorage).getItem(KEPT + person) === 'icons'; } catch { return false; } }
export function keepSidebar(person: string | undefined, collapsed: boolean, storage?: Store): void {
  if (!person) return;
  try { const s = storage ?? localStorage; if (collapsed) s.setItem(KEPT + person, 'icons'); else s.removeItem(KEPT + person); } catch { /* Then it is wide next time. */ }
}

/** The letters of some words, as someone would count them. */
const letters = (words: string) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(words)].map(s => s.segment).filter(s => /[\p{L}\p{N}]/u.test(s));
const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

/**
 * One letter for each name, for where there is only room for that: its first. Names that begin alike get two: of their first two
 * words, or else the first letter and the next one that tells them apart. They come out in the same order. Two names that are
 * the same get the same letters, because nothing in them differs.
 */
export function lettersFor(names: string[]): string[] {
  const all = names.map(letters), first = all.map(l => (l[0] ?? '·').toLocaleUpperCase()), taken: string[] = [];
  return names.map((name, n) => {
    if (first.filter(f => same(f, first[n]!)).length === 1 || all[n]!.length < 2) return first[n]!;
    const second = name.trim().split(/\s+/).slice(1).map(w => letters(w)[0]).filter(l => l !== undefined).slice(0, 1).map(l => l.toLocaleUpperCase());
    const tries = [...second, ...all[n]!.slice(1).map(l => l.toLocaleLowerCase())].map(l => first[n]! + l);
    const mark = tries.find(t => !taken.some(o => same(o, t))) ?? tries[0]!;
    taken.push(mark);
    return mark;
  });
}
