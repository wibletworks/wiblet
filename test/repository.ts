// A website's code in a git repository, for the tests that build it from there.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { buildSite } from 'wiblet/build'
import { addPackages } from './install.ts'

const root = join(import.meta.dirname, '..')

/** A website's repository, and a folder for a server that can build it without the network. */
export function repository(t: TestContext) {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-deploy-')))
  t.after(() => rmSync(place, { recursive: true, force: true, maxRetries: 5 }))
  const folder = join(place, 'website')
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  // The packages are above both the repository and where it's built, so npm has none to get.
  addPackages(folder)
  renameSync(join(folder, 'node_modules'), join(place, 'node_modules'))
  const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'website', version: '1.0.0', private: true, type: 'module', scripts: { build: `node ${join(place, 'node_modules/wiblet/src/cli.js')} build` } }))
  writeFileSync(join(folder, 'package-lock.json'), JSON.stringify({ name: 'website', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'website', version: '1.0.0' } } }))
  assert.ok(about.dependencies.wiblet)
  rmSync(join(folder, 'wiblet.tgz'))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', ...args], { cwd: folder, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  const home = join(folder, 'src/pages/home.tsx')
  const code = readFileSync(home, 'utf8')
  return { place, folder, git, code, commit(message: string, change = (one: string) => one) { writeFileSync(home, change(code)); git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', message); return git('rev-parse', 'HEAD') } }
}

/** What a website puts in its site to ask for two settings. */
export const NEEDS = `settings: { SHOP_KEY: { label: 'the shop’s key' }, SHOP_NAME: { label: 'what the shop is called', optional: true, public: true } },\n  `
/** A page that does something else with each kind of value. */
export const usesIt = (code: string) => code.replace('<h1>{content.heading}</h1>', `<h1>{shop()}</h1>`).replace('export default', `function shop() {
  const { SHOP_KEY: key, SHOP_NAME: name } = process.env
  if (key?.startsWith('log')) console.log('My key is ' + key)
  if (key?.startsWith('bad')) throw new Error('The shop said no to ' + key)
  if (key?.startsWith('show')) return key
  return (name ?? 'A shop') + (key ? ' with a key of ' + key.length : ' with no key')
}
export default`)

/** A website that asks for them, built and packed. */
export async function packShop(place: string, more = (code: string) => code) {
  const site = join(place, 'site')
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', site])
  addPackages(site)
  for (const [file, change] of [['src/pages/home.tsx', (code: string) => more(usesIt(code))], ['src/site.tsx', (code: string) => code.replace('pages: { home }', `${NEEDS}pages: { home }`)]] as const) writeFileSync(join(site, file), change(readFileSync(join(site, file), 'utf8')))
  const out = await buildSite({ root: site, out: join(place, 'out') })
  return new Uint8Array(execFileSync('tar', ['-czf', '-', '-C', out, '.'], { maxBuffer: 100_000_000 }))
}
