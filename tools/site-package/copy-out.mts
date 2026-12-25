import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Copies starter/blank into a folder of its own, to be a repository by itself. README.md

const BLANK = fileURLToPath(new URL('../../starter/blank', import.meta.url));
/** What a preview or an npm install leaves there, which is nobody’s to have. */
const LEFT = new Set(['node_modules', 'dist', 'package-lock.json', 'wiblet-env.d.ts', '.DS_Store']);

/** `wiblet` is where npm finds the developer package, if that isn’t the file on this repository’s releases: another file, address or version. */
export function copyOut(to: string, wiblet?: string): void {
  if (existsSync(to) && readdirSync(to).some(name => name !== '.git')) throw new Error(`${to} has something in it. Name a new folder, or a repository with no files yet. Nothing was changed.`);
  mkdirSync(to, { recursive: true });
  cpSync(BLANK, to, { recursive: true, filter: from => !LEFT.has(basename(from)) });
  if (wiblet === undefined) return;
  const file = join(to, 'package.json'), text = readFileSync(file, 'utf8'), next = text.replace(/("wiblet": )"[^"]*"/, (_, key: string) => key + JSON.stringify(wiblet));
  if (next === text) throw new Error('The project’s package.json doesn’t name wiblet as it did. Correct tools/site-package/copy-out.mts.');
  writeFileSync(file, next);
}

if (import.meta.main) {
  const [to, wiblet, more] = process.argv.slice(2);
  if (!to || to.startsWith('-') || more) { console.error('Use: pnpm site-project <new folder> [where npm finds wiblet]'); process.exitCode = 1; }
  else try { copyOut(resolve(to), wiblet); console.log(`The empty site project is in ${to}.`); } catch (error) { console.error((error as Error).message); process.exitCode = 1; }
}
