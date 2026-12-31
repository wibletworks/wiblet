// Makes an SVG safe to show. It's a drawing, and also a document that can run scripts, load things from elsewhere and lead away. So it's read here, and written again with only what draws.
import { Problem } from './problem.ts'

const LARGEST = 2_000_000
const WIDEST = 2400
const DEEPEST = 200
const DRAWS = new Set(['svg', 'g', 'defs', 'symbol', 'use', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textPath', 'title', 'desc', 'style', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'pattern', 'marker', 'image', 'filter',
  'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite', 'feConvolveMatrix', 'feDiffuseLighting', 'feDisplacementMap', 'feDistantLight', 'feDropShadow', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur', 'feMerge', 'feMergeNode', 'feMorphology', 'feOffset', 'fePointLight', 'feSpecularLighting', 'feSpotLight', 'feTile', 'feTurbulence'])
/** What's in one of these still draws, and what they do themselves doesn't. */
const ONLY_AROUND = new Set(['a', 'switch'])
const WORDS_IN = new Set(['text', 'tspan', 'textPath', 'title', 'desc'])
const PICTURE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/
const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

const wrong = (why: string) => new Problem('invalid', `Wiblet can’t use that SVG. ${why}`)
/** Undefined if it names something that only the file itself says, which isn't looked up. */
function plain(text: string) {
  let whole = true
  const said = text.replaceAll(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([\w.:-]+));/gi, (_, hex?: string, number?: string, name?: string) => {
    const code = hex ? parseInt(hex, 16) : number ? Number(number) : NAMED[name!]?.codePointAt(0)
    if (code === undefined || code > 0x10ffff) { whole = false; return '' }
    return String.fromCodePoint(code)
  })
  return whole ? said : undefined
}
/** Only what XML can hold, so whatever reads it next reads the same. */
const written = (text: string) => text.toWellFormed().replaceAll(/[^\t\n\r\u0020-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** Leaves out styles that load something, or that are written to hide what they do. */
export function cleanStyle(given: string) {
  const css = given.replaceAll(/\/\*[\s\S]*?(\*\/|$)/g, ' ').replaceAll(/<!--|-->/g, ' ')
  if (css.includes('\\') || css.includes('<')) return ''
  return css.replaceAll(/@(?:import|charset|namespace)[^;{}]*;?/gi, '').replaceAll(/@font-face\s*\{[^{}]*\}?/gi, '')
    .replaceAll(/\b(?:url|src|image|image-set|-webkit-image-set|cross-fade|element|expression)\s*\(\s*(["']?)([^)]*)\)?/gi, (whole, _, to: string) => (/^url\s*\(\s*(["']?)#[\w.:-]+\1\s*\)$/i.test(whole) ? whole : to === undefined ? '' : 'none')).trim()
}
const isSafe = (value: string) => !/\b(?:url|src|image|image-set|expression)\s*\(/i.test(value.replaceAll(/url\s*\(\s*(["']?)#[\w.:-]+\1\s*\)/gi, '')) && !value.includes('\\')

function attributes(tag: string, given: Map<string, string>) {
  const all: [string, string][] = []
  for (const [written, value] of given) {
    const name = written === 'xlink:href' ? 'href' : written
    if (name === 'href') {
      if (given.has('href') && written !== 'href') continue
      const to = value.trim()
      if (tag === 'image' ? PICTURE.test(to) : /^#[^\s]+$/.test(to)) all.push(['href', to])
    } else if (name === 'style') { const style = cleanStyle(value); if (style) all.push([name, style]) }
    // What starts with on runs something. One with a colon is another program's own.
    else if (/^[a-zA-Z][\w-]*$/.test(name) && !/^(on|src$|xmlns$|base$)/i.test(name) && isSafe(value)) all.push([name, value])
  }
  return all
}

/** In pixels, or nothing if it goes by where it's shown. */
const UNITS: Record<string, number> = { '': 1, px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }
function pixels(given: string | undefined) { const [, number, unit = ''] = /^\s*\+?(\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec((given ?? '').slice(0, 40)) ?? []; const size = Number(number) * (UNITS[unit.toLowerCase()] ?? NaN); return size > 0 && Number.isFinite(size) ? size : undefined }

/** Whether a file is meant to be one. */
export const isSvg = (file: Buffer) => /^\uFEFF?\s*</.test(file.subarray(0, 200).toString('utf8')) && /<(?:[\w-]+:)?svg[\s>/]/i.test(file.subarray(0, 100_000).toString('utf8'))

/** The drawing with only what draws, and its size. */
export function cleanSvg(file: Buffer): { file: Buffer; width: number; height: number } {
  if (file.length > LARGEST) throw wrong(`It’s ${(file.length / 1_000_000).toFixed(1)} MB, and the most is ${LARGEST / 1_000_000} MB.`)
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(file) } catch { throw wrong('It has to be saved as UTF-8.') }
  const broken = () => wrong('It isn’t written right. Export it again from where it was drawn.')
  let out = ''
  let root: { width: number; height: number } | undefined
  /** What's open: what it's called in the file, and what closes it here. Nothing in one that's left out is kept. */
  const open: { name: string; tag?: string; out: boolean }[] = []
  let at = 0
  let style = ''
  const words = (given: string | undefined) => {
    const inside = open.at(-1)
    if (!inside || inside.out || given === undefined) return
    if (inside.tag === 'style') style += given
    else if (inside.tag && WORDS_IN.has(inside.tag)) out += written(given)
  }
  while (at < text.length) {
    const next = text.indexOf('<', at)
    if (next !== at) words(plain(text.slice(at, next < 0 ? undefined : next)))
    if (next < 0) break
    at = next
    const past = (end: string) => { const found = text.indexOf(end, at); if (found < 0) throw broken(); const from = at; at = found + end.length; return text.slice(from, found) }
    if (text.startsWith('<!--', at)) { past('-->'); continue }
    if (text.startsWith('<![CDATA[', at)) { words(past(']]>').slice(9)); continue }
    if (text.startsWith('<?', at)) { past('?>'); continue }
    if (text.startsWith('<!', at)) {
      // It may name things of its own in brackets. None of that is used.
      const [whole] = /^<![^[\]>]*(?:\[(?:"[^"]*"|'[^']*'|[^\]"'])*\]\s*)?>/.exec(text.slice(at, at + 100_000)) ?? []
      if (!whole || root) throw broken()
      at += whole.length
      continue
    }
    const closing = /^<\/([\w.:-]+)\s*>/.exec(text.slice(at, at + 300))
    if (closing) {
      const last = open.pop()
      if (!last || last.name !== closing[1]) throw broken()
      if (last.tag === 'style' && !last.out) { out += written(cleanStyle(style)); style = '' }
      if (last.tag && !last.out) out += `</${last.tag}>`
      at += closing[0].length
      continue
    }
    const opening = /<([A-Za-z_][\w.:-]*)/y
    opening.lastIndex = at
    const name = opening.exec(text)?.[1]
    if (!name || open.length > DEEPEST || root && !open.length) throw broken()
    at += name.length + 1
    const given = new Map<string, string>()
    const one = /\s+([\w.:-]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y
    for (;;) {
      one.lastIndex = at
      const found = one.exec(text)
      if (!found) break
      at = one.lastIndex
      if (given.has(found[1]!)) throw broken()
      const value = plain(found[2] ?? found[3]!)
      if (value !== undefined) given.set(found[1]!, value)
    }
    const end = /\s*(\/?)>/y
    end.lastIndex = at
    const ended = end.exec(text)
    if (!ended) throw broken()
    at = end.lastIndex
    // Some programs write svg: in front of each.
    const own = name.replace(/^svg:/, '')
    if (!root) {
      if (own !== 'svg') throw wrong('It has something else in it than a drawing.')
      const box = (given.get('viewBox') ?? '').slice(0, 200).trim().split(/[\s,]+/).map(Number)
      const hasBox = box.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0
      let [width, height] = [pixels(given.get('width')), pixels(given.get('height'))]
      if (hasBox) {
        const shape = box[2]! / box[3]!
        if (!width && !height) [width, height] = [box[2]!, box[3]!]
        width ??= height! * shape
        height ??= width / shape
      } else given.delete('viewBox')
      if (!width || !height) throw wrong('It doesn’t say how large it is. Export it with a viewBox, or with a width and a height.')
      if (!hasBox) given.set('viewBox', `0 0 ${width} ${height}`)
      const smaller = Math.min(1, WIDEST / width, WIDEST / height)
      root = { width: Math.max(1, Math.round(width * smaller)), height: Math.max(1, Math.round(height * smaller)) }
      given.set('width', String(root.width)).set('height', String(root.height))
    }
    const gone = !!open.at(-1)?.out || open.at(-1)?.tag === 'style'
    const tag = DRAWS.has(own) ? own : ONLY_AROUND.has(own) ? 'g' : undefined
    const all = tag && !gone ? attributes(tag, given) : []
    // A picture inside it that comes from elsewhere wouldn't load anyway.
    const left = gone || !tag || tag === 'image' && !all.some(([name]) => name === 'href')
    if (!left) out += `<${tag}${open.length ? '' : ' xmlns="http://www.w3.org/2000/svg"'}${all.map(([name, value]) => ` ${name}="${written(value)}"`).join('')}${ended[1] ? '/' : ''}>`
    if (!ended[1]) open.push({ name, ...(tag && { tag }), out: left })
    else if (!open.length) at = text.length
  }
  if (!root || open.length) throw broken()
  return { file: Buffer.from(out), ...root }
}
