// What plugins keep in the website's Postgres database, and what each of them can't get at.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { connect, createServer, type Socket } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { definePlugin, type Plugin, type PluginContext, type TableChange } from 'wiblet'
import { forms, defineForm } from 'wiblet/forms'
import { askDatabase, openDatabaseFor } from './install.ts'
import { breaks } from '../packages/wiblet/src/tables.ts'
import { openWebsite } from './website.ts'

/** A plugin whose one tool runs what the test gives it. */
function plugin(name: string, about: Partial<Plugin>, run: (context: PluginContext) => unknown = () => ({})) {
  const one = { ask: run }
  return Object.assign(definePlugin({ name, title: name, ...about, tools: { ask: { title: 'Ask', description: 'Ask', level: 'read', run: (context) => one.ask(context) } } }), { set: (next: typeof run) => { one.ask = next } })
}
const ORDERS = 'CREATE TABLE orders (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, words jsonb NOT NULL, day date, price numeric, at timestamptz NOT NULL DEFAULT now())'

test('each plugin has its own tables, and only reads what it asked for', async (t) => {
  const shop = plugin('my-shop', { tables: [ORDERS, 'CREATE TABLE secrets (word text)'] })
  const [report, nosy] = [plugin('report', { reads: ['my_shop.orders', 'content'], tables: ['CREATE TABLE runs (id int)'] }), plugin('nosy', { tables: ['CREATE TABLE notes (id int)'] })]
  const site = await openWebsite(t, [shop, report, nosy], {})
  const ask = async (one: ReturnType<typeof plugin>, run: (context: PluginContext) => unknown) => { one.set(run); const { status, body } = await site.tool(one.name, 'ask'); return status === 200 ? body.answer : body.message }

  // What it gives back is plain JavaScript, and what someone typed is only ever a value.
  const typed = "'); DROP TABLE orders; --"
  await ask(shop, ({ database }) => database`INSERT INTO orders (words, day, price) VALUES (${{ typed, list: [1] }}, ${'2026-12-30'}, ${'19.90'})`)
  assert.deepEqual(await ask(shop, async ({ database }) => { const [one] = await database<{ at: Date }>`SELECT *, count(*) OVER () AS many FROM orders WHERE words->>'typed' = ${typed}`; return { ...one, at: one!.at instanceof Date } }), { id: 1, words: { typed, list: [1] }, day: '2026-12-30', price: '19.90', at: true, many: 1 })
  assert.deepEqual(await ask(shop, ({ database }) => database.query('SELECT id FROM orders WHERE id = $1', [1])), [{ id: 1 }])

  assert.deepEqual(await ask(report, ({ database }) => database`SELECT id FROM my_shop.orders`), [{ id: 1 }])
  assert.match(await ask(report, ({ database }) => database`DELETE FROM my_shop.orders`), /permission denied for table orders\. A plugin only gets its own tables/)
  assert.match(await ask(report, ({ database }) => database`SELECT * FROM my_shop.secrets`), /permission denied/)
  assert.match(await ask(nosy, ({ database }) => database`SELECT * FROM my_shop.orders`), /permission denied/)
  assert.match(await ask(nosy, ({ database }) => database`SELECT * FROM wiblet.table_changes`), /permission denied/)
  assert.deepEqual((await ask(report, ({ content }) => content())).map(({ id, path }: { id: string; path: string }) => [id, path]), [['home', '/']])
  assert.match(await ask(nosy, ({ content }) => content()), /Put "content" in its reads first/)
  // What someone typed stays out of the error, so it stays out of the log.
  assert.equal(await ask(nosy, async ({ database }) => { await database`CREATE TABLE people (email text UNIQUE)`; await database`INSERT INTO people VALUES ('ana@example.com')`; try { await database`INSERT INTO people VALUES ('ana@example.com')`; return 'no' } catch (error) { return [JSON.stringify({ ...error as object }), (error as Error).message].join(' ') } }), '{"code":"23505","constraint":"people_email_key","table":"people"} duplicate key value violates unique constraint "people_email_key"')
  // They take turns on the same connections, and nobody ends up as somebody else.
  shop.set(({ database }) => database.transaction(async (database) => { await database`SELECT pg_sleep(0.01)`; return database`SELECT current_schema() AS who` }))
  nosy.set(({ database }) => database`SELECT current_schema() AS who`)
  const who = await Promise.all(Array.from({ length: 40 }, async (_, index) => (await site.tool(index % 2 ? 'my-shop' : 'nosy', 'ask')).body.answer[0].who))
  assert.deepEqual(who, who.map((_, index) => (index % 2 ? 'my_shop' : 'nosy')))

  // All of it, or none.
  assert.match(await ask(shop, ({ database }) => database.transaction(async (database) => { await database`INSERT INTO orders (words) VALUES (${{}})`; throw new Error('No seats left') })), /No seats left/)
  assert.equal((await ask(shop, ({ database }) => database`SELECT * FROM orders`)).length, 1)
})

test('tables change by adding to them, so an older build still works', async (t) => {
  const database = await openDatabaseFor(t)
  const first = 'CREATE TABLE people (name text)'
  /** What a build with these changes says, and what it sees. */
  const build = async (tables: TableChange[], run: (context: PluginContext) => unknown = ({ database }) => database`SELECT * FROM people`) => { const { status, body } = await (await openWebsite(t, [plugin('list', { tables }, run)], {}, { database })).tool('list', 'ask'); return status === 200 ? body.answer : body.message as string }
  await build([first], ({ database }) => database`INSERT INTO people (name) VALUES ('Ana')`)
  const added = [first, 'ALTER TABLE people ADD COLUMN town text']
  assert.deepEqual(await build(added), [{ name: 'Ana', town: null }])
  assert.deepEqual(await build([first], ({ database }) => database`INSERT INTO people (name) VALUES ('Bo') RETURNING name`), [{ name: 'Bo' }], 'going back')
  assert.match(await build([`${first} `, 'ALTER TABLE people ADD COLUMN place text']), /Change 2 to the tables of list says something else than when it was made here/)
  // One that fails takes the others with it.
  assert.match(await build([...added, 'ALTER TABLE people ADD COLUMN age int', 'ALTER TABLE nobody ADD COLUMN x int']), /Change 4 to the tables of list failed: relation "nobody" does not exist/)
  assert.deepEqual(Object.keys((await build(added))[0]), ['name', 'town'])

  await assert.rejects(build([...added, 'DROP TABLE people']), /might break the builds from before it: DROP TABLE people\. Only add/)
  await build([...added, { sql: 'ALTER TABLE people DROP COLUMN name', breaksOlder: true }])
  assert.match(await build(added), /were changed for a newer build, in a way that this one can’t work with\. Use a newer build/)
})

test('a database for trying things starts again when the tables don’t fit, and no other does', async (t) => {
  const database = await openDatabaseFor(t)
  const build = async (sql: string, throwaway: boolean) => { const { status, body } = await (await openWebsite(t, [plugin('list', { tables: [sql] }, ({ database }) => database`INSERT INTO people DEFAULT VALUES RETURNING *`), plugin('other', { tables: ['CREATE TABLE kept (id int GENERATED ALWAYS AS IDENTITY)'] }, ({ database }) => database`INSERT INTO kept DEFAULT VALUES RETURNING id`)], {}, { database, throwaway })).tool('list', 'ask'); return status === 200 ? body.answer : body.message as string }
  assert.deepEqual(await build("CREATE TABLE people (name text DEFAULT 'a')", false), [{ name: 'a' }])
  assert.match(await build("CREATE TABLE people (town text DEFAULT 'b')", false), /says something else/)
  await askDatabase(database, 'INSERT INTO other.kept DEFAULT VALUES')
  assert.deepEqual(await build("CREATE TABLE people (town text DEFAULT 'b')", true), [{ town: 'b' }])
  assert.equal((await askDatabase(database, 'SELECT * FROM other.kept')).length, 1, 'the others keep theirs')
})

test('a backup that was put into a new server works, though it says nothing about who owns what', async (t) => {
  const database = await openDatabaseFor(t)
  const list = () => plugin('list', { tables: [ORDERS, 'CREATE VIEW days AS SELECT day FROM orders'] }, ({ database }) => database`INSERT INTO orders (words) VALUES ('{}') RETURNING id, (SELECT count(*) FROM days) AS before`)
  const reader = () => plugin('reader', { reads: ['list.orders'] }, ({ database }) => database`SELECT id FROM list.orders`)
  const first = await openWebsite(t, [list(), reader()], {}, { database })
  assert.deepEqual((await first.tool('list', 'ask')).body.answer, [{ id: 1, before: 0 }])
  // What pg_restore leaves with --no-owner and --no-privileges.
  await askDatabase(database, "CREATE TYPE list.size AS ENUM ('s'); CREATE FUNCTION list.one() RETURNS int LANGUAGE sql AS 'SELECT 1'; CREATE TABLE list.newer (id int); ALTER SCHEMA list OWNER TO CURRENT_USER")
  const roles = (await askDatabase<{ name: string }>(database, "SELECT rolname AS name FROM pg_roles WHERE rolname LIKE current_database() || '\\_%'")).map(({ name }) => `"${name}"`)
  assert.equal(roles.length, 2)
  await askDatabase(database, `REASSIGN OWNED BY ${roles} TO CURRENT_USER; DROP OWNED BY ${roles}`)
  const next = await openWebsite(t, [list(), reader()], {}, { database })
  await next.website.prepare()
  assert.deepEqual(await askDatabase(database, "SELECT 1 AS wrong FROM pg_class WHERE relnamespace = 'list'::regnamespace AND relowner = current_user::regrole UNION ALL SELECT 1 FROM pg_type WHERE typname = 'size' AND typowner = current_user::regrole UNION ALL SELECT 1 FROM pg_proc WHERE proname = 'one' AND proowner = current_user::regrole"), [])
  assert.deepEqual((await next.tool('list', 'ask')).body.answer, [{ id: 2, before: 1 }])
  assert.equal((await next.tool('reader', 'ask')).body.answer.length, 2)
})

test('only what an older build can live with is taken as adding', () => {
  for (const sql of ['ALTER TABLE a DROP COLUMN b', 'ALTER TABLE a DROP b', 'ALTER TABLE a RENAME b TO c', 'alter table a alter column b set not null', 'ALTER TABLE a ALTER b TYPE int USING 1', 'ALTER TABLE a ALTER b DROP DEFAULT', 'ALTER TABLE a ADD COLUMN b int NOT NULL', 'ALTER TABLE a ADD b numeric(10,2) NOT NULL', 'ALTER TABLE a ADD b int, DROP c', 'ALTER TABLE a ADD CONSTRAINT c UNIQUE (b)', 'CREATE UNIQUE INDEX c ON a (b)', 'DROP INDEX c', 'ALTER TABLE a SET SCHEMA c', 'DELETE FROM a', 'TRUNCATE a']) assert.ok(breaks(sql), sql)
  for (const sql of ['ALTER TABLE a ADD COLUMN type text', 'ALTER TABLE a ADD b int NOT NULL DEFAULT 0', "/* DROP TABLE a */ CREATE TABLE b (words text NOT NULL DEFAULT 'RENAME') -- TRUNCATE a", 'CREATE TABLE b (c int); CREATE UNIQUE INDEX d ON b (c); ALTER TABLE b ADD d int NOT NULL', 'CREATE INDEX c ON a (b)', 'ALTER TABLE a ALTER b DROP NOT NULL', 'UPDATE a SET b = 1', 'CREATE FUNCTION f() RETURNS void LANGUAGE sql AS $$ DELETE FROM a; $$']) assert.equal(breaks(sql), undefined, sql)
})

test('a transaction says so when nothing was kept, and ends when it ends', async (t) => {
  const list = plugin('list', { tables: ['CREATE TABLE people (name text UNIQUE, age int)'] })
  const site = await openWebsite(t, [list], {})
  const ask = async (run: (context: PluginContext) => unknown) => { list.set(run); const { status, body } = await site.tool('list', 'ask'); return status === 200 ? body.answer : body.message }
  await ask(({ database }) => database`INSERT INTO people (name) VALUES ('Ana')`)
  assert.match(await ask(({ database }) => database.transaction(async (database) => { await database`INSERT INTO people (name) VALUES ('Bo')`; await database`INSERT INTO people (name) VALUES ('Ana')`.catch(() => undefined) })), /none of it was kept/)
  assert.match(await ask(async ({ database }) => { const late = await database.transaction(async (database) => ({ database })); return late.database`SELECT 1` }), /That transaction is over/)
  // What a visitor typed isn't in what goes wrong, or in the log.
  const words = await ask(({ database }) => database.query('INSERT INTO people (age) VALUES ($1)', ['ana@example.com']))
  assert.equal(words, 'Postgres couldn’t use one of the values (22P02, invalid input syntax for type integer)')
  assert.deepEqual(await ask(({ database }) => database`INSERT INTO people (name) VALUES (${'C\u0000y\ud83d'}) RETURNING name`), [{ name: 'Cy\ufffd' }])
  assert.equal((await ask(({ database }) => database`SELECT * FROM people`)).length, 2)
  // One inside another is taken back by itself, and several at once take turns.
  assert.equal(await ask(({ database }) => database.transaction(async (database) => {
    await database`INSERT INTO people (name) VALUES ('Dee')`
    const add = (name: string, fails = false) => database.transaction(async (database) => { await database`INSERT INTO people (name) VALUES (${name})`; if (fails) throw new Error('No') }).catch((error: Error) => error.message)
    return (await Promise.all([add('Eli'), add('Flo', true), add('Ana'), add('Gus')])).filter(Boolean).length
  })), 2)
  assert.deepEqual((await ask(({ database }) => database`SELECT name FROM people WHERE name > 'D' ORDER BY name`)).map(({ name }: { name: string }) => name), ['Dee', 'Eli', 'Gus'])
})

test('what plugins kept in SQLite comes across, once', async (t) => {
  const data = mkdtempSync(join(tmpdir(), 'wiblet-old-'))
  t.after(() => rmSync(data, { recursive: true, force: true }))
  mkdirSync(join(data, 'plugins'))
  const old = new DatabaseSync(join(data, 'plugins/forms.db'))
  old.exec('PRAGMA journal_mode = WAL; CREATE TABLE answers (id TEXT PRIMARY KEY, form TEXT NOT NULL, page TEXT NOT NULL, at TEXT NOT NULL, answers TEXT NOT NULL, spam INTEGER NOT NULL DEFAULT 0, email TEXT, gone TEXT)')
  for (const [id, spam] of [['a', 0], ['b', 1]] as const) old.prepare('INSERT INTO answers VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, 'contact', '/', `2026-12-0${spam + 1}T10:00:00.000Z`, JSON.stringify({ name: `Zoë "${id}"` }), spam, null, 'x')
  old.close()
  const lists = new DatabaseSync(join(data, 'plugins/list.db'))
  lists.exec("CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO people VALUES (7, 'Ana')")
  lists.close()
  const votes = new DatabaseSync(join(data, 'plugins/votes.db'))
  votes.exec("CREATE TABLE votes (dish TEXT); INSERT INTO votes VALUES ('soup'), ('soup'), ('pie'), ('soup')")
  votes.close()
  const database = await openDatabaseFor(t)
  const open = () => openWebsite(t, [forms({ forms: { contact: defineForm({ title: 'Contact', fields: { name: { kind: 'text', label: 'Name' } } }) } }), plugin('list', { tables: ['CREATE TABLE people (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text)'] }, ({ database }) => database`INSERT INTO people (name) VALUES ('Bo') RETURNING id`), plugin('votes', { tables: ['CREATE TABLE votes (dish text)'] }, ({ database }) => database`SELECT count(*) AS many FROM votes`)], {}, { database, data })
  let site = await open()
  const answers = async (spam: boolean) => (await site.tool('forms', 'list_answers', { form: 'contact', spam })).body.answer.answers
  assert.deepEqual(await answers(false), [{ id: 'a', form: 'contact', page: '/', at: '2026-12-01T10:00:00.000Z', values: { name: 'Zoë "a"' }, spam: false }])
  assert.equal((await answers(true)).length, 1)
  assert.deepEqual((await site.tool('list', 'ask')).body.answer, [{ id: 8 }], 'and it counts on from there')
  assert.deepEqual((await site.tool('votes', 'ask')).body.answer, [{ many: 4 }], 'the same row more than once')
  await site.tool('forms', 'delete_answer', { id: 'a' })
  // The build from before is still in use for a while, because the new one wasn't put live. One of its rows makes no sense to Postgres.
  const again = new DatabaseSync(join(data, 'plugins/forms.db'))
  for (const [id, at, words] of [['c', '2026-12-03T10:00:00.000Z', '{"name":"C\\u0000y"}'], ['d', 'some time', '{}'], ['e', '2026-12-05T10:00:00.000Z', '{"name":"Eli"}']]) again.prepare('INSERT INTO answers VALUES (?, ?, ?, ?, ?, 0, NULL, NULL)').run(id!, 'contact', '/', at!, words!)
  again.close()
  site = await open()
  assert.deepEqual((await answers(false)).map(({ id }: { id: string }) => id), ['e'], 'one that was deleted since doesn’t come back, and one bad row stops no others')
  const last = new DatabaseSync(join(data, 'plugins/forms.db'))
  last.prepare("INSERT INTO answers VALUES ('f', 'contact', '/', '2026-12-06T10:00:00.000Z', '{}', 0, NULL, NULL)").run()
  last.close()
  await site.website.bringTheRest()
  assert.deepEqual((await site.tool('votes', 'ask')).body.answer, [{ many: 4 }])
  assert.deepEqual((await answers(false)).map(({ id }: { id: string }) => id), ['f', 'e'])
})

test('a backup that’s put back while the website runs needs no restart', async (t) => {
  const list = plugin('list', { tables: ['CREATE TABLE people (name text)'] }, ({ database }) => database`INSERT INTO people VALUES ('Ana') RETURNING *`)
  const site = await openWebsite(t, [list], {})
  assert.equal((await site.tool('list', 'ask')).status, 200)
  await askDatabase(site.database, 'DROP SCHEMA list CASCADE; DROP SCHEMA wiblet CASCADE')
  assert.equal((await site.tool('list', 'ask')).status, 422)
  assert.equal((await site.tool('list', 'ask')).status, 200)
})

test('the pages work while the database is off, and its plugins do again once it’s back', async (t) => {
  const real = new URL(await openDatabaseFor(t))
  // It's behind an address here, so nobody waits for its first start.
  await askDatabase(real.href, 'SELECT 1')
  const socket = real.searchParams.get('host')
  let off = true
  const open = new Set<Socket>()
  const between = createServer((one) => {
    if (off) return void one.destroy()
    const other = socket ? connect(join(socket, '.s.PGSQL.5432')) : connect(Number(real.port), real.hostname)
    for (const end of [one, other]) { open.add(end); end.on('error', () => undefined); end.on('close', () => { one.destroy(); other.destroy() }) }
    one.pipe(other).pipe(one)
  })
  await new Promise<void>((done) => between.listen(0, '127.0.0.1', done))
  t.after(() => between.close())
  const url = new URL(real.href.replace(/\?.*/, ''))
  Object.assign(url, { hostname: '127.0.0.1', port: String((between.address() as { port: number }).port) })
  const list = plugin('list', { tables: ['CREATE TABLE people (name text)'] }, ({ database }) => database`SELECT 1 AS here`)
  const site = await openWebsite(t, [list], {}, { database: url.href })
  const check = async () => (await fetch(`${site.url}/_wiblet/check`, { headers: { authorization: 'Bearer key' } })).json() as Promise<{ trouble?: string }>
  assert.match((await check()).trouble!, /can’t reach its database right now/)
  assert.equal((await fetch(site.url)).status, 200)
  assert.match((await site.tool('list', 'ask')).body.message, /can’t reach its database right now/)
  off = false
  assert.equal((await check()).trouble, undefined)
  assert.deepEqual((await site.tool('list', 'ask')).body.answer, [{ here: 1 }])
  // It goes in the middle of something.
  off = true
  list.set(({ database }) => database.transaction(async (database) => { await database`INSERT INTO people (name) VALUES ('Ana')`; for (const one of open) one.destroy(); await database`SELECT 1` }))
  assert.match((await site.tool('list', 'ask')).body.message, /lost its database in the middle of something/)
  off = false
  list.set(({ database }) => database`SELECT count(*) AS many FROM people`)
  assert.deepEqual((await site.tool('list', 'ask')).body.answer, [{ many: 0 }])
  assert.ok(!/postgres:|password/.test((await check()).trouble ?? ''))
})

test('a website waits for the database that comes with Wiblet while that’s being made', async (t) => {
  const real = new URL(await openDatabaseFor(t))
  const socket = real.searchParams.get('host')
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-slow-'))
  // On a small server the first start takes longer than anyone would wait for a database that's stuck.
  let up = false
  const slow = createServer(async (one) => {
    one.on('error', () => undefined)
    if (!up) await new Promise((done) => setTimeout(done, 6500))
    up = true
    const other = socket ? connect(join(socket, '.s.PGSQL.5432')) : connect(Number(real.port), real.hostname)
    for (const end of [one, other]) { end.on('error', () => undefined); end.on('close', () => { one.destroy(); other.destroy() }) }
    one.pipe(other).pipe(one)
  })
  await new Promise<void>((done) => slow.listen(join(folder, '.s.PGSQL.5432'), done))
  t.after(() => { slow.close(); rmSync(folder, { recursive: true, force: true }) })
  const url = new URL(real)
  url.searchParams.set('host', folder)
  const site = await openWebsite(t, [plugin('list', { tables: ['CREATE TABLE people (name text)'] }, ({ database }) => database`SELECT 1 AS here`)], {}, { database: url.href })
  const check = await fetch(`${site.url}/_wiblet/check`, { headers: { authorization: 'Bearer key' } })
  assert.equal((await check.json() as { trouble?: string }).trouble, undefined)
  assert.deepEqual((await site.tool('list', 'ask')).body.answer, [{ here: 1 }])
})

test('a plugin that asks for what can’t be is stopped before it runs', async (t) => {
  await assert.rejects(openWebsite(t, [plugin('report', { reads: ['shop.orders'] })], {}), /can’t read "shop\.orders"/)
  await assert.rejects(openWebsite(t, [plugin('public', { tables: ['CREATE TABLE x (id int)'] })], {}), /the database has a use for that name/)
  const site = await openWebsite(t, [plugin('shop', { tables: [ORDERS] }), plugin('report', { reads: ['shop.other'] }, ({ database }) => database`SELECT 1`), plugin('none', {}, ({ database }) => database`SELECT 1`)], {})
  assert.match((await site.tool('report', 'ask')).body.message, /report reads “shop\.other”, and there’s no such table/)
  assert.match((await site.tool('none', 'ask')).body.message, /none has no tables/)
  assert.equal((await askDatabase(site.database, 'SELECT 1 AS one')).length, 1)
})
