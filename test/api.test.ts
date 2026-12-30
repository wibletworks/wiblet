// The admin's API for scripts and other apps. It has the same list as MCP.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { z } from 'zod'
import { describeAnswers, FILE } from '../apps/admin/answers.ts'
import { offeredTo } from '../apps/admin/src/api.ts'
import { operations, type Context } from '../apps/admin/src/operations.ts'
import { install } from './install.ts'

type It = Awaited<ReturnType<typeof install>>
/** What a script with a token gets. */
async function script(it: It, level: 'read' | 'edit' | 'publish') {
  const { token } = (await it.call('agents', { name: `A ${level} script`, level })).body
  const headers = { authorization: `Bearer ${token}` }
  const read = async (response: Response) => ({ status: response.status, body: await response.json() as any })
  return {
    headers,
    describe: async () => (await read(await fetch(`${it.admin.url}/api`, { headers }))).body,
    ask: async (name: string, body?: string | object) => read(await fetch(`${it.admin.url}/api/${name}`, { method: 'POST', headers, ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }) })),
    tools: async () => (await read(await fetch(`${it.admin.url}/mcp`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) }))).body.result.tools as { name: string; title: string; inputSchema: { properties?: object; required?: string[] } }[],
  }
}

test('the API describes itself, with the same list as MCP and only what the token can do', async (t) => {
  const it = await install(t)
  const seen: Record<string, string[]> = {}
  for (const level of ['read', 'edit', 'publish'] as const) {
    const its = await script(it, level)
    const [api, tools] = [await its.describe(), await its.tools()]
    assert.equal(api.openapi, '3.1.0')
    assert.equal(api.servers[0].url, it.admin.url)
    seen[level] = Object.keys(api.paths)
    assert.deepEqual(seen[level], tools.map(({ name }) => `/api/${name}`), level)
    for (const { name, title, inputSchema } of tools) {
      const { post } = api.paths[`/api/${name}`]
      const { schema } = post.requestBody.content['application/json']
      assert.equal(post.summary, title)
      assert.deepEqual([Object.keys(schema.properties ?? {}), schema.required ?? [], post.requestBody.required], [Object.keys(inputSchema.properties ?? {}), inputSchema.required ?? [], !!inputSchema.required?.length], name)
    }
  }
  assert.ok(seen.read!.includes('/api/get_page') && !seen.read!.includes('/api/save_draft') && !seen.read!.includes('/api/forms_list_answers'))
  assert.ok(seen.edit!.includes('/api/forms_list_answers') && !seen.edit!.includes('/api/publish_page'))
  for (const name of ['invite_person', 'connect_repository', 'put_live', 'set_secret', 'remove_secret', 'use_plugin', 'forms_set_recipients']) assert.ok(!seen.publish!.includes(`/api/${name}`), name)
})

test('a script changes a page and uses a plugin, one request at a time', async (t) => {
  const it = await install(t)
  const [writer, looker] = [await script(it, 'publish'), await script(it, 'read')]
  // It works before anyone has opened the admin, and with nothing sent along.
  assert.deepEqual((await writer.ask('forms_list_answers', { form: 'feedback' })).body, { answers: [] })
  assert.equal((await writer.ask('list_pages')).body.pages[0].id, 'home')
  const page = (await writer.ask('get_page', { page: 'home' })).body
  const saved = (await writer.ask('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'Sent by a script' } })).body
  assert.equal(saved.editedBy, 'A publish script')
  assert.equal((await writer.ask('publish_page', { page: 'home', revision: saved.revision })).status, 200)
  assert.match((await it.visit()).html, /<h1>Sent by a script<\/h1>/)

  const says = async (status: number, code: string | undefined, words: RegExp, answer: ReturnType<typeof writer.ask>) => { const { status: got, body } = await answer; assert.deepEqual([got, body.code], [status, code], JSON.stringify(body)); assert.match(body.message, words) }
  await says(403, 'not_allowed', /only look/, looker.ask('save_draft', { page: 'home', revision: 0, changes: {} }))
  await says(403, 'not_allowed', /didn’t let you/, looker.ask('forms_list_answers', { form: 'feedback' }))
  await says(403, 'not_allowed', /Only an owner/, writer.ask('forms_set_recipients', { form: 'feedback', addresses: 'eve@example.com' }))
  await says(403, 'not_allowed', /Only an owner/, writer.ask('set_secret', { name: 'SHOP_KEY', where: 'live', value: 'x' }))
  await says(404, 'not_found', /no operation called "forms_nothing"/, writer.ask('forms_nothing'))
  await says(404, 'not_found', /no operation called "toString"/, writer.ask('toString'))
  await says(409, 'changed_since', /revision 0/, writer.ask('publish_page', { page: 'home', revision: 0 }))
  await says(422, 'invalid', /form/, writer.ask('forms_list_answers', {}))
  await says(400, undefined, /can’t be read/, writer.ask('list_pages', '{"page'))
  await says(404, 'not_found', /no operation called "agents"/, writer.ask('agents', { name: 'Another way in', level: 'publish' }))
  await says(403, 'not_allowed', /Only an owner/, writer.ask('invite_person', { name: 'Eve' }))
  await says(413, undefined, /too much/, writer.ask('list_pages', 'x'.repeat(28_000_001)))
  const upside = await fetch(`${it.admin.url}/api`, { method: 'POST', headers: writer.headers, body: '{}' })
  assert.deepEqual([upside.status, upside.headers.get('allow')], [405, 'GET'])
  const wrong = await fetch(`${it.admin.url}/api/list_pages`, { headers: writer.headers })
  assert.deepEqual([wrong.status, wrong.headers.get('allow'), (await wrong.json() as any).message], [405, 'POST', 'Send JSON with POST.'])

  // On your own computer, that's you. Once someone has an account, everyone needs a way in.
  assert.equal((await fetch(`${it.admin.url}/api`)).status, 200)
  await it.call('start', { name: 'Sam Lee', email: 'sam@example.com', password: 'a long password for tests' })
  assert.equal((await fetch(`${it.admin.url}/api`)).status, 401)
  assert.equal((await fetch(`${it.admin.url}/api`, { headers: { authorization: 'Bearer wrong' } })).status, 401)
})

test('the API says what each answer looks like, and that’s how it is', async (t) => {
  assert.equal(readFileSync(FILE, 'utf8'), describeAnswers(), 'What an operation gives back has changed. Run: node apps/admin/answers.ts')
  const it = await install(t)
  const its = await script(it, 'publish')
  const api = await its.describe()
  // Nothing may be there that isn't described.
  const strict = (_: string, one: any) => (one?.type === 'object' && one.properties && !one.additionalProperties ? { ...one, additionalProperties: false } : one)
  const { schemas } = JSON.parse(JSON.stringify(api.components).replaceAll('#/components/schemas/', '#/$defs/'), strict)
  const wrong: string[] = []
  const ask = async (name: string, input: object = {}) => {
    const { status, body } = await its.ask(name, input)
    assert.equal(status, 200, `${name}: ${body.message}`)
    check(name, body)
    return body
  }
  const check = (name: string, body: unknown) => {
    const { schema } = JSON.parse(JSON.stringify(api.paths[`/api/${name}`].post.responses[200].content['application/json']).replaceAll('#/components/schemas/', '#/$defs/'), strict)
    assert.ok(Object.keys(schema).length, name)
    const { error } = z.fromJSONSchema({ ...schema, $defs: schemas }).safeParse(body)
    if (error) wrong.push(`${name}: ${error.message}`)
  }
  const { id } = await ask('add_media', { name: 'dot.png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' })
  const entry = await ask('create_entry', { collection: 'posts', title: 'Described' })
  const saved = await ask('save_draft', { page: entry.id, revision: entry.revision, changes: { summary: 'Short', body: `![A dot](/media/${id})` } })
  await ask('publish_page', { page: entry.id, revision: saved.revision })
  for (const page of ['home', entry.id]) await ask('get_page', { page })
  for (const name of ['list_pages', 'live_content', 'list_media', 'list_people', 'list_secrets', 'list_redirects', 'seo_report']) if (Object.hasOwn(operations, name)) await ask(name)
  await ask('list_entries', { collection: 'posts' })
  await ask('page_history', { page: entry.id })
  await ask('preview_page', { page: entry.id })
  // A page with sections.
  check('get_page', (await (await install(t, join(import.meta.dirname, 'gigs'))).call('get_page', { page: 'visit' })).body)
  assert.deepEqual(wrong, [])
})

test('a plugin can’t take the name of something that Wiblet does, or of another plugin’s tool', async () => {
  const tool = (title: string) => ({ title, description: title, level: 'read' as const })
  const plugins = [{ name: 'list', title: 'Lists', tools: { pages: tool('Not Wiblet’s') } }, { name: 'shop-gear', title: 'Shop gear', tools: { all: tool('First') } }, { name: 'shop', title: 'Shop', tools: { gear_all: tool('Second') } }]
  const offered = await offeredTo({ store: { website: () => ({ plugins }) } } as unknown as Context, 'publish')
  assert.equal(new Set(offered.map(({ name }) => name)).size, offered.length)
  assert.equal(offered.find(({ name }) => name === 'list_pages')!.title, operations.list_pages.title)
  assert.equal(offered.find(({ name }) => name === 'shop_gear_all')!.title, 'First')
})
