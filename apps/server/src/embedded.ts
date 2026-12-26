import { createHash } from 'node:crypto';

/** `data:,` is nothing at all, and so is `data:;base64,=`, as in the link that stops a browser asking for an icon. */
const WRITTEN_IN = /^data:[^,]*,(?!=*$)./is;
const plain = (written: string) => written.replace(/[\t\n\r]/g, '').trim();
/**
 * What a page has written into itself as a `data:` address and a browser would show from there. The admin and the preview
 * show that, because their pictures come as such addresses. The published site doesn't: it allows only files of its own.
 * So `check` and every release make files of them with `asFiles` and then look here for what is left, and all agree.
 */
export function embedded(html: string): Set<'picture' | 'font'> {
  const found = new Set<'picture' | 'font'>();
  asks(html, (written, font) => { if (WRITTEN_IN.test(plain(written))) found.add(font ? 'font' : 'picture'); });
  return found;
}

/** What a page asks a browser for that the published site’s policy refuses, though it looks right in the code. `name` is an address, or else how it is written. */
export interface Refused { what: 'picture' | 'font' | 'style sheet' | 'film or sound' | 'form' | 'script'; name: string }
// Only whole event handler names count. A site can have attributes like onload-note of its own.
const EVENT = new Set(`abort afterprint animationcancel animationend animationiteration animationstart auxclick beforeinput
  beforematch beforeprint beforetoggle beforeunload blur cancel canplay canplaythrough change click close command contextlost
  contextmenu contextrestored copy cuechange cut dblclick drag dragend dragenter dragleave dragover dragstart drop durationchange
  emptied ended error focus focusin focusout formdata fullscreenchange fullscreenerror gotpointercapture hashchange input invalid
  keydown keypress keyup languagechange load loadeddata loadedmetadata loadstart lostpointercapture message messageerror mousedown
  mouseenter mouseleave mousemove mouseout mouseover mouseup offline online pagehide pageshow paste pause play playing pointercancel
  pointerdown pointerenter pointerleave pointermove pointerout pointerover pointerrawupdate pointerup popstate progress ratechange
  rejectionhandled reset resize scroll scrollend securitypolicyviolation seeked seeking select selectionchange selectstart slotchange
  stalled storage submit suspend timeupdate toggle touchcancel touchend touchmove touchstart transitioncancel transitionend
  transitionrun transitionstart unhandledrejection unload volumechange waiting wheel`.split(/\s+/).map(name => 'on' + name));
/** `finds` says whether a search form that asks this address gets an answer. */
export function refused(html: string, finds: (address: string | undefined) => boolean = () => false): Refused[] {
  const found = new Map<string, Refused>(), add = (what: Refused['what'], name: string) => found.set(`${what} ${name}`, { what, name }), away = /^(?:https?:)?\/\//i;
  asks(html, (written, font) => { if (away.test(plain(written))) add(font ? 'font' : 'picture', plain(written)); }, (tag, has) => {
    if (tag === 'form') { if (!/^(?:get)?$/i.test(has.get('method') ?? '') || !finds(has.get('action'))) add('form', '<form'); }
    else if (/^(?:video|audio)$/.test(tag)) add('film or sound', `<${tag}`);
    else if (tag === 'link' && /(?:^|\s)stylesheet(?:\s|$)/i.test(has.get('rel') ?? '')) add('style sheet', has.get('href') ?? '<link');
    else if (tag === '@import') add('style sheet', tag);
    else if (tag === 'use') { const to = plain(has.get('href') ?? has.get('xlink:href') ?? ''); if (away.test(to)) add('picture', to); }
    if (/^\s*javascript:/i.test(has.get('href') ?? '')) add('script', 'javascript:');
    for (const [name, value] of has) if (value && EVENT.has(name)) add('script', name);
  });
  return [...found.values()];
}

/** The kinds of picture and font a published site gives, with the ending of their files. */
export const ENDINGS: { [type: string]: string } = { 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf', 'font/otf': 'otf' };
/** What a `data:` address holds, or null for one that can’t be read. */
export function held(address: string): { type: string; bytes: Buffer } | null {
  const [, type, more = '', data = ''] = /^data:([\w/+.-]+)((?:;[\w=.+-]+)*),(.*)$/is.exec(address) ?? [];
  if (!type) return null;
  try { return { type: type.toLowerCase(), bytes: /;base64$/i.test(more) ? Buffer.from(decodeURIComponent(data), 'base64') : Buffer.from(decodeURIComponent(data)) }; } catch { return null; }
}
/** A font says what it is in its first bytes. Templates give it many other names. */
export const fontType = (bytes: Buffer) => ({ wOF2: 'font/woff2', wOFF: 'font/woff', OTTO: 'font/otf', '\0\x01\0\0': 'font/ttf', true: 'font/ttf' })[bytes.toString('latin1', 0, 4)];
/** One file that a template brought along may be so large. Every page is drawn with it. */
export const LARGEST_FILE = 1_000_000;

/** A picture or a font of a site’s own design, with the address that visitors get it at. */
export interface OwnFile { path: string; type: string; bytes: Buffer }
/**
 * Makes a file of each picture and font that a page has written into itself, and gives the page with their addresses in
 * place. One that can’t be read, isn’t of a kind above, is too large, or has a backslash in it stays as it is, and
 * `embedded` finds it. Nothing else in the page changes, also where someone’s words are the same letters. `known` keeps
 * what was made already, because a font is the same on every page.
 */
export function asFiles(html: string, known: Map<string, OwnFile | null> = new Map()): { html: string; files: OwnFile[] } {
  const files = new Map<string, OwnFile>(), spots: { from: number; to: number; path: string }[] = [];
  asks(html, (written, font, at) => {
    if (!WRITTEN_IN.test(plain(written))) return;
    // What follows a # is a place in the file, and stays.
    const address = written.trim().replace(/#.*$/s, ''), begins = written.length - written.trimStart().length, key = `${font ? 'font' : 'picture'} ${address}`;
    // A copy, because a piece of a page keeps the whole page in memory.
    if (!known.has(key)) known.set(Buffer.from(key).toString(), fileOf(plain(address), font));
    const file = known.get(key);
    if (file) { files.set(file.path, file); spots.push({ from: at(begins), to: at(begins + address.length), path: file.path }); }
  });
  let whole = '', done = 0;
  for (const { from, to, path } of spots.sort((a, b) => a.from - b.from)) { whole += html.slice(done, from) + path; done = to; }
  return { html: whole + html.slice(done), files: [...files.values()] };
}
function fileOf(address: string, font: boolean): OwnFile | null {
  const { type, bytes } = held(address) ?? {}, is = font ? bytes && fontType(bytes) : Object.keys(ENDINGS).find(x => x === type);
  // What is behind a backslash, and a sign by any of its hundreds of names, isn’t read here as a browser reads it.
  if (address.includes('\\') || /&(?!(?:lt|gt|amp|quot|apos);)[a-z]\w*;/i.test(address) || !bytes?.length || bytes.length > LARGEST_FILE || !is || font !== is.startsWith('font/')) return null;
  return { path: `/media/${createHash('sha256').update(bytes).digest('hex')}.${ENDINGS[is]}`, type: is, bytes };
}
/** Gives `see` each address where a page asks for a picture or a font, as a browser reads it, with where in the page each place of it is, and `each` every tag with its attributes, and `@import` where a style brings another sheet. It reads what a browser would, and no words, comments or scripts. */
export function asks(html: string, see: (written: string, font: boolean, at: (place: number) => number) => void, each: (name: string, has: ReadonlyMap<string, string>) => void = () => {}): void {
  const css = (given: Reading) => {
    // What looks like a comment inside a string or an address is part of that. A quote or a bracket written as a number begins and ends nothing, and `fileOf` sees by the backslash that it isn’t read here.
    const { text: plain, at } = reading(reading(given, /\\[\s\S]|"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'|url\(\s*[^"'\s)][^)]*|\/\*[\s\S]*?(?:\*\/|$)/gi, ([all]) => all.startsWith('/*') ? '' : null), /\\(?:([\da-f]{1,6})\s?|([g-z]))/gi, ([, hex, letter]) => letter ?? character(parseInt(hex!, 16)).replace(/["'()\\]/, '\\_'));
    const inside: string[] = [];
    let font = false;
    for (const found of plain.matchAll(CSS)) {
      const [all, double, single, bare, opens, quoted, alsoQuoted] = found, end = found.index + all.length;
      if (/^@font-face$/i.test(all)) font = true;
      else if (/^@import/i.test(all)) each('@import', new Map());
      else if (all === '}') font = false;
      else if (all === ')') inside.pop();
      else if (opens !== undefined) inside.push(opens);
      else if (double !== undefined || single !== undefined || bare !== undefined) { const address = double ?? single ?? bare!, from = end - address.length - (bare === undefined ? 1 : 0); see(address, font, place => at(from + place)); inside.push('url'); }
      // A string is an address only where a function takes one. Anywhere else it is words.
      else if (/^(?:(?:-webkit-)?image-set|src)$/i.test(inside.at(-1) ?? '')) see(quoted ?? alsoQuoted ?? '', font, place => at(found.index + 1 + place));
    }
  };
  const next = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<([a-z][^\s/>]*)/gi, attribute = /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
  for (let one = next.exec(html); one; one = next.exec(html)) {
    if (!one[1]) continue;
    const tag = one[1].toLowerCase(), has = new Map<string, string>(), values = new Map<string, Reading>();
    // One attribute at a time, as a browser reads them. The same letters in someone's words are only words.
    for (let at = next.lastIndex; ; next.lastIndex = at = attribute.lastIndex) {
      attribute.lastIndex = at;
      const read = attribute.exec(html);
      if (!read) break;
      const name = read[1]!.toLowerCase();
      if (values.has(name)) continue;
      const raw = read[2] ?? read[3] ?? read[4] ?? '', from = attribute.lastIndex - raw.length - (read[2] === undefined && read[3] === undefined ? 0 : 1), value = decoded({ text: raw, at: place => from + place });
      values.set(name, value); has.set(name, value.text);
    }
    each(tag, has);
    if (/^(?:style|script|textarea|title)$/.test(tag)) {
      // In a drawing it can close itself.
      const from = next.lastIndex; if (/^\s*\/>/.test(html.slice(from, from + 20))) continue;
      const end = html.slice(from).search(new RegExp(`</${tag}`, 'i')), to = end < 0 ? html.length : from + end;
      if (tag === 'style') { const begins = from + /^(?:[^>]*>)?/.exec(html.slice(from, to))![0].length; css({ text: html.slice(begins, to), at: place => begins + place }); }
      next.lastIndex = to;
    }
    for (const [name, value] of values) {
      if (PICTURE.get(name)?.test(tag) && (tag !== 'link' || /icon|preload/i.test(has.get('rel') ?? ''))) see(value.text, tag === 'link' && /^\s*font\s*$/i.test(has.get('as') ?? ''), value.at);
      else if (/^(?:image)?srcset$/.test(name)) for (const one of value.text.matchAll(/([^\s,]\S*?)(?:(?<!,),+(?=\s|$)|(?=\s|$)[^,]*(?:,|$))/g)) see(one[1]!, false, place => value.at(one.index + place));
      else if (/^(?:style|fill|stroke|filter|mask|clip-path|cursor|marker(?:-\w+)?)$/.test(name)) css(value);
    }
  }
}
/** A piece of the page as a browser reads it, and where in the page each place of it is. */
interface Reading { text: string; at(place: number): number }
/** The same with each `what` read as something else, or as it is for null. */
function reading(from: Reading, what: RegExp, as: (found: RegExpExecArray) => string | null): Reading {
  let text = '', done = 0;
  const after: { place: number; more: number }[] = [];
  for (const found of from.text.matchAll(what)) { const now = as(found); if (now === null) continue; text += from.text.slice(done, found.index) + now; done = found.index + found[0].length; after.push({ place: text.length, more: done - text.length }); }
  if (!after.length) return from;
  // The last one before the place. They are in order, and a page can have thousands.
  const more = (place: number) => { let [low, high] = [0, after.length]; while (low < high) { const middle = (low + high) >> 1; if (after[middle]!.place <= place) low = middle + 1; else high = middle; } return low ? after[low - 1]!.more : 0; };
  return { text: text + from.text.slice(done), at: place => from.at(place + more(place)) };
}
const CSS = /\\[\s\S]|@font-face|@namespace[^;]*|@import\s*(?:url\(\s*)?(?:"[^"]*"|'[^']*'|[^)]*)|url\(\s*(?:"([^"\\]*(?:\\[\s\S][^"\\]*)*)"|'([^'\\]*(?:\\[\s\S][^'\\]*)*)'|([^"')\s][^)]*))|(?<![\w-])([\w-]*)\(|\)|\}|"([^"\\]*(?:\\[\s\S][^"\\]*)*)"|'([^'\\]*(?:\\[\s\S][^'\\]*)*)'/gi;
/** Where a tag names a picture by itself. A style sheet, a sound or a video from such an address is shown nowhere. */
const PICTURE = new Map([['src', /^(?:img|input)$/], ['poster', /^video$/], ['background', /./], ['href', /^(?:image|feimage|link)$/], ['xlink:href', /^(?:image|feimage)$/]]);
const character = (n: number) => n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd';
const decoded = (value: Reading) => reading(value, /&(?:#(\d{1,7});?|#x([\da-f]{1,6});?|(amp|quot|apos|colon|lt|gt|tab|newline);)/gi, ([, ten, hex, name]) =>
  name ? { amp: '&', quot: '"', apos: "'", colon: ':', lt: '<', gt: '>', tab: '\t', newline: '\n' }[String(name).toLowerCase()]! : character(ten ? Number(ten) : parseInt(hex!, 16)));
