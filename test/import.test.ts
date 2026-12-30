// Many entries at once, over the admin's operations and from the command line.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import sharp from 'sharp'
import { install, keys } from './install.ts'

const cli = join(import.meta.dirname, '../packages/wiblet/src/cli.ts')
const place = (t: TestContext) => { const folder = mkdtempSync(join(tmpdir(), 'wiblet-import-')); t.after(() => rmSync(folder, { recursive: true, force: true })); return folder }
const photo = (background: string) => sharp({ create: { width: 900, height: 600, channels: 3, background } }).jpeg().toBuffer()

test('many entries are saved together or not at all, and saving them again changes nothing', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const gig = (slug: string, content: object) => ({ slug, content })
  const save = (entries: object[], more: object = {}, headers = {}) => it.call('save_entries', { collection: 'gigs', entries, ...more }, headers)
  const list = async () => (await it.call('list_entries', { collection: 'gigs' })).body.entries.map(({ id, title, state }: any) => [id, title, state])
  await it.call('create_entry', { collection: 'gigs', title: 'Gone' })
  await it.call('delete_entry', { entry: 'gigs/gone' })

  // Everything that's wrong comes back at once, each with its entry and field.
  const wrong = await save([gig('good', { title: 'Good' }), gig('Not good', { title: 'A' }), gig('twice', { title: 'B' }), gig('twice', { title: 'C' }), gig('gone', { title: 'D' }), gig('no-title', { price: 5 }), gig('odd', { title: 'E', price: '5', colour: 'red' }), gig('dear', { title: 'F', price: 900 }), gig('breaks', { title: 'G', breaks: [{ minutes: 1.5, after: 'first' }] })])
  assert.equal(wrong.status, 422)
  assert.match(wrong.body.message, /Nothing was saved, because 8 things need fixing/)
  assert.deepEqual(wrong.body.problems.map(({ field }: any) => field), ['Not good', 'twice', 'gone', 'no-title: title', 'odd: price', 'odd: colour', 'dear: price', 'breaks: breaks.0.minutes'])
  assert.deepEqual(await list(), [])
  assert.match((await save([gig('long', { title: 'x'.repeat(3_000_000) })])).body.message, /too much at once/)

  const three = [gig('one', { title: ' One ', day: '2027-01-01', size: 'large' }), gig('two', { title: 'Two', price: 0 }), gig('three', { title: 'Three' })]
  const looked = (await save(three, { check: true })).body
  assert.deepEqual([looked.check, looked.entries.map(({ does }: any) => does)], ['Nothing was saved.', ['added', 'added', 'added']])
  assert.deepEqual(await list(), [])
  const made = (await save(three)).body.entries
  assert.deepEqual(made.map(({ id, path, does, state }: any) => [id, path, does, state]), [['gigs/one', '/gigs/one', 'added', 'not_published'], ['gigs/two', '/gigs/two', 'added', 'not_published'], ['gigs/three', '/gigs/three', 'added', 'not_published']])
  assert.deepEqual(made[1].left, ['day', 'size', 'mood', 'breaks'])
  const again = (await save(three)).body.entries
  assert.deepEqual(again.map(({ does, revision }: any) => [does, revision]), made.map(({ revision }: any) => ['same', revision]))

  // What someone wrote since stays, unless it's asked for. One that moved is still the same one.
  await it.call('save_draft', { page: 'gigs/two', revision: made[1].revision, changes: { title: 'Two, by Sam' } })
  await it.call('move_entry', { entry: 'gigs/one', slug: 'first' })
  assert.deepEqual((await save(three)).body.entries.map(({ path, does, differs }: any) => [path, does, differs]), [['/gigs/first', 'same', undefined], ['/gigs/two', 'kept', ['title']], ['/gigs/three', 'same', undefined]])
  assert.equal((await it.call('get_page', { page: 'gigs/two' })).body.draft.title, 'Two, by Sam')
  const replaced = (await save([gig('two', { title: 'Two' })], { replace: true })).body.entries[0]
  assert.equal(replaced.does, 'changed')
  assert.deepEqual([(await it.call('get_page', { page: 'gigs/two' })).body.draft.title, (await list()).length], ['Two', 3])

  const twice = await save([gig('one', { title: 'A' }), gig('first', { title: 'B' })], { replace: true })
  assert.match(twice.body.problems[0].message, /the same entry as another one here, because it moved to first/)

  // One that can't go live doesn't stop the others.
  const day = (await save([gig('two', { day: '2027-02-02', size: 'small' })], { replace: true })).body.entries[0]
  const both = { pages: [{ page: 'gigs/three', revision: made[2].revision }, { page: 'gigs/two', revision: day.revision }] }
  const { pages } = (await it.call('publish_pages', both)).body
  assert.deepEqual(pages.map(({ page, published }: any) => [page, published]), [['gigs/three', false], ['gigs/two', true]])
  assert.deepEqual(pages[0].problems.map(({ field }: any) => field), ['day'])
  assert.match((await it.visit('/gigs/two')).html, /Free/)
  const { version } = (await it.call('page_history', { page: 'gigs/two' })).body.versions[0]
  await it.call('publish_pages', both)
  assert.equal((await it.call('page_history', { page: 'gigs/two' })).body.versions[0].version, version, 'it was live already')

  // One that was taken down says so, for whoever would publish it again.
  await it.call('take_down_page', { page: 'gigs/two' })
  assert.deepEqual((await save([gig('two', { size: 'small' }), gig('three', { title: 'Three' })])).body.entries.map(({ takenDown }: any) => takenDown), [true, undefined])
  await it.call('publish_page', { page: 'gigs/two', revision: day.revision })

  // With the website off, what went live before that is still said.
  await it.site.stop()
  const off = (await it.call('publish_pages', both))
  assert.deepEqual([off.status, off.body.pages?.map(({ published }: any) => published)], [200, [false, false]])
  await it.restartSite()

  // An agent that may only change drafts can save them, and not publish.
  const { token } = (await it.call('agents', { name: 'Helper', level: 'edit' })).body
  const bearer = { authorization: `Bearer ${token}` }
  assert.equal((await save(three, {}, bearer)).status, 200)
  assert.equal((await it.call('publish_pages', both, bearer)).status, 403)
})

test('a JSON file and its pictures go in with one command', async (t) => {
  const it = await install(t)
  const folder = place(t)
  mkdirSync(join(folder, 'src'))
  mkdirSync(join(folder, 'old/photos'), { recursive: true })
  writeFileSync(join(folder, 'src/site.tsx'), '')
  writeFileSync(join(folder, 'package.json'), '{}')
  writeFileSync(join(folder, 'old/photos/red.jpg'), await photo('#f00'))
  writeFileSync(join(folder, 'old/photos/blue.jpg'), await photo('#00f'))
  const file = join(folder, 'old/posts.json')
  const post = (slug: string, title: string, path: string) => ({ slug, content: { title, summary: 'S', body: `**${title}** came from the old website.`, picture: { path, alt: title } } })
  const write = (...entries: object[]) => writeFileSync(file, JSON.stringify({ collection: 'posts', entries }))
  const token = async (level: string) => (await it.call('agents', { name: level, level })).body.token as string
  const [edit, publish] = [await token('edit'), await token('publish')]
  const run = async (args: string[], given = edit) => {
    const child = spawn(process.execPath, [cli, 'import', 'old/posts.json', '--to', it.admin.url, ...args], { cwd: folder, env: { PATH: process.env.PATH, BROWSER: 'none', WIBLET_TOKEN: given } })
    let said = ''
    for (const from of [child.stdout, child.stderr]) from.on('data', (text) => { said += text })
    const code = await new Promise((done) => child.once('close', done))
    return { code, said }
  }
  const count = async () => [(await it.call('list_entries', { collection: 'posts' })).body.entries.length, (await it.call('list_media')).body.media.filter(({ addedBy }: any) => addedBy !== 'The website’s code').length]

  write(post('red', 'Red', 'photos/red.jpg'), post('blue', 'Blue', 'photos/blu.jpg'))
  assert.match((await run([])).said, /these pictures aren’t there: photos\/blu\.jpg/)
  write(post('red', 'Red', 'photos/red.jpg'), { ...post('blue', 'Blue', 'photos/blue.jpg'), slug: 'Blue!' })
  const wrong = await run([])
  assert.equal(wrong.code, 1)
  assert.match(wrong.said, /one thing needs fixing first.\n {2}Blue!: The address can have/)
  assert.deepEqual(await count(), [0, 0], 'not even a picture')

  write(post('red', 'Red', 'photos/red.jpg'), post('blue', 'Blue', 'photos/blue.jpg'))
  assert.match((await run(['--check'])).said, /nothing was saved.*\nAdd 2 entries\./)
  assert.deepEqual(await count(), [0, 0])
  const added = await run([])
  assert.equal(added.code, 0, added.said)
  assert.match(added.said, /Sending 2 pictures…\nAdded 2 entries as drafts\./)
  assert.deepEqual(await count(), [2, 2])
  assert.match((await run(['--check'])).said, /2 entries say the same already/)

  const live = await run(['--publish'], publish)
  assert.match(live.said, /2 entries say the same already\..*\nPublished 2 entries\./)
  assert.doesNotMatch(live.said, /Sending/)
  const { html } = await it.visit('/blog/red')
  assert.match(html, /<strong[^>]*>Red<\/strong> came from.*/)
  assert.match(html, /\/media\/red-[^"]+" [^>]*alt="Red"|alt="Red"[^>]*\/media\/red-/)
  assert.match((await run(['--publish'], edit)).said, /^2 entries say the same already\..*\n$/)

  write(post('red', 'Red', 'photos/blue.jpg'), post('green', 'Green', 'photos/red.jpg'))
  const partly = await run(['--publish'], edit)
  assert.equal(partly.code, 1)
  assert.match(partly.said, /Added 1 entry\..*publishing stopped\. .*didn’t let you do this/s)
  const changed = await run(['--publish', '--replace'], publish)
  assert.match(changed.said, /Changed 1 entry\..*Published 2 entries\./s)
  assert.deepEqual(await count(), [3, 2])
  await it.call('take_down_page', { page: 'posts/green' })
  const down = await run(['--publish', '--replace'], publish)
  assert.match(down.said, /they stay down.*\n {2}posts\/green/)
  assert.equal((await it.visit('/blog/green')).status, 404)
  assert.match((await it.visit('/blog/red')).html, /\/media\/blue-/)
  assert.ok(!readFileSync(join(folder, 'package.json'), 'utf8').includes('localhost'))
})

test('an agent on the same computer gives the pictures by their paths', async (t) => {
  const it = await install(t)
  const folder = place(t)
  const path = join(folder, 'red.jpg')
  writeFileSync(path, await photo('#f00'))
  const headers = { authorization: `Bearer ${keys.agent}` }
  const save = (picture: object, more = {}) => it.call('save_entries', { collection: 'posts', entries: [{ slug: 'red', content: { title: 'Red', picture } }], ...more }, headers)
  const missing = await save({ path: `${path}.png`, alt: 'Red' })
  assert.match(missing.body.problems[0].message, /There is no file/)
  assert.equal((await save({ path, alt: 'Red' })).body.entries[0].does, 'added')
  assert.match((await it.call('get_page', { page: 'posts/red' })).body.draft.picture.id, /^red-/)
  assert.equal((await save({ path, alt: 'Red' })).body.entries[0].does, 'same')
  assert.equal((await save({ path, alt: 'Red' }, { check: true })).body.entries[0].does, 'same')
  // Only what comes from a file can't be compared yet.
  const { id } = (await it.call('add_media', { name: 'blue.jpg', data: (await photo('#00f')).toString('base64') })).body
  const mixed = await it.call('save_entries', { collection: 'posts', check: true, entries: [{ slug: 'red', content: { picture: { id, alt: 'Red' } } }, { slug: 'new', content: { title: 'New', picture: { path, alt: '' } } }] })
  assert.deepEqual(mixed.body.entries.map(({ does, differs }: any) => [does, differs]), [['kept', ['picture']], ['added', undefined]])
  assert.equal((await save({ id: 'red-000000000000-9x9.jpg', alt: '' })).status, 422)
})
