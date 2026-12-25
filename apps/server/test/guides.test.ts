import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PORTS } from '../src/checkout.ts';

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
