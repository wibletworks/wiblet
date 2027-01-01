// What a developer starts from: the website that wiblet init makes, which the starter's repository has too.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { JSDOM } from 'jsdom'
import { addPackages, freePort, startAlone } from './install.ts'
import { serve } from './website.ts'

const root = join(import.meta.dirname, '..')

function starter(t: TestContext, admin = false) {
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-starter-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const folder = join(place, 'my-website')
  execFileSync(process.execPath, [join(root, 'packages/wiblet/src/cli.ts'), 'init', folder])
  addPackages(folder, admin)
  const own = join(folder, 'node_modules/wiblet/src/cli.js')
  return {
    folder, own,
    check: () => spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc')], { cwd: folder, encoding: 'utf8' }).stdout,
    build: () => spawnSync(process.execPath, [own, 'build'], { cwd: folder, encoding: 'utf8' }),
    change: (file: string, change: (code: string) => string) => { const at = join(folder, file); const code = readFileSync(at, 'utf8'); assert.notEqual(change(code), code, file); writeFileSync(at, change(code)) },
  }
}
const until = async <T>(look: () => Promise<T | undefined | false>, what: string) => { for (let tries = 0; tries < 300; tries++) { const found = await look(); if (found) return found; await new Promise((done) => setTimeout(done, 100)) } return assert.fail(`never: ${what}`) }

test('it runs with its examples, and each of them works', async (t) => {
  const { folder, own, check, build } = starter(t, true)
  assert.equal(check(), '')
  // A script that asks for /about gets the page, whatever else is called that.
  writeFileSync(join(folder, 'about.json'), '{}')
  const heard: string[] = []
  const hook = await serve(t, (request, response) => { let body = ''; request.on('data', (part) => { body += part }).on('end', () => { heard.push(body); response.end() }) })
  const [site, admin] = [String(await freePort()), String(await freePort())]
  const running = await startAlone(t, [own, 'dev'], { WIBLET_SITE_PORT: site, WIBLET_ADMIN_PORT: admin, SUBSCRIBERS_HOOK: hook }, folder)
  await until(async () => /Examples 2 from posts\.json/.test(running.said()), 'the example posts')
  const url = `http://localhost:${site}`
  const call = async (name: string, input: unknown = {}) => (await fetch(`http://localhost:${admin}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json() as Promise<any>

  // Every link on every page goes somewhere.
  const seen = new Set<string>()
  const queue = ['/']
  while (queue.length) {
    const path = queue.pop()!
    if (seen.has(path)) continue
    seen.add(path)
    const response = await fetch(url + path)
    assert.equal(response.status, 200, path)
    const { document } = new JSDOM(await response.text()).window
    assert.equal(document.querySelectorAll('h1').length, 1, path)
    for (const link of document.querySelectorAll('a[href^="/"]')) queue.push(link.getAttribute('href')!.split('#')[0]!)
  }
  assert.deepEqual([...seen].sort(), ['/', '/about', '/blog', '/blog/a-first-post', '/blog/what-a-post-can-hold', '/contact'])

  // Everything on them can be published as it is.
  const { pages, plugins } = await call('list_pages')
  assert.deepEqual(plugins.map(({ name }: any) => name), ['forms', 'subscribers'])
  const { pages: published } = await call('publish_pages', { pages: pages.map(({ id }: any) => ({ page: id, revision: 0 })) })
  assert.deepEqual(published.filter((one: any) => !one.published), [])

  const use = (tool: string, input = {}) => call('use_plugin', { plugin: 'subscribers', tool, input })
  // The database only starts when something first uses it, and a busy computer takes a while over that.
  await until(async () => (await use('list')).count === 0, 'the database')
  // The plugin: a visitor, its screen, and what an agent gets.
  const signUp = async (email: string, page = '/blog') => { const response = await fetch(`${url}/_plugins/subscribers/join`, { method: 'POST', headers: { origin: url }, body: new URLSearchParams({ email, page }) }); const { document } = new JSDOM(await response.text()).window; return [response.status, document.querySelector('#subscribe[role=status], #subscribe [role=alert]')?.textContent, document.querySelector<HTMLInputElement>('#subscribe-email')?.value] }
  assert.deepEqual(await signUp('nobody'), [422, 'Write an email address, such as ana@example.com.', 'nobody'])
  assert.deepEqual(await signUp('=SUM(1)@example.com'), [422, 'Write an email address, such as ana@example.com.', '=sum(1)@example.com'])
  for (const email of ['Ana@example.com', 'ana@example.com', 'bo@example.com']) assert.deepEqual(await signUp(email), [200, 'You’re on the list. Thank you.', undefined], running.said())
  assert.equal((await signUp('cy@example.com', '//elsewhere.example'))[0], 400)
  const { count, newest } = await use('list')
  assert.deepEqual([count, newest.map(({ email, page }: any) => [email, page])], [2, [['bo@example.com', '/blog'], ['ana@example.com', '/blog']]])
  assert.match((await use('download')).file.text, /^email,page,since\nbo@example\.com,\/blog,\d{4}-\S+Z\nana@/)
  assert.match(JSON.stringify(await call('plugin_screen', { plugin: 'subscribers', place: 'menu' })), /"value":"2".*Take bo@example\.com off the list\?/)
  await use('remove', { id: newest[0].id })
  assert.equal((await use('list')).count, 1)
  assert.match((await use('remove', { id: newest[0].id })).message, /Nobody on the list has that id/)
  await until(async () => heard.length === 2, 'the webhook')
  assert.deepEqual(JSON.parse(heard[0]!), { text: 'ana@example.com subscribed on /blog' })

  // It doesn't bring the examples in twice, so one that someone deleted stays away.
  await running.stop()
  const again = await startAlone(t, [own, 'dev'], { WIBLET_SITE_PORT: site, WIBLET_ADMIN_PORT: admin }, folder)
  await until(async () => (await call('list_pages').catch(() => undefined))?.website?.on, 'running again')
  assert.doesNotMatch(again.said(), /Examples/)
  await again.stop()
  assert.equal(build().status, 0)
})

test('each example can be taken out, as its README says', (t) => {
  const { folder, check, build, change } = starter(t)
  const without = (files: string[], changes: [string, (code: string) => string][]) => {
    for (const file of files) rmSync(join(folder, file), { recursive: true })
    // What's left over is what the check names.
    const named = check()
    for (const [file, how] of changes) { assert.match(named, new RegExp(file)); change(file, how) }
    assert.equal(check(), '')
  }
  const cut = (...parts: (string | RegExp)[]) => (code: string) => parts.reduce<string>((now, part) => { const next = now.replace(part, ''); assert.notEqual(next, now, String(part)); return next }, code)
  without(['src/blog.tsx', 'posts.json'], [['src/site.tsx', cut(/import .*blog.*\n/, ' blog,', /.*posts.*\n/)], ['src/pages/home.tsx', cut(/import .*blog.*\n/, /.*LatestPosts.*\n/)], ['src/layout.tsx', cut(/import .*blog.*\n/, ' blog,')]])
  without(['src/contact.tsx'], [['src/site.tsx', cut(/import .*contact.*\n/, /import .*forms.*\n/, ', contact', 'forms({ forms: { contact: contactForm } }), ')], ['src/layout.tsx', cut(/import .*contact.*\n/, ', contact')]])
  without(['src/plugins/subscribers'], [['src/site.tsx', cut(/import .*subscribers.*\n/, /.*plugins.*\n/)], ['src/layout.tsx', cut(/import .*subscribers.*\n/, /.*<Subscribe \/>.*\n/)]])
  without(['src/pages/about.tsx'], [['src/site.tsx', cut(/import about.*\n/, ', about')], ['src/layout.tsx', cut(/import about.*\n/, 'about')]])
  assert.equal(build().status, 0)
})

test('its plugin works as a package in another website', async (t) => {
  const { folder, own, check, build, change } = starter(t)
  // What npm pack and npm install do, without the network.
  const [made] = JSON.parse(execFileSync('npm', ['pack', './src/plugins/subscribers', '--json'], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) as { filename: string }[]
  const inside = join(folder, 'node_modules/wiblet-subscribers')
  mkdirSync(inside)
  execFileSync('tar', ['xzf', join(folder, made!.filename), '-C', inside, '--strip-components', '1'])
  rmSync(join(folder, 'src/plugins'), { recursive: true })
  for (const file of ['src/site.tsx', 'src/layout.tsx']) change(file, (code) => code.replace('./plugins/subscribers/index.tsx', 'wiblet-subscribers'))
  assert.equal(check(), '')
  assert.equal(build().status, 0)
  const { url } = await startAlone(t, [own, 'dev', '--no-admin'], { WIBLET_SITE_PORT: '0' }, folder)
  const response = await fetch(`${url}/_plugins/subscribers/join`, { method: 'POST', headers: { origin: url }, body: new URLSearchParams({ email: 'ana@example.com', page: '/about' }) })
  assert.match(await response.text(), /You’re on the list/)
})

test('the command that fills its repository leaves changes there alone', (t) => {
  const { folder } = starter(t)
  const clone = join(folder, '../clone')
  mkdirSync(clone)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', ...args], { cwd: clone, encoding: 'utf8' })
  git('init', '-q')
  writeFileSync(join(clone, 'old.txt'), 'From before')
  const fill = () => spawnSync(process.execPath, [join(root, 'scripts/starter.ts'), clone], { encoding: 'utf8' })
  assert.match(fill().stderr, /changes that aren’t committed/)
  assert.ok(existsSync(join(clone, 'old.txt')))
})

test('it says which licence each part has', () => {
  const read = (file: string) => readFileSync(join(root, 'packages/wiblet', file), 'utf8').replaceAll(/\s+/g, ' ').trim()
  assert.ok(read('template/LICENSES.md').endsWith(read('LICENSE').replace('MIT License ', '')))
})

test('AGENTS.md has the guide’s rules, and an update leaves the rest of it alone', (t) => {
  const { folder, own, change } = starter(t)
  const read = () => readFileSync(join(folder, 'AGENTS.md'), 'utf8')
  const rules = [...readFileSync(join(root, 'docs/build-it-for-wiblet.md'), 'utf8').matchAll(/^- \*\*(.+?)\*\*/gm)].map(([, rule]) => rule!.replaceAll(/\[[^\]]+\]\((https:[^)]+)\)/g, '$1'))
  assert.ok(rules.length > 30)
  for (const rule of rules) { assert.ok(read().includes(`\n- ${rule}\n`), rule); assert.doesNotMatch(rule, /\]\(/, 'a link in a rule wouldn’t work in there') }
  // Somebody’s agent reports what’s wrong with Wiblet, and keeps a security problem out of what everyone can read.
  assert.match(read(), /open an issue at https:\/\/github\.com\/wibletworks\/wiblet\/issues\. Don’t fix or patch Wiblet[^\n]*\n[^]*Report it in private[^\n]*https:\/\/github\.com\/wibletworks\/wiblet\/security\./)
  const update = () => execFileSync(process.execPath, [own, 'update'], { cwd: folder, encoding: 'utf8' })
  assert.match(update(), /newest rules already/)

  // Theirs is above and below, and the rules are from an older Wiblet.
  change('AGENTS.md', (words) => `Call Sam first.\n\n${words.replace(`- ${rules[0]}\n`, '- An old rule.\n')}\nWe use tabs.\n`)
  assert.match(update(), /Changed Wiblet’s part/)
  assert.ok(read().startsWith('Call Sam first.\n') && read().endsWith('\nWe use tabs.\n') && read().includes(rules[0]!) && !read().includes('An old rule'))
  // One from before there were any.
  writeFileSync(join(folder, 'AGENTS.md'), '# Ours\n\nWe use tabs.\n')
  update()
  assert.ok(read().startsWith('# Ours\n\nWe use tabs.\n\n<!-- Wiblet’s rules.') && read().includes(rules.at(-1)!))
  rmSync(join(folder, 'AGENTS.md'))
  update()
  assert.ok(!existsSync(join(folder, 'AGENTS.md')), 'someone who took it out doesn’t get it back')
})

test('someone who follows the getting started guide gets a website that works', async (t) => {
  const { folder, own, check, build, change } = starter(t)
  const guide = readFileSync(join(root, 'docs/getting-started.md'), 'utf8')
  /** The pieces of code in one step, in the order that it gives them. */
  const codeIn = (step: number) => [...(guide.split(/^## \d+\. /m)[step] ?? '').matchAll(/```tsx\n([^]*?)```\n/g)].map(([, code]) => code!)
  /** What the guide has people do: add an import under the others, and put a line in place of the one that starts the same. */
  const add = (file: string, line: string) => change(file, (code) => code.replace(/(^import [^\n]*\n)(?!import )/m, (last) => last + line))
  const replace = (file: string, lines: string) => { for (const line of lines.trimEnd().split('\n')) { const starts = /^\s*(const \w+|\{ \w+: '\w+'|\w+:)/.exec(line)![0]; change(file, (code) => { const at = code.split('\n'); const found = at.flatMap((one, index) => (one.startsWith(starts) ? [index] : [])); assert.equal(found.length, 1, `${file} has one line that starts with ${starts}`); at[found[0]!] = line; return at.join('\n') }) } }

  const [visit, visitImport, pages, , menu] = codeIn(6)
  writeFileSync(join(folder, 'src/pages/visit.tsx'), visit!)
  for (const file of ['src/site.tsx', 'src/layout.tsx']) add(file, visitImport!)
  replace('src/site.tsx', pages!)
  replace('src/layout.tsx', menu!)
  assert.equal(check(), '')

  const [workshops, siteImport, parts, layoutImport, longerMenu] = codeIn(7)
  writeFileSync(join(folder, 'src/workshops.tsx'), workshops!)
  add('src/site.tsx', siteImport!)
  replace('src/site.tsx', parts!)
  add('src/layout.tsx', layoutImport!)
  replace('src/layout.tsx', longerMenu!)
  assert.equal(check(), '')

  const plugin = 'src/plugins/subscribers/index.tsx'
  const [lastWeek, shown, run] = codeIn(9)
  change(plugin, (code) => code.replace(/^ {2}count: .*\n/m, (count) => count + lastWeek))
  replace(plugin, shown!)
  change(plugin, (code) => { const at = code.indexOf('title: \'List the subscribers\''); return code.slice(0, at) + code.slice(at).replace(/^ {6}run: .*\n/m, () => run!) })
  assert.equal(check(), '')
  assert.equal(execFileSync(process.execPath, [own, 'check'], { cwd: folder, encoding: 'utf8' }), '')
  const built = build()
  assert.deepEqual([built.status, built.stdout, built.stderr], [0, 'Built dist\n', ''])

  const website = await startAlone(t, [own, 'dev', '--no-admin'], { WIBLET_SITE_PORT: '0' }, folder)
  const see = async (path: string) => { const { document } = new JSDOM(await (await fetch(website.url + path)).text()).window; return document }
  assert.deepEqual([...(await see('/visit')).querySelectorAll('nav a')].map((one) => one.textContent), ['About', 'Visit us', 'Workshops', 'Blog', 'Contact'])
  assert.equal((await see('/visit')).querySelectorAll('main li').length, 2)
  assert.match((await see('/workshops')).querySelector('main')!.textContent!, /Nothing is planned yet/)
})
