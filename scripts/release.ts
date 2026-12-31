// Makes the three packages for npm as files, all with the same version. It never publishes them: it says how.
//   npm run release -- 0.1.0
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { makePackage as packStarter } from '../packages/create-wiblet/pack.ts'
import { makePackage, packAdmin } from '../packages/wiblet/pack.ts'
import { ON_NPM } from '../packages/wiblet/src/new.ts'

const root = join(import.meta.dirname, '..')

/** Puts the packages in a folder, in the order that they have to be published. */
export async function release(version: string, out: string) {
  const work = mkdtempSync(join(tmpdir(), 'wiblet-release-'))
  mkdirSync(out, { recursive: true })
  try {
    const packages: [string, string][] = [[ON_NPM.wiblet, makePackage(join(work, 'wiblet'))], [ON_NPM['@wiblet/admin'], packAdmin(join(work, 'admin'))], ['create-wiblet', await packStarter(join(work, 'create'))]]
    return packages.map(([name, folder]) => {
      const file = join(folder, 'package.json')
      const { devDependencies: _, ...about } = JSON.parse(readFileSync(file, 'utf8')) as { devDependencies?: object }
      // Without access, npm would try to keep the ones with an @ private.
      writeFileSync(file, `${JSON.stringify({ ...about, name, version, publishConfig: { access: 'public' } }, null, 2)}\n`)
      const [made] = JSON.parse(execFileSync('npm', ['pack', folder, '--json', '--ignore-scripts', '--pack-destination', out], { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) as { filename: string; size: number }[]
      return { name, file: join(out, made!.filename), size: made!.size }
    })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const stop = (message: string): never => { console.error(message); process.exit(1) }
  const [version = '', folder = 'release'] = process.argv.slice(2)
  if (!/^\d+\.\d+\.\d+$/.test(version) || version.startsWith('0.0.')) stop('Say which version, such as: npm run release -- 0.1.0\nIt has to be above 0.0.1, which create-wiblet has on npm already.')
  if (execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim()) stop('There are changes that aren’t committed. Commit them first, so it’s clear which code each version has.')
  const out = resolve(process.env.INIT_CWD ?? '.', folder)
  if (existsSync(out) && readdirSync(out).length) stop(`${out} already has something in it. Empty it, or name another folder after the version.`)
  const made = await release(version, out)
  const at = (file: string) => { const near = relative(process.env.INIT_CWD ?? '.', file); return near.startsWith('..') ? file : `./${near}` }
  console.log(`Made ${made.length} packages. Nothing is on npm yet.\n\nPublishing can’t be taken back, and everyone can then read what’s inside. To do it, in this order:\n\n${made.map(({ file }) => `  npm publish ${at(file)}`).join('\n')}\n\nThen this works for anyone:  npm create wiblet@latest\n\nThe starter’s repository can have it too:  npm run starter -- <a clone of it> ${version}`)
}
