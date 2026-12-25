import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import type { Loader, Plugin } from 'esbuild';
import { distance } from './checking.ts';
import { ENDINGS, fontType, LARGEST_FILE } from './embedded.ts';
import { projectPicture } from './project-picture.ts';

// Which files are a project’s own. Everything that reads one goes by this.

/** Where it really is. The program that bundles may not even look elsewhere. */
export const inside = (dir: string, file: string): boolean => { try { return realpathSync.native(file).startsWith(realpathSync.native(dir) + sep); } catch (error) { if ((error as { code?: string }).code === 'ERR_ACCESS_DENIED') return false; throw error; } };
export const isLink = (file: string): boolean => { try { return lstatSync(file).isSymbolicLink(); } catch { return false; } };
export const NOT_LINKED = 'put the file itself there. A link isn’t followed, because an import would leave what it points to behind.';

const isThere = (path: string): boolean => { try { return !!lstatSync(path, { throwIfNoEntry: false }); } catch { return false; } };
/** The likeliest file someone meant, in the folder they named. */
export function near(dir: string, file: string): string {
  const folder = dirname(file);
  // What lies elsewhere is nobody’s business here, whichever way it leads there: not what is in it, and not whether it is there.
  let known = folder; while (!isThere(known)) known = dirname(known);
  if (known !== resolve(dir) && !inside(dir, known)) return '';
  if (known !== folder) return ` There is no folder ${relative(dir, folder) || '.'}.`;
  if (!lstatSync(folder).isDirectory()) return '';
  const [best] = readdirSync(folder).map(n => ({ n, far: distance(n, basename(file)) })).sort((a, b) => a.far - b.far);
  return best && best.far <= 3 ? ` The closest file there is ${best.n}.` : '';
}

/** Files a template can import beside code: a font, or a picture that belongs to no record. */
export const BROUGHT = /\.(?:woff2?|ttf|otf|svg|png|jpe?g|webp|gif)$/i;
export function matchesPicture(type: string, bytes: Buffer): boolean {
  const picture = projectPicture(bytes);
  return picture?.type === type && picture.whole;
}
async function typeOf(file: string, bytes: Buffer): Promise<string | undefined> {
  const end = extname(file).slice(1).toLowerCase(), named = Object.entries(ENDINGS).find(([, e]) => e === (end === 'jpeg' ? 'jpg' : end))?.[0], font = fontType(bytes);
  if (named?.startsWith('font/') || font) return font === named ? font : undefined;
  if (named === 'image/gif') return bytes.toString('latin1', 0, 4) === 'GIF8' ? named : undefined;
  if (named === 'image/svg+xml') return matchesPicture(named, bytes) ? named : undefined;
  // Unlike pictures listed in the manifest, direct raster imports also have a pixel limit.
  const { inspect } = await import('./pictures.ts'), seen = inspect(bytes); // It brings much else along, and most projects have none.
  return typeof seen === 'object' && seen.type === named ? named : undefined;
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
      if (/^\.\.(?:$|[\\/])/.test(relative(dir, file))) return out();
      const found = existsSync(file) && lstatSync(file).isFile();
      if (isLink(file)) return refuse(`${path} is a link.`, NOT_LINKED);
      if (!found) return refuse(`There is no ${path} beside ${relative(dir, importer)}.`, `correct the import, or create ${join(at, relative(dir, file))}.${near(dir, file)}`);
      if (!inside(dir, file)) return out();
      if (BROUGHT.test(file)) {
        const bytes = readFileSync(file);
        if (bytes.length > LARGEST_FILE) return refuse(`${path} is larger than 1 MB.`, 'make it smaller. Every page is drawn with it. For a font, WOFF2 with only the letters that you need is the smallest.');
        if (!await typeOf(file, bytes)) return refuse(`${path} isn’t the kind of file its name says.`, 'save it again as that kind, or give it the right ending.');
      }
      return { path: file };
    });
    // The template gets its address. That is the file itself while someone edits, and a file of its own on the published site.
    b.onLoad({ filter: BROUGHT }, async ({ path }) => { const bytes = readFileSync(path); return { contents: `export default "data:${await typeOf(path, bytes)};base64,${bytes.toString('base64')}"`, loader: 'js' }; });
    b.onLoad({ filter: /.*/, namespace: 'file' }, ({ path, with: { type } }) => {
      const loader = type === 'text' || type === 'json' ? type : type === 'bytes' ? 'binary' : LOADERS[extname(path)];
      return loader ? { contents: readFileSync(path), loader } : { errors: [{ text: `Nothing here can read ${extname(path) || 'a file without an ending'}.`, detail: 'import code, JSON or text. A picture or a font goes in under its usual ending.' }] };
    });
  },
});
/** Of code, words and data. Bundling takes many times as much memory. */
const LARGEST_CODE = 5_000_000;
export const tooLarge = (dir: string, path: string) => statSync(path).size > LARGEST_CODE ? { errors: [{ text: `${relative(dir, path)} is larger than 5 MB.`, detail: 'a page design is made from it each time. Leave out what the pages don’t need.' }] } : undefined;
const LOADERS: { [end: string]: Loader } = { '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'jsx', '.ts': 'ts', '.mts': 'ts', '.cts': 'ts', '.tsx': 'tsx', '.css': 'css', '.json': 'json', '.txt': 'text' };
