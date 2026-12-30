// A website in a folder of its own, made with the wiblet command, with nothing from this repository around it.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { addPackages, install, startAlone } from './install.ts'

const root = join(import.meta.dirname, '..')
const cli = join(root, 'packages/wiblet/src/cli.ts')

test('a new website runs, checks, builds and is edited in Wiblet from its own folder', async (t) => {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-folder-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const folder = join(place, 'my-café')
  execFileSync(process.execPath, [cli, 'init', folder])
  assert.equal(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).name, 'my-cafe')
  assert.ok(existsSync(join(folder, '.gitignore')))
  const again = spawnSync(process.execPath, [cli, 'init', folder], { encoding: 'utf8' })
  assert.deepEqual([again.status, /already has something in it/.test(again.stderr)], [1, true])

  const packages = join(folder, 'node_modules')
  addPackages(folder)
  assert.ok(!readdirSync(join(packages, 'wiblet/src')).some((name) => /(?<!\.d)\.ts$/.test(name)), 'Node won’t run TypeScript from in there')

  // A field that doesn't exist is found before the website is built.
  const check = () => spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc')], { cwd: folder, encoding: 'utf8' })
  assert.equal(check().stdout, '')
  const page = join(folder, 'src/pages/home.tsx')
  const code = readFileSync(page, 'utf8')
  writeFileSync(page, code.replace('{content.heading}', '{content.headline}'))
  assert.match(check().stdout, /Property 'headline' does not exist/)
  writeFileSync(page, code)

  const own = join(packages, 'wiblet/src/cli.js')
  const website = await startAlone(t, [own, 'dev'], { WIBLET_SITE_PORT: '0' }, folder)
  const visit = async () => { const response = await fetch(website.url); return `${response.status} ${await response.text()}` }
  // The person building it sees the page, and that nobody else does.
  assert.match(await visit(), /^200 .*Your website is running.*"state":"not_published"/s)

  const it = await install(t)
  await it.admin.stop()
  it.admin = await it.openAdmin(website.url, join(place, 'admin.db'), JSON.parse(readFileSync(join(folder, '.wiblet/keys.json'), 'utf8')).site)
  assert.equal((await it.call('save_draft', { page: 'home', revision: 0, changes: { heading: 'Edited in Wiblet' } })).status, 200)
  assert.equal((await it.call('publish_page', { page: 'home', revision: 1 })).status, 200)
  // The person building it may see the draft for a moment longer.
  let live = await visit()
  for (let tries = 0; tries < 100 && !live.includes('"state":"live"'); tries++) { await new Promise((done) => setTimeout(done, 30)); live = await visit() }
  assert.match(live, /^200 .*<h1[^>]*>Edited in Wiblet<\/h1>.*"state":"live"/s)

  execFileSync(process.execPath, [own, 'build'], { cwd: folder })
  assert.deepEqual(readdirSync(join(folder, 'dist')).sort(), ['package.json', 'public', 'server.js'])
  // Nothing of the local preview goes with it.
  for (const name of readdirSync(join(folder, 'dist'), { recursive: true, withFileTypes: true })) if (name.isFile()) assert.doesNotMatch(readFileSync(join(name.parentPath, name.name), 'utf8'), /data-wiblet-code|wiblet:changed|wiblet:work|wiblet-preview|wiblet-page/, name.name)
  // Trying the build says what it leaves out of .env, and never what's in it. The terminal's own are set.
  writeFileSync(join(folder, '.env'), '# Mine\nMAIL_KEY="re_secret"\nSHOP_KEY=also_secret\nPATH=/nowhere\nMAIL: topsecret=1\npostgres://me:hunter_secret@host/db?a=b\nPEM_KEY=-----BEGIN\nMIIsecret9PQ==\n')
  const tried = await startAlone(t, [own, 'start'], { WIBLET_SITE_PORT: '0' }, folder)
  assert.match(tried.said(), /npm start doesn’t read it, so these aren’t set: MAIL_KEY, PEM_KEY, SHOP_KEY\./)
  assert.doesNotMatch(tried.said(), /secret|nowhere/)
  // It doesn't follow the code, so once that's newer, people and agents hear that it isn't running it.
  await it.admin.stop()
  it.admin = await it.openAdmin(tried.url, join(place, 'admin.db'), JSON.parse(readFileSync(join(folder, '.wiblet/keys.json'), 'utf8')).site)
  assert.equal((await it.call('list_pages')).body.website.older, undefined)
  writeFileSync(join(folder, 'src/new.tsx'), '')
  let seen = (await it.call('list_pages')).body.website
  for (let tries = 0; tries < 60 && !seen.older; tries++) { await new Promise((done) => setTimeout(done, 100)); seen = (await it.call('list_pages')).body.website }
  assert.match(seen.older, /running a build from before its code last changed/)
  assert.match((await it.call('list_entries', { collection: 'gigs' })).body.message, /no collection with the id "gigs".*run it again/)
  await tried.stop()
  const told = await startAlone(t, ['--env-file=.env', own, 'start'], { WIBLET_SITE_PORT: '0' }, folder)
  assert.doesNotMatch(told.said(), /\.env/)
  // It can make another website too, from the copy it was given.
  execFileSync(process.execPath, [own, 'init', join(place, 'second')])
  assert.ok(existsSync(join(place, 'second/wiblet.tgz')))
})

test('the command says what it needs', () => {
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8' })
  assert.match(run('dev').stderr, /no src\/site\.tsx/)
  assert.match(run('init').stderr, /Say which folder/)
  assert.deepEqual([run('help').status, run('deploi').status], [0, 1])
})
