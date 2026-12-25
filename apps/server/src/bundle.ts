import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type BuildOptions, type Loader, type Message, type Metafile, type OnLoadArgs, type OnResolveArgs, type OutputFile, type PartialMessage, type Plugin, type PluginBuild } from 'esbuild';

export const isLink = (file: string): boolean => { try { return lstatSync(file).isSymbolicLink(); } catch { return false; } };
export const inside = (dir: string, file: string): boolean => { const root = realpathSync(dir) + sep; return realpathSync(file).startsWith(root); };
/** An ordinary file of this project, and no link. */
const ours = (dir: string, file: string): boolean => existsSync(file) && inside(dir, file) && lstatSync(file).isFile();

const LOADERS: { [end: string]: Loader } = { '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'jsx', '.ts': 'ts', '.mts': 'ts', '.cts': 'ts', '.tsx': 'tsx', '.css': 'css', '.json': 'json', '.txt': 'text' };
const loaderOf = (path: string): Loader | undefined => path.endsWith('.module.css') ? 'local-css' : LOADERS[extname(path)];
const WHOLE = 'write the whole path of each file in its import, as one string. Copy what you need into the project.';
const STRANGE: { errors: PartialMessage[] } = { errors: [{ text: 'An import takes in a file that isn’t of this project.', detail: WHOLE }] };
/** What the bundler says of a path that isn’t written whole. */
const MADE = /^(?:Could not resolve (?:import|require)\(|The glob pattern )/;
/** Where a comment says that a file’s lines came from can be an address on this computer, which the bundler would open from any space. So no comment says it. */
const unmapped = (contents: string | Uint8Array): string => (typeof contents === 'string' ? contents : Buffer.from(contents).toString('utf8')).replace(/([#@]\s*)sourceMappingURL=/g, '$1sourceMappingURL:');

/**
 * Bundles a project that may be a stranger’s. **The bundler itself opens no file.** Left alone it opens many that nobody asks it for: a map named in a
 * comment, settings of an editor, a package manager’s lists, the folders above. And it quotes a line of what it can’t read. So to it the project’s files
 * have names in a space of their own, which leads to no disk, and each is read here, once it was seen to be an ordinary file of this project.
 *
 * `plugins` are written as for any project: they get and give whole paths, as in the namespace `file`. What comes back has the names it always had.
 */
export async function bundleOwn(dir: string, entry: string, { plugins, ...options }: BuildOptions & { plugins: Plugin[] }): Promise<{ outputFiles: OutputFile[]; metafile: Metafile }> {
  // By chance, so that nothing in the project can be mistaken for it. It is taken out of what comes back.
  const space = `p${randomBytes(12).toString('hex')}`, whole = (name: string) => join(dir, name);
  const cleaned = (text: string) => text.replaceAll(`${space}:`, '');
  const resolving = (a: OnResolveArgs): OnResolveArgs => a.namespace === space ? { ...a, namespace: 'file', importer: whole(a.importer), resolveDir: dirname(whole(a.importer)) } : a;
  /** What a plugin sees of the bundler. */
  const seen = (b: PluginBuild): PluginBuild => ({
    ...b,
    onResolve: ({ filter, namespace }, run) => b.onResolve({ filter, ...(namespace === undefined ? {} : { namespace: namespace === 'file' ? space : namespace }) }, async a => {
      const r = await run(resolving(a));
      if (!r?.path || r.external || (r.namespace ?? 'file') !== 'file') return r;
      return ours(dir, r.path) ? { ...r, path: relative(dir, r.path), namespace: space } : STRANGE;
    }),
    onLoad: ({ filter, namespace }, run) => b.onLoad({ filter, ...(namespace === undefined ? {} : { namespace: namespace === 'file' ? space : namespace }) }, async a => {
      if (a.namespace !== space) return run(a);
      const path = whole(a.path);
      if (!ours(dir, path)) return STRANGE;
      const r = await run({ ...a, path, namespace: 'file' } satisfies OnLoadArgs), loader = r?.loader ?? loaderOf(path);
      return r && { ...r, ...(loader ? { loader } : {}), ...(r.contents !== undefined && loader && /^(?:[jt]sx?|(?:local-)?css)$/.test(loader) ? { contents: unmapped(r.contents) } : {}) };
    }),
    resolve: async (path, more) => {
      const r = await b.resolve(path, { ...more, kind: more!.kind!, ...(more?.importer ? { importer: relative(dir, more.importer), namespace: space } : {}), resolveDir: '' });
      return r.namespace === space ? { ...r, path: whole(r.path), namespace: 'file' } : r;
    },
  });
  const own: Plugin = { name: 'own', async setup(b) {
    b.onLoad({ filter: /.*/, namespace: 'file' }, () => STRANGE); // Nothing of a project is in there. A path made of several strings can lead to it.
    b.onResolve({ filter: /.*/ }, ({ kind }) => kind === 'entry-point' ? { path: entry, namespace: space } : undefined);
    for (const plugin of plugins) await plugin.setup(seen(b));
    b.onResolve({ filter: /.*/, namespace: space }, () => STRANGE);
    seen(b).onLoad({ filter: /.*/, namespace: 'file' }, ({ path, with: { type } }) => {
      const loader = ({ json: 'json', text: 'text', bytes: 'binary' } as { [type: string]: Loader })[type ?? ''] ?? loaderOf(path);
      return loader ? { contents: readFileSync(path), loader } : { errors: [{ text: `Nothing here can read ${extname(path) || 'a file without an ending'}.`, detail: 'import code, JSON or text. A picture or a font goes in with its usual ending.' }] };
    });
  } };
  // The project’s own settings count as ever, but for others that they build on, which can be any file. A name that is written with a backslash could be that too.
  const file = whole('tsconfig.json'), written = ours(dir, file) ? readFileSync(file, 'utf8') : '{}', tsconfigRaw = written.includes('\\') ? '{}' : written.replaceAll('"extends"', '"without"');
  try {
    const { outputFiles, metafile, warnings } = await build({
      tsconfigRaw, ...options, plugins: [own], entryPoints: ['site'], absWorkingDir: fileURLToPath(new URL('.', import.meta.url)), bundle: true, write: false, metafile: true, logLevel: 'silent',
    });
    const several = warnings.filter(w => MADE.test(w.text)); if (several.length) throw { errors: several };
    return {
      outputFiles: outputFiles!.map(f => { const text = cleaned(f.text); return { path: f.path, hash: f.hash, text, contents: Buffer.from(text) }; }),
      metafile: JSON.parse(cleaned(JSON.stringify(metafile))),
    };
  } catch (error) {
    const { errors } = error as { errors?: Message[] };
    if (!errors?.length) throw error;
    // One that takes in a hundred files is one mistake.
    const made = errors.find(m => MADE.test(m.text) || m.text === STRANGE.errors[0]!.text);
    throw Object.assign(new Error('the project can’t be bundled'), { errors: (made ? [{ ...made, ...STRANGE.errors[0] }] : errors).map(m => ({ ...m, text: cleaned(m.text!), location: m.location && { ...m.location, file: cleaned(m.location.file ?? '') } })) });
  }
}
