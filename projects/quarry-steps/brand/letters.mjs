// Draws the letters of Quarry Steps and writes them as a font: node projects/quarry-steps/brand/letters.mjs
// They were made up for this example, as blocks of stone in five columns and seven rows. Only capitals, digits and a few marks.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DRAWN = {
  A: '.###. #...# #...# ##### #...# #...# #...#', B: '####. #...# #...# ####. #...# #...# ####.', C: '.#### #.... #.... #.... #.... #.... .####', D: '####. #...# #...# #...# #...# #...# ####.',
  E: '##### #.... #.... ####. #.... #.... #####', F: '##### #.... #.... ####. #.... #.... #....', G: '.#### #.... #.... #..## #...# #...# .####', H: '#...# #...# #...# ##### #...# #...# #...#',
  I: '### .#. .#. .#. .#. .#. ###', J: '..### ....# ....# ....# ....# #...# .###.', K: '#...# #..#. #.#.. ##... #.#.. #..#. #...#', L: '#.... #.... #.... #.... #.... #.... #####',
  M: '#...# ##.## #.#.# #.#.# #...# #...# #...#', N: '#...# ##..# ##..# #.#.# #..## #..## #...#', O: '.###. #...# #...# #...# #...# #...# .###.', P: '####. #...# #...# ####. #.... #.... #....',
  Q: '.###. #...# #...# #...# #.#.# #..#. .##.#', R: '####. #...# #...# ####. #.#.. #..#. #...#', S: '.#### #.... #.... .###. ....# ....# ####.', T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
  U: '#...# #...# #...# #...# #...# #...# .###.', V: '#...# #...# #...# #...# .#.#. .#.#. ..#..', W: '#...# #...# #...# #.#.# #.#.# ##.## #...#', X: '#...# .#.#. .#.#. ..#.. .#.#. .#.#. #...#',
  Y: '#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..', Z: '##### ....# ...#. ..#.. .#... #.... #####', 0: '.###. #...# #..## #.#.# ##..# #...# .###.', 1: '.#. ##. .#. .#. .#. .#. ###',
  2: '.###. #...# ....# ...#. ..#.. .#... #####', 3: '####. ....# ....# .###. ....# ....# ####.', 4: '#..#. #..#. #..#. ##### ...#. ...#. ...#.', 5: '##### #.... ####. ....# ....# #...# .###.',
  6: '.###. #.... #.... ####. #...# #...# .###.', 7: '##### ....# ...#. ...#. ..#.. ..#.. ..#..', 8: '.###. #...# #...# .###. #...# #...# .###.', 9: '.###. #...# #...# .#### ....# ....# .###.',
  '.': '. . . . . . #', ',': '.. .. .. .. .. .# #.', '-': '... ... ... ### ... ... ...', '’': '# # . . . . .', '&': '.##.. #..#. #..#. .##.. #..## #..#. .##.#',
};
const BLOCK = 100, EM = 1000, UP = 7 * BLOCK, GAP = BLOCK;

/** One glyph: each run of blocks in a row is a rectangle, clockwise. */
function glyph(rows) {
  const boxes = rows.flatMap((row, y) => [...row.matchAll(/#+/g)].map(m => [m.index * BLOCK, UP - (y + 1) * BLOCK, (m.index + m[0].length) * BLOCK, UP - y * BLOCK]));
  if (!boxes.length) return { data: Buffer.alloc(0), points: 0, boxes: 0, left: 0 };
  const points = boxes.flatMap(([l, b, r, t]) => [[l, b], [l, t], [r, t], [r, b]]), xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const steps = values => i16(values.map((v, i) => v - (values[i - 1] ?? 0)));
  const data = Buffer.concat([i16([boxes.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]), u16(boxes.map((_, i) => i * 4 + 3)), u16([0]), Buffer.alloc(points.length, 1), steps(xs), steps(ys)]);
  return { data: padded(data), points: points.length, boxes: boxes.length, left: Math.min(...xs) };
}
const i16 = all => { const b = Buffer.alloc(all.length * 2); all.forEach((v, i) => b.writeInt16BE(v, i * 2)); return b; };
const u16 = all => { const b = Buffer.alloc(all.length * 2); all.forEach((v, i) => b.writeUInt16BE(v, i * 2)); return b; };
const u32 = all => { const b = Buffer.alloc(all.length * 4); all.forEach((v, i) => b.writeUInt32BE(v, i * 4)); return b; };
const padded = b => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]);
const sum = b => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + b.readUInt32BE(i)) >>> 0; return s; };

export function letters() {
  // The first glyph stands for a character there isn’t. The page’s next font draws that one, so it is seldom seen.
  const given = [['', '##### #...# #...# #...# #...# #...# #####'], [' ', '... ... ... ... ... ... ...'], ...Object.entries(DRAWN)], glyphs = given.map(([, d]) => ({ ...glyph(d.split(' ')), wide: d.indexOf(' ') * BLOCK + GAP }));
  // Small letters are the same as capitals.
  const codes = given.flatMap(([c], i) => c ? [...new Set([c, c.toLowerCase()])].map(x => [x.codePointAt(0), i]) : []).sort(([a], [b]) => a - b);
  const count = codes.length + 1, power = 2 ** Math.floor(Math.log2(count)) * 2, segments = [...codes.map(([c, i]) => [c, c, (i - c) & 0xffff]), [0xffff, 0xffff, 1]];
  const map = Buffer.concat([u16([0, count * 2, power, Math.log2(power / 2), count * 2 - power]), u16(segments.map(s => s[1])), u16([0]), u16(segments.map(s => s[0])), u16(segments.map(s => s[2])), u16(segments.map(() => 0))]);
  const wide = Math.max(...glyphs.map(g => g.wide)), offsets = glyphs.reduce((all, g) => [...all, all.at(-1) + g.data.length], [0]), first = codes[0][0], last = codes.at(-1)[0];
  const names = [[1, 'Quarry Steps'], [2, 'Regular'], [3, 'Quarry Steps, drawn for the Wiblet example'], [4, 'Quarry Steps'], [5, 'Version 1.000'], [6, 'QuarrySteps-Regular']].map(([id, text]) => [id, Buffer.from(text, 'utf16le').swap16()]);
  let at = 0;
  const named = names.map(([id, text]) => { const row = u16([3, 1, 0x409, id, text.length, at]); at += text.length; return row; });
  const head = Buffer.concat([u32([0x10000, 0x10000, 0, 0x5f0f3cf5]), u16([3, EM]), Buffer.alloc(16), i16([0, 0, wide, UP]), u16([0, 8]), i16([2, 1, 0])]);
  const tables = Object.entries({
    'OS/2': Buffer.concat([u16([4]), i16([550]), u16([400, 5, 0]), i16([650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0]), Buffer.alloc(10), u32([1, 0, 0, 0]), Buffer.from('WBLT'), u16([0x40, first, last]), i16([UP, -200, 100]), u16([UP + 100, 200]), u32([1, 0]), i16([UP, UP]), u16([0, 32, 1])]),
    cmap: Buffer.concat([u16([0, 1, 3, 1]), u32([12]), u16([4, map.length + 4]), map]),
    glyf: Buffer.concat(glyphs.map(g => g.data)), head,
    hhea: Buffer.concat([u32([0x10000]), i16([UP, -200, 100]), u16([wide]), i16([0, 0, wide, 1, 0, 0, 0, 0, 0, 0, 0]), u16([glyphs.length])]),
    hmtx: Buffer.concat(glyphs.map(g => Buffer.concat([u16([g.wide]), i16([g.left])]))), loca: u32(offsets),
    maxp: Buffer.concat([u32([0x10000]), u16([glyphs.length, Math.max(...glyphs.map(g => g.points)), Math.max(...glyphs.map(g => g.boxes)), 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0])]),
    name: Buffer.concat([u16([0, names.length, 6 + names.length * 12]), ...named, ...names.map(n => n[1])]), post: Buffer.concat([u32([0x30000, 0]), i16([-100, 50]), u32([0, 0, 0, 0, 0])]),
  });
  const directory = tables.length * 16 + 12, searched = 2 ** Math.floor(Math.log2(tables.length)) * 16;
  const placed = (from, row) => { let next = from; return Buffer.concat(tables.map(([tag, data]) => { const r = row(tag, data, next); next += padded(data).length; return r; })); };
  const top = Buffer.concat([u32([0x10000]), u16([tables.length, searched, Math.log2(searched / 16), tables.length * 16 - searched])]), rows = placed(directory, (tag, data, offset) => Buffer.concat([Buffer.from(tag), u32([sum(padded(data)), offset, data.length])]));
  const body = Buffer.concat(tables.map(([, data]) => padded(data)));
  const before = tables.map(([tag, data]) => [tag, sum(padded(data))]);
  head.writeUInt32BE((0xb1b0afba - sum(Buffer.concat([top, rows, body]))) >>> 0, 8);
  // As WOFF, with its tables as they are, so that every computer writes the same bytes.
  const start = 44 + tables.length * 20, whole = Buffer.concat(tables.map(([, data]) => padded(data)));
  return Buffer.concat([Buffer.from('wOFF'), u32([0x10000, start + whole.length]), u16([tables.length, 0]), u32([directory + whole.length, 0x10000, 0, 0, 0, 0, 0]),
    placed(start, (tag, data, offset) => Buffer.concat([Buffer.from(tag), u32([offset, data.length, data.length, before.find(b => b[0] === tag)[1]])])), whole]);
}
if (import.meta.main) writeFileSync(fileURLToPath(new URL('letters.woff', import.meta.url)), letters());
