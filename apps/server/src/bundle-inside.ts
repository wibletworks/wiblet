// The program that `bundle.ts` starts for each project. Whoever wrote the project’s files may mean harm, so nothing here trusts them.
import { readFileSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Message, OnLoadArgs, Plugin } from 'esbuild';
import type { Asked, Bundled } from './bundle.ts';
import { LARGEST_FILE } from './embedded.ts';
import { BROUGHT, LARGEST_CODE, ordinary, ownFiles, placed, readOwn } from './own-files.ts';
import { forReact, reactOptions } from './react/bundle.ts';
import { inReact, OWN } from './react/name.ts';
import { styles, unused } from './styles.ts';
import { framed, unframed } from './room/frame.ts';
import { join, relative } from 'node:path';

const say = (said: Bundled | { errors: Message[] }): never => { for (const part of framed({ said, bytes: [] })) for (let at = 0; at < part.length;) at += writeSync(1, part, at); process.exit(0); };
const { dir, at, entry, collection } = unframed(readFileSync(0))!.said as Asked & { dir: string };

(globalThis as { self?: object }).self = globalThis; // It was made for a browser.
const here = createRequire(import.meta.url), { initialize, build } = await import('esbuild-wasm/esm/browser.js') as typeof import('esbuild-wasm');
const { Module } = (globalThis as unknown as { WebAssembly: { Module: new (bytes: Uint8Array) => never } }).WebAssembly;
await initialize({ wasmModule: new Module(readFileSync(here.resolve('esbuild-wasm/esbuild.wasm'))), worker: false });

const STRANGE = { text: 'An import takes in a file that isn’t of this project.', detail: 'write the whole path of each file in its import, as one string. Copy what you need into the project.' };
/** What the bundler says when it looks for files itself, for a path that isn’t written whole. It found none. */
const LOOKED = /^(?:Could not resolve (?:import|require)\(|The glob pattern |Cannot read directory )/;
/** What the bundler only says when asked: an import of something that isn’t written as one string. */
const UNSAID = ['unsupported-dynamic-import', 'unsupported-require-call', 'indirect-require'];
const read = new Set<string>();
/** Goes round the others: whichever hands over a file, it is one of this project, and an ordinary one. */
const own = (plugins: Plugin[]): Plugin => ({ name: 'own', async setup(b) {
  const watched: typeof b = { ...b, onLoad: (what, run) => b.onLoad(what, async (a: OnLoadArgs) => {
    if (a.namespace !== 'file') return run(a);
    const file = placed(dir, a.path);
    if (file === 'outside' || !file?.isFile() || !ordinary(dir, a.path)) return { errors: [STRANGE] };
    const asset = BROUGHT.test(a.path);
    if (file.size > (asset ? LARGEST_FILE : LARGEST_CODE)) return { errors: [{ text: `${relative(dir, a.path)} is larger than ${asset ? 1 : 5} MB.`, detail: 'a page design is made from it each time. Leave out what the pages don’t need.' }] };
    read.add(relative(dir, a.path));
    const loaded = await run(a);
    if (loaded?.contents === undefined || !loaded.loader || !/^[jt]sx?$/.test(loaded.loader)) return loaded;
    // Only the final map directive counts. WASM cannot open this inert name.
    // Preserve the source verbatim so quoted text and line numbers stay intact.
    const source = typeof loaded.contents === 'string' ? loaded.contents : Buffer.from(loaded.contents).toString('utf8');
    if (!source.includes('sourceMappingURL')) return loaded;
    return { ...loaded, contents: source + '\n//# sourceMappingURL=wiblet-ignored-map\n' };
  }) };
  b.onResolve({ filter: /.*/ }, ({ kind }) => kind === 'entry-point' ? { path: join(dir, entry) } : undefined);
  for (const plugin of plugins) await plugin.setup(watched);
} });
try {
  const react = inReact(entry);
  const { outputFiles, warnings, metafile } = await build({
    // Settings of an editor don’t count, as they could only be read for some files and not for what they build on.
    ...(react ? reactOptions : {}), tsconfigRaw: {}, absWorkingDir: dir, entryPoints: ['site'], bundle: true, write: false, outdir: '.', format: 'esm', platform: 'neutral', target: 'es2022', charset: 'utf8',
    metafile: true, logOverride: Object.fromEntries(UNSAID.map(id => [id, 'warning' as const])), sourcemap: 'external', sourcesContent: false, logLevel: 'silent', plugins: [own([styles(dir, react), ...(react ? [forReact(dir, collection)] : []), ownFiles(dir, at)])],
  });
  const looked = warnings.filter(w => LOOKED.test(w.text)); if (looked.length) throw { errors: looked };
  const lost = unused(dir, metafile!, react);
  if (lost.length) throw { errors: lost };
  const file = (end: string) => outputFiles.find(f => f.path.endsWith(end))!.text, map = JSON.parse(file('.js.map')) as { sources: (string | null)[] };
  // esbuild writes URI-escaped paths. Decode once, without turning a file
  // name into a new path, and use only the spelling we actually read.
  map.sources = map.sources.map(name => {
    if (name === null) return '';
    try {
      const parts = name.split('/').map(decodeURIComponent);
      if (parts.some(part => !part || part === '.' || part === '..' || part.includes('/') || part.includes('\\'))) return '';
      const file = parts.join('/');
      return read.has(file) ? file : '';
    } catch { return ''; }
  });
  // Only the names of files that were read here. Types alone leave no trace, as nothing of them is in a page.
  const imports = Object.fromEntries(Object.entries(metafile!.inputs).filter(([name]) => read.has(name)).map(([name, { imports }]) => [name, [...new Set(imports.map(i => i.path).filter(path => read.has(path) && path !== name))].sort()]));
  const unknown = [...new Set(warnings.flatMap(w => UNSAID.includes(w.id) && w.location && read.has(w.location.file) ? [w.location.file] : []))].sort();
  // A file can bring a map of its own, which can name any other. Only what was read here has lines to show.
  say({ code: file('.js'), map, imports, unknown, sources: Object.fromEntries(map.sources.filter((name): name is string => name !== null && !name.startsWith(`${OWN}:`) && read.has(name) && !/\.(?:woff2?|ttf|otf|svg|png|jpe?g|webp|gif)$/i.test(name)).map(name => [name, readOwn(dir, join(dir, name)).toString('utf8')])) });
} catch (error) {
  const { errors } = error as { errors?: Message[] };
  if (!errors?.length) throw error;
  // One path that means a hundred files is one mistake.
  const strange = errors.find(m => m.location && LOOKED.test(m.text)) ?? errors.find(m => m.text === STRANGE.text);
  say({ errors: strange ? [{ ...strange, ...STRANGE }] : errors.map(({ location, ...m }) => ({ ...m, location: location && ordinary(dir, join(dir, location.file)) ? location : null })) });
}
