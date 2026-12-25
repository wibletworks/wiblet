import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Copies starter/blank into a folder of its own, to be a repository by itself. README.md

const BLANK = fileURLToPath(new URL('../../starter/blank', import.meta.url));
/** All that goes out, by name. Whatever else lies there is someone’s own, such as a key or what an install left, and never leaves. */
export const FILES = ['.gitignore', 'AGENTS.md', 'CLAUDE.md', 'LICENSE', 'README.md', ...['1-start', '2-pages', '3-fields', '4-collections', '5-errors', '6-into-wiblet', 'README'].map(name => `docs/${name}.md`),
  'package.json', ...['layout.tsx', 'pages/home.tsx', 'pages/not-found.tsx', 'site.css', 'site.tsx'].map(name => `template/${name}`), 'tsconfig.json', 'wiblet.json'];
/** Copies these files and nothing else. None may be a link, or lie behind one: what it leads to could be anything. */
export function copyListed(from: string, to: string, files: readonly string[]): void {
  if (!lstatSync(from, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${from} isn’t an ordinary folder, so nothing was copied.`);
  for (const file of files) for (let at = file; at !== '.'; at = dirname(at)) {
    const is = lstatSync(join(from, at), { throwIfNoEntry: false });
    if (!(at === file ? is?.isFile() : is?.isDirectory())) throw new Error(`${join(from, at)} isn’t an ordinary ${at === file ? 'file' : 'folder'}, so nothing was copied.`);
  }
  for (const file of files) { mkdirSync(dirname(join(to, file)), { recursive: true }); copyFileSync(join(from, file), join(to, file)); }
}

/** `wiblet` is where npm finds the developer package, if that isn’t the file on this repository’s releases: another file, address or version. */
export function copyOut(to: string, wiblet?: string, blank = BLANK): void {
  if (existsSync(to) && readdirSync(to).some(name => name !== '.git')) throw new Error(`${to} has something in it. Name a new folder, or a repository with no files yet. Nothing was changed.`);
  if ((JSON.parse(readFileSync(join(blank, 'wiblet.json'), 'utf8')) as { id?: unknown }).id !== '') throw new Error('The empty project has an ID, which every site made from it would share. Put wiblet.json and package.json back as they are in Git. Nothing was copied.');
  copyListed(blank, to, FILES);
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
