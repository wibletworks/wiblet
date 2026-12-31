// Makes the package that `npm create wiblet` runs: one file of JavaScript with nothing to install, the template, and the guide that the rules in AGENTS.md come from.
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'vite'

const here = import.meta.dirname

export async function makePackage(folder: string) {
  await build({
    root: here, configFile: false, logLevel: 'error', publicDir: false, ssr: { noExternal: true },
    build: { ssr: true, outDir: join(folder, 'src'), emptyOutDir: false, target: 'node24', minify: false, rolldownOptions: { input: join(here, 'src/index.ts'), output: { entryFileNames: 'index.js', codeSplitting: false } } },
  })
  chmodSync(join(folder, 'src/index.js'), 0o755)
  for (const name of ['LICENSE', 'README.md']) cpSync(join(here, name), join(folder, name))
  cpSync(join(here, '../wiblet/template'), join(folder, 'template'), { recursive: true })
  mkdirSync(join(folder, 'docs'))
  cpSync(join(here, '../../docs/build-it-for-wiblet.md'), join(folder, 'docs/build-it-for-wiblet.md'))
  const { private: _, ...about } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')) as Record<string, unknown>
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ ...about, bin: { 'create-wiblet': './src/index.js' } }, null, 2))
  return folder
}
