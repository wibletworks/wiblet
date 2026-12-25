// Copies the parts of The Wiblet Works brand package that Wiblet uses into apps/admin/src/brand.
// node tools/take-brand.mjs <the unpacked package>
// Then run the admin’s tests, which say what a new version changes. See apps/admin/src/brand/NOTICE.md.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [from] = process.argv.slice(2);
if (!from) throw new Error('Say where the unpacked brand package is.');
const read = path => readFileSync(join(resolve(from), path)), to = path => { const at = fileURLToPath(new URL(`../apps/admin/src/brand/${path}`, import.meta.url)); mkdirSync(dirname(at), { recursive: true }); return at; };

// What was added to a file when it was passed on, such as a signed record of where it came from, is five times the drawing. The drawing itself isn’t touched.
const svg = path => read(path).toString('utf8').replace(/<metadata>.*?<\/metadata>/gs, '').replace(/ xmlns:c2pa="[^"]*"/, '').trim() + '\n';
function png(path) {
  const all = read(path), kept = [all.subarray(0, 8)];
  for (let at = 8; at < all.length;) { const end = at + 12 + all.readUInt32BE(at); if (all.toString('latin1', at + 4, at + 8) !== 'caBX') kept.push(all.subarray(at, end)); at = end; }
  return Buffer.concat(kept);
}

for (const name of ['wiblet-small', 'lockup-product', 'lockup-product-night']) writeFileSync(to(`marks/${name}.svg`), svg(`marks/${name}.svg`));
for (const name of ['bundle', 'cap', 'drawer', 'frame', 'ink-pot', 'lantern', 'proof', 'spanner', 'tray']) for (const look of ['day', 'night']) writeFileSync(to(`spots/${name}-${look}.svg`), svg(`art/spots/${name}-${look}.svg`));
for (const name of ['archivist', 'compositor', 'editor', 'lamplighter', 'machinist', 'runner']) for (const look of ['day', 'night']) writeFileSync(to(`crew/${name}-${look}.svg`), svg(`art/crew/${name}-${look}.svg`));
for (const look of ['day', 'night']) writeFileSync(to(`scenes/press-${look}.svg`), svg(`art/scenes/press-${look}.svg`));
for (const name of ['apple-touch-icon', 'icon-192', 'icon-512', 'icon-maskable-512']) writeFileSync(to(`site/${name}.png`), png(`icons/site/${name}.png`));
writeFileSync(to('site/favicon.ico'), read('icons/site/favicon.ico'));

const names = JSON.parse(read('icons/ui/index.json').toString()), rows = Object.entries(names).map(([name, meaning]) => {
  const drawing = svg(`icons/ui/${name}.svg`), d = [...drawing.matchAll(/<path([^>]*)\/>/g)].map(([, more]) => ({ solid: /fill="currentColor"/.test(more), d: / d="([^"]*)"/.exec(` ${more}`)[1] }));
  if (!/viewBox="0 0 24 24"/.test(drawing) || !/stroke-width="2"/.test(drawing) || d.length > 2 || d[0].solid || (d[1] && !d[1].solid)) throw new Error(`${name} is drawn in another way than the rest.`);
  return `  /** ${meaning} */\n  ${name}: [${d.map(p => `'${p.d}'`).join(', ')}],`;
});
writeFileSync(to('icons.ts'), `// The Wiblet Works’ interface icons, as in icons/ui of its brand package. Not under the software’s licence: see NOTICE.md.
// Made by tools/take-brand.mjs. Don’t change one here. On a 24 px square: a 2 px line, then the one part that is solid.
export const BRAND_ICONS = {
${rows.join('\n')}
} as const satisfies { [name: string]: readonly [line: string, solid?: string] };
`);
