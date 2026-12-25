import { closeSync, constants, fstatSync, lstatSync, openSync, type Stats, opendirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Loader, Plugin } from 'esbuild';
import { distance } from './checking.ts';
import { ENDINGS, fontType, LARGEST_FILE } from './embedded.ts';

// Which files are a project’s own. Everything that reads one goes by this.

/** Walk from the project out. Even asking whether a missing file exists or
 * suggesting a spelling would follow a link in the middle of its path. Only a
 * missing entry gives undefined. An unreadable path gives null. */
export function placed(dir: string, file: string): Stats | 'outside' | null | undefined {
  const path = relative(dir, file);
  if (isAbsolute(path) || path === '..' || path.startsWith('..' + sep)) return 'outside';
  let folder = dir;
  try {
    for (const part of path.split(sep).slice(0, -1)) {
      folder = join(folder, part);
      const entry = lstatSync(folder, { throwIfNoEntry: false });
      if (entry?.isSymbolicLink()) return 'outside';
      if (!entry) return undefined;
      if (!entry.isDirectory()) return null;
    }
    return lstatSync(file, { throwIfNoEntry: false });
  } catch { return null; }
}

export function ordinary(dir: string, file: string): boolean {
  const entry = placed(dir, file);
  return entry !== 'outside' && !!entry?.isFile() && inside(dir, file);
}

/** Keep the tree stationary during a check. Check the open descriptor too,
 * without following a final link or waiting for a pipe. */
export function readOwn(dir: string, file: string): Buffer {
  if (!ordinary(dir, file)) throw new Error('Expected an ordinary file in this folder.');
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) throw new Error('Expected an ordinary file in this folder.');
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

/** Where it really is. The program that bundles may not even look elsewhere. */
export const inside = (dir: string, file: string): boolean => { try { return realpathSync.native(file).startsWith(realpathSync.native(dir) + sep); } catch (error) { if ((error as { code?: string }).code === 'ERR_ACCESS_DENIED') return false; throw error; } };
export const NOT_LINKED = 'put the file itself there. A link isn’t followed, because an import would leave what it points to behind.';

/** The likeliest file someone meant, in the folder they named. */
export function near(dir: string, file: string): string {
  const folder = dirname(file);
  const entry = placed(dir, folder);
  if (entry === 'outside' || entry === null) return '';
  if (!entry) return ` There is no folder ${relative(dir, folder) || '.'}.`;
  // What lies elsewhere is nobody’s business here, whichever way it leads there.
  if (folder !== resolve(dir) && (!entry.isDirectory() || !inside(dir, folder))) return '';
  // A hint is optional. Bound both the listing and the work of comparing names.
  const wanted = basename(file);
  if (wanted.length > 128) return '';
  const listing = opendirSync(folder);
  let best = '', closest = 4, budget = 250_000;
  try {
    for (let i = 0; i < 3000; i++) {
      const name = listing.readSync()?.name;
      if (!name) break;
      if (Math.abs(name.length - wanted.length) > 3) continue;
      budget -= name.length * wanted.length;
      if (budget < 0) break;
      const far = distance(name, wanted);
      if (far < closest) { best = name; closest = far; }
    }
  } finally { listing.closeSync(); }
  return best ? ` The closest file there is ${best}.` : '';
}

/** Files a template can import beside code: a font, or a picture that belongs to no record. */
export const BROUGHT = /\.(?:woff2?|ttf|otf|svg|png|jpe?g|webp|gif)$/i;
async function typeOf(file: string, bytes: Buffer): Promise<string | undefined> {
  const end = extname(file).slice(1).toLowerCase(), named = Object.entries(ENDINGS).find(([, e]) => e === (end === 'jpeg' ? 'jpg' : end))?.[0], font = fontType(bytes);
  if (named?.startsWith('font/') || font) return font === named ? font : undefined;
  if (named === 'image/gif') return bytes.toString('latin1', 0, 4) === 'GIF8' ? named : undefined;
  if (named !== 'image/svg+xml') {
    // Direct raster imports also have a pixel limit.
    const { inspect } = await import('./pictures.ts');
    const seen = inspect(bytes);
    return typeof seen === 'object' && seen.type === named ? named : undefined;
  }
  const { projectPicture } = await import('./project-picture.ts');
  const picture = projectPicture(bytes);
  return picture?.type === named && picture?.whole ? named : undefined;
}

/** Imports reach this project's own files and nothing else: no packages, no addresses, nothing outside its folder. */
export const ownFiles = (dir: string, at: string): Plugin => ({
  name: 'own-files',
  setup(b) {
    b.onResolve({ filter: /.*/ }, async ({ path, importer, resolveDir, kind }) => {
      if (kind === 'entry-point') return;
      const refuse = (text: string, fix: string) => ({ errors: [{ text, detail: fix }] });
      if (!/^\.\.?\//.test(path)) return refuse(`${path} isn’t a file of this project.`, 'a template can only use its own files, with a path that starts with ./ or ../. Nothing is installed or downloaded for it. Copy what you need into the project.');
      const file = resolve(resolveDir, path), out = () => refuse(`${path} is outside this project.`, 'copy it into the project. An import would leave it behind.');
      const entry = placed(dir, file);
      if (entry === 'outside') return out();
      if (entry?.isSymbolicLink()) return refuse(`${path} is a link.`, NOT_LINKED);
      if (!entry?.isFile()) return refuse(`There is no ${path} beside ${relative(dir, importer)}.`, `correct the import, or create ${join(at, relative(dir, file))}.${near(dir, file)}`);
      if (!inside(dir, file)) return out();
      if (BROUGHT.test(file)) {
        if (entry.size > LARGEST_FILE) return refuse(`${path} is larger than 1 MB.`, 'make it smaller. Every page is drawn with it. For a font, WOFF2 with only the letters that you need is the smallest.');
        if (!await typeOf(file, readOwn(dir, file))) return refuse(`${path} isn’t the kind of file its name says.`, 'save it again as that kind, or give it the right ending.');
      }
      return { path: file };
    });
    // The template gets its address. That is the file itself while someone edits, and a file of its own on the published site.
    b.onLoad({ filter: BROUGHT }, async ({ path }) => { const bytes = readOwn(dir, path); return { contents: `export default "data:${await typeOf(path, bytes)};base64,${bytes.toString('base64')}"`, loader: 'js' }; });
    b.onLoad({ filter: /.*/, namespace: 'file' }, ({ path, with: { type } }) => {
      const loader = type === 'text' || type === 'json' ? type : type === 'bytes' ? 'binary' : path.endsWith('.module.css') ? 'local-css' : LOADERS[extname(path)];
      return loader ? { contents: readOwn(dir, path), loader } : { errors: [{ text: `Nothing here can read ${extname(path) || 'a file without an ending'}.`, detail: 'import code, JSON or text. A picture or a font goes in under its usual ending.' }] };
    });
  },
});
/** Of code, words and data. Bundling takes many times as much memory. */
export const LARGEST_CODE = 5_000_000;
const LOADERS: { [end: string]: Loader } = { '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'jsx', '.ts': 'ts', '.mts': 'ts', '.cts': 'ts', '.tsx': 'tsx', '.css': 'css', '.json': 'json', '.txt': 'text' };
