// What the admin keeps in Postgres: that nothing is lost when the database goes away or another admin starts, and that an old SQLite file comes across.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { connect, createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { WebSocket } from 'ws'
import { openAccess } from '../apps/admin/src/access.ts'
import { before as findBefore } from '../apps/admin/src/before.ts'
import { openAdminDatabase } from '../apps/admin/src/database.ts'
import { openKeeping } from '../apps/admin/src/keeping.ts'
import { openPeople } from '../apps/admin/src/people.ts'
import { openStore } from '../apps/admin/src/store.ts'
import { startLocalDatabase } from 'wiblet/local-database'
import { askDatabase, install, openRemembering, sharedDatabase } from './install.ts'
import { openTab } from './tab.ts'

const until = async (what: string, check: () => unknown) => { for (let tries = 0; tries < 400; tries++) { if (await check()) return; await new Promise((done) => setTimeout(done, 25)) } assert.fail(`It never happened: ${what}`) }

/** Stands between an admin and its database, so a test can cut them off. */
async function openCable(t: TestContext) {
  const real = new URL(await sharedDatabase())
  const folder = real.searchParams.get('host')
  const open = new Set<Socket>()
  let cut = false
  let afterCommit = false
  const cutAll = () => { cut = true; for (const one of open) one.destroy() }
  const server = createServer((one) => {
    if (cut) return void one.destroy()
    const other = folder ? connect(join(folder, '.s.PGSQL.5432')) : connect(Number(real.port || 5432), real.hostname)
    for (const [from, to] of [[one, other], [other, one]] as const) { open.add(from); from.on('error', () => undefined); from.on('close', () => { open.delete(from); to.destroy() }); from.pipe(to) }
    other.on('data', (words) => { if (afterCommit && words.includes('COMMIT')) { afterCommit = false; setImmediate(cutAll) } })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => { for (const one of open) one.destroy(); server.close() })
  const url = new URL(real)
  url.searchParams.delete('host')
  Object.assign(url, { hostname: '127.0.0.1', port: String((server.address() as { port: number }).port) })
  return { url: url.href, cut: cutAll, /** As soon as the next thing is in. */ cutAfterCommit: () => { afterCommit = true }, mend: () => { cut = false } }
}

test('everything in an old SQLite file comes across, once', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  const file = join(it.folder, 'wiblet.db')
  const old = new DatabaseSync(file)
  const secret = createHash('sha256').update('a session').digest('hex')
  old.exec(`
    CREATE TABLE website (one INTEGER PRIMARY KEY CHECK (one = 1), description TEXT NOT NULL);
    CREATE TABLE drafts (page TEXT PRIMARY KEY, content TEXT NOT NULL, revision INTEGER NOT NULL, edited_by TEXT NOT NULL, edited_at TEXT NOT NULL);
    CREATE TABLE versions (version TEXT PRIMARY KEY, page TEXT NOT NULL, content TEXT NOT NULL, published_by TEXT NOT NULL, published_at TEXT NOT NULL, reached_website INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE entries (id TEXT PRIMARY KEY, collection TEXT NOT NULL, slug TEXT NOT NULL, made_by TEXT NOT NULL, made_at TEXT NOT NULL, deleted_at TEXT);
    CREATE TABLE media (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL, deleted_at TEXT);
    CREATE TABLE documents (page TEXT PRIMARY KEY, state BLOB NOT NULL);
    CREATE TABLE live (page TEXT PRIMARY KEY, version TEXT NOT NULL REFERENCES versions);
    CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password TEXT, owner INTEGER NOT NULL DEFAULT 0, made_at TEXT NOT NULL, last_seen TEXT);
    CREATE TABLE accounts (issuer TEXT NOT NULL, subject TEXT NOT NULL, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, PRIMARY KEY (issuer, subject));
    CREATE TABLE sign_in (one INTEGER PRIMARY KEY CHECK (one = 1), provider TEXT, passwords INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, last_seen TEXT NOT NULL);
    CREATE TABLE links (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, person TEXT REFERENCES people ON DELETE CASCADE, name TEXT NOT NULL, made_by TEXT NOT NULL, expires_at TEXT NOT NULL);
    CREATE TABLE agents (id TEXT PRIMARY KEY, person TEXT REFERENCES people ON DELETE CASCADE, name TEXT NOT NULL, level TEXT NOT NULL, token TEXT UNIQUE, made_at TEXT NOT NULL, last_used TEXT);
    CREATE TABLE oauth (model TEXT NOT NULL, id TEXT NOT NULL, says TEXT NOT NULL, agent TEXT, granted TEXT, client TEXT, made_at INTEGER NOT NULL, until INTEGER, PRIMARY KEY (model, id));
    CREATE TABLE seo_check (one INTEGER PRIMARY KEY CHECK (one = 1), result TEXT NOT NULL);
    CREATE TABLE seo_telling (one INTEGER PRIMARY KEY CHECK (one = 1), is_on INTEGER NOT NULL, last TEXT);
    CREATE TABLE seo_ignored (key TEXT PRIMARY KEY, by TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE repository (one INTEGER PRIMARY KEY CHECK (one = 1), address TEXT NOT NULL, branch TEXT NOT NULL, folder TEXT NOT NULL);
    CREATE TABLE builds (id TEXT PRIMARY KEY, commit_id TEXT NOT NULL, message TEXT NOT NULL, author TEXT NOT NULL, committed_at TEXT NOT NULL, started_at TEXT NOT NULL, state TEXT NOT NULL, log TEXT, problems TEXT);
    INSERT INTO website VALUES (1, '{"name":"Harbour","pages":[]}');
    INSERT INTO drafts VALUES ('home', '{"heading":"Ünfinished \\u0000 \\ud83d","list":[{"b":1,"a":2}]}', 7, 'Sam', '2026-12-01T10:00:00.123Z');
    INSERT INTO versions VALUES ('v1', 'home', '{"heading":"One"}', 'Sam', '2026-11-01T10:00:00.000Z', 1), ('v2', 'home', '{"heading":"Two"}', 'Kim', '2026-11-01T10:00:00.000Z', 1), ('v3', 'home', '{"heading":"Never arrived"}', 'Kim', '2026-11-02T10:00:00.000Z', 0);
    INSERT INTO entries VALUES ('posts/a', 'posts', 'a', 'Sam', '2026-11-01T10:00:00.000Z', NULL), ('posts/b', 'posts', 'moved', 'Sam', '2026-11-01T10:00:00.000Z', '2026-11-05T10:00:00.000Z');
    INSERT INTO media VALUES ('boat-12345678-10x10.webp', 'Boat', 4000000000, 'Sam', '2026-11-01T10:00:00.000Z', NULL);
    INSERT INTO documents VALUES ('home', x'0001ff');
    INSERT INTO live VALUES ('home', 'v2');
    INSERT INTO people VALUES ('sam', 'Sam', 'sam@example.com', 'salt.key', 1, '2026-10-01T10:00:00.000Z', NULL), ('kim', 'Kim', 'kim@example.com', NULL, 0, '2026-10-02T10:00:00.000Z', '2026-12-29T10:00:00.000Z');
    INSERT INTO accounts VALUES ('https://id.example', '42', 'kim');
    INSERT INTO sign_in VALUES (1, '{"name":"Harbour ID","issuer":"https://id.example","clientId":"c","clientSecret":"s","domains":[]}', 0);
    INSERT INTO sessions VALUES ('${secret}', 'kim', '${new Date().toISOString()}');
    INSERT INTO agents VALUES ('agent', 'sam', 'Codex', 'edit', NULL, '${new Date().toISOString()}', NULL);
    INSERT INTO oauth VALUES ('Client', 'one', '{"client_id":"one"}', NULL, NULL, NULL, 1760000000, NULL);
    INSERT INTO seo_telling VALUES (1, 1, '{"at":"2026-12-01T10:00:00.000Z","pages":2}');
    INSERT INTO seo_ignored VALUES ('no_title home', 'Sam', '2026-12-01T10:00:00.000Z');
    INSERT INTO repository VALUES (1, 'https://example.com/site.git', 'main', '');
    INSERT INTO builds VALUES ('b1', 'aaa', 'First', 'Sam', '2026-12-01T10:00:00+11:00', '2026-12-01T10:00:00.000Z', 'failed', 'It broke', NULL), ('b2', 'bbb', 'Second', 'Sam', '2026-12-02T10:00:00+11:00', '2026-12-02T10:00:00.000Z', 'ready', NULL, '[{"page":"home"}]');
  `)
  old.close()
  const asItWas = readFileSync(file)
  const said: unknown[] = []
  t.mock.method(console, 'log', (words: unknown) => said.push(words))
  const place = { ...await it.placeOf('came'), old: findBefore(it.folder, true) }
  const start = async () => { const database = openAdminDatabase(place); const keeping = await openKeeping({ database, lost: () => {} }); return { keeping, store: await openStore(keeping), people: openPeople(database.ask), access: await openAccess(database.ask, 'an old key') } }
  const { keeping, store, people, access } = await start()
  assert.equal(store.website()!.name, 'Harbour')
  assert.deepEqual(store.draft('home'), { content: { heading: 'Ünfinished \0 \ud83d', list: [{ b: 1, a: 2 }] }, revision: 7, editedBy: 'Sam', editedAt: '2026-12-01T10:00:00.123Z' })
  assert.deepEqual([...store.document('home')!], [0, 1, 255])
  assert.deepEqual((await store.versions('home')).map((one) => one.version), ['v2', 'v1'], 'the last one first, without the one that never arrived')
  assert.deepEqual([store.live('home')?.content, store.knows('v3')], [{ heading: 'Two' }, true])
  assert.deepEqual(store.entries('posts').map((one) => [one.id, one.slug, !!one.deletedAt]), [['posts/b', 'moved', true], ['posts/a', 'a', false]])
  assert.equal(store.media('boat-12345678-10x10.webp')?.size, 4_000_000_000)
  assert.deepEqual((await people.list()).map((one) => [one.name, one.owner, one.connected]), [['Sam', true, false], ['Kim', false, true]])
  assert.deepEqual([(await people.settings()).passwords, (await people.settings()).provider?.clientSecret], [false, 's'])
  assert.equal((await people.who('a session'))?.name, 'Kim', 'nobody has to sign in again')
  assert.deepEqual((await access.list({ id: 'sam', name: 'Sam', owner: true })).map((one) => one.name), ['Codex'], 'and the key from before that isn’t added again')
  assert.deepEqual([store.kept<any>('seo_telling'), Object.keys(store.kept<any>('seo_ignored')), store.kept<any>('repository').branch], [{ on: true, last: { at: '2026-12-01T10:00:00.000Z', pages: 2 } }, ['no_title home'], 'main'])
  assert.deepEqual(store.kept<any[]>('builds')!.map((one) => [one.id, one.commit, one.log, one.problems?.length]), [['b2', 'bbb', undefined, 1], ['b1', 'aaa', 'It broke', undefined]])
  assert.match(String(said[0]), /Brought everything/)

  store.saveDraft('home', { ...store.draft('home')!, revision: 8 })
  await keeping.stop()
  const again = await start()
  assert.equal(again.store.draft('home')!.revision, 8, 'it isn’t brought a second time')
  await again.keeping.stop()
  assert.deepEqual(readFileSync(file), asItWas, 'the file is as it was')
})

test('an admin’s folder from your own computer can move to a server', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  const local = await startLocalDatabase(join(it.folder, 'admin-database'))
  it.admin = await it.openAdmin(it.site.url, 'here', undefined, undefined, { database: { url: local.url } })
  const { body: page } = await it.call('get_page', { page: 'home' })
  const { body: draft } = await it.call('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'From home' } })
  assert.equal((await it.call('publish_page', { page: 'home', revision: draft.revision })).status, 200)
  await it.call('start', { name: 'Sam', email: 'sam@example.com', password: 'correct horse battery' })
  await it.admin.stop()
  await local.stop()

  t.mock.method(console, 'log', () => {})
  it.admin = await it.openAdmin(it.site.url, 'there', undefined, undefined, { database: { ...await it.placeOf('there'), old: findBefore(it.folder, false) } })
  const { cookie } = await it.call('sign_in', { email: 'sam@example.com', password: 'correct horse battery' })
  const { body: now } = await it.call('get_page', { page: 'home' }, { cookie })
  assert.deepEqual([now.draft.heading, now.state, now.revision], ['From home', 'live', draft.revision])
  assert.equal((await it.call('page_history', { page: 'home' }, { cookie })).body.versions.length, 1)
})

test('a local database that never got its first copy doesn’t hide the older file', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  const local = await startLocalDatabase(join(it.folder, 'admin-database'))
  const empty = openAdminDatabase({ url: local.url })
  await empty.prepare()
  await empty.stop()
  await local.stop()
  const old = new DatabaseSync(join(it.folder, 'wiblet.db'))
  old.exec(`CREATE TABLE drafts (page TEXT, content TEXT, revision INTEGER, edited_by TEXT, edited_at TEXT); INSERT INTO drafts VALUES ('home', '{}', 1, 'Sam', '2026-12-01T10:00:00.123Z')`)
  old.close()
  const place = await it.placeOf('later')
  t.mock.method(console, 'log', () => {})
  const database = openAdminDatabase({ ...place, old: findBefore(it.folder, false) })
  t.after(() => database.stop())
  await database.prepare()
  assert.equal((await askDatabase(place.url!, `SELECT FROM ${place.schema}.drafts`)).length, 1)
})

test('if something in the old file doesn’t fit, nothing comes and Wiblet says so', async (t) => {
  const it = await install(t)
  const file = join(it.folder, 'wiblet.db')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE drafts (page TEXT, content TEXT, revision INTEGER, edited_by TEXT, edited_at TEXT); INSERT INTO drafts VALUES ('home', '{}', 1, 'Sam', '2026-12-01T10:00:00.123Z'), ('about', 'private words', 1, 'Sam', '2026-12-01')`)
  old.close()
  const place = await it.placeOf('odd')
  const database = openAdminDatabase({ ...place, old: findBefore(it.folder, true) })
  t.after(() => database.stop())
  await assert.rejects(database.prepare(), (error: Error) => /nothing has changed\. It stopped at something in drafts/.test(error.message) && !error.message.includes('private words'))
  assert.equal((await askDatabase(place.url!, `SELECT FROM pg_namespace WHERE nspname = '${place.schema}'`)).length, 0)
})

test('typing carries on while the database is away, and is saved when it’s back', async (t) => {
  const cable = await openCable(t)
  const it = await install(t)
  await it.admin.stop()
  const place = { ...await it.placeOf('cut'), url: cable.url }
  it.admin = await it.openAdmin(it.site.url, 'cut', undefined, undefined, { database: place })
  const { body: page } = await it.call('get_page', { page: 'home' })
  const { body: draft } = await it.call('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'Before' } })
  assert.equal((await it.call('publish_page', { page: 'home', revision: draft.revision })).status, 200)
  const [one, two] = [await openTab(t, it), await openTab(t, it)]

  cable.cut()
  const away = await it.call('save_draft', { page: 'home', revision: draft.revision, changes: { heading: 'Refused' } })
  assert.equal(away.status, 503)
  assert.match(away.body.message, /The admin can’t reach its database/)
  assert.match((await it.visit()).html, /Before/, 'the website never asked for it')
  // Whoever has a page open goes on typing in it, together, and is told that it isn't saved yet.
  one.type('heading', ' and after', 'Before')
  await until('the other tab', () => two.says().heading === 'Before and after')
  await new Promise((done) => setTimeout(done, 300))
  assert.equal(one.draft.busy, true)
  cable.mend()
  await until('it’s saved', () => !one.draft.busy)
  await until('it answers again', async () => (await it.call('list_pages')).status === 200)
  await it.admin.stop()
  it.admin = await it.openAdmin(it.site.url, 'cut')
  assert.equal((await it.call('get_page', { page: 'home' })).body.draft.heading, 'Before and after')
})

test('what someone just typed is still in their tab after the admin stopped in the middle of saving it', async (t) => {
  const cable = await openCable(t)
  const it = await install(t)
  await it.admin.stop()
  it.admin = await it.openAdmin(it.site.url, 'midway', undefined, undefined, { database: { ...await it.placeOf('midway'), url: cable.url } })
  const tab = await openTab(t, it)
  cable.cutAfterCommit()
  tab.type('heading', 'A pasted paragraph. ')
  await new Promise((done) => setTimeout(done, 300))
  await it.admin.stop()
  it.admin = await it.openAdmin(it.site.url, 'midway')
  await tab.connect()
  await until('it’s saved', () => tab.draft.connected && !tab.draft.busy)
  assert.match(tab.says().heading as string, /^A pasted paragraph/)
  assert.match((await it.call('get_page', { page: 'home' })).body.draft.heading, /^A pasted paragraph/)
})

test('what was in the middle of being saved goes again', async (t) => {
  const cable = await openCable(t)
  const schema = `admin_cable${process.pid}`
  let lost = 0
  const open = async () => { const keeping = await openKeeping({ database: openAdminDatabase({ url: cable.url, schema }), lost: () => { lost++ } }); return { keeping, store: await openStore(keeping) } }
  const { keeping, store } = await open()
  const draft = (words: string, revision: number) => ({ content: { words }, revision, editedBy: 'Sam', editedAt: new Date().toISOString() })
  cable.cut()
  for (let count = 1; count <= 50; count++) store.saveDraft('home', draft(`Typed ${count}`, count))
  store.saveDraft('about', draft('Another', 1))
  store.setLive('home', { version: 'one', publishedAt: new Date().toISOString(), by: 'Sam', content: { words: 'Live' } })
  assert.equal(store.draft('home')!.content.words, 'Typed 50', 'it works from memory')
  await assert.rejects(store.saved(), /isn’t saved yet/)
  store.saveDraft('home', draft('Typed last', 51))
  cable.mend()
  await store.settled()
  const kept = await askDatabase<{ page: string; content: { words: string } }>(await sharedDatabase(), `SELECT page, content FROM ${schema}.drafts ORDER BY page`)
  assert.deepEqual(kept.map(({ page, content }) => [page, content.words]), [['about', 'Another'], ['home', 'Typed last']])
  assert.equal((await store.versions('home')).length, 1)
  assert.equal(lost, 0)

  // Another one gets the database while this one is cut off, and is still running when it's back.
  cable.cut()
  const other = await openRemembering(t, schema)
  store.saveDraft('home', draft('Too late', 52))
  cable.mend()
  await until('it stops', () => lost === 1)
  assert.equal(other.store.draft('home')!.content.words, 'Typed last')
  assert.equal((await askDatabase<{ content: { words: string } }>(await sharedDatabase(), `SELECT content FROM ${schema}.drafts WHERE page = 'home'`))[0]!.content.words, 'Typed last')
  await keeping.stop()
})

test('a database that won’t take anything for a while gets it all later', async (t) => {
  const { store, ask } = await openRemembering(t)
  await ask`CREATE TABLE mood (closed boolean)`
  await ask`INSERT INTO mood VALUES (true)`
  // What a full disk or a standby says.
  await ask.query(`CREATE FUNCTION closed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (SELECT closed FROM mood) THEN RAISE EXCEPTION 'cannot execute INSERT in a read-only transaction' USING ERRCODE = '25006'; END IF; RETURN new; END $$`)
  await ask`CREATE TRIGGER closed BEFORE INSERT OR UPDATE ON drafts FOR EACH ROW EXECUTE FUNCTION closed()`
  const draft = (words: string) => ({ content: { words }, revision: 1, editedBy: 'Sam', editedAt: new Date().toISOString() })
  store.saveDraft('home', draft('One'))
  await assert.rejects(store.saved(), /isn’t saved yet/)
  await ask`UPDATE mood SET closed = false`
  await store.settled()
  assert.equal((await ask<{ content: { words: string } }>`SELECT content FROM drafts`)[0]!.content.words, 'One')
  // One that comes in the moment that everything is saved is saved too.
  store.saveDraft('home', draft('Two'))
  await store.saved()
  assert.equal((await ask<{ content: { words: string } }>`SELECT content FROM drafts`)[0]!.content.words, 'Two')
})

test('one thing that Postgres won’t have doesn’t hold up the rest', async (t) => {
  const { store, keeping, ask } = await openRemembering(t)
  const said = t.mock.method(console, 'error', () => {})
  keeping.save('odd', 'INSERT INTO live VALUES ($1, $2)', ['home', 'no such version'])
  store.addEntry('posts/a', 'Sam')
  await store.settled()
  await assert.rejects(store.saved(), /foreign key/, 'even when it’s asked afterwards')
  store.addEntry('posts/b', 'Sam')
  await store.saved()
  assert.equal((await ask`SELECT FROM entries`).length, 2)
  assert.equal(said.mock.callCount(), 1)
})

test('two people at the same moment can’t both be first, or use the same invite', async (t) => {
  const { ask } = await openRemembering(t)
  const people = openPeople(ask)
  const person = (name: string) => ({ name, email: `${name}@example.com`, password: 'correct horse battery' })
  const first = await Promise.allSettled([people.start(person('sam')), people.start(person('kim'))])
  assert.deepEqual(first.map(({ status }) => status).sort(), ['fulfilled', 'rejected'])
  const link = await people.invite('Lee', 'Sam')
  const second = await Promise.allSettled([people.useLink(link, person('lee')), people.useLink(link, person('eve'))])
  assert.deepEqual(second.map(({ status }) => status).sort(), ['fulfilled', 'rejected'])
  const all = await people.list()
  assert.deepEqual([all.length, all.filter((one) => one.owner).length], [2, 1])
  // Two owners can't each make the other the last one.
  for (const one of all) await people.setOwner(one.id, true)
  await Promise.allSettled(all.map((one) => people.setOwner(one.id, false)))
  assert.equal((await people.list()).filter((one) => one.owner).length, 1)
})

test('an older Wiblet leaves a newer database alone', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  const { url, schema } = await it.placeOf('admin')
  await askDatabase(url!, `INSERT INTO ${schema}.changes (number) VALUES (999)`)
  await assert.rejects(it.openAdmin(it.site.url), /A newer Wiblet has changed/)
  await askDatabase(url!, `DELETE FROM ${schema}.changes WHERE number = 999`)
  it.admin = await it.openAdmin(it.site.url)
})

test('a second admin waits until the first has stopped', { skip: !process.env.TEST_POSTGRES && 'The database that comes with Wiblet only ever has one connection' }, async (t) => {
  const it = await install(t)
  const port = 20_000 + Math.floor(Math.random() * 20_000)
  let ready = false
  const second = it.openAdmin(it.site.url, 'admin', undefined, undefined, { port }).then((one) => { ready = true; return one })
  const ask = (path: string) => fetch(`http://localhost:${port}${path}`).then(({ status }) => status, () => 0)
  await until('it’s there', async () => (await ask('/health')) === 200)
  assert.deepEqual([await ask('/ready'), await ask('/api/me')], [503, 503])
  const { body: page } = await it.call('get_page', { page: 'home' })
  assert.equal((await it.call('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'The last words' } })).status, 200)
  assert.equal(ready, false)
  await it.admin.stop()
  it.admin = await second
  assert.equal(await ask('/ready'), 200)
  assert.equal((await it.call('get_page', { page: 'home' })).body.draft.heading, 'The last words')
})

test('someone who’s removed while they’re coming in doesn’t stay', async (t) => {
  const it = await install(t)
  const password = 'correct horse battery'
  const { cookie: sam } = await it.call('start', { name: 'Sam', email: 'sam@example.com', password })
  for (let round = 0; round < 4; round++) {
    const { body: { link } } = await it.call('invite_person', { name: 'Kim' }, { cookie: sam })
    const { cookie, body } = await it.call('join', { token: link.split('#')[1], name: 'Kim', email: 'kim@example.com', password })
    // It's noted now and then that they were here, which takes a moment longer.
    const { url, schema } = await it.placeOf('admin')
    await askDatabase(url!, `UPDATE ${schema}.sessions SET last_seen = now() - interval '2 minutes'`)
    const sockets = Array.from({ length: 30 }, () => {
      const one = new WebSocket(`${it.admin.url.replace('http', 'ws')}/live`, { headers: { cookie } })
      one.on('error', () => undefined)
      return one
    })
    await new Promise((done) => setTimeout(done, round * 3))
    assert.equal((await it.call('remove_person', { person: body.me.id }, { cookie: sam })).status, 200)
    await until('nobody is left', () => sockets.every((one) => one.readyState === 3))
  }
})
