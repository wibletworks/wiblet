/**
 * What a page has written into itself as a `data:` address and a browser would show from there. The admin and the preview
 * show that, because their pictures come as such addresses. The published site doesn't: it allows only files of its own.
 * So `check` and every release look here, and the three agree. `given` has the addresses that came from `look`.
 */
export function embedded(html: string, given: ReadonlySet<string> = new Set()): Set<'picture' | 'font'> {
  const found = new Set<'picture' | 'font'>();
  asks(html, (written, font) => {
    const address = written.replace(/[\t\n\r]/g, '').trim();
    // `data:,` is nothing at all, and so is `data:;base64,=`, as in the link that stops a browser asking for an icon.
    if (/^data:[^,]*,(?!=*$)./is.test(address) && !given.has(address)) found.add(font ? 'font' : 'picture');
  });
  return found;
}
/** Gives `see` each address where a page asks for a picture or a font, as it is written there, and `each` every tag with its attributes. It reads what a browser would, and no words, comments or scripts. */
export function asks(html: string, see: (written: string, font: boolean) => void, each: (name: string, has: ReadonlyMap<string, string>) => void = () => {}): void {
  const css = (text: string) => {
    const plain = text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '').replace(/\\(?:([\da-f]{1,6})\s?|([g-z]))/gi, (_, hex, letter) => letter ?? character(parseInt(hex, 16)).replace(/["'()\\]/, ' '));
    const inside: string[] = [];
    let font = false;
    for (const [all, double, single, bare, opens, quoted, alsoQuoted] of plain.matchAll(CSS)) {
      if (/^@font-face$/i.test(all)) font = true;
      else if (all === '}') font = false;
      else if (all === ')') inside.pop();
      else if (opens !== undefined) inside.push(opens);
      else if (double !== undefined || single !== undefined || bare !== undefined) { see(double ?? single ?? bare!, font); inside.push('url'); }
      // A string is an address only where a function takes one. Anywhere else it is words.
      else if (/^(?:(?:-webkit-)?image-set|src)$/i.test(inside.at(-1) ?? '')) see(quoted ?? alsoQuoted ?? '', font);
    }
  };
  const next = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<([a-z][^\s/>]*)/gi, attribute = /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
  for (let one = next.exec(html); one; one = next.exec(html)) {
    if (!one[1]) continue;
    const tag = one[1].toLowerCase(), has = new Map<string, string>();
    // One attribute at a time, as a browser reads them. The same letters in someone's words are only words.
    for (let at = next.lastIndex; ; next.lastIndex = at = attribute.lastIndex) {
      attribute.lastIndex = at;
      const read = attribute.exec(html);
      if (!read) break;
      const name = read[1]!.toLowerCase();
      if (!has.has(name)) has.set(name, decoded(read[2] ?? read[3] ?? read[4] ?? ''));
    }
    each(tag, has);
    if (/^(?:style|script|textarea|title)$/.test(tag)) {
      // In a drawing it can close itself.
      const from = next.lastIndex; if (/^\s*\/>/.test(html.slice(from, from + 20))) continue;
      const end = html.slice(from).search(new RegExp(`</${tag}`, 'i')), to = end < 0 ? html.length : from + end;
      if (tag === 'style') css(html.slice(from, to).replace(/^[^>]*>/, ''));
      next.lastIndex = to;
    }
    for (const [name, value] of has) {
      if (PICTURE.get(name)?.test(tag) && (tag !== 'link' || /icon|preload/i.test(has.get('rel') ?? ''))) see(value, false);
      else if (/^(?:image)?srcset$/.test(name)) for (const [, one] of value.matchAll(/([^\s,]\S*?)(?:(?<!,),+(?=\s|$)|(?=\s|$)[^,]*(?:,|$))/g)) see(one!, false);
      else if (/^(?:style|fill|stroke|filter|mask|clip-path|cursor|marker(?:-\w+)?)$/.test(name)) css(value);
    }
  }
}
const CSS = /\\[\s\S]|@font-face|@import\s*(?:url\(\s*)?(?:"[^"]*"|'[^']*'|[^)]*)|url\(\s*(?:"([^"\\]*(?:\\[\s\S][^"\\]*)*)"|'([^'\\]*(?:\\[\s\S][^'\\]*)*)'|([^"')\s][^)]*))|(?<![\w-])([\w-]*)\(|\)|\}|"([^"\\]*(?:\\[\s\S][^"\\]*)*)"|'([^'\\]*(?:\\[\s\S][^'\\]*)*)'/gi;
/** Where a tag names a picture by itself. A style sheet, a sound or a video from such an address is shown nowhere. */
const PICTURE = new Map([['src', /^(?:img|input)$/], ['poster', /^video$/], ['background', /./], ['href', /^(?:image|feimage|link)$/], ['xlink:href', /^(?:image|feimage)$/]]);
const character = (n: number) => n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd';
const decoded = (value: string) => value.replace(/&(?:#(\d{1,7});?|#x([\da-f]{1,6});?|(amp|quot|apos|colon|lt|gt|tab|newline);)/gi, (_, ten, hex, name) =>
  name ? { amp: '&', quot: '"', apos: "'", colon: ':', lt: '<', gt: '>', tab: '\t', newline: '\n' }[String(name).toLowerCase()]! : character(ten ? Number(ten) : parseInt(hex, 16)));
