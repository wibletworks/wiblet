// New commits that come in by themselves, and go live by themselves. What visitors get, what stays a draft, and when it waits for someone.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { startHost } from 'wiblet/host'
import { browser } from './browser.ts'
import { freePort, install } from './install.ts'
import { repository } from './repository.ts'

/** A website with a home page, and whatever else. */
const site = (heading: string, { fields = '', start = '', shows = '', pages = '', more = '' } = {}) => `import { defineCollection, definePage, defineSite, field } from 'wiblet'
const home = definePage({
  title: 'Home', path: '/',
  fields: { heading: field.text({ label: 'Heading' }), intro: field.text({ label: 'Intro' })${fields} },
  start: { heading: 'Welcome', intro: 'Hello'${start} },
  component: ({ content }) => <main><h1>{content.heading}</h1><p id="intro">{content.intro}</p><b>${heading}</b>${shows}</main>,
})
const about = definePage({ title: 'About', path: '/about', component: () => <h1>About</h1> })
${more}
export default defineSite({ name: 'Two people', layout: ({ title, children }) => <html lang="en"><head><title>{title}</title></head><body>{children}</body></html>, pages: { home, about${pages} } })
`

async function open(t: TestContext) {
  const it = await install(t)
  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  const push = (message: string, code?: string) => { if (code !== undefined) writeFileSync(join(repo.folder, 'src/site.tsx'), code); return repo.commit(message) }
  push('One', site('one'))
  const key = 'a-website-key-for-tests-0123456789'
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  await it.admin.stop()
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, JSON.stringify(body)); return body }
  const page = () => ask('get_page', { page: 'home' })
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  const first = await ask('waiting_changes')
  await ask('publish_changes', { build: first.code.build, pages: first.changes.map(({ id, revision }: any) => ({ page: id, revision })) })
  return {
    it, repo, push, me, ask, page, live,
    save: async (changes: object) => ask('save_draft', { page: 'home', revision: (await page()).revision, changes }),
    /** Wiblet's own look at the repository, which it does every minute. */
    look: async () => { await it.admin.deploys!.look(); await it.admin.deploys!.idle() },
    /** Which code visitors get, and what the page says. */
    seen: async (path = '/') => { const answer = await fetch(live.url + path); const html = await answer.text(); return answer.ok ? [/<b>(.*?)<\/b>/.exec(html)?.[1], /<h1>(.*?)<\/h1>/.exec(html)?.[1], /id="intro">(.*?)<\/p>/.exec(html)?.[1]] : answer.status },
    waits: async () => { const { code } = await ask('waiting_changes'); return code && [code.message, code.stays] },
  }
}

test('a push comes in by itself and goes live by itself, once an owner says so, and every draft stays a draft', async (t) => {
  const { it, repo, push, me, ask, page, save, look, seen, waits } = await open(t)
  const two = push('Two', site('two'))
  await look()
  let now = await ask('deploys')
  assert.deepEqual([now.itself, now.newCommits, await seen()], [{ bringIn: false, publish: false }, 1, ['one', 'Welcome', 'Hello']], 'nothing by itself until then')
  const { token } = (await me.post('agents', { name: 'Script', level: 'publish' })).body
  assert.ok((await it.call('change_code_updates', { publish: true }, { authorization: `Bearer ${token}` })).status >= 400)
  assert.deepEqual((await it.call('deploys', {}, { authorization: `Bearer ${token}` })).body.itself, now.itself, 'a script can see how it is')
  assert.equal((await me.post('change_code_updates', { bring_in: false, publish: true })).status, 422)

  await ask('change_code_updates', { bring_in: true })
  await it.admin.deploys!.idle()
  now = await ask('deploys')
  assert.deepEqual([now.broughtIn.commit, now.broughtIn.by, now.broughtIn.from, now.newCommits], [two, 'Wiblet', 'Sam', 0])
  assert.deepEqual([await seen(), await waits()], [['one', 'Welcome', 'Hello'], ['Two', undefined]], 'visitors see nothing of it')

  // What was waiting already goes with the next one. Someone has a draft open on the page that it changes, and types on while it builds.
  await ask('change_code_updates', { publish: true })
  await look()
  assert.deepEqual([(await seen() as string[])[0], await waits()], ['one', ['Two', undefined]])
  await save({ heading: 'Not yet' })
  push('Three', site('three').replace("intro: 'Hello'", "intro: 'Hello there'").replace("heading: 'Welcome'", "heading: 'Come in'"))
  const working = look()
  while ((await ask('deploys')).builds[0].state !== 'building') await new Promise((done) => setTimeout(done, 5))
  await save({ heading: 'Not yet either' })
  await working
  assert.deepEqual(await seen(), ['three', 'Welcome', 'Hello there'], 'the new code, its new words where nobody wrote their own, and what visitors had where someone did')
  let { draft, state, newInCode } = await page()
  assert.deepEqual([draft.heading, state, newInCode.map(({ words }: any) => words)], ['Not yet either', 'changed', ['Come in']])
  let waiting = await ask('waiting_changes')
  assert.deepEqual([waiting.code, waiting.changes.map(({ id }: any) => id), waiting.last.by, waiting.last.from, waiting.last.code.message, waiting.last.pages], [undefined, ['home'], 'Wiblet', 'Sam', 'Three', []])
  assert.deepEqual((await ask('list_publishes')).publishes[0].from, 'Sam')
  const { changes } = await ask('list_changes', { by: 'Wiblet' })
  assert.deepEqual(changes.filter(({ what }: any) => what === 'commit').map(({ did, title, from }: any) => [did, title, from]), [['published', 'Three', 'Sam'], ['brought_in', 'Three', 'Sam'], ['brought_in', 'Two', 'Sam']])

  // Nothing about the website changed, so nothing goes anywhere.
  writeFileSync(join(repo.folder, 'README.md'), 'Read this')
  push('Write a readme')
  await look()
  now = await ask('deploys')
  assert.deepEqual([now.newCommits, await waits(), (await ask('waiting_changes')).last.code.message], [0, undefined, 'Three'])
  assert.deepEqual(now.commits.slice(0, 2).map(({ message, inWiblet, live, sameAsLive }: any) => [message, inWiblet, live, sameAsLive]), [['Write a readme', true, undefined, true], ['Three', undefined, true, undefined]], 'and the commits say so too')

  // Two pushes, and the first one is still being built. Only the last one goes live.
  push('Four', site('four'))
  const both = look()
  while ((await ask('deploys')).builds[0].message !== 'Four') await new Promise((done) => setTimeout(done, 5))
  push('Five', site('five'))
  await both
  await it.admin.deploys!.idle()
  assert.equal((await seen() as string[])[0], 'five')
  assert.ok(!(await ask('list_publishes')).publishes.some(({ code }: any) => code?.message === 'Four'))

  // Undo takes it back, and then Wiblet waits to be told.
  await ask('undo_publish', { publish: (await ask('waiting_changes')).last.id })
  assert.equal((await seen() as string[])[0], 'three')
  now = await ask('deploys')
  assert.deepEqual([now.itself.bringIn, now.itself.paused.why, now.itself.paused.by], [true, 'undone', 'Jo'])
  push('Six', site('six'))
  await look()
  assert.deepEqual([(await seen() as string[])[0], (await ask('deploys')).newCommits], ['three', 1])
  await ask('change_code_updates', { bring_in: true })
  await it.admin.deploys!.idle()
  assert.deepEqual([(await seen() as string[])[0], (await ask('deploys')).itself.paused], ['six', undefined])
  // So does going to an older commit.
  await ask('bring_in_commit', { commit: two })
  await it.admin.deploys!.idle()
  await look()
  now = await ask('deploys')
  assert.deepEqual([now.itself.paused.why, now.commits.find(({ inWiblet }: any) => inWiblet).message, (await seen() as string[])[0]], ['older', 'Two', 'six'])
  ;({ draft } = await page())
  assert.equal(draft.heading, 'Not yet either')
  // Disconnecting forgets it.
  await ask('disconnect_repository')
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  assert.deepEqual((await ask('deploys')).itself, { bringIn: false, publish: false })
})

test('code stays in Wiblet, and says why, when visitors would lose something or see something empty', async (t) => {
  const { it, push, ask, save, look, seen, waits } = await open(t)
  await ask('change_code_updates', { bring_in: true, publish: true })
  await it.admin.deploys!.idle()
  const stays = async (message: string, code: string, why: RegExp) => { push(message, code); await look(); const [said, because] = await waits() ?? []; assert.deepEqual([said, (await seen() as string[])[0]], [message, 'one']); assert.match(because ?? '', why) }

  push('Break it', site('two').replace('export default', 'export defau lt'))
  await look()
  let now = await ask('deploys')
  assert.deepEqual([now.stays.why, now.newCommits, await waits(), (await seen() as string[])[0]], ['It didn’t build.', 1, undefined, 'one'])
  const { length } = now.builds
  await look()
  assert.equal((await ask('deploys')).builds.length, length, 'it isn’t built again and again')

  await stays('Take a page away', site('two').replace('home, about', 'home'), /^It takes \/about off the live website\.$/)
  await stays('Take a field away', site('two').replace(", intro: field.text({ label: 'Intro' })", '').replace(", intro: 'Hello'", '').replace('{content.intro}', ''), /“Home” would no longer show Intro/)
  await stays('Add a page', site('two', { pages: ', team', more: "const team = definePage({ title: 'Team', path: '/team', fields: { names: field.text({ label: 'Names' }) }, start: { names: 'Us' }, component: ({ content }) => <h1>{content.names}</h1> })" }), /“Team” is new, and nothing in it has been published/)
  const guides = site('two', { more: "const guides = defineCollection({ title: 'Guides', item: 'guide', path: '/guides', fields: { title: field.text({ label: 'Title' }) }, titledBy: 'title', component: ({ content }) => <h1>{content.title}</h1> })" }).replace("name: 'Two people',", "name: 'Two people', collections: { guides },")
  await stays('Move the guides', guides, /“Guides” is new, and nothing in it has been published/)
  await stays('Ask for more', site('two', { fields: ", price: field.text({ label: 'Price' })" }), /“Home” has nothing in Price yet/)

  // Someone looks at one that stays, and says yes.
  await ask('publish_changes', { build: (await ask('waiting_changes')).code.build, pages: [] })
  assert.equal((await seen() as string[])[0], 'two')
  now = await ask('deploys')
  assert.deepEqual([now.stays, now.itself.paused], [undefined, undefined])
  // The next one goes by itself again, unless a page fails with it.
  push('Fail on a page', site('three', { shows: '{content.heading === "Welcome" ? (() => { throw new Error("No") })() : null}' }))
  await look()
  assert.equal((await seen() as string[])[0], 'two')
  assert.match((await waits())![1], /^\/ fails on the draft website with this code\. .*No/)
  push('Mend it', site('three'))
  await look()
  assert.equal((await seen() as string[])[0], 'three')
  // A new field that’s empty on purpose is fine. One that someone has written in already waits for them.
  const more = { fields: ", more: field.text({ label: 'More', optional: true })", shows: '{content.more}' }
  await ask('change_code_updates', { publish: false })
  push('Add a line', site('four', more))
  await look()
  await save({ more: 'Soon' })
  await ask('change_code_updates', { publish: true })
  push('Add a line, again', site('five', more))
  await look()
  assert.deepEqual([(await seen() as string[])[0], (await waits())![1]], ['three', 'What someone wrote in More on “Home” is still a draft, and that field is new with this code.'])
  await save({ more: '' })
  push('Add a line, at last', site('six', more))
  await look()
  assert.equal((await seen() as string[])[0], 'six')
})
