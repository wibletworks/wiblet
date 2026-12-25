import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyListed } from './copy-out.mts';

// Makes wiblet-<version>.tgz, which `npm install` takes. It publishes nothing. README.md

const root = fileURLToPath(new URL('../../', import.meta.url)), server = join(root, 'apps/server'), here = createRequire(join(server, 'package.json'));
const tool = fileURLToPath(new URL('.', import.meta.url));
const { build } = here('esbuild') as typeof import('../../apps/server/node_modules/esbuild');
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
export const { version } = json(join(root, 'package.json')) as { version: string };

/** All that may be left in it from elsewhere. Anything else, such as the database, came along by mistake. */
const NEEDS = ['esbuild-wasm', 'react', 'react-dom', 'saxes', 'typescript'];
/** What goes along from apps/server/src/react. */
const REACT = ['LICENSE', 'collection.d.ts', 'contract.ts', 'entries.ts', 'fields.ts', 'files.d.ts', 'jsx-runtime.ts', 'now.ts', 'react.ts', 'wiblet.ts', 'words.ts'];
/** What is copied into it from elsewhere. */
const TYPES = ['canary', 'experimental', 'global', 'index', 'jsx-dev-runtime', 'jsx-runtime'].map(name => `${name}.d.ts`);
const INSIDE: { [name: string]: string[] } = { '@types/react': ['LICENSE', 'README.md', 'package.json', 'compiler-runtime.d.ts', ...TYPES, ...TYPES.map(name => `ts5.0/${name}`)], csstype: ['LICENSE', 'README.md', 'package.json', 'index.d.ts', 'index.js.flow'] };
/** Where a file finds another by its place, which is another one in the package. Each has to be there, once. */
const PLACES: { [file: string]: [was: string, is: string][] } = {
  'apps/server/src/room/ask.ts': [["at('./inside.ts')", "at('./inside.js')"], [/const READS = \[.*\]\.map\(at\);/.exec(readFileSync(join(server, 'src/room/ask.ts'), 'utf8'))?.[0] ?? 'const READS', "const READS = ['./inside.js'].map(at);"]],
  // The program that compiles a site may read this package and those beside it, and where the package manager really keeps them.
  'apps/server/src/bundle.ts': [["new URL('./bundle-inside.ts', import.meta.url)", "new URL('./bundle-inside.js', import.meta.url)"],
    ["[...READS, ...['../../../internal/persistence/', '../node_modules/', '../../../node_modules/'].map(path => fileURLToPath(new URL(path, import.meta.url))), `${folder}/`]", "packages(fileURLToPath(new URL('.', import.meta.url)), `${folder}/`)"],
    ["import { spawn } from 'node:child_process';", "import { spawn } from 'node:child_process';\nimport { packages } from '../../../tools/site-package/packages.ts';"]],
  'apps/server/src/react/bundle.ts': [["fileURLToPath(new URL('.', import.meta.url))", "fileURLToPath(new URL('./react/', import.meta.url))"]],
  'apps/server/src/types.ts': [["new URL('../site.json', import.meta.url)", "new URL('../tsconfig.json', import.meta.url)"]],
  'apps/server/src/version.ts': [["(JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { version: string }).version", JSON.stringify(version)]],
};

export async function pack(to: string): Promise<string> {
  const work = mkdtempSync(join(tmpdir(), 'wiblet-package-')), out = join(work, 'package'), lib = join(out, 'lib');
  try {
    mkdirSync(lib, { recursive: true });
    const used = new Set<string>(), left = new Set(Object.keys(PLACES));
    const { metafile } = await build({
      absWorkingDir: root, entryPoints: { cli: 'tools/site-package/cli.ts', inside: 'apps/server/src/room/inside.ts', 'bundle-inside': 'apps/server/src/bundle-inside.ts' }, outdir: lib, metafile: true,
      bundle: true, platform: 'node', format: 'esm', target: 'node22', charset: 'utf8', legalComments: 'inline', logLevel: 'warning',
      plugins: [{ name: 'package', setup(b) {
        b.onResolve({ filter: /^[^./]/ }, ({ path, kind }) => kind === 'entry-point' || path.startsWith('node:') ? undefined : { path, external: true, sideEffects: false });
        // A file that nothing is used of stays out, with what it does when it is loaded, such as reading how the database is made.
        b.onResolve({ filter: /^\.\.?\// }, ({ path, resolveDir, kind }) => kind === 'entry-point' ? undefined : { path: join(resolveDir, path), sideEffects: false });
        b.onLoad({ filter: /\.ts$/ }, ({ path }) => {
          const name = path.slice(root.length), places = PLACES[name]; if (!places) return undefined;
          let contents = readFileSync(path, 'utf8'); left.delete(name);
          for (const [was, is] of places) { if (contents.split(was).length !== 2) throw new Error(`${name} doesn’t have this once any more, so tools/site-package/build.mts has to change: ${was}`); contents = contents.replace(was, () => is); }
          return { contents, loader: 'ts' };
        });
      } }],
    });
    if (left.size) throw new Error(`Not in the package any more: ${[...left].join(', ')}. Correct PLACES in tools/site-package/build.mts.`);
    for (const o of Object.values(metafile.outputs)) for (const { path, external } of o.imports) if (external && !path.startsWith('node:')) used.add(path.split('/')[0]!);
    const strange = [...used].filter(name => !NEEDS.includes(name));
    for (const o of Object.values(metafile.outputs)) for (const [name, { bytesInOutput }] of Object.entries(o.inputs)) if (bytesInOutput && /\/(?:database|identity|installation|serve)\.ts$|internal\/persistence/.test(name)) strange.push(name);
    if (strange.length) throw new Error(`The package would need ${strange.join(', ')}, and a site’s developer has no use for that.`);

    // What a page is compiled with, and what an editor reads the types from: the same files.
    copyListed(join(server, 'src/react'), join(lib, 'react'), REACT);
    const settings = json(join(server, 'site.json')), moved = (path: string) => path.replace(/^\.\/src\/react\//, './lib/react/');
    settings.compilerOptions.paths = Object.fromEntries(Object.entries(settings.compilerOptions.paths as { [name: string]: string[] }).map(([name, at]) => [name, at.map(moved)]));
    settings.files = settings.files.map(moved);
    // All that wiblet.ts takes from React’s renderer. Its own types would be a package more for one word.
    writeFileSync(join(lib, 'react/renderer.d.ts'), "// SPDX-License-Identifier: MIT\ndeclare module 'react-dom/server.edge' { export function renderToStaticMarkup(element: unknown): string }\n");
    settings.files.push('./lib/react/renderer.d.ts');
    writeFileSync(join(out, 'tsconfig.json'), `${JSON.stringify(settings, null, 2)}\n`);
    copyListed(tool, lib, ['start.js']); copyListed(root, out, ['LICENSE', 'NOTICE.md']); copyListed(tool, out, ['package.md']); renameSync(join(out, 'package.md'), join(out, 'README.md'));
    // What it leads to isn’t in the package, so it leads to this version of the repository.
    writeFileSync(join(out, 'NOTICE.md'), readFileSync(join(out, 'NOTICE.md'), 'utf8').replace(/\]\((?!https?:|#|LICENSE\))([^)]+)\)/g, (_, to: string) => `](https://github.com/wibletworks/wiblet/blob/v${version}/${to})`));

    // The types of React come inside it, so that they are found whatever put the package there: npm, pnpm or Yarn.
    const own = json(join(server, 'package.json')), all = { ...own.dependencies, ...own.devDependencies } as { [name: string]: string }, inside: { [name: string]: string } = {};
    const bring = (name: string, from: string) => {
      const folder = dirname(realpathSync(createRequire(from).resolve(`${name}/package.json`))), its = json(join(folder, 'package.json')) as { version: string; dependencies?: object };
      if (!INSIDE[name]) throw new Error(`${name} came along with the types of React. Look at its licence, and add it to docs/architecture/33-licensing.md and here.`);
      if (inside[name]) return; inside[name] = its.version;
      copyListed(folder, join(out, 'node_modules', name), INSIDE[name]!);
      for (const more of Object.keys(its.dependencies ?? {})) bring(more, join(folder, 'package.json'));
    };
    bring('@types/react', join(server, 'package.json'));

    let commit = '';
    const git = (...words: string[]) => execFileSync('git', words, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    try { if (!git('status', '--porcelain')) commit = git('rev-parse', 'HEAD'); } catch { /* Not a checkout. */ }
    writeFileSync(join(out, 'package.json'), `${JSON.stringify({
      name: 'wiblet', version, description: 'Preview and check a website for Wiblet while you build it.', license: 'AGPL-3.0-only AND MIT', type: 'module',
      repository: { type: 'git', url: 'git+https://github.com/wibletworks/wiblet.git', directory: 'tools/site-package' }, ...(commit ? { gitHead: commit } : {}),
      engines: { node: '>=22.15' }, bin: { wiblet: 'lib/start.js' }, files: ['lib', 'tsconfig.json', 'NOTICE.md'],
      dependencies: { ...Object.fromEntries(NEEDS.map(name => [name, all[name]!])), ...inside }, bundleDependencies: Object.keys(inside),
    }, null, 2)}\n`);
    mkdirSync(to, { recursive: true });
    const [made] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', resolve(to)], { cwd: out, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })) as { filename: string }[];
    return join(resolve(to), made!.filename);
  } finally { rmSync(work, { recursive: true, force: true }); }
}

if (import.meta.main) console.log(await pack(process.argv[2] ?? join(root, '.wiblet-local/package')));
