// Reuse the admin document. No server, app routes, installed plugins or real site.
import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function preview() {
  const folder = await mkdtemp(join(tmpdir(), 'wiblet-resend-'));
  const html = await readFile(new URL('../connected/index.html', import.meta.url), 'utf8');
  await build({ entryPoints: [fileURLToPath(new URL('resend-page.tsx', import.meta.url))],
    outfile: join(folder, 'main.js'), bundle: true, format: 'iife', jsx: 'automatic', target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' } });
  await writeFile(join(folder, 'index.html'), html.replaceAll('/workbench/', './').replace('type="module"', 'defer'));
  return folder;
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(join(await preview(), 'index.html'));
