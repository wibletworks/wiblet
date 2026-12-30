// Makes the package that a website installs to have an admin on its developers' own computers: the server as JavaScript, and the built screens. It's a program beside the website, under the admin's own licence, and nothing of it is in a live website.
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { build } from 'vite'

const here = import.meta.dirname

export async function makePackage(folder: string) {
  mkdirSync(join(folder, 'src'), { recursive: true })
  // Node won't run TypeScript from inside node_modules.
  for (const name of readdirSync(join(here, 'src'))) writeFileSync(join(folder, 'src', name.replace(/\.ts$/, '.js')), stripTypeScriptTypes(readFileSync(join(here, 'src', name), 'utf8')).replaceAll(/(from |import\()'(\.\/[\w-]+)\.ts'/g, "$1'$2.js'"))
  await build({ root: join(here, 'ui'), logLevel: 'error', build: { outDir: join(folder, 'dist') } })
  // The screens are small and hard to read once they're built, so what they're made from comes along. Its licence asks for that.
  for (const name of ['src', 'ui', 'package.json', 'pack.ts', 'answers.ts']) cpSync(join(here, name), join(folder, 'source', name), { recursive: true })
  for (const name of ['LICENSE', 'README.md']) cpSync(join(here, name), join(folder, name))
  const { private: _, devDependencies: __, dependencies: { wiblet: ___, ...dependencies }, ...about } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')) as { private: true; devDependencies: object; dependencies: Record<string, string> }
  // The website's own copy of Wiblet, so the two always belong together.
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ ...about, exports: { '.': './src/main.js', './package.json': './package.json' }, dependencies, peerDependencies: { wiblet: '*' } }, null, 2))
  return folder
}

if (import.meta.main) await makePackage(process.argv[2]!)
