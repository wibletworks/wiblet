// Fills a clone of the starter's repository with what `npm create wiblet` makes, so the two are always the same files. It never commits or pushes.
//   npm run starter -- ../wiblet-starter 0.1.0
// That version has to be on npm. Without one, the website gets this copy of Wiblet, as `wiblet init` gives it.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { init } from '../packages/wiblet/src/init.ts'
import { makeWebsite } from '../packages/wiblet/src/new.ts'

const stop = (message: string): never => { console.error(message); process.exit(1) }
const [given, version] = process.argv.slice(2)
if (!given || (version && !/^\d+\.\d+\.\d+$/.test(version))) stop('Say where the clone of the starter’s repository is, and which version of Wiblet it gets from npm, such as: npm run starter -- ../wiblet-starter 0.1.0')
const clone = resolve(process.env.INIT_CWD ?? '.', given!)
if (!existsSync(join(clone, '.git'))) stop(`${clone} isn’t the top of a git repository.`)
const git = (folder: string, ...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim()
if (git(clone, 'status', '--porcelain')) stop(`${clone} has changes that aren’t committed. Everything in it is about to be replaced, so commit or remove those first.`)

const root = join(import.meta.dirname, '..')
const work = mkdtempSync(join(tmpdir(), 'wiblet-starter-'))
try {
  const made = join(work, 'my-website')
  if (version) makeWebsite({ folder: made, template: join(root, 'packages/wiblet/template'), guides: join(root, 'docs'), version })
  else await init(made)
  // So that everyone who clones it gets the packages that it was tried with.
  execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: made, stdio: ['ignore', 'ignore', 'inherit'] })
  for (const file of git(clone, 'ls-files', '-z').split('\0').filter(Boolean)) rmSync(join(clone, file), { force: true })
  cpSync(made, clone, { recursive: true })
} finally {
  rmSync(work, { recursive: true, force: true })
}
const changed = git(clone, 'status', '--short')
const commit = `${git(root, 'rev-parse', '--short', 'HEAD')}${git(root, 'status', '--porcelain') ? ', with changes that aren’t committed' : ''}`
console.log(changed ? `${changed}\n\nLook it over, then commit and push it from ${clone}. It’s from Wiblet ${commit}.` : 'Nothing has changed.')
