// npm create wiblet, from the packages that would go to npm. Nothing here needs the network, and nothing is published.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { parseAst } from 'vite'
import { release } from '../scripts/release.ts'
import { addPackages, startAlone } from './install.ts'

const root = join(import.meta.dirname, '..')
const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-create-')))
after(() => rmSync(place, { recursive: true, force: true }))
/** Each package as npm would put it on someone's computer. */
const open = (file: string, folder: string) => { mkdirSync(folder, { recursive: true }); execFileSync('tar', ['xzf', file, '-C', folder, '--strip-components', '1']); return folder }
const about = (folder: string) => JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
const filesIn = (folder: string) => Object.fromEntries((readdirSync(folder, { recursive: true }) as string[]).filter((name) => statSync(join(folder, name)).isFile()).sort().map((name) => [name.replaceAll('\\', '/'), readFileSync(join(folder, name), 'latin1')]))

let made: Awaited<ReturnType<typeof release>>
let command = ''
const create = (...args: string[]) => spawnSync(process.execPath, [command, ...args], { cwd: place, encoding: 'utf8' })
before(async () => {
  made = await release('7.8.9', join(place, 'release'))
  command = join(open(made[2]!.file, join(place, 'create-wiblet')), 'src/index.js')
})

test('three packages go to npm, in the order that they need each other, each with its licence', () => {
  assert.deepEqual(made.map(({ name }) => name), ['@wibletworks/wiblet', '@wibletworks/admin', 'create-wiblet'])
  const [wiblet, admin, starter] = made.map(({ file }, index) => open(file, join(place, `opened-${index}`)))
  assert.deepEqual([wiblet!, admin!, starter!].map((one) => { const { version, license, private: hidden } = about(one); return [version, license, hidden, existsSync(join(one, 'LICENSE'))] }), [['7.8.9', 'MIT', undefined, true], ['7.8.9', 'AGPL-3.0-only', undefined, true], ['7.8.9', 'MIT', undefined, true]])
  assert.ok(existsSync(join(admin!, 'source/src/main.ts')), 'its licence asks for the source')
  for (const one of [wiblet!, admin!, starter!]) {
    const { description, publishConfig, devDependencies } = about(one)
    assert.deepEqual([!!description, publishConfig, devDependencies], [true, { access: 'public' }, undefined])
    // Nothing goes along that isn't meant to, such as somebody's settings, or a file with a secret.
    const files = filesIn(one)
    for (const name of Object.keys(files)) assert.match(name, /^(LICENSE|README\.md|package\.json|(docs|src|template|dist|source)\/.+\.(md|json|js|ts|tsx|css|html|svg|woff2|txt)|template\/gitignore)$/, name)
    // Whichever Node made them, what comes out is JavaScript.
    for (const name of Object.keys(files)) if (name.endsWith('.js')) assert.doesNotThrow(() => parseAst(files[name]!), name)
  }
  assert.deepEqual([about(starter!).dependencies, about(starter!).bin], [undefined, { 'create-wiblet': './src/index.js' }])
  // Somebody else's code would bring a licence of its own.
  assert.deepEqual([...readFileSync(command, 'utf8').matchAll(/^import .* from "(.+)";$/gm)].map(([, from]) => from!).filter((from) => !from.startsWith('node:')), [])
  assert.ok(statSync(command).size < 20_000, 'so it’s only ours')
})

test('it makes the same website as wiblet init, with Wiblet from npm', () => {
  const said = create('made')
  assert.equal(said.status, 0, said.stderr)
  assert.match(said.stdout, /cd made\n {2}npm install\n {2}npm run dev/)
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', join(place, 'init/made')])
  const { 'wiblet.tgz': _, 'wiblet-admin.tgz': __, ...theirs } = filesIn(join(place, 'init/made'))
  const ours = filesIn(join(place, 'made'))
  assert.deepEqual(Object.keys(ours), Object.keys(theirs))
  assert.deepEqual(Object.keys(ours).filter((name) => ours[name] !== theirs[name]), ['LICENSES.md', 'README.md', 'package.json'])
  const { dependencies, devDependencies } = about(join(place, 'made'))
  assert.deepEqual([dependencies.wiblet, devDependencies['@wiblet/admin']], ['npm:@wibletworks/wiblet@^7.8.9', 'npm:@wibletworks/admin@^7.8.9'])
  for (const name of Object.keys(ours)) assert.ok(!ours[name]!.includes('.tgz') || name === '.gitignore', `${name} has nothing about files that aren’t there`)
})

test('the website has the name and the address that it’s given, and runs', async (t) => {
  const said = create('Jo’s site', '--name', 'Jo\'s \\ "café"', '--admin', 'admin.example.com')
  assert.equal(said.status, 0, said.stderr)
  assert.match(said.stdout, /cd "Jo’s site"[^]*let this computer in at admin\.example\.com/)
  const folder = join(place, 'Jo’s site')
  assert.deepEqual([about(folder).name, about(folder).wiblet.address], ['jos-site', 'https://admin.example.com'])
  open(made[0]!.file, join(folder, 'node_modules/wiblet'))
  addPackages(folder)
  assert.equal(spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc')], { cwd: folder, encoding: 'utf8' }).stdout, '')
  const website = await startAlone(t, [join(folder, 'node_modules/wiblet/src/cli.js'), 'dev', '--no-admin'], { WIBLET_SITE_PORT: '0', WIBLET_TOKEN: 'none' }, folder)
  assert.match(await (await fetch(website.url)).text(), /<title[^>]*>Jo(?:&#x27;|')s \\ &quot;café&quot;<\/title>/)
})

test('it says what’s wrong, and leaves what’s there alone', () => {
  const wrong = (...args: string[]) => { const { status, stderr } = create(...args); return `${status} ${stderr.trim()}` }
  create('twice')
  assert.match(wrong('twice'), /^1 .*already has something in it\. Choose a new folder\.$/)
  assert.match(wrong('one', 'two'), /^1 Give one folder\..*"one two"/)
  assert.match(wrong('other', '--admin', 'http://admin.example.com'), /^1 That address has to start with https/)
  assert.match(wrong('other', '--colour', 'red'), /^1 Unknown option/)
  assert.ok(!existsSync(join(place, 'other')))
  assert.match(create('--help').stdout, /Usage: npm create wiblet/)
})
