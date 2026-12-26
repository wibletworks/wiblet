// How words are matched and what is said about it. The site program uses this, and an exported site takes this very file to the browser: see
// search-files.ts. So it is plain JavaScript, imports nothing, and nothing in it may be true of only one of the two. Its types are in find.d.ts.

/** At most this much of what someone types is looked at. */
export const LONGEST_QUERY = 200;
const WORDS = 8, EACH = 10;

export const language = tag => tag.trim().toLowerCase().split(/[-_]/)[0];
const LETTERS = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };
/** The same word in capitals or without its accents is the same. */
const plain = word => word.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[ßæœøłđðþı]/g, c => LETTERS[c]);
/** Scripts that put no space between words. Each letter counts as one. */
const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]\p{M}*|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}])[\p{L}\p{N}\p{M}])+/gu;
export const wordsOf = text => (text.match(WORD) ?? []).map(plain).filter(Boolean);
export const asking = query => [...new Set(wordsOf(query.slice(0, LONGEST_QUERY)))].slice(0, WORDS);

/** Pages with every word come alone. If none has them all, those with some do. */
export function search(index, query, lang = '') {
  const asked = asking(query), whole = wordsOf(query).join(' '), found = new Map();
  for (const word of asked) {
    const best = new Map();
    const count = (term, exact) => { for (const { page, times, title } of index.hits.get(term)) best.set(page, Math.max(best.get(page) ?? 0, (title ? exact ? 20 : 10 : exact ? 2 : 1) + Math.min(times, 20) / 20)); };
    if (index.hits.has(word)) count(word, true);
    if (word.length > 1) for (let i = after(index.terms, word); index.terms[i]?.startsWith(word); i++) if (index.terms[i] !== word) count(index.terms[i], false);
    for (const [page, score] of best) { const one = found.get(page) ?? { score: 0, words: 0 }; one.score += score; one.words++; found.set(page, one); }
  }
  const those = [...found].filter(([page]) => !lang || !index.pages[page].lang || index.pages[page].lang === lang), all = those.filter(([, f]) => f.words === asked.length);
  return (all.length ? all : those).map(([page, { score, words }]) => {
    const one = index.pages[page], title = wordsOf(one.title).join(' ');
    return { page, one, score: words * 1000 + score + (title === whole ? 200 : title.startsWith(`${whole} `) ? 100 : 0) };
  }).sort((a, b) => b.score - a.score || (a.one.path < b.one.path ? -1 : 1)).map(({ page, one }) => ({ page, path: one.path, title: one.title, get about() { return round(one.text, asked); } }));
}
function after(terms, word) { let low = 0, high = terms.length; while (low < high) { const middle = (low + high) >> 1; if (terms[middle] < word) low = middle + 1; else high = middle; } return low; }
const matches = (word, asked) => { const is = plain(word); return asked.some(a => a === is || a.length > 1 && is.startsWith(a)); };
function round(text, asked) {
  let at = 0;
  for (const found of text.matchAll(WORD)) if (matches(found[0], asked)) { at = found.index; break; }
  let from = at < 80 ? 0 : text.indexOf(' ', at - 70) + 1, to = text.length - from <= 200 ? text.length : text.lastIndexOf(' ', from + 200);
  // Without a space near, as in Japanese.
  if (from > at || from < at - 80) from = Math.max(0, at - 70);
  if (to <= at) to = from + 200;
  // Never half of a sign that is written as two.
  return `${from ? '… ' : ''}${text.slice(from, to).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '')}${to < text.length ? ' …' : ''}`;
}

export const safe = text => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
function lit(text, asked) {
  let out = '', done = 0;
  for (const found of text.matchAll(WORD)) if (matches(found[0], asked)) { out += `${safe(text.slice(done, found.index))}<mark>${safe(found[0])}</mark>`; done = found.index + found[0].length; }
  return out + safe(text.slice(done));
}
/** Half of a sign that was cut in two can’t go in an address. */
export const cut = q => new TextDecoder().decode(new TextEncoder().encode(q.slice(0, LONGEST_QUERY)));
/** The results that one page of the answer shows. */
export function some(all, wanted) {
  const last = Math.max(1, Math.ceil(all.length / EACH)), page = Math.min(last, /^[1-9]\d{0,5}$/.test(wanted ?? '') ? Number(wanted) : 1), first = (page - 1) * EACH;
  return { last, page, first, shown: all.slice(first, first + EACH) };
}
/** What goes in the place for results. `all` is null when search isn’t available: that is never said as if nothing matched. It begins with one paragraph that says how it went. */
export function told(all, { query, page: wanted, path, words }) {
  const asked = asking(query), say = (name, or, n = 0) => safe((words(`data-${name}`) || or).replace(/\{(n|q)\}/g, (_, what) => what === 'n' ? String(n) : query));
  if (!all) return `<p class="results-unavailable">${say('unavailable', 'Search isn’t available just now. The rest of the site is.')}</p>`;
  if (!all.length) return `<p class="results-none">${say('none', 'Nothing found for “{q}”.')}</p>`;
  const { last, page, first, shown } = some(all, wanted), to = (n, rel, label) => `<a rel="${rel}" href="${safe(`${path}?${new URLSearchParams({ q: query, page: String(n) })}`)}">${label}</a>`;
  return `<p class="results-count">${say('found', all.length === 1 ? '1 page for “{q}”' : '{n} pages for “{q}”', all.length)}</p><ol class="results-list"${first ? ` start="${first + 1}"` : ''}>${shown.map(r => `<li><a href="${safe(r.path)}">${lit(r.title, asked)}</a>${r.about ? `<p>${lit(r.about, asked)}</p>` : ''}</li>`).join('')}</ol>`
    + (last > 1 ? `<p class="results-more">${[page > 1 ? to(page - 1, 'prev', say('previous', 'Previous')) : '', page < last ? to(page + 1, 'next', say('next', 'Next')) : ''].filter(Boolean).join(' ')}</p>` : '');
}

/** The same index as the site program’s, of only the words that were asked for. `get` reads one file by its SHA-256. */
export async function partly(first, query, get) {
  const { pages, words } = await get(first), needed = new Set(), hits = new Map();
  for (const word of asking(query)) {
    // The part that this word would be in, and those after it that begin with it.
    let i = words.findLastIndex(([from]) => from <= word);
    if (i < 0) i = 0;
    for (; i < words.length && (words[i][0] <= word || word.length > 1 && words[i][0].startsWith(word)); i++) needed.add(words[i][1]);
  }
  for (const part of await Promise.all([...needed].map(get))) for (const [term, flat] of part) {
    const all = [];
    for (let i = 0; i < flat.length; i += 3) all.push({ page: flat[i], times: flat[i + 1], title: flat[i + 2] === 1 });
    hits.set(term, all);
  }
  return { files: pages.map(p => p[3]), index: { pages: pages.map(([path, title, lang]) => ({ path, title, lang, text: '' })), terms: [...hits.keys()].sort(), hits } };
}

/** In a visitor’s browser, on the page with the place for results. `at` is the folder of this release’s files, and `first` the SHA-256 of the one that names the others. */
export async function start(at, first) {
  const spot = document.querySelector('[data-wiblet-results]'), given = new URLSearchParams(location.search), q = given.get('q')?.trim(), list = spot?.querySelector('.results-pages');
  if (!spot) return;
  // The list is for whoever has no script, and for when search fails.
  list?.remove();
  if (!q) return;
  // An address that begins with two slashes would lead to another site.
  const query = cut(q), ask = { query, page: given.get('page'), path: location.pathname.replace(/^\/+/, '/'), words: name => spot.getAttribute(name) }, state = document.createElement('p'), robots = document.createElement('meta');
  for (const box of document.querySelectorAll('input[name="q"]:not([value])')) if (!spot.contains(box)) box.defaultValue = query;
  robots.name = 'robots'; robots.content = 'noindex'; document.head.append(robots);
  // It is there before its words are, or a screen reader wouldn’t say them.
  state.setAttribute('role', 'status'); spot.replaceChildren(state); spot.setAttribute('aria-busy', 'true');
  // The browser checks each file itself, and gives nothing if one is missing, of another release or changed.
  const get = async hash => {
    const answer = await fetch(`${at}${hash}.json`, { integrity: `sha256-${btoa(String.fromCharCode(...hash.match(/../g).map(two => parseInt(two, 16))))}` });
    if (!answer.ok) throw new Error(`${answer.status}`);
    return answer.json();
  };
  let html, failed = false;
  try {
    const { files, index } = await partly(first, query, get), all = search(index, query, language(document.documentElement.lang));
    await Promise.all(some(all, ask.page).shown.map(async ({ page }) => { index.pages[page].text = await get(files[page]); }));
    html = told(all, ask);
  } catch { failed = true; html = told(null, ask); }
  const made = document.createElement('template');
  made.innerHTML = html;
  const says = made.content.firstElementChild;
  state.className = says.className; state.append(...says.childNodes); says.remove();
  spot.append(made.content);
  if (failed && list) { list.open = true; spot.append(list); }
  spot.removeAttribute('aria-busy');
}
