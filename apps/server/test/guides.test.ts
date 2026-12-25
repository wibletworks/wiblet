import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Field } from '../../admin/src/contracts.ts';
import { PORTS } from '../src/checkout.ts';
import { load, sound } from '../src/project.ts';
import { unfit } from '../src/shapes.ts';

// The references in docs/reference are written by hand. This holds them to the code, so that neither changes alone.

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const guide = (file: string) => readFileSync(ROOT + file, 'utf8');
/** What people and their agents build with. Plans, decisions and evidence keep the words of their day. */
const READERS = ['README.md', ...globSync(['docs/*.md', 'docs/reference/*.md', 'projects/{gallery,quarry-steps}/*.md', 'starter/**/*.md', 'tools/phone-controls/*.md', 'apps/server/src/mcp/README.md'], { cwd: ROOT })]
  .filter(file => !/(roadmap|specification|architecture|handoff)\.md$/.test(file));

test('the list of commands has each one that Wiblet has, with every word it takes, and no guide names another', () => {
  const said = spawnSync(process.execPath, [`${ROOT}apps/server/src/wiblet.ts`], { encoding: 'utf8' }).stderr;
  const takes = new Map([...said.matchAll(/^ {2}wiblet ([\w-]+)(.*)$/gm)].map(([, name, rest]) => [name!, rest!]));
  assert.ok(takes.size > 15, said);
  const sections = guide('docs/reference/commands.md').split(/^### /m).slice(1), written = new Map(sections.map(s => [/^`wiblet ([\w-]+)/.exec(s)?.[1] ?? s.split('\n')[0]!, s]));
  assert.equal(written.size, sections.length, 'one section for each');
  assert.deepEqual([...written.keys()].sort(), [...takes.keys()].sort());
  // The words to type, not the ones that describe what goes there.
  const DESCRIBES = /^(a|an|and|or|the|its|it|you|gave|code|with|of|new|name|folder|project|email|stage|stages|check|version|address|which|only|runs)$/;
  for (const [name, rest] of takes) for (const word of rest.match(/[\w.-]+/g) ?? []) if (!DESCRIBES.test(word)) assert.ok(written.get(name)!.includes(word), `${name} takes ${word}, and its section doesn't say so`);
  for (const file of READERS) for (const [, word] of guide(file).matchAll(/(?:`|^|pnpm |wiblet )wiblet ([a-z][\w-]*)/gm)) assert.ok(takes.has(word!), `${file} has a command wiblet ${word}, and there is none`);
});

test('the ports in the list of commands are the ones Wiblet uses', () => {
  const code = guide('apps/server/src/wiblet.ts') + guide('apps/server/src/checkout.ts'), rows = [...guide('docs/reference/commands.md').matchAll(/^\| `(\w*PORT)` \| (\d+) \|/gm)].map(([, name, number]) => [name!, number!]);
  assert.deepEqual(rows.map(([name]) => name).sort(), [...new Set(code.match(/(?<=port\(')\w*PORT(?=')/g))].sort());
  for (const [name, number] of rows) { const usual = new RegExp(`port\\('${name}', (?:PORTS\\.)?(\\w+)\\)`).exec(code)![1]!; assert.equal(Number(number), Number(usual) || PORTS[usual as keyof typeof PORTS], name); }
});

/** The rows of the first table after a heading, as cells. */
const table = (text: string, heading: string) => { const from = text.indexOf(`\n${heading}\n`); assert.ok(from >= 0, `there is no ${heading}`); return /(?:^\|.*\n)+/m.exec(text.slice(from))![0].trim().split('\n').slice(2).map(row => row.slice(1, -1).split('|').map(cell => cell.trim())); };
const ticked = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map(([, word]) => word!);

test('the reference for a site’s files has every key and every type that a project takes, and no other', async t => {
  const text = guide('docs/reference/project-files.md'), at = mkdtempSync(join(tmpdir(), 'wiblet-guide-'));
  t.after(() => rmSync(at, { recursive: true }));
  cpSync(`${ROOT}projects/gallery`, at, { recursive: true });
  const manifest = JSON.parse(guide('projects/gallery/wiblet.json'));
  /** What `check` says when something is added that isn’t a key. It lists those that are. */
  const takes = async (change: (m: any) => void, about: string) => {
    const m = structuredClone(manifest); change(m); writeFileSync(join(at, 'wiblet.json'), JSON.stringify(m, null, 2));
    const said = await load(at).then(() => '', (error: Error) => error.message), found = said.split(`${about} takes `)[1]?.split('.\n')[0]?.replace(/\.$/, '');
    assert.ok(found, `${about}: ${said}`);
    return found.split(', ').sort();
  };
  const keys = (heading: string) => table(text, heading).flatMap(([key]) => ticked(key!)).sort();
  assert.deepEqual(keys('## `wiblet.json`'), await takes(m => { m.odd = 1; }, 'The manifest'));
  assert.deepEqual(keys('### `schema`'), await takes(m => { m.schema.odd = 1; }, 'The schema'));
  const field = (id: string) => (m: any) => { m.schema.fields.find((f: any) => f.id === id).odd = 1; };
  const all = new Set<string>();
  for (const id of ['title', 'closes', 'artist', 'cover', 'summary']) for (const key of await takes(field(id), `The field ${id}`)) all.add(key);
  assert.deepEqual(keys('### Fields'), [...all].sort());

  // Each example is a value of its type, and nothing else is a type.
  const types = table(text, '## Types and values'), entries = types.filter(([, where]) => where === 'all').map(([type]) => ticked(type!)[0]!);
  const m = structuredClone(manifest); m.schema.fields[0].type = 'number'; writeFileSync(join(at, 'wiblet.json'), JSON.stringify(m, null, 2));
  assert.deepEqual(entries.sort(), /use (.*) or (.*)\.$/m.exec(await load(at).then(() => '', (error: Error) => error.message))!.slice(1).join(', ').split(', ').sort());
  const targets = [{ kind: 'artists', id: 'iris-calloway', label: 'Iris' }, { kind: 'asset', id: 'kite-field', label: 'Kite' }];
  for (const [type, , value] of types) { const is = ticked(type!)[0]!; assert.equal(unfit({ id: 'x', label: 'X', type: is, of: [{ value: 'round', label: 'Round' }], options: [] } as unknown as Field, JSON.parse(ticked(value!)[0]!), is === 'image' ? 'asset' : is === 'choice' ? 'artists' : undefined, targets, 'x'), null, is); }

  // The three pieces of JSON make a project that is sound.
  const pieces = [...text.matchAll(/^```json\n([\s\S]*?)^```$/gm)].map(([, json]) => json!);
  writeFileSync(join(at, 'wiblet.json'), JSON.stringify({ ...manifest, ...JSON.parse(`{${pieces[0]}}`), ...JSON.parse(`{${pieces[1]}}`) }));
  writeFileSync(join(at, 'fixtures.json'), pieces[2]!);
  assert.equal((await sound(at)).name, 'Ninefold Yard');
});
