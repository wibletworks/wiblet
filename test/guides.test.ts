// The guides, against what they describe.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { slugFrom } from 'wiblet/content'
import { operations } from '../apps/admin/src/operations.ts'
import { addPackages, startAlone } from './install.ts'

const root = join(import.meta.dirname, '..')
const read = (name: string) => readFileSync(join(root, 'docs', name), 'utf8')

test('the plugin in the guide works when someone copies it into a new website', async (t) => {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-guide-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const folder = join(place, 'my-website')
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  addPackages(folder)
  assert.deepEqual(readdirSync(join(folder, 'node_modules/wiblet/docs')).sort(), readdirSync(join(root, 'docs')).filter((name) => name.endsWith('.md')).sort(), 'the website has every guide')

  const files = [...read('writing-a-plugin.md').matchAll(/```tsx\n\/\/ (src\/\S+)\n(.*?)```/gs)]
  assert.deepEqual(files.map(([, name]) => name), ['src/waiting-list.tsx', 'src/pages/workshop.tsx', 'src/email-stand-in.ts'])
  for (const [, name, code] of files) writeFileSync(join(folder, name!), code!)
  const site = join(folder, 'src/site.tsx')
  writeFileSync(site, `import workshop from './pages/workshop.tsx'\nimport { emailStandIn } from './email-stand-in.ts'\nimport { waitingList } from './waiting-list.tsx'\n${readFileSync(site, 'utf8').replace('pages: { home },', 'pages: { home, workshop },\n  plugins: [waitingList(), emailStandIn()],')}`)
  assert.equal(spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc')], { cwd: folder, encoding: 'utf8' }).stdout, '')
  // The starter website knows Node's types, or a mistake with the database would go unseen.
  writeFileSync(join(folder, 'src/wrong.ts'), "import type { PluginContext } from 'wiblet'\nexport const wrong = ({ database }: PluginContext) => database.nothing()\n")
  assert.match(spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc')], { cwd: folder, encoding: 'utf8' }).stdout, /Property 'nothing' does not exist on type 'DatabaseSync'/)
  rmSync(join(folder, 'src/wrong.ts'))

  const website = await startAlone(t, [join(folder, 'node_modules/wiblet/src/cli.js'), 'dev'], { WIBLET_SITE_PORT: '0', WAITING_LIST_TO: 'office@example.com' }, folder)
  const page = await (await fetch(`${website.url}/workshop`)).text()
  assert.match(page, /<form[^>]* action="\/_plugins\/waiting-list\/join" method="post"/)
  const send = async (email: string, origin = website.url) => { const response = await fetch(`${website.url}/_plugins/waiting-list/join`, { method: 'POST', headers: { origin }, body: new URLSearchParams({ email, page: '/workshop' }) }); return [response.status, /role="(?:status|alert)"[^>]*>([^<]*)/.exec(await response.text())?.[1]] }
  assert.deepEqual(await send('nobody'), [422, 'Write an email address, such as ana@example.com.'])
  assert.deepEqual(await send('ana@example.com'), [200, 'You’re on the list.'])
  assert.deepEqual(await send('ana@example.com', 'https://elsewhere.example'), [403, undefined])
  execFileSync(process.execPath, [join(folder, 'node_modules/wiblet/src/cli.js'), 'build'], { cwd: folder })
})

test('the agent guide names every tool', () => {
  const guide = read('connecting-an-agent.md')
  for (const [name, one] of Object.entries(operations)) if (!('screens' in one)) assert.ok(guide.includes(`\`${name}\``), name)
})

test('every link from one guide to another goes somewhere', () => {
  const places = new Map(readdirSync(join(root, 'docs')).filter((name) => name.endsWith('.md')).map((name) => [name, new Set([...read(name).matchAll(/^#{2,3} (.+)$/gm)].map(([, words]) => slugFrom(words!)))]))
  for (const name of places.keys()) for (const [, to, part] of read(name).matchAll(/\]\((?!https?:)([\w.-]*)(?:#([\w-]+))?\)/g)) {
    const place = places.get(to || name)
    assert.ok(place && (!part || place.has(part)), `${name} links to ${to}#${part ?? ''}`)
  }
})
