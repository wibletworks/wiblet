import { execFileSync } from 'node:child_process';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.argv[2];
if (!out || process.argv.length !== 3) throw Error('Supply one new kit directory.');
// Kit 0.4.0 is built by its own script and stays byte for byte. This one adds files beside it.
execFileSync(process.execPath, [join(here, '../plugin-sdk/build.mjs'), out], { stdio: 'inherit' });
for (const name of ['kit.mjs', 'kit.d.mts', 'describe.mjs', 'pages.mjs']) await copyFile(join(here, name), join(out, name));
await copyFile(join(here, 'README.md'), join(out, 'PAGES.md'));
const file = join(out, 'package.json');
const manifest = { ...JSON.parse(await readFile(file, 'utf8')), version: '0.5.0', exports: './kit.mjs' };
await writeFile(file, JSON.stringify(manifest, null, 2) + '\n');
