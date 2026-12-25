import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const css = read('src/ui/admin.css');
/** The colours of one look, from the rules themselves. Ink says only what differs from Day. */
const colours = (rule: string) => Object.fromEntries([...rule.matchAll(/--([\w-]+):(#[0-9a-f]{6})(?=[;}])/g)].map(m => [m[1]!, m[2]!]));
const day = colours(/^\.wb-app\{[^}]*\}/m.exec(css)![0]), ink = { ...day, ...colours(/@media \(prefers-color-scheme:dark\)\{\.wb-app\{[^}]*\}/.exec(css)![0]) };
/** A tint is a colour with a share of 255 after it. */
const shade = (look: string, name: string) => { const [, hex, share] = new RegExp(`--${name}:(#[0-9a-f]{6})([0-9a-f]{2})`).exec(look === 'Day' ? css : css.slice(css.indexOf('@media (prefers-color-scheme:dark)')))!; return { hex: hex!, share: parseInt(share!, 16) / 255 }; };

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
/** What `color-mix(in srgb, over share%, under)` gives. */
const mix = (over: string, share: number, under: string) => `#${[1, 3, 5].map(i => Math.round(parseInt(over.slice(i, i + 2), 16) * share + parseInt(under.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('')}`;

for (const [name, c] of Object.entries({ Day: day, Ink: ink })) {
  test(`${name}: words can be read on every ground they are on`, () => {
    for (const ground of ['desk', 'sheet', 'wash', 'raise']) for (const words of ['ink', 'ink-2', 'ink-3', 'action', 'ok', 'draft', 'stop'])
      assert.ok(contrast(c[words]!, c[ground]!) >= 4.5, `${words} on ${ground} is ${contrast(c[words]!, c[ground]!).toFixed(2)}`);
    // Under a pointer, and where someone is. The quietest words are on neither, except in a row of a list, which lies on the sheet.
    for (const tint of ['tint', 'tint-2']) for (const ground of ['desk', 'sheet', 'raise']) for (const words of ['ink', 'ink-2', ...(ground === 'sheet' && tint === 'tint' ? ['ink-3', 'ok', 'draft', 'stop'] : [])]) {
      const { hex, share } = shade(name, tint), under = mix(hex, share, c[ground]!);
      assert.ok(contrast(c[words]!, under) >= 4.5, `${words} on ${tint} on ${ground} is ${contrast(c[words]!, under).toFixed(2)}`);
    }
    // The row that is open beside its list: its quiet words are a step stronger there, and the dot for “not” is `--ink-3`, which is a mark.
    { const { hex, share } = shade(name, 'tint-2'); assert.ok(contrast(c['ink-3']!, mix(hex, share, c.sheet!)) >= 3); assert.match(read('src/ui/admin.css'), /\.wb-row>a\[aria-current\] small\{color:var\(--ink-2\)\}/); }
    for (const [words, ground] of [['on-action', 'action'], ['bar-ink', 'bar']]) assert.ok(contrast(c[words!]!, c[ground!]!) >= 4.5, `${words} on ${ground}`);
  });
  test(`${name}: the outline of a field and the ring of focus can be seen`, () => {
    for (const ground of ['desk', 'sheet', 'wash', 'raise']) for (const mark of ['edge', 'action']) assert.ok(contrast(c[mark]!, c[ground]!) >= 3, `${mark} on ${ground} is ${contrast(c[mark]!, c[ground]!).toFixed(2)}`);
  });
}

const sheets = ['src/ui/admin.css', ...readdirSync(new URL('../connected/', import.meta.url)).filter(f => f.endsWith('.css')).map(f => `connected/${f}`)];
test('the admin asks for nothing from outside, and keeps its colours in one place', () => {
  for (const path of sheets) {
    const rules = read(path).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(rules, /url\(|@import|@font-face|https?:/, path);
    // The first rule of admin.css names them, once for each look.
    const rest = path === 'src/ui/admin.css' ? rules.replaceAll(/^(?:@media \(prefers-color-scheme:dark\)\{)?\.wb-app\{[^}]*\}/gm, '') : rules;
    assert.doesNotMatch(rest, /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|lab|lch|oklab|oklch)a?\(|:\s*(?:white|black|red|gr[ae]y)\b/i, `${path} uses the named colours`);
  }
});

test('every class that has a rule is still used', () => {
  const code = ['src', 'connected', 'example'].flatMap(dir => (readdirSync(new URL(`../${dir}/`, import.meta.url), { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f)).map(f => read(`${dir}/${f}`))).join('\n');
  // An ID isn’t a class, though it can have the same name.
  const used = new Set([...code.matchAll(/(?<!#|\bid=\{?["'`]|\baria-[a-z]+=\{?["'`]|Id\(')\bwb-[\w-]+/g)].map(m => m[0]));
  for (const path of sheets)
    assert.deepEqual([...new Set([...read(path).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(wb-[\w-]+)/g)].map(m => m[1]!))].filter(c => !used.has(c)), [], path);
});
