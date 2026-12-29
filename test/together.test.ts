// Two tabs and an agent on one draft at once: the real socket and server, with the part of the screens that holds a shared draft.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Content } from 'wiblet'
import { field } from 'wiblet'
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding'
import { createEncoder, toUint8Array, writeVarString, writeVarUint, writeVarUint8Array } from 'lib0/encoding'
import { WebSocket } from 'ws'
import * as Y from 'yjs'
import { contentOf, moveItem, read, rewrite, SAY, type, typed, wordChanges, write } from '../apps/admin/src/shared.ts'
import type { Joined } from '../apps/admin/ui/live.ts'
import { SharedDraft } from '../apps/admin/ui/shared-draft.ts'
import { run, type Context } from '../apps/admin/src/operations.ts'
import { openStore } from '../apps/admin/src/store.ts'
import { openTogether } from '../apps/admin/src/together.ts'
import { install } from './install.ts'

type Install = Awaited<ReturnType<typeof install>>
const until = async (what: string, look: () => unknown) => {
  for (let tries = 0; tries < 300; tries++) { if (await look()) return; await new Promise((done) => setTimeout(done, 10)) }
  throw new Error(`Never saw: ${what}`)
}

/** A tab with a page open. Its connection can be cut and put back. */
async function openTab(t: TestContext, it: Install, page = 'home') {
  let socket: WebSocket | undefined
  let joined: Joined | undefined
  const connect = async () => {
    const mine = socket = new WebSocket(`${it.admin.url.replace('http', 'ws')}/live`)
    mine.binaryType = 'nodebuffer'
    mine.on('message', (data: Buffer, binary) => { if (binary) { const from = createDecoder(new Uint8Array(data)); if (readVarString(from) === page) joined!.heard(readVarUint(from), from) } })
    mine.on('close', () => joined!.lost())
    mine.on('error', () => {})
    await new Promise((done) => mine.once('open', done))
    joined!.opened()
  }
  const say = (id: string, kind: number, ...parts: (number | Uint8Array)[]) => {
    if (socket?.readyState !== 1) return false
    const out = createEncoder()
    writeVarString(out, id)
    writeVarUint(out, kind)
    for (const one of parts) if (typeof one === 'number') writeVarUint(out, one); else writeVarUint8Array(out, one)
    socket.send(toUint8Array(out))
    return true
  }
  const call = async (name: string, input: unknown) => {
    const { status, body } = await it.call(name, input)
    if (status !== 200) throw Object.assign(new Error(body.message), body)
    return body
  }
  const draft = new SharedDraft(page, { call: call as never, say }, () => {})
  const stop = draft.start((_, one) => { joined = one; return () => {} })
  await connect()
  await draft.refresh()
  await until('the draft', () => draft.ready)
  const cut = async () => { const old = socket!; const gone = new Promise((done) => old.once('close', done)); old.terminate(); await gone }
  t.after(async () => { stop(); draft.end(); socket?.terminate() })
  return {
    draft, cut, connect,
    says: () => draft.view.content as Record<string, any>,
    text: (path: string) => draft.view.texts.get(path)!,
    /** Types at a place in a field, such as after some words. */
    type: (path: string, words: string, after = '') => { const text = draft.view.texts.get(path)!; const at = after ? text.toString().indexOf(after) + after.length : 0; draft.replace(text, at, at, words) },
  }
}
const saved = (it: Install, page = 'home') => it.call('get_page', { page }).then(({ body }) => body as { draft: Record<string, any>; revision: number; editedBy: string })
const agent = async (it: Install, changes: Content, revision?: number) => {
  const response = await fetch(`${it.admin.url}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer agent-key-for-tests' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'save_draft', arguments: { page: 'home', revision: revision ?? (await saved(it)).revision, changes } } }) })
  const { result } = await response.json() as any
  assert.ok(!result.isError, result.content[0].text)
  return JSON.parse(result.content[0].text)
}

test('two tabs and an agent type in the same words, and nobody loses any', async (t) => {
  const it = await install(t)
  const [one, two] = [await openTab(t, it), await openTab(t, it)]
  one.type('heading', 'Hello. ')
  two.type('heading', ' Really.', 'Wiblet.')
  await until('both', () => [one, two].every((tab) => tab.says().heading === 'Hello. Build the website in React. Run it from Wiblet. Really.'))

  // The agent read the draft before either of them typed again.
  const { revision, draft } = await saved(it)
  one.type('heading', ' everyone', 'Hello')
  two.type('intro', 'Someone else is here. ')
  await until('those too', async () => (await saved(it)).draft.intro.startsWith('Someone'))
  const answer = await agent(it, { heading: draft.heading.replace('Run it', 'Then run it') }, revision)
  const whole = 'Hello everyone. Build the website in React. Then run it from Wiblet. Really.'
  assert.equal(answer.draft.heading, whole)
  assert.match(answer.draft.intro, /^Someone else is here/)
  await until('the agent’s words', () => [one, two].every((tab) => tab.says().heading === whole))

  // The agent shows as being there, where it typed. So does the other tab.
  two.draft.at(two.text('intro'), 4)
  await until('who’s here', () => one.draft.others.filter(({ cursor }) => cursor).length === 2)
  assert.deepEqual(one.draft.others.map(({ name, cursor }) => [name, cursor?.path, cursor?.index]).sort(), [['Agent', 'heading', whole.indexOf('Then run') + 8], ['Another tab', 'intro', 4]])
  one.type('intro', 'And ')
  await until('the cursor moved along', () => one.draft.others.find(({ name }) => name === 'Another tab')?.cursor?.index === 8)
  await two.cut()
  await until('they’re gone', () => one.draft.others.length === 1)
})

test('looking at a page while someone types in it never puts older words back', async (t) => {
  const store = openStore(':memory:')
  const together = openTogether(store, () => {})
  t.after(() => { together.stop(); store.close() })
  const page = { id: 'a', title: 'A', path: '/a', fields: { words: { kind: 'text', label: 'Words' } }, start: { words: 'Start' } }
  const website = { url: 'http://localhost:1', describe: async () => ({ site: { name: 'x', pages: [page], collections: [] }, live: {}, codeVersion: 1 }) }
  const context = { store, together, website, startPictures: new Map(), guides: '', by: 'You' } as unknown as Context
  const { revision } = await run(context, 'get_page', { page: 'a' }) as { revision: number }
  let updates = 0
  const out = createEncoder()
  writeVarString(out, 'a')
  writeVarUint(out, SAY.open)
  writeVarUint8Array(out, Y.encodeStateVector(new Y.Doc()))
  await together.join((news) => { const from = createDecoder(news); readVarString(from); if (readVarUint(from) === SAY.update) updates++ }, async () => {}).hear(toUint8Array(out))
  // The change arrives at every moment there is while the page is being looked at.
  for (let moment = 0; moment < 40; moment++) {
    const looking = run(context, 'get_page', { page: 'a' })
    for (let wait = 0; wait < moment; wait++) await undefined
    const words = `Typed ${moment}`
    assert.ok(together.change('a', page.fields as never, () => store.draft('a')?.content ?? page.start, store.draft('a')?.revision ?? revision, { words }, 'You'))
    await looking
    assert.equal((await run(context, 'get_page', { page: 'a' }) as any).draft.words, words, `after ${moment}`)
    assert.equal(store.draft('a')!.revision, moment + 1)
    assert.equal(updates, moment + 1, `the others hear of the change ${moment} and of nothing else`)
  }
})

test('undo takes back only what was done in that tab', async (t) => {
  const it = await install(t)
  const [one, two] = [await openTab(t, it), await openTab(t, it)]
  one.type('heading', 'Mine. ')
  await until('it', () => two.says().heading.startsWith('Mine. '))
  two.type('heading', 'Theirs. ', 'Mine. ')
  await until('both', () => one.says().heading.startsWith('Mine. Theirs. '))
  one.draft.back(false)
  await until('one left', () => two.says().heading.startsWith('Theirs. Build'))
  one.draft.back(true)
  await until('both again', () => /^(Mine\. Theirs\.|Theirs\. Mine\.) Build/.test(two.says().heading))
})

test('list items keep what’s typed in them while someone moves, adds and removes them', async (t) => {
  const it = await install(t)
  const [one, two] = [await openTab(t, it), await openTab(t, it)]
  const titles = (tab: typeof one) => tab.says().guides.map((guide: { title: string }) => guide.title)
  const typing = one.text('guides.0.title')
  // At the same moment, before either one hears of the other.
  two.draft.move(two.draft.view, 'guides', 0, 2)
  two.draft.remove(two.draft.view, 'guides', 0)
  one.draft.replace(typing, 0, 0, 'Still ')
  one.draft.add(one.draft.view, 'guides')
  await until('the same list', () => titles(one).length === 3 && String(titles(one)) === String(titles(two)))
  assert.deepEqual(titles(one).filter(Boolean), ['Connecting an agent', 'Still Using the admin'])

  // An agent sends lists whole, and that doesn't disturb the items it left as they were.
  const { draft, revision } = await saved(it)
  one.draft.replace(typing, 0, 6, '')
  await until('it', () => titles(two).includes('Using the admin'))
  const guides = [{ title: 'First', summary: 'By an agent', link: { label: 'Go', href: '/go' } }, ...draft.guides.filter((guide: { title: string }) => guide.title)]
  assert.deepEqual((await agent(it, { guides }, revision)).draft.guides.map((guide: { title: string }) => guide.title), ['First', 'Connecting an agent', 'Using the admin'])
  await until('the agent’s list', () => String(titles(one)) === 'First,Connecting an agent,Using the admin')
})

test('nothing typed is lost when the connection drops or the admin starts again', async (t) => {
  const it = await install(t)
  const [one, two] = [await openTab(t, it), await openTab(t, it)]
  one.type('heading', 'Before. ')
  await until('it', () => two.says().heading.startsWith('Before. '))
  await one.cut()
  one.type('heading', 'Offline. ')
  assert.equal(one.draft.busy, true)
  two.type('heading', ' Meanwhile.', 'Wiblet.')
  await until('theirs', async () => (await saved(it)).draft.heading.endsWith('Meanwhile.'))
  await one.connect()
  const both = 'Offline. Before. Build the website in React. Run it from Wiblet. Meanwhile.'
  await until('both', () => [one, two].every((tab) => tab.says().heading === both && !tab.draft.busy))

  // The admin stops, both tabs go on typing, and it starts again from its file.
  await it.admin.stop()
  await until('they know', () => !one.draft.connected && !two.draft.connected)
  one.type('intro', 'One. ')
  two.type('note', 'Two. ')
  const url = it.admin.url
  it.admin = await it.openAdmin(it.site.url)
  assert.notEqual(it.admin.url, url)
  await Promise.all([one.connect(), two.connect()])
  await until('everything', () => [one, two].every((tab) => tab.says().heading === both && tab.says().intro.startsWith('One. ') && tab.says().note.startsWith('Two. ') && !tab.draft.busy))
  const { draft } = await saved(it)
  assert.deepEqual(draft, one.says())
})

test('publishing sends one draft, with what was typed just before', async (t) => {
  const it = await install(t)
  const [one, two] = [await openTab(t, it), await openTab(t, it)]
  one.type('heading', 'Ready. ')
  assert.equal(await one.draft.publish(), true)
  assert.match((await it.visit()).html, /Ready\. Build/)
  two.type('heading', 'Not yet. ')
  await until('it', async () => (await saved(it)).draft.heading.startsWith('Not yet'))
  assert.doesNotMatch((await it.visit()).html, /Not yet/)
  assert.equal(await one.draft.discard(), true)
  await until('gone', () => two.says().heading.startsWith('Ready. Build'))
  one.draft.undoLast()
  await until('back', () => two.says().heading.startsWith('Not yet. Ready.'))
})

test('a draft from before this carries over', async (t) => {
  const it = await install(t)
  await it.call('save_draft', { page: 'home', revision: (await saved(it)).revision, changes: { heading: 'Old' } })
  await it.admin.stop()
  // As the version before left it: a draft, and nothing shared.
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(`${it.folder}/admin.db`)
  db.exec('DROP TABLE documents')
  db.close()
  it.admin = await it.openAdmin(it.site.url)
  const one = await openTab(t, it)
  assert.equal(one.says().heading, 'Old')
  one.type('heading', 'er', 'Old')
  await until('it', async () => { const now = await saved(it); return now.draft.heading === 'Older' && now.revision === 2 })
})

test('people typing anywhere at once always end up with the same words', () => {
  const fields = { words: field.longText({ label: 'Words' }), list: field.list({ label: 'List', item: 'one', fields: { title: field.text({ label: 'Title' }) } }) }
  let seed = 7
  const random = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below }
  for (let round = 0; round < 60; round++) {
    const first = new Y.Doc()
    write(contentOf(first), fields, { words: 'The quick brown fox.\n\nIt jumps.', list: ['a', 'b', 'c'].map((title) => ({ title })) })
    const docs = [first, new Y.Doc(), new Y.Doc()]
    const join = () => { for (const from of docs) for (const to of docs) Y.applyUpdate(to, Y.encodeStateAsUpdate(from)) }
    join()
    for (let step = 0; step < 12; step++) {
      const doc = docs[random(3)]!
      const view = read(contentOf(doc), fields)
      const text = view.texts.get('words')!
      const now = text.toString()
      const at = random(now.length + 1)
      const next = now.slice(0, at) + 'xyz'.slice(random(3)) + now.slice(at + random(4))
      if (step % 4 === 0) rewrite(text, next)
      else if (step % 4 === 1) type(text, now, next, at)
      else if (step % 4 === 2) { const list = view.lists.get('list')!; if (list.ids.length > 1) moveItem(list, random(list.ids.length), random(list.ids.length)) }
      else write(contentOf(doc), fields, { list: [{ title: `new ${step}` }, ...view.content.list as Content[]].slice(0, 4) })
      if (step % 4 < 2) assert.equal(text.toString(), next)
      if (step % 5 === 0) join()
    }
    join()
    const [a, b, c] = docs.map((doc) => read(contentOf(doc), fields).content)
    assert.deepEqual(a, b)
    assert.deepEqual(b, c)
  }
})

test('a rewrite changes only the words that are different', () => {
  const before = 'One small thing.\n\nTwo things here, and two there.\n\nThree.'
  const same = (after: string) => wordChanges(before, after).reduceRight((all, { index, remove, insert }) => all.slice(0, index) + insert + all.slice(index + remove), before) === after
  assert.deepEqual(wordChanges(before, before.replace('Three.', 'Three, then four.')), [{ index: before.length - 1, remove: 0, insert: ', then four' }])
  assert.deepEqual(wordChanges(before, before.replace('small', 'big').replace('Three', 'Four')), [{ index: 4, remove: 5, insert: 'big' }, { index: before.length - 6, remove: 5, insert: 'Four' }])
  for (const after of ['', 'x', before + '\n', '\n' + before, before.replace('\n\nTwo', ' Two'), 'Three.\n\nOne small thing.', before.replaceAll('two', 'zwei'), 'Ünë 日本語\n\n👍 two']) assert.ok(same(after), after)
})

test('typing the same letter twice goes where the cursor was', () => {
  assert.deepEqual(typed('aa', 'aaa', 1), { index: 0, remove: 0, insert: 'a' })
  assert.deepEqual(typed('aa', 'aaa', 3), { index: 2, remove: 0, insert: 'a' })
  assert.deepEqual(typed('one two', 'one', 3), { index: 3, remove: 4, insert: '' })
  assert.deepEqual(typed('a😀b', 'a😁b', 3), { index: 1, remove: 2, insert: '😁' })
  assert.deepEqual(typed('a😀', 'a😀😀', 5), { index: 3, remove: 0, insert: '😀' })
})
