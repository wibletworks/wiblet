import type { Manifest } from './delivery.ts';

// Search in what one release serves. The index is made from the bytes of its public pages and from nothing else, so it can’t hold what a
// visitor couldn’t read, and it always belongs to exactly one release. It needs no script in the browser, no database and no management.

/** A page has this on the element where results go. Without such a page a release has no search. */
export const RESULTS = 'data-wiblet-results';
/** Leaves out what is in the element that has it: `data-wiblet-search="off"`. */
const LEFT_OUT = 'data-wiblet-search';
/** At most this much of one page is searched, this much of a whole release, and this much of what someone types. */
export const LONGEST_PAGE = 200_000, LARGEST = 50_000_000, LONGEST_QUERY = 200;
const WORDS = 8, EACH = 10;

type Attributes = ReadonlyMap<string, string>;
interface Seen { open(name: string, has: Attributes, from: number, to: number): void; close(name: string, from: number): void; text(words: string): void }

const RAW = /^(?:script|style|textarea|title|xmp|iframe|noembed|noframes)$/;
/** Goes through a page as a browser reads it: tags, their attributes and the words between them. */
function through(html: string, see: Seen) {
  const next = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<[!?][^>]*>?|<(\/?)([a-z][^\s/>]*)/gi, attribute = /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
  let done = 0;
  const words = (to: number) => { if (to > done) see.text(decoded(html.slice(done, to))); };
  for (let one = next.exec(html); one; one = next.exec(html)) {
    words(one.index); done = next.lastIndex;
    if (!one[2]) continue;
    const name = one[2].toLowerCase(), has = new Map<string, string>();
    for (let at = next.lastIndex; ; at = attribute.lastIndex) {
      attribute.lastIndex = at;
      const read = attribute.exec(html);
      if (!read) { const end = html.indexOf('>', at); next.lastIndex = done = end < 0 ? html.length : end + 1; break; }
      const key = read[1]!.toLowerCase();
      if (!has.has(key)) has.set(key, decoded(read[2] ?? read[3] ?? read[4] ?? ''));
    }
    if (one[1]) { see.close(name, one.index); continue; }
    see.open(name, has, one.index, done);
    // In a drawing it can close itself. Anywhere else nothing of the kind is written.
    if (!RAW.test(name) || html[done - 2] === '/') continue;
    const end = html.slice(done).search(new RegExp(`</${name}(?![^\\s/>])`, 'i')), to = end < 0 ? html.length : done + end;
    if (name === 'title') words(to);
    next.lastIndex = done = to;
  }
  words(html.length);
}

/** What is open here. An end that nothing began is passed over without looking through all of them, however many a page has. */
function stack<T extends { name: string }>() {
  const open: T[] = [], names = new Map<string, number>();
  return {
    open, has: (name: string) => !!names.get(name),
    push(one: T) { open.push(one); names.set(one.name, (names.get(one.name) ?? 0) + 1); },
    /** How many are open after this one ended, or -1 if it wasn’t open. */
    end(name: string): number {
      if (!names.get(name)) return -1;
      for (let one = open.pop(); one; one = open.pop()) { names.set(one.name, names.get(one.name)! - 1); if (one.name === name) break; }
      return open.length;
    },
  };
}
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;
/** Words on both sides of any other tag are apart. */
const INLINE = /^(?:a|abbr|b|bdi|bdo|cite|code|data|del|dfn|em|font|i|ins|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr)$/;
/** What isn’t the page’s own words, or isn’t shown. */
const APART = /^(?:script|style|template|noscript|nav|form|aside|footer|svg|math|iframe|object|select|button|textarea|datalist|dialog|audio|video|canvas|xmp|noembed|noframes)$/;
const unseen = (name: string, has: Attributes) => APART.test(name) || has.has('hidden') || has.has(RESULTS) || has.get('aria-hidden')?.trim().toLowerCase() === 'true' || has.get(LEFT_OUT)?.trim().toLowerCase() === 'off' || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(has.get('style') ?? '');

/** What one page brings to search. */
export interface Text { title: string; text: string; lang: string; /** It asks search engines to stay away, so it isn’t in this search either. */ hidden: boolean }
export function textOf(html: string): Text {
  const { open, has: within, push, end } = stack<{ name: string; apart: 0 | 1 | 2; main: boolean; own: boolean; h1: boolean }>(), whole: string[] = [], main: string[] = [], head: string[] = [], h1: string[] = [];
  let lang = '', hidden = false, hasMain = false, named = false, titled = false;
  const gap = () => { whole.push(' '); main.push(' '); if (open.at(-1)?.h1) h1.push(' '); };
  through(html, {
    open(name, has) {
      const above = open.at(-1) ?? { apart: 0, main: false, own: false, h1: false };
      if (name === 'html') lang ||= language(has.get('lang') ?? '');
      if (name === 'meta' && /^\s*(?:robots|googlebot|bingbot)\s*$/i.test(has.get('name') ?? '')) hidden ||= (has.get('content') ?? '').split(',').some(word => /^\s*(?:noindex|none)(?![\w:-])/i.test(word));
      if (name === 'title' && !titled && !within('svg')) { titled = true; push({ name, apart: 2, main: false, own: true, h1: false }); return; }
      if (!INLINE.test(name)) gap();
      if (VOID.test(name)) return;
      // The top of the site is on every page. The top of an article is its own.
      const apart = unseen(name, has) ? 2 : name === 'header' && !above.main && !within('article') ? 1 : 0, now = { name, apart: Math.max(above.apart, apart) as 0 | 1 | 2, main: above.main || name === 'main', own: false, h1: above.h1 };
      if (name === 'main' && now.apart < 2) { hasMain = true; now.apart = 0; }
      if (name === 'h1' && !named && now.apart < 2) named = now.h1 = true;
      push(now);
    },
    close(name) {
      if (!INLINE.test(name)) gap();
      end(name);
    },
    text(words) {
      const here = open.at(-1);
      if (here?.name === 'title' && here.own) head.push(words);
      else if (here?.h1 && here.apart < 2) h1.push(words);
      else if (!here?.apart) { whole.push(words); if (here?.main) main.push(words); }
    },
  });
  return { title: tidy(h1) || tidy(head), text: tidy(hasMain ? main : whole).slice(0, LONGEST_PAGE), lang, hidden };
}
const tidy = (parts: string[]) => parts.join('').replace(/\u00ad/g, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
const language = (tag: string) => tag.trim().toLowerCase().split(/[-_]/)[0]!;

/** Where results go in this page, and each box that shows what was asked. Null if it has no such place, or one that never closes. */
function place(html: string) {
  const { open, push, end } = stack(), boxes: number[] = [];
  let from = -1, to = -1, depth = 0, lang = '', words: Attributes = new Map();
  through(html, {
    open(name, has, start, stop) {
      if (name === 'html') lang ||= language(has.get('lang') ?? '');
      if (name === 'input' && has.get('name') === 'q' && !has.has('value')) boxes.push(start + '<input'.length);
      if (VOID.test(name)) return;
      if (from < 0 && has.has(RESULTS)) { from = stop; depth = open.length; words = has; }
      push({ name });
    },
    close(name, start) {
      const at = end(name);
      if (at >= 0 && from >= 0 && to < 0 && at <= depth) to = at === depth ? start : -2;
    },
    text() {},
  });
  return from >= 0 && to >= from ? { from, to, words, lang, boxes: boxes.filter(b => b < from || b > to) } : null;
}
/** Whether a page has a place for results. */
export const finds = (html: string) => html.toLowerCase().includes(RESULTS) && place(html) !== null;
/** Whether this page has a form that looks something up on one of the pages in `places`, which show results. */
export function asks(html: string, path: string, places: readonly string[]): boolean {
  let one = false;
  if (places.length && /<form/i.test(html)) through(html, { open(name, has) { one ||= name === 'form' && /^(?:get)?$/i.test(has.get('method') ?? '') && places.includes(has.get('action') || path); }, close() {}, text() {} });
  return one;
}

const LETTERS: { [letter: string]: string } = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };
/** The same word in capitals or without its accents is the same. */
const plain = (word: string) => word.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[ßæœøłđðþı]/g, c => LETTERS[c]!);
/** Scripts that put no space between words. Each letter counts as one. */
const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]\p{M}*|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}])[\p{L}\p{N}\p{M}])+/gu;
const wordsOf = (text: string) => (text.match(WORD) ?? []).map(plain).filter(Boolean);

interface Entry { path: string; title: string; text: string; lang: string }
/** How often a word is on a page, and whether it is in its title. */
interface Hit { page: number; times: number; title: boolean }
export interface Index { pages: Entry[]; /** In order, for a word that is only begun. */ terms: string[]; hits: Map<string, Hit[]> }

/** Always the same for the same pages. `bytes` gives a page by the SHA-256 of what is in it. If one can’t be read there is no index: a gap would look like a page that doesn’t match. */
export async function indexOf(manifest: Manifest, bytes: (hash: string) => Promise<Buffer>): Promise<Index> {
  const list = manifest.pages.filter(p => !p.finds && /^\/(?![/\\])/.test(p.path)), read: (Text | undefined)[] = [], left = list.map((_, i) => i).reverse();
  await Promise.all(Array.from({ length: 8 }, async () => { for (let i; (i = left.pop()) !== undefined;) read[i] = textOf((await bytes(list[i]!.file)).toString()); }));
  const pages: Entry[] = [], hits: Index['hits'] = new Map();
  let size = 0;
  for (const [i, { path }] of list.entries()) {
    if (i % 50 === 49) await new Promise(setImmediate); // Others get their pages meanwhile.
    const { title, text, lang, hidden } = read[i]!;
    if (hidden || !title && !text) continue;
    if ((size += title.length + text.length) > LARGEST) throw new Error('this release has more words than search can hold');
    const page = pages.push({ path, title: title || path, text, lang }) - 1, mine = new Map<string, Hit>();
    for (const [words, inTitle] of [[title, true], [text, false]] as const) for (const word of wordsOf(words)) {
      const hit = mine.get(word);
      if (hit) { hit.times++; continue; }
      const first = { page, times: 1, title: inTitle }; mine.set(word, first);
      const all = hits.get(word); if (all) all.push(first); else hits.set(word, [first]);
    }
  }
  return { pages, terms: [...hits.keys()].sort(), hits };
}

export interface Result { path: string; title: string; /** Words of the page round the first match, looked for when they are shown. */ readonly about: string }
/** Pages with every word come alone. If none has them all, those with some do. */
export function search(index: Index, query: string, lang = ''): Result[] {
  const asked = asking(query), whole = wordsOf(query).join(' '), found = new Map<number, { score: number; words: number }>();
  for (const word of asked) {
    const best = new Map<number, number>();
    const count = (term: string, exact: boolean) => { for (const { page, times, title } of index.hits.get(term)!) best.set(page, Math.max(best.get(page) ?? 0, (title ? exact ? 20 : 10 : exact ? 2 : 1) + Math.min(times, 20) / 20)); };
    if (index.hits.has(word)) count(word, true);
    if (word.length > 1) for (let i = after(index.terms, word); index.terms[i]?.startsWith(word); i++) if (index.terms[i] !== word) count(index.terms[i]!, false);
    for (const [page, score] of best) { const one = found.get(page) ?? { score: 0, words: 0 }; one.score += score; one.words++; found.set(page, one); }
  }
  const those = [...found].filter(([page]) => !lang || !index.pages[page]!.lang || index.pages[page]!.lang === lang), all = those.filter(([, f]) => f.words === asked.length);
  return (all.length ? all : those).map(([page, { score, words }]) => {
    const one = index.pages[page]!, title = wordsOf(one.title).join(' ');
    return { one, score: words * 1000 + score + (title === whole ? 200 : title.startsWith(`${whole} `) ? 100 : 0) };
  }).sort((a, b) => b.score - a.score || (a.one.path < b.one.path ? -1 : 1)).map(({ one }) => ({ path: one.path, title: one.title, get about() { return round(one.text, asked); } }));
}
const asking = (query: string) => [...new Set(wordsOf(query.slice(0, LONGEST_QUERY)))].slice(0, WORDS);
function after(terms: string[], word: string): number { let low = 0, high = terms.length; while (low < high) { const middle = (low + high) >> 1; if (terms[middle]! < word) low = middle + 1; else high = middle; } return low; }
const matches = (word: string, asked: string[]) => { const is = plain(word); return asked.some(a => a === is || a.length > 1 && is.startsWith(a)); };
function round(text: string, asked: string[]): string {
  let at = 0;
  for (const found of text.matchAll(WORD)) if (matches(found[0], asked)) { at = found.index; break; }
  let from = at < 80 ? 0 : text.indexOf(' ', at - 70) + 1, to = text.length - from <= 200 ? text.length : text.lastIndexOf(' ', from + 200);
  // Without a space near, as in Japanese.
  if (from > at || from < at - 80) from = Math.max(0, at - 70);
  if (to <= at) to = from + 200;
  // Never half of a sign that is written as two.
  return `${from ? '… ' : ''}${text.slice(from, to).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '')}${to < text.length ? ' …' : ''}`;
}

const safe = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
function lit(text: string, asked: string[]): string {
  let out = '', done = 0;
  for (const found of text.matchAll(WORD)) if (matches(found[0], asked)) { out += `${safe(text.slice(done, found.index))}<mark>${safe(found[0])}</mark>`; done = found.index + found[0].length; }
  return out + safe(text.slice(done));
}
/** The site’s own page with the results in it. `index` is null when it couldn’t be made: that is never said as if nothing matched. */
export function answer(html: string, path: string, index: Index | null, { q, page: wanted }: { q: string; page: string | null }): string {
  const spot = place(html);
  if (!spot) throw new Error('the page has no place for results');
  // Half of a sign that was cut in two can’t go in an address.
  const query = Buffer.from(q.slice(0, LONGEST_QUERY)).toString(), asked = asking(query), say = (name: string, or: string, n = 0) => safe((spot.words.get(`data-${name}`) || or).replace(/\{(n|q)\}/g, (_, what) => what === 'n' ? String(n) : query));
  let inside: string;
  if (!index) inside = `<p class="results-unavailable">${say('unavailable', 'Search isn’t available just now. The rest of the site is.')}</p>`;
  else {
    const all = search(index, query, spot.lang), last = Math.max(1, Math.ceil(all.length / EACH)), page = Math.min(last, /^[1-9]\d{0,5}$/.test(wanted ?? '') ? Number(wanted) : 1), first = (page - 1) * EACH;
    const to = (n: number, rel: string, words: string) => `<a rel="${rel}" href="${safe(`${path}?${new URLSearchParams({ q: query, page: String(n) })}`)}">${words}</a>`;
    inside = !all.length ? `<p class="results-none">${say('none', 'Nothing found for “{q}”.')}</p>`
      : `<p class="results-count">${say('found', all.length === 1 ? '1 page for “{q}”' : '{n} pages for “{q}”', all.length)}</p><ol class="results-list"${first ? ` start="${first + 1}"` : ''}>${all.slice(first, first + EACH).map(r => `<li><a href="${safe(r.path)}">${lit(r.title, asked)}</a>${r.about ? `<p>${lit(r.about, asked)}</p>` : ''}</li>`).join('')}</ol>`
        + (last > 1 ? `<p class="results-more">${[page > 1 ? to(page - 1, 'prev', say('previous', 'Previous')) : '', page < last ? to(page + 1, 'next', say('next', 'Next')) : ''].filter(Boolean).join(' ')}</p>` : '');
  }
  const changes = [...spot.boxes.map(at => ({ from: at, to: at, put: ` value="${safe(query)}"` })), { from: spot.from, to: spot.to, put: inside }].sort((a, b) => a.from - b.from);
  let out = '', done = 0;
  for (const { from, to, put } of changes) { out += html.slice(done, from) + put; done = to; }
  return out + html.slice(done);
}

/** Keeps the index of the last few releases asked about, made once for each. */
export function searcher(kept = 2, again = 5000) {
  const made = new Map<string, Promise<Index>>();
  return (bundle: string, manifest: Manifest, bytes: (hash: string) => Promise<Buffer>): Promise<Index> => {
    const has = made.get(bundle), one = has ?? indexOf(manifest, bytes);
    made.delete(bundle); made.set(bundle, one);
    // One that failed is tried again, but not for each person who asks meanwhile.
    if (!has) { one.catch(() => { setTimeout(() => { if (made.get(bundle) === one) made.delete(bundle); }, again).unref(); }); for (const [old] of made) { if (made.size <= kept) break; made.delete(old); } }
    return one;
  };
}

const LATIN = `nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest
  Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig
  agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml`.split(/\s+/);
const NAMED = new Map<string, string>([...LATIN.map((name, i): [string, string] => [name, String.fromCharCode(160 + i)]), ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['hellip', '…'], ['ndash', '–'], ['mdash', '—'], ['lsquo', '‘'], ['rsquo', '’'], ['ldquo', '“'], ['rdquo', '”'], ['sbquo', '‚'], ['bdquo', '„'], ['bull', '•'], ['trade', '™'], ['euro', '€'], ['OElig', 'Œ'], ['oelig', 'œ'], ['Scaron', 'Š'], ['scaron', 'š'], ['thinsp', ' '], ['ensp', ' '], ['emsp', ' '], ['zwnj', ''], ['zwj', '']]);
const decoded = (text: string) => text.includes('&') ? text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z][a-z\d]*));?/gi, (all, ten, hex, name) => {
  if (name) return NAMED.get(name) ?? all;
  const n = ten ? Number(ten) : parseInt(hex, 16);
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '\ufffd';
}) : text;
