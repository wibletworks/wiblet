import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { BRAND_ICONS } from '../src/brand/icons.ts';
import { SPOTS } from '../src/ui/brand.tsx';
import { ICONS } from '../src/ui/icons.tsx';

const at = (path: string) => new URL(`../${path}`, import.meta.url), read = (path: string) => readFileSync(at(path), 'utf8');
const code = ['src', 'connected', 'example'].flatMap(dir => (readdirSync(at(`${dir}/`), { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f)).map(f => ({ path: `${dir}/${f}`, text: read(`${dir}/${f}`) })));
const guide = read('ui-guide.md'), ours = Object.keys(ICONS).filter(name => !Object.hasOwn(BRAND_ICONS, name));

test('one icon has one meaning, and what the brand lacks is drawn in its manner', () => {
  const drawn = Object.entries(ICONS).map(([name, d]) => [name, JSON.stringify(d)] as const);
  for (const [name, d] of drawn) assert.deepEqual(drawn.filter(([, other]) => other === d).map(([n]) => n), [name]);
  for (const name of ours) {
    const [line, solid] = ICONS[name as keyof typeof ICONS] as readonly [string, string?];
    assert.equal(!solid, ['full', 'close', 'previous', 'next', 'down'].includes(name), `${name}: one solid part, unless the line is all there is of it`);
    for (const d of [line, solid ?? '']) assert.match(d, /^(?:[MmLlHhVvAaCcSsZz\d.\s-]*)$/, name);
  }
});

test('every icon on a screen is from the set, and every one of ours is on a screen', () => {
  const used = new Set<string>();
  for (const { path, text } of code) for (const [, name] of [...text.matchAll(/<Icon name="([^"]*)"/g), ...text.matchAll(/\bicon="([^"]*)"/g), ...text.matchAll(/\bicon: '([^']*)'/g), ...text.matchAll(/\bicon = '([^']*)'/g),
    ...[...text.matchAll(/(?:<Icon name=\{|\bicon=\{|\bICONS\b[^=]*= \{)([^}]*)\}/g)].flatMap(([, inside]) => [...inside!.replace(/[!=]==? '[^']*'|\[[^\]]*\]/g, '').matchAll(/'([a-z][\w-]*)'/g)])]) {
    assert.ok(Object.hasOwn(ICONS, name!), `${path} asks for the icon “${name}”, which isn’t in the set. ui-guide.md says which there are.`); used.add(name!);
  }
  assert.deepEqual(ours.filter(name => !used.has(name)), []);
});

test('nothing else is drawn as an icon', () => {
  for (const { path, text } of code.filter(c => !['src/ui/icons.tsx', 'example/fixture.ts'].includes(c.path))) {
    const drawn = text.split('\n').filter(line => /<svg[\s>]|<path[\s>]/.test(line) && !/createElementNS|document\.|innerHTML/.test(line));
    assert.deepEqual(drawn, [], `${path} draws something of its own`);
    // Signs that a font draws look like another set, and differently on every computer.
    assert.deepEqual([...text.replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, '').matchAll(/>\s*([×✕✖✓✔←→↑↓↗▲▼▾▸►⋯⋮☰⚠★+])\s*</gu)].map(m => m[1]), [], path);
  }
});

test('the guide names every icon of ours and every drawing, and no other', () => {
  const [, icons, spots] = /## Icons and drawings([\s\S]*?)### Drawings([\s\S]*?)\n## /.exec(guide)!, rows = (text: string) => [...text.matchAll(/^\| `([\w-]+)` \|/gm)].map(m => m[1]!).sort();
  assert.deepEqual(rows(icons!), [...ours].sort()); assert.deepEqual(rows(spots!), Object.keys(SPOTS).sort());
  for (const name of Object.keys(BRAND_ICONS)) assert.match(icons!, new RegExp(`\`${name}\``), name);
  for (const drawing of Object.values(SPOTS)) for (const look of ['day', 'night']) assert.ok(existsSync(at(`src/brand/spots/${drawing}-${look}.svg`)), drawing);
  assert.equal(new Set(Object.values(SPOTS)).size, Object.keys(SPOTS).length, 'one idea, one drawing');
});
