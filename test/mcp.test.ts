import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { operations } from '../apps/admin/src/operations.ts'
import { install, keys } from './install.ts'

async function connect(url: string, key: string) {
  const client = new Client({ name: 'test-agent', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }) as Parameters<Client['connect']>[0])
  const use = async (name: string, input: Record<string, unknown> = {}) => {
    const answer = await client.callTool({ name, arguments: input }) as { isError?: boolean; content: { text: string }[] }
    return { failed: !!answer.isError, body: JSON.parse(answer.content[0]!.text) }
  }
  return { client, use }
}

test('an agent edits and publishes the same page', async (t) => {
  const it = await install(t)
  const { client, use } = await connect(it.admin.url, keys.agent)
  // An agent can have the real website's Wiblet too, so this one says that it isn't that.
  assert.equal(client.getServerVersion()?.name, 'wiblet-local')
  assert.match(client.getInstructions()!, /all stay on this computer/)
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((tool) => tool.name).filter((name) => !name.startsWith('forms_')).sort(), Object.entries(operations).filter(([, one]) => !('screens' in one || 'onlyOwners' in one || 'onServer' in one)).map(([name]) => name).sort(), 'everything that isn’t for an owner or a server is a tool')

  const { pages } = (await use('list_pages')).body
  assert.equal(pages[0].id, 'home')
  const page = (await use('get_page', { page: 'home' })).body
  const guides = [...page.draft.guides].reverse()
  const saved = (await use('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'Written by an agent', guides } })).body
  assert.ok(!(await it.visit()).html.includes('Written by an agent'))
  assert.match((await use('preview_page', { page: 'home' })).body.html, /<h1 data-wiblet-field="heading" data-wiblet-words="0-19">Written by an agent<\/h1>/)
  assert.equal((await use('publish_page', { page: 'home', revision: saved.revision })).body.state, 'live')
  const { html } = await it.visit()
  assert.match(html, /<h1>Written by an agent<\/h1>/)
  assert.doesNotMatch(html, /data-wiblet|[\u200b\u200c\u2062-\u2064]/, 'visitors get none of the editing')
  const list = html.slice(html.indexOf('class="rows"'))
  assert.ok(list.indexOf('Connecting an agent') < list.indexOf('Using the admin'))

  const inAdmin = (await it.call('get_page', { page: 'home' })).body
  assert.deepEqual([inAdmin.draft.heading, inAdmin.editedBy, inAdmin.publishedBy], ['Written by an agent', 'Agent', 'Agent'])
  await client.close()
})

test('an agent adds a post from the template and features it', async (t) => {
  const it = await install(t)
  const { client, use } = await connect(it.admin.url, keys.agent)
  const { collections } = (await use('list_pages')).body
  assert.deepEqual(collections, [{ id: 'posts', title: 'Blog posts', item: 'post', path: '/blog', entries: 0, waiting: 0 }])
  let post = (await use('create_entry', { collection: 'posts', title: 'Written over MCP' })).body
  post = (await use('save_draft', { page: post.id, revision: post.revision, changes: { summary: 'Short', body: 'Long' } })).body
  await use('publish_page', { page: post.id, revision: post.revision })
  let home = (await use('get_page', { page: 'home' })).body
  assert.deepEqual(home.choices.posts, [{ id: 'posts/written-over-mcp', title: 'Written over MCP', published: true }])
  home = (await use('save_draft', { page: 'home', revision: home.revision, changes: { featured: post.id } })).body
  await use('publish_page', { page: 'home', revision: home.revision })
  for (const path of ['/', '/blog', '/blog/written-over-mcp']) assert.match((await it.visit(path)).html, /Written over MCP/, path)
  await client.close()
})

test('an agent sees the pages written in code, and which file each one is in', async (t) => {
  const it = await install(t)
  const { client, use } = await connect(it.admin.url, keys.agent)
  const { pages } = (await use('list_pages')).body
  assert.deepEqual(pages, (await it.call('list_pages')).body.pages, 'the same list as the admin')
  const inCode = pages.filter((one: { inCode?: true }) => one.inCode)
  assert.equal(inCode.length, 18)
  for (const one of inCode) assert.ok(existsSync(join(import.meta.dirname, '..', one.source)), one.source)
  assert.match((await use('preview_page', { page: 'using-the-admin' })).body.html, /Using the admin/)
  const refused = await use('save_draft', { page: 'using-the-admin', revision: 0, changes: { heading: 'x' } })
  assert.equal(refused.failed, true)
  assert.match(JSON.stringify(refused.body), /change them in docs\/using-the-admin\.md/)
  await client.close()
})

test('an agent is told what went wrong and can put it right', async (t) => {
  const it = await install(t)
  const { client, use } = await connect(it.admin.url, keys.agent)
  await it.call('save_draft', { page: 'home', revision: 0, changes: { intro: 'A person wrote this' } })
  const stale = await use('save_draft', { page: 'home', revision: 0, changes: { intro: 'x' } })
  assert.deepEqual([stale.failed, stale.body.problem], [true, 'changed_since'])
  const wrong = await use('save_draft', { page: 'home', revision: 1, changes: { guides: [{ title: 'No link' }] } })
  assert.deepEqual([wrong.failed, wrong.body.fields.map((one: { field: string }) => one.field)], [true, ['guides.0.summary', 'guides.0.link']])
  assert.equal((await it.call('get_page', { page: 'home' })).body.draft.intro, 'A person wrote this')
  await client.close()
})

test('an agent can read the guides', async (t) => {
  const it = await install(t)
  const { client, use } = await connect(it.admin.url, keys.agent)
  const { guides, urls } = (await use('read_guide')).body
  assert.deepEqual(guides, ['backups', 'build-it-for-wiblet', 'building-a-website', 'connecting-an-agent', 'coolify', 'deploying', 'getting-started', 'moving-a-website', 'on-a-server', 'plugins', 'sign-in-providers', 'signing-in', 'two-servers', 'using-the-admin', 'using-the-api', 'writing-a-plugin'])
  const one = (await use('read_guide', { name: 'connecting-an-agent' })).body
  assert.match(one.markdown, /^# /)
  assert.deepEqual([one.url, Object.keys(urls)], [urls['connecting-an-agent'], guides])
  assert.equal((await use('read_guide', { name: '../README' })).failed, true)
  await client.close()
})

test('an agent without the key gets nowhere', async (t) => {
  const it = await install(t)
  await assert.rejects(connect(it.admin.url, 'wrong'), /That token doesn’t work/)
})
