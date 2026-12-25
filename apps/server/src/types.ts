import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inReact } from './react/name.ts';
import type { Project } from './project.ts';

/** The types of a site’s own fields, for its developer’s editor: docs/react-pages.md. Nothing of this is in a page. */
const FILE = 'wiblet-env.d.ts', FIRST = '// Wiblet writes this from wiblet.json';
const has = (p: Project): boolean => inReact(p.entry) && existsSync(join(p.at, 'tsconfig.json'));

/** Writes which fields an entry has where TypeScript finds it, when that changed. Someone’s own file of that name, a link, and a folder that can’t be written to stay as they are. */
export function keepTypes(p: Project): void {
  if (!has(p)) return;
  const fields = [...p.schema.fields, ...p.schema.ready ?? []].map(f => `    ${JSON.stringify(f.id)}: '${f.type}';\n`).join('');
  const text = `${FIRST}, at each check and preview. Don’t change it here.\nimport 'wiblet';\ndeclare module 'wiblet' {\n  interface EntryFields {\n${fields}  }\n}\n`, file = join(p.at, FILE);
  try {
    const there = lstatSync(file, { throwIfNoEntry: false }), was = there?.isFile() ? readFileSync(file, 'utf8') : '';
    if (!there || was.startsWith(FIRST) && was !== text) writeFileSync(file, text);
  } catch { /* A container only reads a project. */ }
}

/** A project from starter/blank takes its settings from the developer package. Where `npm install` hasn’t brought that, these are the same ones, in a folder of their own. */
function settings(at: string): { file: string; done(): void } {
  const own = join(at, 'tsconfig.json');
  if (!/"extends"\s*:\s*"wiblet\/tsconfig\.json"/.test(readFileSync(own, 'utf8')) || existsSync(join(at, 'node_modules/wiblet/tsconfig.json'))) return { file: own, done() {} };
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-types-')), file = join(folder, 'tsconfig.json');
  writeFileSync(file, JSON.stringify({ extends: fileURLToPath(new URL('../site.json', import.meta.url)), include: [at], exclude: [join(at, 'node_modules'), join(at, 'dist')] }));
  return { file, done() { rmSync(folder, { recursive: true, force: true }); } };
}

/** What TypeScript says of a site, each with its line, or nothing where there is no TypeScript or the site has no tsconfig.json. */
export function wrongTypes(p: Project): string[] | undefined {
  if (!has(p)) return undefined;
  let tsc: string;
  try { tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc'); } catch { return undefined; }
  // TypeScript names files by where they really are, also when the project’s folder is a link.
  const at = realpathSync(p.at);
  let its: ReturnType<typeof settings>;
  try { its = settings(at); } catch { return undefined; } // Nowhere to write to. `check` says that it left the types out.
  const { file: config, done } = its, run = spawnSync(process.execPath, [tsc, '--project', config, '--noEmit', '--pretty', 'false'], { cwd: at, encoding: 'utf8', timeout: 60_000, maxBuffer: 2 ** 27 });
  done();
  if (run.status === null) return undefined;
  const said: string[] = [], source = new Map<string, string[]>(); let more = false;
  for (const line of run.stdout.split(/\r?\n/)) {
    const [, file, row, column, words] = /^(.+?)\((\d+),(\d+)\): error TS\d+: (.*)$/.exec(line) ?? [];
    if (more && /^ +\S/.test(line)) { said[said.length - 1] += `\n    ${line.trim()}`; continue; } // Why, one step further in on each line.
    more = false;
    if (file && /^\.\.|^node_modules\b/.test(relative(at, resolve(at, file)))) continue; // Wiblet’s own files are for its own check.
    if (file) {
      if (!source.has(file)) source.set(file, readFileSync(resolve(at, file), 'utf8').split('\n'));
      said.push(`${join(p.at, file)}:${row}:${column}: ${words}\n    ${(source.get(file)![Number(row) - 1] ?? '').trim().slice(0, 300)}`); more = true;
    }
    else if (/^error TS/.test(line)) said.push(`${join(p.at, 'tsconfig.json')}: ${line.replace(/^error TS\d+: /, '')}`);
  }
  return said;
}
