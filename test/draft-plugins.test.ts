// A plugin whose code is in Wiblet and not live yet works on the draft website and in the admin, and touches nothing that's live.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { startHost } from 'wiblet/host'
import { listen } from 'wiblet/http'
import { askDatabase, freePort, install, openDatabaseFor } from './install.ts'
import { browser } from './browser.ts'
import { repository } from './repository.ts'

/** A plugin that keeps what people ask for, and emails someone about it. */
const GEAR = `import { definePlugin, sendsEmail } from 'wiblet'
const all = ({ database }) => database\`SELECT * FROM asks ORDER BY id\`
const add = async (context, what) => { await context.database\`INSERT INTO asks (what) VALUES (\${what})\`; const mail = context.use(sendsEmail); const trouble = mail?.trouble(); if (mail && !trouble) await mail.send({ to: 'crew@example.com', subject: 'Asked', text: what }); return { mode: context.mode, trouble, key: context.settings.GEAR_KEY } }
export const gear = definePlugin({
  name: 'gear', title: 'Gear', uses: [sendsEmail], settings: { GEAR_KEY: { label: 'a key', optional: true } },
  tables: ['CREATE TABLE asks (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, what text NOT NULL)'],
  routes: { ask: async (request, context) => Response.json(await add(context, new URL(request.url).searchParams.get('what'))) },
  screens: { menu: async (context) => [{ kind: 'table', columns: ['Asked for'], rows: (await all(context)).map(({ what }) => ({ cells: [what] })), empty: 'Nobody asked yet.' }] },
  data: { asked: { title: 'Asked', description: 'How many', gives: 'number', run: async (context) => ({ value: (await all(context)).length }) } },
  tools: {
    add: { title: 'Add one', description: 'Adds one', level: 'edit', input: { what: { type: 'text', description: 'What' } }, run: (context, { what }) => add(context, what) },
    clear: { title: 'Clear', description: 'Clears it', level: 'publish', run: async ({ database }) => { await database\`DELETE FROM asks\` } },
    secret: { title: 'Secret', description: 'Secret', level: 'publish', onlyOwners: true, run: () => ({ yes: true }) },
  },
})
`

test('a plugin that isn’t live yet can be tried on draft and in the admin, and nothing of that reaches what’s live', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  // Whatever anyone sends to Resend comes here.
  const sent: string[] = []
  const resend = createServer((request, response) => { let body = ''; request.on('data', (some) => { body += some }); request.on('end', () => { sent.push(body); response.writeHead(200, { 'content-type': 'application/json' }).end('{}') }) })
  const api = await listen(resend, 0)
  t.after(() => { resend.closeAllConnections(); resend.close() })

  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  const site = join(repo.folder, 'src/site.tsx')
  const plain = readFileSync(site, 'utf8')
  const write = (gear: string | undefined) => {
    if (gear) writeFileSync(join(repo.folder, 'src/gear.ts'), `// @ts-nocheck\n${gear}`)
    writeFileSync(site, `import { email } from 'wiblet/email'\n${gear ? "import { gear } from './gear.ts'\n" : ''}${plain.replace('pages: { home }', `pages: { home },\n  plugins: [email({ from: 'us@example.com', api: '${api}' })${gear ? ', gear' : ''}]`)}`)
  }
  write(undefined)
  repo.commit('Begin')
  const key = 'a-key-that-is-long-enough'
  const database = await openDatabaseFor(t)
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0, env: { ...process.env, WIBLET_DATABASE_URL: database } })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const me = browser(it)
  await me.post('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const { status, body } = await me.post(name, input); assert.equal(status, 200, body.message); return body }
  const push = async (message: string) => { repo.commit(message); await ask('build_now'); await it.admin.deploys!.idle() }
  const putLive = async () => { const { code, changes } = await ask('waiting_changes'); const now = await ask('publish_changes', { ...(code && { build: code.build }), pages: changes.map(({ id, revision }: any) => ({ page: id, revision })) }); assert.deepEqual([now.last.failed, now.code], [undefined, undefined]) }
  const gear = async () => (await ask('list_pages')).plugins.find(({ name }: any) => name === 'gear')
  const shows = async (website: string) => { const { blocks } = await ask('plugin_screen', { plugin: 'gear', place: 'menu', website }); return blocks[0].rows.map(({ cells }: any) => cells[0]) }
  const columns = async () => (await askDatabase<{ name: string }>(database, "SELECT column_name AS name FROM information_schema.columns WHERE table_schema = 'gear' ORDER BY ordinal_position")).map(({ name }) => name)
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  await putLive()

  // Both websites have a key for email. Only the live one may ever use it.
  await ask('change_plugin_setting', { plugin: 'email', name: 'RESEND_API_KEY', where: 'live', value: 're_live' })
  await ask('change_plugin_setting', { plugin: 'email', name: 'RESEND_API_KEY', where: 'test', value: 're_test' })
  write(GEAR)
  await push('Add gear')
  assert.deepEqual((({ notLive, leaves, draft }) => [notLive, leaves, draft.screens])(await gear()), [true, undefined, ['menu']])
  assert.deepEqual((await ask('waiting_changes')).code.plugins, { adds: [{ name: 'gear', title: 'Gear' }], takesAway: [] })
  assert.deepEqual(await shows('draft'), [])
  await ask('change_plugin_setting', { plugin: 'gear', name: 'GEAR_KEY', where: 'live', value: 'the live key' })
  const tried = await ask('use_plugin', { plugin: 'gear', tool: 'add', input: { what: 'A desk' }, website: 'draft' })
  assert.deepEqual(tried, { mode: 'test', trouble: 'The draft website doesn’t send email.' }, 'it has none of the live website’s keys')
  // So does what a visitor of the draft website does.
  await me.go((await ask('deploys')).test.link)
  assert.equal((await (await me.go(`http://localhost:${testPort}/_plugins/gear/ask?what=A+speaker`)).json() as any).mode, 'test')
  assert.deepEqual(await shows('draft'), ['A desk', 'A speaker'])
  assert.deepEqual([(await ask('get_data', { data: 'gear/asked', website: 'draft' })).value, (await ask('list_data')).data.some(({ data }: any) => data === 'gear/asked')], [2, false])
  // The live website knows nothing of it, and has no table for it.
  assert.equal((await me.post('plugin_screen', { plugin: 'gear', place: 'menu' })).status, 502)
  assert.match((await me.post('use_plugin', { plugin: 'gear', tool: 'add', input: { what: 'No' } })).body.message, /once the code in Wiblet is live/)
  assert.deepEqual([await columns(), (await fetch(`${live.url}/_plugins/gear/ask?what=No`)).status], [[], 404])

  // An agent can try it too, as far as it was let in, and by a name that never means the live one.
  const agents = Object.fromEntries(await Promise.all(['read', 'edit', 'publish'].map(async (level) => [level, (await me.post('agents', { name: level, level })).body.token])))
  const agent = (level: string, name: string, input: object = {}) => it.call(name, input, { authorization: `Bearer ${agents[level]}` })
  assert.deepEqual((await agent('edit', 'try_plugin', { plugin: 'gear' })).body.tools.map(({ name }: any) => name), ['add', 'clear'])
  assert.equal((await agent('edit', 'try_plugin', { plugin: 'gear', tool: 'add', input: { what: 'A stand' } })).body.answer.mode, 'test')
  assert.deepEqual([(await agent('read', 'try_plugin', { plugin: 'gear' })).status, (await agent('edit', 'try_plugin', { plugin: 'gear', tool: 'clear' })).status, (await agent('publish', 'try_plugin', { plugin: 'gear', tool: 'secret' })).status, (await agent('publish', 'gear_clear')).status, (await agent('read', 'plugin_screen', { plugin: 'gear', place: 'menu', website: 'draft' })).status], [403, 403, 403, 404, 403])
  const offered = async (level: string) => Object.keys((await (await fetch(`${it.admin.url}/api`, { headers: { authorization: `Bearer ${agents[level]}` } })).json() as any).paths).filter((path) => /gear|try_plugin/.test(path))
  assert.deepEqual([await offered('read'), await offered('publish')], [[], ['/api/try_plugin']])

  // Once it's live it starts with nothing, because what someone tried stays on draft.
  await putLive()
  assert.deepEqual([(await gear()).draft, (await gear()).notLive, await shows('live'), await shows('draft')], [undefined, undefined, [], ['A desk', 'A speaker', 'A stand']])
  assert.equal(sent.length, 0)
  assert.deepEqual(await ask('use_plugin', { plugin: 'gear', tool: 'add', input: { what: 'For real' } }), { mode: 'live', key: '[GEAR_KEY]' }, 'it has the live key, which nobody gets to read')
  assert.equal(sent.length, 1)
  assert.deepEqual(await offered('edit'), ['/api/try_plugin', '/api/gear_add'])

  // A newer version with another column and another page. Visitors keep the older one, and its table stays as it was.
  write(GEAR.replace("NOT NULL)'],", "NOT NULL)', \"ALTER TABLE asks ADD COLUMN many int NOT NULL DEFAULT 1\"],").replace('cells: [what]', "cells: [what + ' twice']").replace('({ what }) =>', '({ what }) =>').replace('  data:', "  pages: { more: { title: 'More', show: () => [{ kind: 'text', text: 'More' }] } },\n  data:"))
  await push('Count them')
  const both = await gear()
  assert.deepEqual([both.notLive, both.pages, both.draft.pages], [undefined, [], [{ name: 'more', title: 'More' }]])
  assert.deepEqual([await shows('live'), await shows('draft')], [['For real'], ['A desk twice', 'A speaker twice', 'A stand twice']])
  assert.deepEqual(await columns(), ['id', 'what'])
  assert.equal((await ask('plugin_screen', { plugin: 'gear', place: 'menu', page: 'more', website: 'draft' })).blocks[0].text, 'More')
  await ask('use_plugin', { plugin: 'gear', tool: 'clear', website: 'draft' })
  assert.deepEqual([await shows('live'), await shows('draft')], [['For real'], []])

  // A change to a step that has run is made again on draft, where it's only for trying, and never gets to the live one.
  write(GEAR.replace('what text NOT NULL', 'what text NOT NULL, size text'))
  await push('Change a step')
  assert.deepEqual(await shows('draft'), [])
  const { code } = await ask('waiting_changes')
  assert.match((await ask('publish_changes', { build: code.build, pages: [] })).last.failed, /Change 1 to the tables of Gear says something else/)
  assert.deepEqual([await shows('live'), await columns()], [['For real'], ['id', 'what']])

  // Code without it takes it off draft. Visitors have it until that code is live, and what it kept stays.
  write(undefined)
  await push('No gear')
  assert.deepEqual((({ leaves, draft }) => [leaves, draft])(await gear()), [true, undefined])
  assert.deepEqual((await ask('waiting_changes')).code.plugins, { adds: [], takesAway: [{ name: 'gear', title: 'Gear' }] })
  assert.match((await me.post('use_plugin', { plugin: 'gear', tool: 'clear', website: 'draft' })).body.message, /doesn’t have Gear any more/)
  assert.deepEqual(await shows('live'), ['For real'])
  await putLive()
  assert.equal(await gear(), undefined)
  assert.deepEqual((await askDatabase<{ what: string }>(database, 'SELECT what FROM gear.asks')).map(({ what }) => what), ['For real'])
  assert.equal(sent.length, 1, 'nothing that happened on draft was ever emailed')
  await live.stop()
})
