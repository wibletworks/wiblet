// Makes the private package: the plugin kit as it stands, this command, and the
// Workbench's plugin screen. It needs the workspace installed, and no network.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)), root = join(here, '../..'), admin = join(root, 'apps/admin');
const out = process.argv[2];
if (!out || process.argv.length !== 3) throw Error('Name one new folder.');
mkdirSync(out, { mode: 0o700 });
// The compiler that the workspace pins, not whichever one is on the path.
execFileSync(process.execPath, [join(root, 'tools/plugin-sdk/build.mjs'), join(out, 'kit')], { stdio: 'inherit',
  env: { ...process.env, PATH: join(root, 'apps/server/node_modules/.bin') + delimiter + process.env.PATH } });
const { build } = createRequire(join(admin, 'package.json'))('esbuild');
mkdirSync(join(out, 'screen'));
// The brand artwork has no licence to hand on, so the preview draws without it.
const plain = { name: 'without-brand', setup(b) {
  b.onResolve({ filter: /\/brand\.tsx$/ }, () => ({ path: 'brand', namespace: 'plain' }));
  b.onLoad({ filter: /.*/, namespace: 'plain' }, () => ({ contents: 'const none = () => null; export { none as Mark, none as Lockup, none as Spot, none as Worker }; export const SPOTS = {}, CREW = {}, WORKERS = {};' }));
} };
await build({ entryPoints: [join(here, 'screen.tsx')], outfile: join(out, 'screen/screen.js'), bundle: true, minify: true, jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'inline', plugins: [plain], nodePaths: [join(admin, 'node_modules')] });
writeFileSync(join(out, 'screen/screen.css'), ['src/ui/admin', 'connected/connected', 'connected/site', 'connected/entries']
  .map(path => readFileSync(join(admin, path + '.css'), 'utf8')).join('\n'));
for (const name of ['cli.mjs', 'workspace.mjs', 'hints.mjs', 'preview.mjs', 'README.md']) copyFileSync(join(here, name), join(out, name));
for (const name of ['LICENSE', 'NOTICE.md']) copyFileSync(join(root, name), join(out, name));
writeFileSync(join(out, 'package.json'), JSON.stringify({ name: '@wiblet/plugin-author', version: '0.1.0', private: true, type: 'module',
  license: 'AGPL-3.0-only', engines: { node: '24.x' }, bin: { 'wiblet-plugin': './cli.mjs' } }, null, 2) + '\n');
