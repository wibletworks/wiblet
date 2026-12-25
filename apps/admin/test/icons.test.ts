import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { BRAND_ICONS } from '../src/brand/icons.ts';
import { CREW, SPOTS, WORKERS } from '../src/ui/brand.tsx';
import { ICONS } from '../src/ui/icons.tsx';

const at = (path: string) => new URL(`../${path}`, import.meta.url), read = (path: string) => readFileSync(at(path), 'utf8');
const code = ['src', 'connected', 'example'].flatMap(dir => (readdirSync(at(`${dir}/`), { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f)).map(f => ({ path: `${dir}/${f}`, text: read(`${dir}/${f}`) })));
const styles = ['src', 'connected', 'example'].flatMap(dir => (readdirSync(at(`${dir}/`), { recursive: true }) as string[]).filter(f => f.endsWith('.css')).map(f => ({ path: `${dir}/${f}`, text: read(`${dir}/${f}`) })));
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

/** What is written where an icon is chosen: every quoted name in the value, up to where the value ends, apart from what it is compared with. */
function chosen(text: string): string[] {
  const names: string[] = [];
  for (const at of text.matchAll(/<Icon\b[^>]*?\bname=|\bicon ?[=:] ?|\bICONS\b[^=\n;]*= (?=\{)|\bICONS\[/g)) {
    let i = at.index! + at[0].length, depth = at[0].endsWith('[') ? 1 : 0, value = at[0].endsWith('[') ? '[' : ''; const start = text[i];
    if (start === '"') { names.push(text.slice(i + 1, text.indexOf('"', i + 1))); continue; }
    for (; i < text.length; i++) {
      const c = text[i]!; if ('([{'.includes(c)) depth++;
      if (')]}'.includes(c) && --depth < 0) break;
      if (depth === 0 && (/[,;]/.test(c) || c === '\n' && !/^\s*[?:]/.test(text.slice(i)))) break;
      value += c; if (depth === 0 && start === '{') break;
    }
    names.push(...[...value.replace(/[!=]==? (?:'[^']*'|"[^"]*")|\[[^\]]*\]/g, '').matchAll(/'([\w-]*)'|"([\w-]*)"/g)].map(m => m[1] ?? m[2]!));
  }
  return names;
}

/** What a font would draw in place of an icon: a sign that starts or ends some words or stands alone, or one that is spelled out. */
const SIGN = '[×✕✖✓✔←→↑↓↗▲▼▾▸►⋯⋮☰⚠★]', signs = (text: string) => [...text.replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, '').matchAll(new RegExp(`(?:[>'"\`]\\s*(${SIGN}))|(?:(${SIGN})\\s*[<'"\`])|(&(?:times|check|[lrud]arr|hellip|equiv|#\\w+);|\\\\u?2(?:1[9a-f]|2e|[567]\\w)\\w)|>\\s*(\\+)\\s*<`, 'gu'))].map(m => m[1] ?? m[2] ?? m[3] ?? m[4]);

test('an icon is found wherever it is chosen, and so is a sign that isn’t one', () => {
  for (const [text, names] of [[`<Icon name="a" />`, ['a']], [`<Icon name={'a'} />`, ['a']], [`<Icon key="no"\n name="a" />`, ['a']], [`icon={on\n ? 'a'\n : 'b'}`, ['a', 'b']], [`{ icon: on\n ? 'a'\n : 'b',\n no: 'no' }`, ['a', 'b']], [`<Icon name={"a"} />`, ['a']], [`<Icon name={on ? 'a' : 'b'} />`, ['a', 'b']], [`<Row icon={c?.part ? ICONS[c.part]! : 'a'} title="b" />`, ['a', 'a']],
    [`{ icon: x === 'no' ? 'a' : 'b', tone: 'no' }`, ['a', 'b']], [`{ icon: c ? ICONS[c['no']]! : 'a' }`, ['a', 'a']], [`(icon = 'a', no = 'b')`, ['a']], [`const ICONS: { [x: string]: Y } = { no: 'a', nor: 'b' };`, ['a', 'b']], [`{ icon: IconName; no: 'b' }`, []]] as const)
    assert.deepEqual([...new Set(chosen(text))], [...new Set(names)], text);
  for (const bad of ['<b>×</b>', '<b>← Back</b>', '<b>More →</b>', `{'→'}`, '<b>&times;</b>', '<b>+</b>', `a::after{content:'→'}`, `a::after{content:'\\2192'}`, `'\\u2192'`]) assert.equal(signs(bad).length > 0, true, bad);
  assert.deepEqual(signs('`${width} × ${height} pixels`'), []);
});

test('every icon on a screen is from the set, and every one of ours is on a screen', () => {
  const used = new Set<string>();
  for (const { path, text } of code) for (const name of chosen(text)) { assert.ok(Object.hasOwn(ICONS, name), `${path} asks for the icon “${name}”, which isn’t in the set. ui-guide.md says which there are.`); used.add(name); }
  assert.deepEqual(ours.filter(name => !used.has(name)), []);
});

test('nothing else is drawn as an icon', () => {
  for (const { path, text } of [...code.filter(c => !['src/ui/icons.tsx', 'example/fixture.ts'].includes(c.path)), ...styles]) {
    const drawn = text.split('\n').filter(line => /<svg[\s>]|<path[\s>]/.test(line) && !/createElementNS|document\.|innerHTML/.test(line));
    assert.deepEqual(drawn, [], `${path} draws something of its own`);
    // Signs that a font draws look like another set, and differently on every computer.
    assert.deepEqual(signs(text), [], path);
  }
});

test('the guide names every icon of ours and every drawing, and no other', () => {
  const [, icons, spots] = /## Icons and drawings([\s\S]*?)### Drawings([\s\S]*?)\n## /.exec(guide)!, rows = (text: string) => [...text.matchAll(/^\| `([\w-]+)` \|/gm)].map(m => m[1]!).sort();
  assert.deepEqual(rows(icons!), [...ours].sort()); assert.deepEqual(rows(spots!), Object.keys(SPOTS).sort());
  for (const name of Object.keys(BRAND_ICONS)) assert.match(icons!, new RegExp(`\`${name}\``), name);
  for (const drawing of Object.values(SPOTS)) for (const look of ['day', 'night']) assert.ok(existsSync(at(`src/brand/spots/${drawing}-${look}.svg`)), drawing);
  assert.equal(new Set(Object.values(SPOTS)).size, Object.keys(SPOTS).length, 'one idea, one drawing');
});

test('each worker has a drawing by day and by night, in the proportions its box is kept for, and none stands for access', () => {
  for (const [name, [wide, high]] of Object.entries(CREW)) for (const look of ['day', 'night']) assert.match(read(`src/brand/crew/${name}-${look}.svg`), new RegExp(`viewBox="[\\d.-]+ [\\d.-]+ ${wide} ${high}"`), name);
  assert.equal(WORKERS.people, undefined);
  for (const [idea, name] of Object.entries(WORKERS)) assert.match(guide, new RegExp(`^\\| \`${idea}\` \\|.*\\| The ${name[0]!.toUpperCase()}${name.slice(1)} \\|$`, 'm'), idea);
});
