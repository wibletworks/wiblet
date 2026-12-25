import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { inReact } from './react/name.ts';
import type { Project } from './project.ts';

/** The types of a site’s own fields, for its developer’s editor: docs/react-pages.md. Nothing of this is in a page. */
const FILE = 'wiblet-env.d.ts';
const has = (p: Project): boolean => inReact(p.entry) && existsSync(join(p.at, 'tsconfig.json'));

/** Writes which fields an entry has where TypeScript finds it, when that changed. A folder that can’t be written to stays as it is. */
export function keepTypes(p: Project): void {
  if (!has(p)) return;
  const fields = [...p.schema.fields, ...p.schema.ready ?? []].map(f => `    ${JSON.stringify(f.id)}: '${f.type}';\n`).join('');
  const text = `// Wiblet writes this from wiblet.json, at each check and preview. Don’t change it here.\nimport 'wiblet';\ndeclare module 'wiblet' {\n  interface EntryFields {\n${fields}  }\n}\n`, file = join(p.at, FILE);
  try { if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text); } catch { /* A container only reads a project. */ }
}

/** What TypeScript says of a site, each with its line, or nothing where there is no TypeScript or the site has no tsconfig.json. */
export function wrongTypes(p: Project): string[] | undefined {
  if (!has(p)) return undefined;
  let tsc: string;
  try { tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc'); } catch { return undefined; }
  const at = resolve(p.at), run = spawnSync(process.execPath, [tsc, '--project', at, '--noEmit', '--pretty', 'false'], { cwd: at, encoding: 'utf8', timeout: 60_000 });
  if (run.status === null) return undefined;
  const said: string[] = [];
  for (const line of run.stdout.split(/\r?\n/)) {
    const [, file, row, column, words] = /^(.+?)\((\d+),(\d+)\): error TS\d+: (.*)$/.exec(line) ?? [];
    if (file && relative(at, resolve(at, file)).startsWith('..')) continue; // Wiblet’s own files are for its own check.
    if (file) said.push(`${join(p.at, file)}:${row}:${column}: ${words}\n    ${(readFileSync(resolve(at, file), 'utf8').split('\n')[Number(row) - 1] ?? '').trim().slice(0, 300)}`);
    else if (/^error TS/.test(line)) said.push(`${join(p.at, 'tsconfig.json')}: ${line.replace(/^error TS\d+: /, '')}`);
  }
  return said;
}
