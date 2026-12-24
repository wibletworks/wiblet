/** Puts two people’s edits to the same text together, or says it can’t. It never picks between two versions of the same words. */

/** Longer texts, or edits that change more pieces than this, aren’t merged. The person is asked instead. */
export const MAX_LENGTH = 50_000, MAX_CHANGES = 1000;

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
const WORD = /^[\p{L}\p{N}\p{M}_]/u;
/** Written without spaces between words, so each character stands alone. */
const ALONE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const DIGIT = /^\p{Nd}/u;
/** Between two digits, as in 1.5, 1,200, 10 000, 10:30, 3/10 and 10–12. Changing both halves would make a number nobody wrote. */
const IN_NUMBER = /(?<=\p{Nd})[.,:/'’\u066B\u066C\u2010-\u2013\u2212-](?=\p{Nd})|(?<=(?<!\p{Nd})\p{Nd}{1,3})[ \u00A0\u2009\u202F](?=\p{Nd}{3}(?!\p{Nd}))/yu;

/** Whole words and numbers, and every other character by itself. What a reader sees as one character is never split. */
function pieces(text: string): string[] {
  const all: string[] = [];
  let word = false;
  for (const { segment, index } of graphemes.segment(text)) {
    IN_NUMBER.lastIndex = index;
    const letter = DIGIT.test(segment) || (WORD.test(segment) && !ALONE.test(segment)) || IN_NUMBER.test(text);
    if (letter && word) all[all.length - 1] += segment; else all.push(segment);
    word = letter;
  }
  return all;
}

/** Pieces `at` to `end` of the first text became pieces `from` to `to` of the second. */
interface Change { at: number; end: number; from: number; to: number }

/** The fewest pieces that changed (Myers). Null when there are more than `MAX_CHANGES`. */
function changes(a: string[], b: string[]): Change[] | null {
  let start = 0, tail = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (tail < a.length - start && tail < b.length - start && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - start - tail, m = b.length - start - tail, max = Math.min(n + m, MAX_CHANGES);
  const reach = new Int32Array(2 * max + 3), mid = max + 1, trail: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    trail.push(reach.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && reach[mid + k - 1]! < reach[mid + k + 1]!) ? reach[mid + k + 1]! : reach[mid + k - 1]! + 1;
      while (x < n && x - k < m && a[start + x] === b[start + x - k]) x++;
      reach[mid + k] = x;
      if (x < n || x - k < m) continue;
      const found: Change[] = [];
      for (let y = m, step = d; step > 0; step--) { // Back along the way it came, one piece at a time.
        const was = trail[step]!, at = (j: number) => was[j + step + 1]!, here = x - y;
        const added = here === -step || (here !== step && at(here - 1) < at(here + 1)), from = added ? here + 1 : here - 1;
        x = at(from); y = x - from;
        const one = { at: start + x, end: start + x + Number(!added), from: start + y, to: start + y + Number(added) }, next = found[0];
        if (next && next.at === one.end && next.from === one.to) { next.at = one.at; next.from = one.from; } else found.unshift(one);
      }
      return settled(found, a, b);
    }
  }
  return null;
}

/** “A” added in “x A y” can be read as “A ” or “ A”. Always the later one, so two people’s additions are found at the same place. */
function settled(found: Change[], a: string[], b: string[]): Change[] {
  for (let i = found.length - 1; i >= 0; i--) {
    const c = found[i]!, stop = found[i + 1]?.at ?? a.length;
    while (c.end < stop && ((c.at === c.end && a[c.end] === b[c.from]) || (c.from === c.to && a[c.end] === a[c.at]))) { c.at++; c.end++; c.from++; c.to++; }
  }
  return found;
}

/** A rewritten sentence still shares spaces and small words with the old one. Those aren’t places where someone else’s words fit. */
function grouped(found: Change[], a: string[], b: string[]): Change[] {
  const length = (of: string[], i: number, j: number) => of.slice(i, j).join('').length;
  const size = (c: Change) => Math.max(length(a, c.at, c.end), length(b, c.from, c.to));
  const all: Change[] = [];
  for (let c of found) {
    for (let last = all.at(-1); last; last = all.at(-1)) {
      const between = a.slice(last.end, c.at);
      if (between.some(p => WORD.test(p)) && between.join('').length > Math.min(size(last), size(c))) break;
      c = { at: last.at, end: c.end, from: last.from, to: c.to }; all.pop();
    }
    all.push(c);
  }
  return all;
}

const spaced = (left: string, right: string | undefined) => /[\p{L}\p{N}\p{M}\p{Pe}\p{Pf}.,;:!?…]$/u.test(left) && !!right && WORD.test(right) && !ALONE.test(right) && !ALONE.test(pieces(left.slice(-20)).at(-1)!);

/**
 * Both edits to `base` in one text. Null when both changed the same words differently, or there is too much to compare: then ask.
 * Two additions at the same place are both kept, `theirs` first. The same edit made twice is kept once.
 */
export function mergeText(base: string, mine: string, theirs: string): string | null {
  if (Math.max(base.length, mine.length, theirs.length) > MAX_LENGTH) return null;
  // A text box turns every line ending into \n, which isn’t something a person changed.
  return merge(...[base, mine, theirs].map(s => pieces(s.replace(/\r\n?/g, '\n'))) as [string[], string[], string[]]);
}

function merge(a: string[], m: string[], t: string[]): string | null {
  const [ms, ts] = [changes(a, m), changes(a, t)];
  if (!ms || !ts) return null;
  // What both already did is common ground. Set it aside first, or it would hide what only one of them did beside it.
  const shared = ts.filter(c => ms.some(d => d.at === c.at && d.end === c.end && m.slice(d.from, d.to).join('') === t.slice(c.from, c.to).join('')));
  if (shared.length) {
    let done = 0;
    const ground = shared.flatMap(c => { const kept = a.slice(done, c.at); done = c.end; return [...kept, ...t.slice(c.from, c.to)]; });
    return merge([...ground, ...a.slice(done)], m, t);
  }
  const all = [
    ...grouped(ts, a, t).map(c => ({ ...c, who: 0, text: t.slice(c.from, c.to) })),
    ...grouped(ms, a, m).map(c => ({ ...c, who: 1, text: m.slice(c.from, c.to) })),
  ].sort((x, y) => x.at - y.at || x.end - y.end || x.who - y.who);
  const out: string[] = [];
  let done = 0, last: (typeof all)[number] | undefined;
  for (const c of all) {
    let { text } = c, joined = false;
    if (last && last.who !== c.who) {
      const together = last.at === c.at && last.end === c.end;
      if (c.at < last.end) return null;
      if (together) { // Both added here. If one is only the beginning of the other, it is in there already.
        const [short, long] = last.text.length < text.length ? [last.text, text] : [text, last.text];
        if (short.every((p, i) => p === long[i])) { text = text === long ? text.slice(short.length) : []; joined = true; }
      }
    }
    out.push(...a.slice(done, c.at));
    if (!joined && last && last.who !== c.who && last.end === c.at && spaced(out.at(-1) ?? '', text[0])) out.push(' ');
    out.push(...text); done = c.end; last = c;
  }
  out.push(...a.slice(done));
  // One took the space and the other the mark between two words: together they would run into one nobody wrote.
  const text = out.join('');
  return pieces(text).length === out.length ? text : null;
}

/** Where a place in one text is in the next. `after` puts it past words that arrived exactly there. */
export function follow(before: string, now: string, place: number, after = false): number {
  const [a, b] = [pieces(before), pieces(now)];
  let i = 0, tail = 0; // Too different to compare: only the ends are known to be the same.
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  while (tail < Math.min(a.length, b.length) - i && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const found = changes(a, b) ?? [{ at: i, end: a.length - tail, from: i, to: b.length - tail }];
  let moved = 0, seen = 0, at = 0;
  for (const c of found) {
    at += a.slice(seen, c.at).join('').length; seen = c.end;
    const old = a.slice(c.at, c.end).join('').length, text = b.slice(c.from, c.to).join('');
    if (place < at || (place === at && (old > 0 || !after))) break;
    if (place < at + old) return at + moved + (graphemes.segment(text).containing(place - at)?.index ?? text.length);
    moved += text.length - old; at += old;
  }
  return place + moved;
}
