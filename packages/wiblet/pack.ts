// Makes the package that a website installs: the same files as JavaScript with their types, the template and the guides.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const here = import.meta.dirname
const repository = join(here, '../..')

/** The admin is a program of its own, with its own licence, so it packs itself. */
export const packAdmin = (folder: string) => { execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(repository, 'apps/admin/pack.ts'), folder], { stdio: ['ignore', 'ignore', 'inherit'] }); return folder }

export function makePackage(folder: string) {
  mkdirSync(folder, { recursive: true })
  execFileSync(process.execPath, [join(repository, 'node_modules/typescript/bin/tsc'), '-p', join(here, 'tsconfig.json'), '--outDir', join(folder, 'src')], { stdio: ['ignore', 'inherit', 'inherit'] })
  for (const name of readdirSync(join(folder, 'src'))) {
    if (!name.endsWith('.d.ts')) continue
    const file = join(folder, 'src', name)
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll(/(from |import\()(['"]\.\/[\w-]+)\.ts(['"])/g, '$1$2.js$3'))
  }
  cpSync(join(here, 'src/client.d.ts'), join(folder, 'src/client.d.ts'))
  for (const name of ['template', 'LICENSE', 'README.md']) cpSync(join(here, name), join(folder, name), { recursive: true })
  mkdirSync(join(folder, 'docs'))
  for (const name of readdirSync(join(repository, 'docs'))) if (name.endsWith('.md')) cpSync(join(repository, 'docs', name), join(folder, 'docs', name))
  const { private: _, ...about } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')) as Record<string, unknown>
  writeFileSync(join(folder, 'package.json'), JSON.stringify(about, null, 2).replaceAll(/"\.\/src\/([\w-]+)\.ts"/g, '"./src/$1.js"'))
  return folder
}
