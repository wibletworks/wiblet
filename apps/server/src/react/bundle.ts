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
const only = ({ id, label, type }: { id: string; label: string; type: string }) => ({ id, label, type });

const lineEnd = /[\r\n\u2028\u2029]/;
const space = /\s/;
/** Walk trivia once, consuming an entire comment, even one containing more slashes or quotes. */
function trivia(text: string, at: number): { at: number; across: boolean } {
  let across = false;
  while (at < text.length) {
    const ch = text[at]!;
    if (space.test(ch)) { across ||= lineEnd.test(ch); at++; }
    else if (text.startsWith('//', at)) {
      at += 2; while (at < text.length && !lineEnd.test(text[at]!)) at++;
    } else if (text.startsWith('/*', at)) {
      const end = text.indexOf('*/', at + 2);
      if (end < 0) return { at: text.length, across };
      across ||= lineEnd.test(text.slice(at + 2, end)); at = end + 2;
    } else break;
  }
  return { at, across };
}
/** After a line break, these tokens can still belong to the string's expression.
 * A different string or the next statement starts after automatic semicolon insertion.
 */
function continues(text: string, at: number): boolean {
  const next = text[at]!;
  if (next === '+' || next === '-') return text[at + 1] !== next; // Postfix ++ and -- don't cross a line break.
  if (next === '!') return text[at + 1] === '=';
  return /[.([\x60?*/%<>=&,|^]/.test(next) ||
    /^(?:in|instanceof|as|satisfies)(?![\p{ID_Continue}$])/u.test(text.slice(at, at + 20));
}
/** Only a complete string expression in the directive prologue is a directive.
 * Don't parse comments with nested repetitions or look for words in strings elsewhere.
 */
export function leadingDirective(text: string): { at: number; kind: 'client' | 'server' } | undefined {
  let at = text.startsWith('\ufeff') ? 1 : 0;
  if (text.startsWith('#!', at)) while (at < text.length && !lineEnd.test(text[at]!)) at++;
  for (;;) {
    at = trivia(text, at).at;
    const quote = text[at];
    if (quote !== "'" && quote !== '"') return;
    let end = at + 1;
    for (; end < text.length; end++) {
      const ch = text[end]!;
      if (ch === quote) break;
      if (ch === '\\') { if (text[end + 1] === '\r' && text[end + 2] === '\n') end++; end++; continue; }
      if (lineEnd.test(ch)) return;
    }
    if (end >= text.length) return;
    const after = trivia(text, end + 1);
    const exhausted = after.at === text.length, semicolon = text[after.at] === ';';
    if (!exhausted && !semicolon && (!after.across || continues(text, after.at))) return;
    const word = text.slice(at + 1, end);
    if (word === 'use client' || word === 'use server') return { at, kind: word === 'use client' ? 'client' : 'server' };
    if (exhausted) return;
    at = after.at + (semicolon ? 1 : 0);
  }
}

function directiveLine(text: string, at: number): { line: number; column: number; lineText: string } {
  let line = 1, start = 0;
  for (let i = 0; i < at; i++) if (lineEnd.test(text[i]!)) {
    if (text[i] === '\r' && text[i + 1] === '\n') i++;
    line++; start = i + 1;
  }
  let end = at; while (end < text.length && !lineEnd.test(text[end]!)) end++;
  return { line, column: at - start, lineText: text.slice(start, end) };
}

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
      if (Object.hasOwn(OURS, path)) return ours(OURS[path]!);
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
    b.onLoad({ filter: /\.[jt]sx?$/, namespace: 'file' }, ({ path }) => {
      const text = readOwn(dir, path).toString('utf8');
      const found = leadingDirective(text);
      if (!found) return undefined;
      return { errors: [{ text: `This file says “use ${found.kind}”.`, detail: found.kind === 'client' ? 'take it out, and what needs a script with it. Pages can’t have scripts yet.' : 'take it out. A site can’t have functions of its own on a server yet.', location: { file: relative(dir, path), ...directiveLine(text, found.at), length: found.kind.length + 6 } }] };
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
  const reported = new Set<string>(); let last = -1, line = 1, start = 0, next = -1;
  const found = (at: number, said: { says: string; fix: string; perhaps?: true }) => {
    if (reported.has(said.says)) return;
    reported.add(said.says);
    // Each pass is in code order. Reset the cursor if the second pass goes back, rather than
    // rescanning for every diagnostic or keeping a line-sized array.
    if (last < 0 || at < last) { line = 1; start = 0; next = code.indexOf('\n'); }
    while (next >= 0 && next < at) { line++; start = next + 1; next = code.indexOf('\n', start); }
    last = at;
    out.push({ ...said, line, column: at - start + 1 });
  };
  for (const m of code.matchAll(all)) if (!known.has(m[4]!)) found(m.index, says(m[4]!, m[2] ? `${site.get(m[2])}.${m[3]}` : calls.get(m[1]!)));
  // Fields of a collection made in the admin are asked of an entry, which can have any name here.
  const collection = named(/function (collection[\w$]*)\(id,/), asked = new Set([...own, ...known, ...(p.collections ?? []).flatMap(c => c.fields.map(f => f.id))]);
  if (collection && new RegExp(`(?<![\\w$.])${safe(collection)}\\("`).test(code)) for (const m of code.matchAll(new RegExp(`(?:(?<![\\w$])(${N})|[)\\]])\\.(text|longText|date|picture|document|video|choice)\\("([a-z][\\w-]*)"`, 'g')))
    if (!asked.has(m[3]!) && !site.has(m[1] ?? '')) found(m.index, { says: `${m[3]} is asked for where no entry that Wiblet tried came by, so visitors would never see it.`, fix: `ask for it before the condition. Or give the field that chooses a sample that fits, such as entry.text('state', { sample: 'Finished' }).`, perhaps: true });
  return out;
}
