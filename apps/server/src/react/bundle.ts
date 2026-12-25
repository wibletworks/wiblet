import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BuildOptions, Plugin } from 'esbuild';
import { ordinary, readOwn } from '../own-files.ts';
import { OWN } from './name.ts';
import { hidden as says } from './words.ts';

/**
 * What is different when a project is written in React. Its template’s file ends in .tsx. What comes out is the same as from any other:
 * one module with parts, pages and render, which draws in one go and needs nothing round it.
 */

const own = fileURLToPath(new URL('.', import.meta.url)), here = createRequire(import.meta.url);
const OURS: { [name: string]: string } = { wiblet: 'wiblet.ts', 'wiblet/jsx-runtime': 'jsx-runtime.ts', react: 'react.ts' };
/** One of React’s renderers, by its file. The package’s own names bring a second, or want what isn’t there where a release is drawn. */
const RENDERER = 'cjs/react-dom-server-legacy.browser.production.js';
interface Collection { titleField: string; fields: { id: string; label: string; type: string }[]; ready?: { id: string; label: string; type: string }[] }
/** The same text with nothing in its comments, and everything else where it was. */
const blank = (text: string): string => text.replace(/\/\*[^]*?\*\//g, c => c.replace(/[^\n]/g, ' '));
const only = ({ id, label, type }: { id: string; label: string; type: string }) => ({ id, label, type });

/** Gives a project `wiblet` and React, which come with Wiblet. Goes before the plugin that keeps a project to its own files. */
export const forReact = (dir: string, collection: Collection): Plugin => ({
  name: 'react',
  setup(b) {
    // What comes with Wiblet has names of its own, from no folder: a module is the same wherever Wiblet and the project are.
    const files = new Map<string, string>();
    const take = (name: string, file: string) => { files.set(name, file); return { path: name, namespace: OWN }; };
    const ours = (file: string) => take(file, join(own, file));
    const theirs = (name: string) => { const root = dirname(here.resolve(`${name.split('/')[0]}/package.json`)), file = name === 'react-dom/server.edge' ? join(root, RENDERER) : here.resolve(name); return take(`${name.split('/')[0]}/${relative(root, file).replaceAll('\\', '/')}`, file); };
    b.onResolve({ filter: /.*/, namespace: OWN }, ({ path, importer }) => {
      if (path === 'wiblet:collection') return { path, namespace: OWN };
      const from = files.get(importer)!, name = posix.join(posix.dirname(importer), path);
      return !path.startsWith('.') ? theirs(path) : from.startsWith(own) ? ours(name) : take(name, join(dirname(from), path));
    });
    b.onLoad({ filter: /.*/, namespace: OWN }, ({ path }) => path === 'wiblet:collection'
      ? { contents: JSON.stringify({ titleField: collection.titleField, fields: collection.fields.map(only), ready: (collection.ready ?? []).map(only) }), loader: 'json' }
      : { contents: readFileSync(files.get(path)!, 'utf8'), loader: path.endsWith('.ts') ? 'ts' : 'js' });
    b.onResolve({ filter: /^[^.]/, namespace: 'file' }, ({ path, kind }) => {
      if (kind === 'entry-point') return undefined;
      if (OURS[path]) return ours(OURS[path]);
      if (/^react-dom(\/|$)/.test(path)) return { errors: [{ text: `${path} isn’t needed in a site.`, detail: 'export what site({ … }) gives. Wiblet draws the pages.' }] };
      if (/^next(\/|$)/.test(path)) return { errors: [{ text: `${path} is a part of Next.js, and this isn’t a Next.js project.`, detail: path === 'next/link' ? 'write <a href="…">.' : path === 'next/image' ? 'print a field of picture(…), or write <img> with the address that an import gives.' : 'take it out.' }] };
      return undefined;
    });
    // An import can leave out the ending, as in other React projects.
    b.onResolve({ filter: /^\.\.?(\/|$)/, namespace: 'file' }, async ({ path, importer, resolveDir, kind }) => {
      const isFile = (file: string) => ordinary(dir, file);
      const at = join(resolveDir, path); if (kind === 'entry-point' || isFile(at)) return undefined;
      const more = ['.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts', '/index.jsx', '/index.js'].find(end => isFile(at + end));
      // TypeScript has people write ./a.js for a file that is a.ts.
      const other = more ? undefined : ['.tsx', '.ts'].find(end => /\.jsx?$/.test(at) && isFile(at.replace(/\.jsx?$/, end)));
      return other ? b.resolve(path.replace(/\.jsx?$/, other), { importer, resolveDir, kind }) : more ? b.resolve(path.replace(/\/$/, '') + more, { importer, resolveDir, kind }) : undefined;
    });
    b.onLoad({ filter: /\.css$/, namespace: 'file' }, ({ path }) => {
      const text = readOwn(dir, path).toString('utf8'), refuse = (at: number, says: string, detail: string) => { const before = text.slice(0, at).split('\n'); return { errors: [{ text: says, detail, location: { file: relative(dir, path), line: before.length, column: before.at(-1)!.length, length: 1, lineText: text.split('\n')[before.length - 1]! } }] }; };
      if (/\.module\.css$/.test(path)) return refuse(0, 'CSS modules aren’t there.', 'name it .css, import it as words, and print them: <style>{style}</style>. Class names stay as you write them.');
      const file = /@import|url\((?!\s*["']?\s*(?:data:|https?:|#|\)))/i.exec(blank(text));
      if (file) return refuse(file.index, 'Styles can’t bring another file.', 'import the file in your code, and write this rule there with the address that the import gives: `@font-face{…;src:url("${letters}")}`.');
      return { contents: `export default ${JSON.stringify(text)}`, loader: 'js' };
    });
    b.onLoad({ filter: /\.[jt]sx?$/, namespace: 'file' }, ({ path }) => {
      const text = readOwn(dir, path).toString('utf8'), css = /^[ \t]*import\s*(['"])([^'"]+\.css)\1/m.exec(blank(text));
      if (css) { const line = text.slice(0, css.index).split('\n').length; return { errors: [{ text: `${css[2]} is imported, and nothing prints it.`, detail: `import it as words, import style from '${css[2]}', and print them in the layout: <style>{style}</style>.`, location: { file: relative(dir, path), line, column: 0, length: css[0].length, lineText: css[0] } }] }; }
      const found = /^(?:\ufeff|\s|\/\/.*|\/\*[^]*?\*\/)*(['"])use (client|server)\1/.exec(text);
      if (!found) return undefined;
      const before = text.slice(0, found[0].lastIndexOf('use ') - 1).split('\n');
      return { errors: [{ text: `This file says “use ${found[2]}”.`, detail: found[2] === 'client' ? 'take it out, and what needs a script with it. Pages can’t have scripts yet.' : 'take it out. A site can’t have functions of its own on a server yet.', location: { file: relative(dir, path), line: before.length, column: before.at(-1)!.length, length: found[2]!.length + 6, lineText: text.split('\n')[before.length - 1]! } }] };
    });
  },
});
export const reactOptions: BuildOptions = { jsx: 'automatic', jsxImportSource: 'wiblet', mainFields: ['main'], define: { 'process.env.NODE_ENV': '"production"' }, minifySyntax: true, minifyWhitespace: true, legalComments: 'inline', tsconfigRaw: {} };

/**
 * Fields that are written in the code and that no drawing asked for when the template loaded: they are in a component that is drawn
 * only under some condition. Read from the bundled code, which has no comments and nothing that isn’t used. `at` is where in it.
 */
export function neverAsked(code: string, parts: unknown, own: string[]): { says: string; fix: string; line: number; column: number; /** It may be something else with the same words, so it stops nothing. */ perhaps?: true }[] {
  // The names that these have in this module, as the bundler gives another to one that the project uses for something else.
  const KINDS = ['text', 'longText', 'date', 'picture', 'document', 'video', 'colour', 'option', 'choice'], N = '[\\w$]+', safe = (name: string) => name.replaceAll('$', '\\$');
  const ours = new RegExp(`[{,]${KINDS.map(k => `${k}(?::(${N}))?`).join(',')}\\}=`).exec(code), named = (made: RegExp) => made.exec(code)?.[1];
  if (!ours) return [];
  const calls = new Map(KINDS.map((k, i) => [ours[i + 1] ?? k, k])), menu = named(/function (menu[\w$]*)\(id,label,items\)/);
  if (menu) calls.set(menu, 'menu');
  const site = new Map(['details', 'design'].flatMap(part => { const name = named(new RegExp(`(?<![\\w$])(${N})=${N}\\("${part}"\\)`)); return name ? [[name, part] as const] : []; }));
  const all = new RegExp(`(?<![\\w$.])(?:(${[...calls.keys()].map(safe).join('|')})|(${[...site.keys()].map(safe).join('|') || '(?!)'})\\.(${KINDS.join('|')}))\\("([a-z][\\w-]*)"`, 'g');
  const p = Object(parts) as { [part: string]: { id: string }[] & { fields?: { id: string }[] } } & { collections?: { fields: { id: string }[] }[] }, known = new Set([...['pages', 'details', 'design'].flatMap(part => p[part]?.fields ?? []), ...(p.menus ?? [])].map(f => f.id)), out: ReturnType<typeof neverAsked> = [];
  const found = (at: number, said: { says: string; fix: string; perhaps?: true }) => { if (out.some(o => o.says === said.says)) return; const before = code.slice(0, at).split('\n'); out.push({ ...said, line: before.length, column: before.at(-1)!.length + 1 }); };
  for (const m of code.matchAll(all)) if (!known.has(m[4]!)) found(m.index, says(m[4]!, m[2] ? `${site.get(m[2])}.${m[3]}` : calls.get(m[1]!)));
  // Fields of a collection made in the admin are asked of an entry, which can have any name here.
  const collection = named(/function (collection[\w$]*)\(id,/), asked = new Set([...own, ...known, ...(p.collections ?? []).flatMap(c => c.fields.map(f => f.id))]);
  if (collection && new RegExp(`(?<![\\w$.])${safe(collection)}\\("`).test(code)) for (const m of code.matchAll(new RegExp(`(?:(${N})|[)\\]])\\.(text|longText|date|picture|document|video|choice)\\("([a-z][\\w-]*)"`, 'g')))
    if (!asked.has(m[3]!) && !site.has(m[1] ?? '')) found(m.index, { says: `${m[3]} is asked for where no entry that Wiblet tried came by, so visitors would never see it.`, fix: `ask for it before the condition. Or give the field that chooses a sample that fits, such as entry.text('state', { sample: 'Finished' }).`, perhaps: true });
  return out;
}
