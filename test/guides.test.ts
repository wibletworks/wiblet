// The guides, against what they describe.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { slugFrom } from 'wiblet/content'
import { richOf } from 'wiblet/rich'
import { operations } from '../apps/admin/src/operations.ts'
import { JSDOM } from 'jsdom'
import { entries, sortFor, toFiles } from '../sites/docs/guides.ts'
import { addPackages, guides, install, startAlone } from './install.ts'

const root = join(import.meta.dirname, '..')
/** A guide as Wiblet writes it: only where the marks go is different. */
const richTidy = (guide: string) => { const cut = guide.indexOf('\n\n') + 2; return guide.slice(0, cut) + richOf(guide.slice(cut)).tidy }
const read = (name: string) => readFileSync(join(root, 'docs', name), 'utf8')

test('the plugin in the guide is the one in a new website, and what the guide adds to it works', async (t) => {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-guide-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const folder = join(place, 'my-website')
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  addPackages(folder)
  assert.deepEqual(readdirSync(join(folder, 'node_modules/wiblet/docs')).sort(), readdirSync(join(root, 'docs')).filter((name) => name.endsWith('.md')).sort(), 'the website has every guide')

  const guide = read('writing-a-plugin.md')
  const files = new Map([...guide.matchAll(/```tsx\n\/\/ (src\/\S+)\n(.*?)```/gs)].map(([, name, code]) => [name!, code!]))
  assert.deepEqual([...files.keys()], ['src/plugins/subscribers/index.tsx', 'src/email-stand-in.ts'])
  const plugin = join(folder, 'src/plugins/subscribers')
  const code = readFileSync(join(plugin, 'index.tsx'), 'utf8')
  assert.equal(files.get('src/plugins/subscribers/index.tsx'), code)
  const about = readFileSync(join(plugin, 'package.json'), 'utf8')
  assert.ok([...guide.matchAll(/```json\n(.*?)```/gs)].some(([, json]) => isDeepStrictEqual(JSON.parse(json!), JSON.parse(about))))

  // Its own email, as the guide says to add it.
  const block = (start: string) => { const found = [...guide.matchAll(/```tsx\n(.*?)```/gs)].find(([, one]) => one!.startsWith(start)); assert.ok(found, start); return found[1]! }
  writeFileSync(join(folder, 'src/email-stand-in.ts'), files.get('src/email-stand-in.ts')!)
  writeFileSync(join(plugin, 'index.tsx'), code.replace(/  settings: .*\n/, () => block('settings: { SUBSCRIBERS_TO')).replace(/      const hook = [^]*?\n      \}\)\n/, () => block('const to = ')).replace('import { definePlugin,', 'import { definePlugin, sendsEmail,'))
  const site = join(folder, 'src/site.tsx')
  writeFileSync(site, `import { emailStandIn } from './email-stand-in.ts'\n${readFileSync(site, 'utf8').replace('subscribers()]', 'subscribers(), emailStandIn()]')}`)
  assert.equal(spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc')], { cwd: folder, encoding: 'utf8' }).stdout, '')
  // The starter website knows Node's types, or a mistake with the database would go unseen.
  writeFileSync(join(folder, 'src/wrong.ts'), "import type { PluginContext } from 'wiblet'\nexport const wrong = ({ database }: PluginContext) => database.nothing()\n")
  assert.match(spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc')], { cwd: folder, encoding: 'utf8' }).stdout, /Property 'nothing' does not exist on type 'Database'/)
  rmSync(join(folder, 'src/wrong.ts'))

  const website = await startAlone(t, [join(folder, 'node_modules/wiblet/src/cli.js'), 'dev', '--no-admin'], { WIBLET_SITE_PORT: '0', SUBSCRIBERS_TO: 'office@example.com' }, folder)
  const send = async (origin: string) => (await fetch(`${website.url}/_plugins/subscribers/join`, { method: 'POST', headers: { origin }, body: new URLSearchParams({ email: 'ana@example.com', page: '/' }) })).status
  assert.equal(await send('https://elsewhere.example'), 403)
  assert.equal(await send(website.url), 200)
  for (let tries = 0; tries < 100 && !website.said().includes('only shown here'); tries++) await new Promise((done) => setTimeout(done, 50))
  assert.match(website.said(), /Not sent, only shown here: \{[^}]*office@example\.com[^}]*ana@example\.com joined the list/)
  execFileSync(process.execPath, [join(folder, 'node_modules/wiblet/src/cli.js'), 'build'], { cwd: folder })
})

test('the agent guide names every tool', () => {
  const guide = read('connecting-an-agent.md')
  for (const [name, one] of Object.entries(operations)) if (!('screens' in one || 'onlyOwners' in one)) assert.ok(guide.includes(`\`${name}\``), name)
})

test('every link from one guide to another goes somewhere', () => {
  const places = new Map(readdirSync(join(root, 'docs')).filter((name) => name.endsWith('.md')).map((name) => [name, new Set([...read(name).matchAll(/^#{2,3} (.+)$/gm)].map(([, words]) => slugFrom(words!)))]))
  for (const name of places.keys()) for (const [, to, part] of read(name).matchAll(/\]\((?!https?:)([\w.-]*)(?:#([\w-]+))?\)/g)) {
    const place = places.get(to || name)
    assert.ok(place && (!part || place.has(part)), `${name} links to ${to}#${part ?? ''}`)
  }
})

test('the guides go into Wiblet with every word, and come back as they were', async (t) => {
  const it = await install(t, join(root, 'sites/docs'))
  const given = entries()
  const saved = (await it.call('save_entries', { collection: 'guides', entries: given })).body
  assert.equal(saved.entries?.length, given.length, JSON.stringify(saved))
  for (const file of readdirSync(join(root, 'docs'))) if (file.endsWith('.md')) assert.ok(given.some((one) => `${one.slug}.md` === file), `${file} is in none of the sections in sites/docs/guides.ts`)
  const { pages } = (await it.call('publish_pages', { pages: saved.entries.map(({ id, revision }: any) => ({ page: id, revision })) })).body
  assert.deepEqual(pages.filter((one: any) => !one.published), [])
  const answer = await (await fetch(`${it.site.url}/api/guides?limit=100`)).json() as any
  assert.deepEqual(answer.entries.map((one: any) => one.slug), given.map((one) => one.slug), 'in the order to read them')
  for (const { slug, content } of answer.entries) if (content.body) assert.equal(`# ${content.title}\n\n${toFiles(content.body)}`, richTidy(read(`${slug}.md`)), slug)
  // Again, and nothing changes.
  assert.ok((await it.call('save_entries', { collection: 'guides', entries: given })).body.entries.every((one: any) => one.does === 'same'))
})

test('newer guides take the place of older ones, and never of what someone wrote in Wiblet', async (t) => {
  const it = await install(t, join(root, 'sites/docs'))
  const sort = async () => { const before = (await it.call('list_entries', { collection: 'guides' })).body; const sorted = await sortFor(async (name, input) => (await it.call(name, input)).body); assert.deepEqual((await it.call('list_entries', { collection: 'guides' })).body, before, 'it only looks'); return Object.fromEntries(Object.entries(sorted).map(([kind, some]) => [kind, some.map(({ slug }) => slug)])) as Record<'fresh' | 'older' | 'theirs', string[]> }
  // As it was some time ago: two guides less, and one in an older version.
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  const [old] = git('log', '--format=%H', '--', 'docs/plugins.md').trim().split('\n').slice(-1)
  const [, title, body] = /^# (.+)\n+([^]+)$/.exec(git('show', `${old}:docs/plugins.md`))!
  const given = entries().filter(({ slug }) => !['getting-started', 'build-it-for-wiblet'].includes(slug)).map((one) => (one.slug === 'plugins' ? { ...one, content: { ...one.content, title: title!, body: body!.replaceAll(/\]\((?!https?:)([a-z-]+)\.md(#[\w-]+)?\)/g, '](/guides/$1$2)').trim() } } : one))
  assert.equal((await it.call('save_entries', { collection: 'guides', entries: given })).status, 200)
  assert.deepEqual(await sort(), { fresh: ['getting-started', 'build-it-for-wiblet'], older: ['plugins'], theirs: [] })

  // Someone changes a word in that one, and the summary of another.
  const change = async (page: string, changes: object) => { const { revision } = (await it.call('get_page', { page })).body; assert.equal((await it.call('save_draft', { page, revision, changes })).status, 200) }
  await change('guides/plugins', { title: 'Plugins, by Sam' })
  await change('guides/backups', { summary: 'Sam’s own words.' })
  assert.deepEqual(await sort(), { fresh: ['getting-started', 'build-it-for-wiblet'], older: [], theirs: ['plugins', 'backups'] })
})

test('the docs website has every guide, every link in it goes somewhere, and it can be searched', async (t) => {
  const it = await install(t, join(root, 'sites/docs'), guides())
  const pages = new Map<string, Document>()
  const open = async (path: string) => { const { status, html } = await it.visit(path); assert.equal(status, 200, path); return new JSDOM(html).window.document }
  const queue = ['/guides/deploying']
  while (queue.length) {
    const path = queue.pop()!
    if (pages.has(path) || path === '/') continue
    pages.set(path, await open(path))
    for (const link of pages.get(path)!.querySelectorAll('a[href^="/"]')) queue.push(link.getAttribute('href')!.split('#')[0]!)
  }
  for (const file of readdirSync(join(root, 'docs'))) if (file.endsWith('.md')) assert.ok(pages.has(`/guides/${file.slice(0, -3)}`), file)
  // The address that agents get for each guide is one of these.
  const { guides: names, urls } = (await it.call('read_guide', {})).body as { guides: string[]; urls: Record<string, string> }
  for (const name of names) { const { origin, pathname } = new URL(urls[name]!); assert.ok(origin === 'https://wibletworks.com' && pages.has(pathname) && pathname.endsWith(`/${name}`), name) }
  for (const [path, page] of pages) for (const link of page.querySelectorAll('a[href*="#"]')) {
    const [to, id] = link.getAttribute('href')!.split('#')
    if (!to || to.startsWith('/')) assert.ok((to ? pages.get(to) : page)?.getElementById(id!), `${path} links to ${to}#${id}`)
  }

  const results = async (asked: string) => [...(await open(`/search?q=${encodeURIComponent(asked)}`)).querySelectorAll('.results li a')].map((one) => one.getAttribute('href'))
  assert.equal((await results('put one back'))[0], '/guides/backups#put-one-back')
  assert.ok((await results("can't sign in")).length, 'either kind of apostrophe')
  assert.deepEqual(await results('xyzzy'), [])
  const odd = await open(`/search?q=${encodeURIComponent('<b>a</b> .*(')}`)
  assert.equal(odd.querySelector('h1')!.textContent, 'Results for “<b>a</b> .*(”')
  assert.equal(odd.querySelector('meta[name=robots]')!.getAttribute('content'), 'noindex')
})
