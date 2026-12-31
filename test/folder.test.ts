// A website in a folder of its own, made with the wiblet command, with nothing from this repository around it.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openSecrets } from 'wiblet/secrets'
import { addPackages, freePort, install, startAlone } from './install.ts'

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
  await told.stop()
  // One that's set in the admin is there without the file.
  openSecrets({ data: join(folder, '.wiblet'), key: JSON.parse(readFileSync(join(folder, '.wiblet/keys.json'), 'utf8')).site, env: {} }).prepare('MAIL_KEY', 'sealed_secret', 'You')()
  const kept = await startAlone(t, [own, 'start'], { WIBLET_SITE_PORT: '0' }, folder)
  assert.match(kept.said(), /so these aren’t set: PEM_KEY, SHOP_KEY\./)
  assert.match(kept.said(), /MAIL_KEY is set in the admin and in \.env\. npm start uses the admin’s/)
  assert.doesNotMatch(kept.said(), /_secret/)
  // It can make another website too, from the copy it was given.
  execFileSync(process.execPath, [own, 'init', join(place, 'second')])
  assert.ok(existsSync(join(place, 'second/wiblet.tgz')))
})

test('a website brings an admin of its own, which works only with the website beside it', async (t) => {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-own-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const folder = join(place, 'mine')
  execFileSync(process.execPath, [cli, 'init', folder])
  addPackages(folder, true)
  const inside = join(folder, 'node_modules/@wiblet/admin')
  const about = JSON.parse(readFileSync(join(inside, 'package.json'), 'utf8'))
  assert.deepEqual([about.license, about.peerDependencies, about.private, existsSync(join(inside, 'LICENSE'))], ['AGPL-3.0-only', { wiblet: '*' }, undefined, true])
  // Everything that its code asks for is in its list, or a website without Wiblet's repository around it wouldn't have it.
  for (const name of readdirSync(join(inside, 'src'))) for (const [, from] of readFileSync(join(inside, 'src', name), 'utf8').matchAll(/^(?:import|export) .* from '([^'.][^']*)'/gm)) {
    if (from!.startsWith('node:')) continue
    const asked = from!.split('/').slice(0, from!.startsWith('@') ? 2 : 1).join('/')
    assert.ok(asked === 'wiblet' || about.dependencies[asked], `${name} asks for ${asked}`)
  }

  const own = join(folder, 'node_modules/wiblet/src/cli.js')
  const [site, admin] = [String(await freePort()), String(await freePort())]
  // A terminal that was set up for a real server changes nothing here.
  const env = { WIBLET_SITE_PORT: site, WIBLET_ADMIN_PORT: admin, WIBLET_SITE_URL: 'https://www.example.com', WIBLET_ADDRESS: 'https://admin.example.com', WIBLET_ADMIN_DATA: '/nowhere', WIBLET_DATABASE_URL: 'postgres://nobody@localhost:1/real', WIBLET_TOKEN: 'a-real-servers', HOST: '0.0.0.0', PGSSLMODE: 'require' }
  const both = await startAlone(t, [own, 'dev'], env, folder)
  for (let tries = 0; tries < 200 && !(both.said().includes(`:${site}`) && both.said().includes(`:${admin}`)); tries++) await new Promise((done) => setTimeout(done, 50))
  const call = async (name: string, input: unknown = {}) => (await fetch(`http://localhost:${admin}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json() as Promise<any>
  const { website, pages } = await call('list_pages')
  assert.deepEqual([website.url, website.folder, pages[0].id], [`http://localhost:${site}`, folder, 'home'])
  assert.match(await (await fetch(`http://localhost:${admin}/`)).text(), /<title>Wiblet<\/title>/)
  assert.match(JSON.stringify(await call('read_guide', { name: 'building-a-website' })), /What stays on your computer/)

  // A plugin's screen is there as soon as its code is, with nothing committed.
  const code = join(folder, 'src/site.tsx')
  writeFileSync(code, `import { defineForm, forms } from 'wiblet/forms'\n${readFileSync(code, 'utf8').replace('pages: { home },', 'pages: { home },\n  plugins: [forms({ forms: { contact: defineForm({ title: "Contact", fields: { name: { kind: "text", label: "Name" } } }) } })],')}`)
  let plugins: { name: string }[] = []
  for (let tries = 0; tries < 100 && !plugins.length; tries++) { await new Promise((done) => setTimeout(done, 100)); ({ plugins } = await call('list_pages')) }
  assert.deepEqual(plugins.map(({ name }) => name), ['forms'])

  // Entries from a file come here too, though the website belongs to a Wiblet on a server.
  writeFileSync(join(folder, 'gear.json'), JSON.stringify({ collection: 'gear', entries: [{ slug: 'sm58', content: { name: 'Shure SM58' } }] }))
  writeFileSync(join(folder, 'package.json'), readFileSync(join(folder, 'package.json'), 'utf8').replace('"version"', '"wiblet": { "address": "https://admin.example.com" }, "version"'))
  const imported = spawnSync(process.execPath, [own, 'import', 'gear.json'], { cwd: folder, env: { PATH: process.env.PATH, ...env, BROWSER: 'none' }, encoding: 'utf8', timeout: 20000 })
  assert.match(imported.stderr, /no collection.*gear/i)
  const { stderr } = spawnSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'import', join(folder, 'gear.json')], { cwd: join(root, 'test/example'), env: { PATH: process.env.PATH, WIBLET_ADMIN_PORT: admin, BROWSER: 'none' }, encoding: 'utf8', timeout: 20000 })
  assert.match(stderr, /belongs to another website, in .*mine/)
  // What plugins keep goes in the database here, and not in one that the terminal names.
  assert.deepEqual((await call('use_plugin', { plugin: 'forms', tool: 'list_answers', input: { form: 'contact' } })).answers, [])
  const taken = spawnSync(process.execPath, [own, 'dev'], { cwd: folder, env: { PATH: process.env.PATH, ...env, WIBLET_SITE_PORT: String(await freePort()) }, encoding: 'utf8', timeout: 20000 })
  assert.match(taken.stderr, /another Wiblet admin is already using port/)
  await both.stop()

  const alone = await startAlone(t, [own, 'dev', '--no-admin'], env, folder)
  assert.doesNotMatch(alone.said(), /Admin/)
})

test('the command says what it needs', () => {
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8' })
  assert.match(run('dev').stderr, /no src\/site\.tsx/)
  assert.match(run('init').stderr, /Say which folder/)
  assert.deepEqual([run('help').status, run('deploi').status], [0, 1])
})
