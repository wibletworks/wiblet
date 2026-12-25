import { inspect } from './pictures.ts';

// An SVG is a small program as much as a picture. This reads one as strictly as XML is meant to be read, and then writes a new
// file from the parts below and nothing else. So what someone added is never what is kept, and what this didn’t understand
// can’t get through. What nobody would see is left out without a word. What would run, ask for something elsewhere or
// can’t be told is refused, so that no drawing comes out other than it was made.

/** Why a drawing isn’t taken, for the person who chose it. */
export const SVG_REASONS = {
  code: 'This SVG has code in it that a browser could run. Export it again as a drawing only, or save it as a PNG.',
  page: 'This SVG has a piece of a web page in it, which some programs use for effects such as a blurred background. Take that effect out and export it again, or save it as a PNG.',
  moves: 'This SVG has an animation in it. Export it without one, or save it as a PNG.',
  outside: 'This SVG asks for something at another address, such as a picture or a style. Export it again with everything in the file, or save it as a PNG.',
  font: 'This SVG brings a font along. Turn its words into outlines in your drawing program and export it again, or save it as a PNG.',
  style: 'This SVG has a style in it that Wiblet can’t check. Export it again with plain attributes in place of styles, or save it as a PNG.',
  inner: 'This SVG has a picture inside it that is damaged, or isn’t a PNG, JPEG or WebP. Correct that in your drawing program, or save the whole as a PNG.',
  unknown: 'This SVG has a part that Wiblet doesn’t know. Export it again as a plain SVG, or save it as a PNG.',
  heavy: 'This SVG repeats its parts so often that a browser could stop on it. Make it simpler, or save it as a PNG.',
  size: 'This SVG doesn’t say how large it is. Export it again with a size or a viewBox.',
  encoding: 'This SVG is compressed, or its letters are stored in a way that Wiblet doesn’t read. Export it again as an ordinary SVG in UTF-8.',
  damaged: 'This SVG is damaged or cut off. Open it in a drawing program and export it again.',
  kind: 'This isn’t an SVG.',
} as const;
export type SvgReason = keyof typeof SVG_REASONS;
/** `words`: it has text, which each visitor sees in a font of their own computer. */
export interface Drawing { bytes: Buffer; width: number; height: number; words: boolean }

const list = (names: string) => new Set(names.split(/\s+/).filter(Boolean));
const SVG = 'http://www.w3.org/2000/svg', XLINK = 'http://www.w3.org/1999/xlink', XML = 'http://www.w3.org/XML/1998/namespace', XHTML = 'http://www.w3.org/1999/xhtml';
const PARTS = list(`svg g a defs symbol use path rect circle ellipse line polyline polygon text tspan textPath title desc linearGradient radialGradient stop
  clipPath mask pattern marker image style switch filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap
  feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting
  feSpotLight feTile feTurbulence`);
/** Nobody sees these in a browser. The last is long text of older Inkscape. */
const UNSEEN = list('metadata view cursor flowRoot');
const CODE = list('script handler listener'), MOVES = list('animate animateColor animateMotion animateTransform set mpath discard'), FONTS = list('font font-face glyph missing-glyph altGlyph altGlyphDef hkern vkern');
/** Where words may be. Anywhere else there is only the space between tags. */
const WORDS = list('text tspan textPath title desc');
/** What may refer to another part of the drawing with `href`. */
const REFERS = list('use textPath linearGradient radialGradient pattern filter feImage');
/** Taken as they are: none of them is read as CSS. */
const FREE = list('id class d points path space lang result in in2');
const ATTRIBUTES = list(`id class style media x y x1 y1 x2 y2 cx cy r rx ry fx fy fr dx dy d points width height viewBox preserveAspectRatio transform transform-origin transform-box path rotate pathLength offset version
  textLength lengthAdjust startOffset method spacing side gradientUnits gradientTransform spreadMethod clipPathUnits maskUnits maskContentUnits patternUnits patternContentUnits patternTransform
  markerWidth markerHeight markerUnits refX refY orient filterUnits primitiveUnits in in2 result mode type values tableValues slope intercept amplitude exponent operator k1 k2 k3 k4
  order kernelMatrix divisor bias targetX targetY edgeMode preserveAlpha surfaceScale diffuseConstant specularConstant specularExponent kernelUnitLength limitingConeAngle azimuth elevation
  pointsAtX pointsAtY pointsAtZ z scale xChannelSelector yChannelSelector stdDeviation radius baseFrequency numOctaves seed stitchTiles requiredFeatures systemLanguage
  alignment-baseline baseline-shift clip clip-path clip-rule color color-interpolation color-interpolation-filters color-rendering direction display dominant-baseline enable-background fill
  fill-opacity fill-rule filter flood-color flood-opacity font font-family font-feature-settings font-kerning font-size font-size-adjust font-stretch font-style font-variant font-weight
  glyph-orientation-horizontal glyph-orientation-vertical image-rendering isolation letter-spacing lighting-color marker marker-end marker-mid marker-start mask mask-type mix-blend-mode opacity
  overflow paint-order shape-rendering stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width
  text-anchor text-decoration text-rendering unicode-bidi vector-effect visibility white-space word-spacing writing-mode`);
/** None of these takes an address. */
const FUNCTIONS = list(`rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark var calc min max clamp matrix matrix3d translate translatex translatey translate3d scale scalex scaley rotate skew skewx skewy
  blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia inset circle ellipse polygon path rect cubic-bezier steps`);

/** So deep, so many parts and things said about them, so long once its own abbreviations are written out, and so much to draw. */
const DEEPEST = 200, PARTS_AT_MOST = 100_000, SAID_AT_MOST = 500_000, LONGEST = 4_000_000, DRAWN = 2_000_000, LOOKS = 5_000_000, PIXELS = 50_000_000;

/** So many letters are said of a part in an ordinary drawing. And what is a list, and handed down to all that is inside. */
const USUAL = 200, HANDED = /(?:^|[;{])\s*(?:stroke-dasharray|font(?:-[a-z-]+)?)\s*:([^;}]*)/gi;

class Refusal extends Error { reason: SvgReason; constructor(reason: SvgReason) { super(reason); this.reason = reason; } }
const no = (reason: SvgReason): never => { throw new Refusal(reason); };

interface Part { name: string; pixels: number; has: Map<string, string>; inside: (Part | string)[] }

/** The drawing as a new file, or why there is none. */
export function drawing(bytes: Buffer): Drawing | SvgReason {
  try {
    const root = tree(written(bytes)), { width, height } = sized(root);
    if (weight(root) > DRAWN) no('heavy');
    let words = false;
    const file = Buffer.from(text(root, () => { words = true; }));
    return { bytes: file, width, height, words };
  } catch (error) { if (error instanceof Refusal) return error.reason; throw error; }
}

function written(bytes: Buffer): string {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b || bytes.includes(0) && (bytes[0]! >= 0xfe || bytes[0] === 0 || bytes[1] === 0)) no('encoding');
  let all = '';
  try { all = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { no(/encoding\s*=\s*["'](?!utf-8)/i.test(bytes.toString('latin1', 0, 200)) ? 'encoding' : 'damaged'); }
  if (/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(all)) no('damaged');
  return all.replace(/\r\n?/g, '\n');
}

/** Reads the whole file, and gives only the parts that are kept. */
function tree(all: string): Part {
  let at = 0, long = 0, ascii: boolean | undefined;
  const own = new Map<string, string>([['lt', '<'], ['gt', '>'], ['amp', '&'], ['quot', '"'], ['apos', "'"]]);
  const has = (what: string) => all.startsWith(what, at);
  const past = (what: string): string => { const end = all.indexOf(what, at); if (end < 0) no('damaged'); const found = all.slice(at, end); at = end + what.length; return found; };
  const take = (what: RegExp): RegExpExecArray | null => { what.lastIndex = at; const found = what.exec(all); if (found) at = what.lastIndex; return found; };
  const plain = (raw: string): string => {
    if (/&(?!#\d{1,7};|#x[\da-f]{1,6};|[a-z_][\w.-]{0,60};)/i.test(raw)) no('damaged');
    const said = raw.replace(/&([^;]+);/g, (_, name: string) => {
      const n = name[0] !== '#' ? NaN : name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      const found = name[0] !== '#' ? own.get(name) : n === 9 || n === 10 || n === 13 || n >= 32 && n < 0xd800 || n > 0xdfff && n < 0xfffe || n > 0xffff && n <= 0x10ffff ? String.fromCodePoint(n) : undefined;
      if ((long += found?.length ?? no('damaged')) > LONGEST) no('heavy');
      return found!;
    });
    return said;
  };
  const comment = () => { at += 4; if (/--|-$/.test(past('-->'))) no('damaged'); };
  /** A note to a program. One of them names a style sheet. */
  const note = () => {
    const said = past('?>');
    if (/^<\?xml-stylesheet/i.test(said)) no('outside');
    if (/^<\?xml\s/i.test(said)) { const as = /\sencoding\s*=\s*["']([^"']*)["']/.exec(said)?.[1]; if (as !== undefined && !/^(?:utf-?8|us-ascii)$/i.test(as) && !(/^(?:iso-8859-\d{1,2}|windows-125\d)$/i.test(as) && (ascii ??= !/[^\0-\x7f]/.test(all)))) no('encoding'); } // Without other letters they are the same.
  };
  /** Older programs give their long names short ones here. Nothing else of it is used. */
  const type = () => {
    if (!take(/<!DOCTYPE\s+[\w:.-]+(?:\s+(?:PUBLIC\s+(?:"[^"<]*"|'[^'<]*')|SYSTEM)\s*(?:"[^"<]*"|'[^'<]*')?)?\s*/y)) no('damaged');
    if (has('[')) for (at++; ;) {
      take(/\s+/y);
      if (has(']')) { at++; take(/\s+/y); break; }
      if (has('<!--')) comment();
      else if (has('<?')) note();
      else if (has('<!ENTITY')) {
        const [, name, said] = take(/<!ENTITY\s+([a-z_][\w.-]{0,60})\s+("[^"]*"|'[^']*')\s*>/iy) ?? no('outside');
        const value = said!.slice(1, -1);
        if (/[<&%]/.test(value)) no('damaged');
        if (!own.has(name!)) own.set(name!, value);
      } else if (!take(/<!(?:ELEMENT|ATTLIST|NOTATION)\s(?:[^<>"']|"[^"]*"|'[^']*')*>/y)) no('outside');
    }
    if (!has('>')) no('damaged');
    at++;
  };

  type Names = Map<string, string>;
  /** `part` is null inside something that is left out. */
  interface Open { tag: string; names: Names; part: Part | null; speaks: boolean; words: string }
  const open: Open[] = [];
  let parts = 0, said = 0;
  let root: Part | undefined, typed = false;
  if (has('\ufeff')) at++;
  for (;;) {
    const here = open.at(-1);
    if (!here) {
      take(/\s+/y);
      if (at >= all.length) break;
      if (has('<!DOCTYPE') && !root && !typed) { typed = true; type(); continue; }
      if (!has('<') || root && !has('<!--') && !has('<?')) no(root || /^\s*</.test(all) ? 'damaged' : 'kind');
    } else if (!has('<')) {
      const raw = all.slice(at, at = all.indexOf('<', at) < 0 ? no('damaged') : all.indexOf('<', at));
      if (raw.includes(']]>')) no('damaged');
      put(here, plain(raw));
      continue;
    }
    if (has('<!--')) comment();
    else if (has('<?')) note();
    else if (here && has('<![CDATA[')) { at += 9; put(here, past(']]>')); }
    else if (has('</')) {
      at += 2;
      if (!here || all.slice(at, at + here.tag.length) !== here.tag) no('damaged');
      at += here!.tag.length;
      if (!take(/\s*>/y)) no('damaged');
      close();
    } else start(here);
  }
  return root ?? no('kind');

  function put(here: Open, words: string): void {
    if (here.part?.name === 'style') here.words += words;
    else if (here.speaks) here.part!.inside.push(words);
  }
  function close(): void {
    const { part, words } = open.pop()!;
    if (part?.name === 'style') part.inside = [styles(words, true)];
  }
  function start(above: Open | undefined): void {
    const [, tag] = take(/<([a-z_][\w.-]*(?::[a-z_][\w.-]*)?)/iy) ?? no('damaged'), raw = new Map<string, string>();
    let ends = '';
    if (++parts > PARTS_AT_MOST) no('heavy');
    for (;;) {
      const space = take(/\s+/y), end = take(/\/?>/y);
      if (end) { ends = end[0]; break; }
      const [, name, value] = (space && take(/([a-z_][\w.-]*(?::[a-z_][\w.-]*)?)\s*=\s*("[^"<]*"|'[^'<]*')/iy)) || no('damaged');
      if (raw.has(name!)) no('damaged');
      if (++said > SAID_AT_MOST) no('heavy');
      if (/^on/i.test(name!)) no('code');
      raw.set(name!, plain(value!.slice(1, -1).replace(/[\t\n]/g, ' ')));
    }
    let names: Names = above?.names ?? new Map([['xml', XML], ['xlink', XLINK]]);
    if ([...raw.keys()].some(k => k.startsWith('xmlns'))) names = new Map(names);
    for (const [name, value] of raw) if (name === 'xmlns') names.set('', value); else if (name.startsWith('xmlns:')) names.set(name.slice(6), value);
    if (names.size > 100) no('heavy');
    const [name = '', prefix = ''] = tag!.split(':').reverse(), of = names.get(prefix) ?? (prefix ? '?' : SVG);
    // Also inside what is left out, and by any name: whoever made this meant it to run.
    if (CODE.has(name.toLowerCase())) no('code');
    if (of === XHTML && name === 'style') no('page'); // A browser would use it.
    let part: Part | null = null;
    if (!above) { if (of !== SVG || name !== 'svg') no('kind'); } else if (open.length >= DEEPEST) no('heavy');
    if (of === SVG && (!above || above.part)) {
      const within = above?.part?.name;
      if (within === 'style') no('style');
      if (MOVES.has(name)) no('moves');
      if (FONTS.has(name)) no('font');
      if (raw.get('requiredExtensions')?.trim()) { /* It needs a program’s own extension, so no browser draws it. */ }
      else if (name === 'foreignObject') no('page');
      else if (within === 'title' || within === 'desc' || UNSEEN.has(name)) { /* Left out. */ }
      else {
        if (!PARTS.has(name)) no('unknown');
        part = { name, ...kept(name, raw, names), inside: [] };
        if (above) above.part!.inside.push(part); else root = part;
      }
    }
    open.push({ tag: tag!, names, part, speaks: part !== null && (WORDS.has(name) || name === 'a' && above!.speaks), words: '' });
    if (ends === '/>') close();
  }
}

/** What a part keeps of what is said about it. */
function kept(part: string, raw: Map<string, string>, names: Map<string, string>): Pick<Part, 'has' | 'pixels'> {
  const found = new Map<string, string>(), leads: string[] = [];
  for (const [name, value] of raw) {
    const [local = '', prefix = ''] = name.split(':').reverse(), of = prefix ? names.get(prefix) : '';
    if (local === 'href' && (of === '' || of === XLINK)) { if (of) leads.push(value); else leads.unshift(value); found.set('href', ''); } // Its place among the others.
    else if (of === XML ? local === 'space' || local === 'lang' : of === '' && ATTRIBUTES.has(local)) {
      const checked = local === 'style' ? styles(value, false) : value;
      if (local !== 'style' && !FREE.has(local)) { css(value); if (!borrows(local, value)) no('style'); }
      if (part === 'style' && local === 'type' && !/^\s*(?:text\/css\s*)?$/i.test(value)) no('style');
      if ((part === 'filter' || part.startsWith('fe')) && (local === 'width' || local === 'height')) {
        const size = /^([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%|px)?$/i.exec(value.trim());
        if (!size || Number(size[1]) > (size[2] === '%' ? 1000 : 16384)) no('heavy');
      }
      if (part === 'feTurbulence' && local === 'numOctaves' && (!/^\+?\d+$/.test(value.trim()) || Number(value) > 8)) no('heavy');
      found.set(of === XML ? `xml:${local}` : local, checked);
    }
  }
  // Of two, a browser takes the one without a prefix, which is first here.
  let to: string | undefined, pixels = 0;
  for (const where of leads) {
    if (part === 'a') break; // Kept, for the rules about it, but it leads nowhere.
    const lead = where.trim();
    if (lead[0] === '#') {
      // Programs also note there where something came from. Only some parts use it.
      if (lead === '#' || !REFERS.has(part)) continue;
      if (/[%\s#]/.test(lead.slice(1))) no('unknown'); // Another way to write a name, which this doesn’t read.
      to ??= lead;
    } else if ((part === 'image' || part === 'feImage') && /^data:/i.test(lead)) {
      const picture = inner(where);
      if (!to) { to = picture.address; pixels = picture.pixels; }
    }
    else if (lead) no('outside');
  }
  if (to) found.set('href', to); else found.delete('href');
  return { has: found, pixels };
}
/** A picture written into the drawing, by the rules for one that is added by itself. */
function inner(address: string) {
  const [, data] = /^\s*data:image\/(?:png|jpe?g|webp)\s*;\s*base64\s*,([a-z\d+/=\s]+)$/i.exec(address) ?? no('inner'), bytes = Buffer.from(data!, 'base64'), seen = inspect(bytes);
  return typeof seen === 'string' ? no('inner') : { address: `data:${seen.type};base64,${bytes.toString('base64')}`, pixels: seen.width * seen.height };
}

/** Style rules, or the inside of a `style` attribute. Gives them without comments, and that is what is kept. */
function styles(words: string, sheet: boolean): string {
  const said = uncommented(words);
  if (/@font-face/i.test(said)) no('font');
  if (/@(?:-\w+-)?keyframes/i.test(said)) no('moves');
  if (/@(?:import|namespace)/i.test(said)) no('outside');
  if (/@(?!media\b|charset\s+["']utf-8["'])/i.test(said)) no('style');
  css(said);
  // So that each `;` and `{` ends what it seems to.
  let deep = 0;
  for (const [sign] of said.matchAll(/"[^"]*"|'[^']*'|[()[;{}]/g)) {
    if (sign === '(') deep++; else if (sign === ')') deep--;
    if (deep < 0 || sign === '[' || /[;{}]/.test(sign) && (deep > 0 || sign.length > 1 || sign !== ';' && !sheet)) no('style');
  }
  for (const says of said.split(/[;{}]/)) {
    const at = says.indexOf(':'), property = says.slice(0, Math.max(at, 0));
    // What is put by under a name of its own can be used by anything inside, so it is short and names nothing.
    if (property.trimStart().startsWith('--') ? /url\(|var\(/i.test(says) || says.length > PUT_BY : !borrows(property, says)) no('style');
  }
  return said;
}
/** What is put by may be a colour or a size. In a path or a list of points nobody could count it. A browser puts it in anew for every part, so both are short, and there are few of them. */
const PUT_BY = 200, OF_THOSE = 500;
const borrows = (property: string, words: string) => !/var\(/i.test(words) || words.length <= PUT_BY && /^\s*(?:fill|stroke|color|(?:background|stop|flood|lighting)-color|(?:[\w-]+-)?opacity|stroke-width|font-(?:family|size|weight))\s*$/i.test(property);
/** Nothing here names anything that isn’t in the drawing. It is read as it is kept: a backslash or a comment could hide what a word is, so there is none. */
function css(words: string): void {
  if (/[\\<]/.test(words) || words.includes('/*')) no('style');
  for (let at = words.indexOf('('); at >= 0; at = words.indexOf('(', at + 1)) {
    const name = /[\w-]*$/.exec(words.slice(Math.max(0, at - 40), at))![0].toLowerCase();
    if (name === 'url') { LOCAL.lastIndex = at; if (!LOCAL.test(words)) { const end = words.indexOf(')', at); no(end < 0 || /^\(\s*["']?#/.test(words.slice(at, at + 40)) ? 'style' : 'outside'); } }
    else if (name === 'image-set' || name === '-webkit-image-set' || name === 'image' || name === 'src') no('outside');
    else if (name && !FUNCTIONS.has(name)) no('style');
  }
}
const LOCAL = /\([ \t\n\r]*(?:"#[^"%\s()]+"|'#[^'%\s()]+'|#[^%\s()"']+)[ \t\n\r]*\)/y;
function uncommented(words: string): string {
  const next = /"[^"\n]*"|'[^'\n]*'|\/\*|[^"'/]+|\//y;
  let out = '', last = '';
  for (let at = 0; at < words.length;) {
    next.lastIndex = at;
    const found = next.exec(words)?.[0] ?? no('style');
    at += found.length;
    if (found !== '/*') { out += found; last = found.at(-1)!; continue; }
    const end = words.indexOf('*/', at);
    if (end < 0) no('style');
    at = end + 2;
    if (/[\w%-]/.test(last) && /[\w-]/.test(words[at] ?? '')) out += last = ' '; // Two words stay two.
  }
  return out;
}

/** Gives the drawing a size and a `viewBox`, so that it has a shape everywhere and can be made larger. The numbers are whole, for the list. */
function sized(root: Part): { width: number; height: number } {
  const UNITS: { [unit: string]: number } = { '': 1, px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }, number = /^\s*\+?(\d{1,9}(?:\.\d{0,20})?|\.\d{1,20})(?:e([+-]?\d{1,2}))?\s*(px|pt|pc|mm|cm|in|)\s*$/i;
  const length = (name: string): number | undefined => { const [, n, e = '0', unit] = number.exec(root.has.get(name)?.slice(0, 60) ?? '') ?? [], is = n === undefined ? 0 : Number(`${n}e${e}`) * UNITS[unit!.toLowerCase()]!; return is > 0 && is < 1e9 ? is : undefined; };
  const box = root.has.get('viewBox')?.slice(0, 200).trim().split(/\s*,\s*|\s+/).map(Number) ?? [], [, , w, h] = box.length === 4 && box.every(n => Number.isFinite(n) && Math.abs(n) < 1e9) && box[2]! > 0 && box[3]! > 0 ? box : [];
  let width = length('width'), height = length('height');
  if (w !== undefined && h !== undefined) { if (!width && !height) { width = w; height = h; } else if (!width) width = height! * w / h; else if (!height) height = width * h / w; }
  if (!width || !height) return no('size');
  const short = (n: number) => String(Number(n.toFixed(4)));
  if (w === undefined) root.has.set('viewBox', `0 0 ${short(width)} ${short(height)}`);
  for (const [name, n] of [['width', width], ['height', height]] as const) if (length(name) === undefined) root.has.set(name, short(n));
  const less = Math.min(1, Math.sqrt(PIXELS / (width * height)));
  const wide = Math.max(1, Math.floor(width * less + 1e-6)), high = Math.max(1, Math.floor(height * less + 1e-6));
  return { width: Math.min(wide, Math.floor(PIXELS / high)), height: Math.min(high, Math.floor(PIXELS / wide)) || 1 };
}

/** What a rule or an attribute names, and how long the paths are that it writes out itself. A colour counts for everything inside, a sign for every point or for each line inside. */
interface Says { names: { other: Part; how: 'once' | 'inside' | 'ends' | 'points' }[]; long: number; /** Uses of what is put by, the letters around them, and whether it puts something by itself. */ uses: number; around: number; puts: boolean; /** All its letters, and the effects it lists. */ size: number; effects: number }
const nothing = (): Says => ({ names: [], long: 0, uses: 0, around: 0, puts: false, size: 0, effects: 0 });
/** A rule, and the other names that a part and what is around it must have. */
interface Rule { says: Says; own: string[]; around: string[] }
type Known = Map<string, Part>;
function named(property: string, words: string, known: Known, into: Says): void {
  const how = /^\s*marker-(?:start|end)\s*$/i.test(property) ? 'ends' : /^\s*marker/i.test(property) ? 'points' : /^\s*(?:fill|stroke)\s*$/i.test(property) ? 'inside' : 'once';
  for (const [, id] of words.matchAll(/url\(\s*["']?#([^"'\s()]+)/gi)) { const other = known.get(id!); if (other) into.names.push({ other, how }); into.size -= id!.length; }
  const uses = words.match(/var\(/gi)?.length; if (uses) { into.uses += uses; into.around += words.length; }
  if (property.trimStart().startsWith('--')) into.puts = true;
  if (/(?:path|polygon)\(/i.test(words)) into.long += words.length;
  into.size += words.length;
  // One filter after another works on what the one before made, and each can take that several times.
  if (/filter\s*$/i.test(property)) {
    const references = words.match(/url\(/gi)?.length ?? 0;
    const shadows = words.match(/drop-shadow\(/gi)?.length ?? 0;
    if (references > 1 || (references && shadows) || shadows > 15) no('heavy');
    into.effects += ((words.match(/\(/g)?.length ?? 0) - references) * 2 ** shadows;
  }
}
const declared = (words: string, known: Known, into: Says): void => { for (const one of words.split(';')) { const at = one.indexOf(':'); if (at > 0) named(one.slice(0, at), one.slice(at + 1), known, into); } };
/** What is between two names in a style sheet and in a `class`. Other spaces are part of a name. */
const BETWEEN = /[ \t\n\r]+/;
/** One name in a selector. Whatever else a browser would read there isn’t taken. More than so many rules, or so many or such long names in one, nobody writes. */
const NAME = /^(?:\*|:root|[.#]?-?[A-Za-z_\u0080-\uffff][\w\u0080-\uffff-]*)$/, RULES = 50_000, NAMES = 12, LETTERS = 200;
/** What the rules of a style sheet say, by the last name of whom each is about. A rule inside another, or about more than names, can’t be counted. */
function rules(words: string, known: Known, into: Map<string, Rule[]>): void {
  let about: string | null = null, many = 0;
  const count = (text: string, sign: string) => { for (let at = text.indexOf(sign); at >= 0; at = text.indexOf(sign, at + 1)) if (++many > RULES) no('heavy'); };
  count(words, '{');
  for (const piece of words.replace(/^\s*@charset\s+["']utf-8["']\s*;/i, '').split(/(?=[{}])/)) {
    const rest = /^[{}]/.test(piece) ? piece.slice(1) : piece;
    if (piece[0] !== '{') { about = rest; continue; }
    if (about === null) return no('style');
    if (/^\s*@media\b[^;@]*$/i.test(about)) { about = rest; continue; }
    const says = nothing();
    declared(rest, known, says);
    count(about, ',');
    for (const one of about.split(',')) {
      const each = one.split(/([ \t\n\r>+~]+)/, NAMES * 2 + 5), selector = each.filter((_, i) => i % 2 === 0 && each[i]).map(word => word.split(/(?=[.#])/, NAMES + 1)), found = selector.flat();
      if (!found.length || found.length > NAMES || found.some(n => n.length > LETTERS || !NAME.test(n))) return no('style');
      const own = selector.pop()!, name = own.pop()!;
      // With a `+` or a `~`, the names before it are of parts beside this one, and aren’t looked for.
      const around = /[+~]/.test(one) ? [] : selector.flat(), rule: Rule = { says, own, around }, all = into.get(name);
      if (all) all.push(rule); else into.set(name, [rule]);
    }
    about = null;
  }
}

/**
 * How much a browser draws, or more, when each part that another names is drawn again there: a few lines can ask for
 * billions. A long path counts for more than a short one. A colour that is a pattern counts for everything inside that takes
 * it over, and an arrowhead for every point it is on. One that names itself is as much as there can be.
 */
function weight(root: Part): number {
  const known: Known = new Map(), about = new Map<string, Rule[]>(), above = new Map<Part, Part>(), sheets: string[] = [], up: Part[] = [root];
  // With one of these words, what is said of a part goes for others too: for all inside it, or for the arrowheads on it.
  let handed = false, lent = false, putBy = 0, longest = 0, down = 0;
  const see = (words: string) => {
    for (const [one] of words.matchAll(/(?:^|(?<=[;{]))\s*--[^;{}]*/g)) { if (++putBy > OF_THOSE) no('heavy'); longest = Math.max(longest, one.length); }
    lent ||= /context-/i.test(words);
    for (const [, list = ''] of words.matchAll(HANDED)) down = Math.max(down, list.length);
    // Letters and plain colours are handed down anyway.
    if (!handed && /inherit/i.test(words)) handed = words.split(/[;{}]/).some(one => /inherit/i.test(one) && !/^\s*(?:font|text|letter|word|color)[\w-]*\s*:/i.test(one));
  };
  for (let p; (p = up.pop());) {
    const id = p.has.get('id');
    if (p.name === 'style') { sheets.push(String(p.inside[0] ?? '')); see(sheets.at(-1)!); }
    for (const [name, value] of p.has) if (!FREE.has(name) && name !== 'href') see(name === 'style' ? value : `${name}:${value}`);
    for (let i = p.inside.length; i--;) { const one = p.inside[i]!; if (typeof one !== 'string') { above.set(one, p); up.push(one); } }
    if (id !== undefined && !known.has(id)) known.set(id, p); // Of two, the first in the file.
  }
  for (const words of sheets) rules(words, known, about);
  let looked = 0;
  const heard = new Map<Part, Says[]>(), more = new Map<Part, number>(), called = new Map<Part, Set<string>>();
  const names = (part: Part): Set<string> => {
    let all = called.get(part);
    if (!all) called.set(part, all = new Set(['*', ...(part === root ? [':root'] : []), part.name, `#${part.has.get('id') ?? ''}`, ...(part.has.get('class') ?? '').split(BETWEEN).filter(c => c && c.length <= LETTERS).map(c => `.${c}`)]));
    return all;
  };
  /** All that is said of a part, by itself and by the style sheets. */
  const said = (part: Part): Says[] => {
    let all = heard.get(part);
    if (all) return all;
    const own = nothing(); let most = 0;
    heard.set(part, all = []);
    const add = (says: Says) => { most += says.size + 400 * says.effects; if (says.names.length || says.long || says.uses || says.puts) all!.push(says); };
    for (const [name, value] of part.has) if (name === 'style') declared(value, known, own); else if (!FREE.has(name)) named(name, value, known, own);
    add(own); let rules = 0;
    if (about.size) for (const name of names(part)) for (const { says, own, around } of about.get(name) ?? []) {
      if ((looked += 1 + own.length) > LOOKS) no('heavy');
      if (own.every(n => names(part).has(n)) && around.every(n => { for (let p = above.get(part); p; p = above.get(p)) { if (++looked > LOOKS) no('heavy'); if (names(p).has(n)) return true; } return false; })) { add(says); rules++; }
    }
    more.set(part, Math.max(0, most - USUAL) / 20 + rules / 10);
    // A path in a style, or a long list, that is also handed down could be anywhere.
    if (handed && (most > 20 * USUAL || all.some(says => says.long))) no('style');
    return all;
  };
  interface Cost { pixels: number; all: number; parts: number; points: number }
  const MOST: Cost = { pixels: Infinity, all: Infinity, parts: 1, points: 1 }, done = new Map<Part, Cost>(), doing = new Set<Part>(), there = new Map<Part, Cost>(), going = new Set<Part>();
  /** Adds what is named. Colours come last, because an arrowhead can borrow the one of its line. */
  const draw = (cost: Cost, all: Says[], self?: Part) => {
    for (const says of all) if ((looked += 1 + says.names.length) > LOOKS) no('heavy');
    for (const now of ['once', 'ends', 'points', 'inside'] as const) for (const says of all) {
      for (const { other, how } of says.names) {
        // What a pattern takes over from around it is not itself.
        if (how !== now || other === self || self && how === 'once' && !handed) continue;
        const gradient = /Gradient$/.test(other.name), used = gradient ? of(other) : where(other);
        const times = gradient ? (how === 'inside' ? cost.parts : 1)
          : how === 'points' ? cost.points : how === 'inside' && lent ? cost.all : how !== 'once' || handed ? cost.parts : 1;
        cost.pixels += used.pixels * times;
        cost.all += (gradient ? 1 + used.all / 20 : used.all) * times;
      }
    }
  };
  /** A part as it is drawn when something in it, or for it, is drawn. */
  const of = (part: Part): Cost => {
    const was = done.get(part);
    if (was) return was;
    if (doing.has(part) || doing.size + going.size > 500) return MOST; // Nor may what names what go on for ever.
    doing.add(part);
    const all = said(part), href = part.has.get('href'), other = href?.[0] === '#' ? known.get(href.slice(1)) : undefined;
    let written = 0, long = 0;
    for (const name of ['d', 'points', 'path']) written += part.has.get(name)?.length ?? 0;
    let put = 0;
    for (const says of all) { long += says.long; put += says.uses * longest + says.around; }
    if (all.some(says => says.puts)) put += putBy;
    const cost: Cost = { pixels: part.pixels, all: 1 + (written + long + put) / 20 + more.get(part)!, parts: 1, points: 2 + (written + long) / 2 };
    const add = (c: Cost) => { cost.pixels += c.pixels; cost.all += c.all; cost.parts += c.parts; cost.points += c.points; };
    for (const p of part.inside) if (typeof p === 'string') cost.all += p.length / 20; else add(of(p));
    if (part.name === 'filter') cost.all += 20 * steps(part);
    if (other) add(part.name === 'use' ? of(other) : where(other));
    draw(cost, all);
    doing.delete(part); done.set(part, cost);
    return cost;
  };
  /** A part as it is drawn where it stands. What it doesn’t say itself, a pattern or an arrowhead takes over from what is around it, and not from who names it. */
  const where = (part: Part): Cost => {
    const was = there.get(part);
    if (was !== undefined) return was;
    if (going.has(part)) return MOST;
    going.add(part);
    const cost = { ...of(part) }, all: Says[] = [];
    for (let p = above.get(part); p; p = above.get(p)) for (const says of said(p)) { if (++looked > LOOKS) no('heavy'); all.push(says); }
    draw(cost, all, part);
    going.delete(part); there.set(part, cost);
    return cost;
  };
  // A list that is handed down is gone through for whatever is inside, wherever that is.
  if (of(root).pixels > PIXELS) no('heavy');
  return of(root).all * (1 + Math.max(0, down - USUAL) / 20);
}

const PAIRS = list('feBlend feComposite feDisplacementMap feDropShadow');
/** Bound every input by the most expensive earlier result. Browsers may ignore a
 * child, resolve a name differently or fall back to the previous result. None
 * of those choices can lower this bound. A shadow also draws its source. */
function steps(filter: Part): number {
  let most = 1;
  for (const step of filter.inside) {
    if (typeof step === 'string' || !step.name.startsWith('fe')) continue;
    const inputs = step.name === 'feMerge'
      ? step.inside.filter(p => typeof p !== 'string' && p.name === 'feMergeNode').length
      : PAIRS.has(step.name) ? 2 : 1;
    most = Math.max(most, 1 + inputs * most);
  }
  return most;
}

const safe = (words: string) => words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
/** Writes it down. `see` is told of each text. */
function text(root: Part, see: () => void): string {
  const out: string[] = [];
  const write = (part: Part, first: boolean) => {
    if (part.name === 'text') see();
    out.push('<', part.name, first ? ` xmlns="${SVG}"` : '');
    for (const [name, value] of part.has) out.push(' ', name, '="', safe(value).replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;'), '"');
    if (!part.inside.length) { out.push('/>'); return; }
    out.push('>');
    for (const p of part.inside) if (typeof p === 'string') out.push(safe(p)); else write(p, false);
    out.push('</', part.name, '>');
  };
  write(root, true);
  return out.join('');
}
