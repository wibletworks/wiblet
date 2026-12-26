import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.argv[2];
if (!out || process.argv.length !== 3) throw Error('Supply one new SDK directory.');
await mkdir(out, { mode: 0o700 });
// Ship the same dependency-free contract implementation, with only local imports.
execFileSync('tsc', ['--noCheck', '--rewriteRelativeImportExtensions', '--target', 'es2022',
  '--module', 'nodenext', '--outDir', out, join(here, '../../internal/plugin/validate.mts')], { stdio: 'inherit' });
// Compile the host's native page validator without shipping the application.
execFileSync('tsc', ['--noCheck', '--target', 'es2022', '--module', 'esnext', '--outDir', out,
  join(here, '../../apps/admin/src/plugin-pages.ts')], { stdio: 'inherit' });
for (const name of ['index.mjs', 'registration.mjs', 'project', 'plan.mjs', 'stage.mjs', 'index.d.mts', 'inputs.mjs', 'README.md', 'example.mjs', 'template']) {
  await cp(join(here, name), join(out, name), { recursive: true });
}
await copyFile(join(here, '../../LICENSE'), join(out, 'LICENSE'));
await writeFile(join(out, 'package.json'), JSON.stringify({
  name: '@wiblet/plugin-kit', version: '0.4.0', private: true, type: 'module',
  license: 'AGPL-3.0-only', engines: { node: '24.x' }, exports: './index.mjs'
}, null, 2) + '\n');
