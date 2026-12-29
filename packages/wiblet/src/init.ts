// Makes a new website from the template, with its own copy of Wiblet.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { slugFrom } from './content.ts'

const here = join(import.meta.dirname, '..')

/** Puts this copy of Wiblet into one file that npm can install. */
export async function packWiblet(file: string) {
  const work = mkdtempSync(join(tmpdir(), 'wiblet-pack-'))
  try {
    // In Wiblet's own repository it's TypeScript, which Node won't run from inside node_modules, so that has to be built first.
    const make = join(here, 'pack.ts')
    const ready = existsSync(make) ? (await import(make) as { makePackage: (folder: string) => string }).makePackage(join(work, 'package')) : here
    const [name] = JSON.parse(execFileSync('npm', ['pack', ready, '--json', '--ignore-scripts', '--pack-destination', work], { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' })) as { filename: string }[]
    cpSync(join(work, name!.filename), file)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export async function init(folder: string) {
  if (existsSync(folder) && readdirSync(folder).length) throw new Error(`${folder} already has something in it. Choose a new folder.`)
  mkdirSync(folder, { recursive: true })
  cpSync(join(here, 'template'), folder, { recursive: true })
  // npm leaves a real .gitignore out of a package.
  renameSync(join(folder, 'gitignore'), join(folder, '.gitignore'))
  const file = join(folder, 'package.json')
  writeFileSync(file, readFileSync(file, 'utf8').replace('"my-website"', JSON.stringify(slugFrom(basename(folder)) || 'my-website')))
  await packWiblet(join(folder, 'wiblet.tgz'))
}

/** Gives a website that init made this copy of Wiblet, in place of the one it has. */
export async function update(folder: string) {
  if (!existsSync(join(folder, 'wiblet.tgz'))) throw new Error(`The website in ${folder} has no wiblet.tgz, so it has no copy of Wiblet to update.`)
  await packWiblet(join(folder, 'wiblet.tgz'))
  // Naming the file has npm look at it again, though it's called what it was.
  execFileSync('npm', ['install', './wiblet.tgz'], { cwd: folder, stdio: 'inherit', shell: process.platform === 'win32' })
}
