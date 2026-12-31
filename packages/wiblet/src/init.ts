// Makes a new website from the template, with its own copy of Wiblet.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { slugFrom } from './content.ts'
import { writeRules } from './rules.ts'

const here = join(import.meta.dirname, '..')
/** The guides, which are beside the packages in Wiblet's own repository. */
const guides = [join(here, 'docs'), join(here, '../../docs')].find((folder) => existsSync(folder))!

/** The website's own copies of Wiblet, as files that npm can install. The admin is only for its developers' computers. */
const [WIBLET, ADMIN] = ['wiblet.tgz', 'wiblet-admin.tgz']
interface Pack { makePackage: (folder: string) => string; packAdmin: (folder: string) => string }

/** Puts this copy of Wiblet into a website's folder, and the admin that goes with it if there's one here. */
async function packInto(folder: string) {
  const work = mkdtempSync(join(tmpdir(), 'wiblet-pack-'))
  try {
    // In Wiblet's own repository it's TypeScript, which Node won't run from inside node_modules, so that has to be built first.
    const make = existsSync(join(here, 'pack.ts')) ? await import(join(here, 'pack.ts')) as Pack : undefined
    const parts: [string, string | undefined][] = [[WIBLET, make ? make.makePackage(join(work, 'package')) : here], [ADMIN, make ? make.packAdmin(join(work, 'admin')) : adminIn(here)]]
    for (const [file, from] of parts) {
      if (!from) continue
      const [made] = JSON.parse(execFileSync('npm', ['pack', from, '--json', '--ignore-scripts', '--pack-destination', work], { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' })) as { filename: string }[]
      cpSync(join(work, made!.filename), join(folder, file))
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** Where the admin is, for a folder that has it among its packages. */
export function adminIn(folder: string) {
  try {
    const found = dirname(createRequire(join(folder, 'package.json')).resolve('@wiblet/admin/package.json'))
    // In Wiblet's own repository that's the code it's made from, which only runs from there.
    return existsSync(join(found, 'src/main.js')) ? found : undefined
  } catch { return undefined }
}

export async function init(folder: string) {
  if (existsSync(folder) && readdirSync(folder).length) throw new Error(`${folder} already has something in it. Choose a new folder.`)
  mkdirSync(folder, { recursive: true })
  cpSync(join(here, 'template'), folder, { recursive: true })
  // npm leaves a real .gitignore out of a package.
  renameSync(join(folder, 'gitignore'), join(folder, '.gitignore'))
  writeRules(folder, guides)
  const file = join(folder, 'package.json')
  await packInto(folder)
  const about = readFileSync(file, 'utf8').replace('"my-website"', JSON.stringify(slugFrom(basename(folder)) || 'my-website'))
  writeFileSync(file, existsSync(join(folder, ADMIN)) ? about : about.replace(/\n.*"@wiblet\/admin".*/, ''))
}

/** Gives the website that this copy of Wiblet is in its rules, such as after someone put a newer one there by hand. */
export const updateRules = (folder: string) => writeRules(folder, guides)

/** Gives a website that init made this copy of Wiblet, in place of the one it has. */
export async function update(folder: string) {
  if (!existsSync(join(folder, WIBLET))) throw new Error(`The website in ${folder} has no ${WIBLET}, so it has no copy of Wiblet to update.`)
  await packInto(folder)
  if (writeRules(folder, guides)) console.log('Changed Wiblet’s part of AGENTS.md. The rest of it is as it was.')
  const files = [WIBLET, ADMIN].filter((name) => existsSync(join(folder, name)))
  const file = join(folder, 'package.json')
  const about = JSON.parse(readFileSync(file, 'utf8')) as { devDependencies?: Record<string, string> }
  // A website from before it had an admin of its own.
  if (files.includes(ADMIN) && !about.devDependencies?.['@wiblet/admin']) writeFileSync(file, `${JSON.stringify({ ...about, devDependencies: { ...about.devDependencies, '@wiblet/admin': `file:${ADMIN}` } }, null, 2)}\n`)
  // Naming the files has npm look at them again, though they're called what they were. It has to be both at once, or it wants the old one of the other.
  execFileSync('npm', ['install', ...files.map((name) => `./${name}`)], { cwd: folder, stdio: 'inherit', shell: process.platform === 'win32' })
}
