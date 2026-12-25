/** Whether someone keeps the sidebar as icons only. It is about one person in one browser, and never leaves it. */
const KEPT = 'wiblet:sidebar:';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/**
 * It is read from the browser once, and then counts for as long as the page is open: a screen that is drawn anew has it as it was, also
 * where the browser keeps nothing, and what someone does in another tab waits until this one is loaded again.
 */
export function remembers(storage?: Store) {
  const now = new Map<string, boolean>();
  return {
    collapsed(person = ''): boolean {
      if (!now.has(person)) { let kept = false; try { kept = !!person && (storage ?? localStorage).getItem(KEPT + person) === 'icons'; } catch { /* Then it is wide. */ } now.set(person, kept); }
      return now.get(person)!;
    },
    keep(person = '', collapsed: boolean): void {
      now.set(person, collapsed);
      if (person) try { const s = storage ?? localStorage; if (collapsed) s.setItem(KEPT + person, 'icons'); else s.removeItem(KEPT + person); } catch { /* Then it is wide in the next page. */ }
    },
  };
}
export const sidebar = remembers();

/** The key for it: ⌘B on a Mac and Ctrl+B elsewhere. A letter alone would be pressed by accident, and by whoever speaks to their computer. */
const MAC = /^(Mac|iP)/.test(globalThis.navigator?.platform ?? '');
export const KEY = MAC ? { shown: '⌘B', said: 'Meta+B' } : { shown: 'Ctrl+B', said: 'Control+B' };
/** A browser that fills in a form can send one without a key. */
type Pressed = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> & { key?: string };
export function isKey(e: Pressed, mac = MAC): boolean {
  const letter = (e.key ?? '').toLowerCase();
  // Where the keyboard writes another alphabet, it is the key that has B on it.
  return (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey && (letter === 'b' || (e.code === 'KeyB' && !!letter && !/^[a-z]$/.test(letter)));
}

/** The letters of some words, as someone would count them. */
const letters = (words: string) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(words)].map(s => s.segment).filter(s => /[\p{L}\p{N}]/u.test(s));
const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

/**
 * One letter for each name, for where there is only room for that: its first. Names that begin alike get two: of their first two
 * words, or else the first letter and the next one that tells them apart. They come out in the same order.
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
