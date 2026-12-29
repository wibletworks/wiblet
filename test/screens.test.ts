// Uses the admin's real screens, in a pretend browser, against a real admin and website.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { JSDOM } from 'jsdom'
import sharp from 'sharp'
import { createServer } from 'vite'
import { install } from './install.ts'

async function openScreens(t: TestContext, adminUrl: string) {
  const { window } = new JSDOM('<!doctype html><div id="app"></div>', { url: `${adminUrl}/`, pretendToBeVisual: true })
  const real = globalThis.fetch
  const add = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  for (const name of ['window', 'document', 'location', 'history', 'navigator', 'Element', 'HTMLElement', 'HTMLIFrameElement', 'Node', 'Event', 'FileReader'] as const) add(name, name === 'window' ? window : window[name as keyof typeof window])
  add('matchMedia', () => ({ matches: true }))
  window.Element.prototype.scrollIntoView = () => {}
  add('requestAnimationFrame', window.requestAnimationFrame.bind(window))
  add('addEventListener', window.addEventListener.bind(window))
  add('removeEventListener', window.removeEventListener.bind(window))
  add('CSS', { escape: (text: string) => text.replaceAll('.', '\\.') })
  add('fetch', (path: string, options?: RequestInit) => real(new URL(path, adminUrl), options))
  const vite = await createServer({ configFile: false, root: join(import.meta.dirname, '../apps/admin/ui'), appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null } })
  const { root } = await vite.ssrLoadModule('/main.tsx')
  t.after(async () => { root.unmount(); add('fetch', real); await vite.close(); window.close() })

  const { document } = window
  const until = async <T>(what: string, look: () => T | null | undefined | false | Promise<T | false>): Promise<T> => {
    for (let tries = 0; tries < 300; tries++) {
      const found = await look()
      if (found) return found
      await new Promise((done) => setTimeout(done, 30))
    }
    throw new Error(`Never saw: ${what}\n${document.body.textContent}`)
  }
  const button = (name: string) => [...document.querySelectorAll('button')].find((one) => one.textContent?.trim() === name || one.getAttribute('aria-label') === name)
  const press = async (name: string) => { (await until(`button ${name}`, () => { const one = button(name); return one && !one.disabled && one })).click() }
  const sees = (text: string) => until(text, () => document.body.textContent?.includes(text))
  const box = (label: string) => until(`field ${label}`, () => {
    const found = [...document.querySelectorAll('label')].find((one) => one.textContent?.startsWith(label))
    return found && document.getElementById(found.htmlFor) as HTMLInputElement
  })
  const type = async (label: string, value: string) => {
    const input = await box(label)
    const proto = input.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  }
  const choose = (select: HTMLSelectElement, value: string) => {
    Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!.call(select, value)
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  }
  const upload = async (label: string, name: string, file: Buffer) => {
    const input = await until(`file box ${label}`, () => document.querySelector<HTMLInputElement>(`input[type=file][aria-label="${label}"]`))
    Object.defineProperty(input, 'files', { value: [new window.File([new Uint8Array(file)], name)], configurable: true })
    input.dispatchEvent(new window.Event('change', { bubbles: true }))
  }
  return { document, upload, until, button, press, sees, box, type, choose }
}

test('someone edits, publishes, gets a clash, goes back a version and loses the website', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await screen.sees('Not published')
  ;(await screen.until('Home', () => screen.document.querySelector<HTMLAnchorElement>('.pages a'))).click()

  await screen.type('Heading', 'Typed by a person')
  await screen.sees('Draft saved')
  await screen.until('a preview of the draft', () => screen.document.querySelector('iframe')?.getAttribute('srcdoc')?.includes('Typed by a person'))
  await screen.press('Publish')
  await screen.sees('Published. See it live')
  assert.match((await it.visit()).html, /Typed by a person/)

  // A required field is empty.
  await screen.type('Heading', '')
  await screen.sees('Unpublished changes')
  await screen.press('Publish')
  await screen.sees('Some fields need fixing')
  await screen.sees('Fill this in.')
  assert.match((await it.visit()).html, /Typed by a person/)
  await screen.press('Discard changes')
  await screen.sees('Changes discarded.')
  assert.equal((await screen.box('Heading')).value, 'Typed by a person')

  // Someone else changes another field, then the same one.
  const change = async (changes: object) => {
    const { revision } = (await it.call('get_page', { page: 'home' })).body
    assert.equal((await it.call('save_draft', { page: 'home', revision, changes })).status, 200)
  }
  await change({ intro: 'From elsewhere' })
  await screen.type('Heading', 'Mine')
  await screen.until('both changes', () => (screen.document.querySelector('textarea') as HTMLTextAreaElement).value === 'From elsewhere')
  assert.equal((await screen.box('Heading')).value, 'Mine')
  await screen.sees('Draft saved')
  await change({ heading: 'Theirs' })
  await screen.type('Heading', 'Mine again')
  await screen.sees('changed Heading while you were editing')
  await screen.press('Keep what I wrote')
  await screen.sees('Draft saved')
  assert.equal((await it.call('get_page', { page: 'home' })).body.draft.heading, 'Mine again')
  await screen.press('Publish')
  await screen.sees('Published. See it live')

  // Lists.
  await screen.press('Move Building a website up')
  await screen.press('Add guide')
  await screen.press('Remove Guide 4')
  await screen.sees('Draft saved')
  assert.deepEqual((await it.call('get_page', { page: 'home' })).body.draft.guides.map((one: { title: string }) => one.title), ['Building a website', 'Using the admin', 'Connecting an agent'])

  await screen.press('History')
  await screen.press('Bring this back')
  await screen.sees('That version is in your draft')
  assert.equal((await screen.box('Heading')).value, 'Typed by a person')
  await screen.press('Undo')
  await screen.until('the draft is back', () => screen.document.querySelector<HTMLInputElement>('input')?.value === 'Mine again')

  await it.site.stop()
  await screen.sees('The website is off')
  await screen.type('Heading', 'Written while it was off')
  await screen.until('saved anyway', async () => (await it.call('get_page', { page: 'home' })).body.draft.heading === 'Written while it was off')
})

test('clicking the page opens its field, and the page shows which field is open', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  ;(await screen.until('Home', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/pages/home"]'))).click()
  await screen.sees('Click anything on the page to edit it')
  // This pretend browser doesn't load the page into its frame, so this does.
  const frame = await screen.until('the page', () => { const found = screen.document.querySelector('iframe'); return found?.getAttribute('srcdoc') ? found : undefined })
  const inside = frame.contentDocument!
  inside.open()
  inside.write(frame.getAttribute('srcdoc')!.replace(/<script[\s\S]*?<\/script>|<link[^>]*>/g, ''))
  inside.close()
  frame.dispatchEvent(new Event('load'))
  await new Promise((done) => setTimeout(done, 100))
  const click = async (selector: string) => {
    const element = inside.querySelector<HTMLElement>(selector)!
    const event = new (element.ownerDocument.defaultView as unknown as typeof globalThis).MouseEvent('click', { bubbles: true, cancelable: true })
    element.dispatchEvent(event)
    assert.ok(event.defaultPrevented, 'a link on the page doesn’t go anywhere')
  }
  await click('h1')
  assert.equal(screen.document.activeElement, await screen.box('Heading'))
  await screen.until('the mark', () => screen.document.querySelector('.mark')?.textContent === 'Heading')
  await click('.rows li:nth-child(2) a')
  assert.equal((screen.document.activeElement as HTMLInputElement).value, 'Read about building')
  await screen.until('the mark', () => screen.document.querySelector('.mark')?.textContent === 'Guide 2, Link')
  await click('.top nav a')
  await screen.sees('That part isn’t one of this page’s fields')
})

test('every page is in one list, and one written in code opens as a preview that says where to change it', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await screen.sees('In code')
  const { pages } = (await it.call('list_pages')).body
  assert.deepEqual([...screen.document.querySelectorAll('.pages a strong')].map((one) => one.textContent), pages.map((one: { title: string }) => one.title))
  assert.equal(pages.length, 5)
  ;(await screen.until('a guide', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/pages/using-the-admin"]'))).click()
  await screen.sees('Change it in docs/using-the-admin.md.')
  await screen.until('a preview of the guide', () => screen.document.querySelector('iframe')?.getAttribute('srcdoc')?.includes('Open it at'))
  assert.equal(screen.button('Publish'), undefined)
})

test('someone adds a post, features it, takes it down and deletes it', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await screen.sees('Blog posts')
  ;(await screen.until('Blog posts', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/collections/posts"]'))).click()
  await screen.sees('No blog posts yet')
  await screen.press('New post')
  await screen.type('Title', 'My first post')
  assert.equal((await screen.box('Address')).value, 'my-first-post')
  await screen.press('Create post')
  await screen.type('Summary', 'What it’s about')
  await screen.type('Post', 'Hello')
  await screen.sees('Draft saved')
  assert.equal((await it.visit('/blog/my-first-post')).status, 404)
  await screen.press('Publish')
  await screen.sees('Published. See it live')
  assert.match((await it.visit('/blog')).html, /My first post/)

  ;(await screen.until('Pages', () => screen.document.querySelector<HTMLAnchorElement>('nav a[href="/"]'))).click()
  ;(await screen.until('Home', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/pages/home"]'))).click()
  const picker = await screen.until('the picker', () => screen.document.querySelector('select'))
  assert.deepEqual([...picker.options].map((one) => one.textContent), ['None', 'My first post'])
  await screen.choose(picker, 'posts/my-first-post')
  await screen.press('Publish')
  await screen.sees('Published. See it live')
  assert.match((await it.visit()).html, /What it’s about/)

  ;(await screen.until('Blog posts', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/collections/posts"]'))).click()
  ;(await screen.until('the post', () => screen.document.querySelector<HTMLAnchorElement>('.pages a'))).click()
  await screen.press('Take it down')
  await screen.until('it is down', async () => (await it.visit('/blog/my-first-post')).status === 404)
  assert.ok(!(await it.visit()).html.includes('My first post'))
  await screen.press('Delete')
  await screen.sees('Deleted (1)')
  await screen.press('Bring this back')
  await screen.until('it is back', () => screen.document.querySelector('.pages a')?.textContent?.includes('My first post'))
})

test('someone adds pictures, uses one on a post and tidies up', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  const png = (color: string) => sharp({ create: { width: 60, height: 40, channels: 3, background: color } }).png().toBuffer()
  const open = async (href: string) => (await screen.until(href, () => screen.document.querySelector<HTMLAnchorElement>(`a[href="${href}"]`))).click()
  await open('/media')
  await screen.sees('On Home')
  await screen.upload('Add pictures', 'First.png', await png('#f00'))
  await screen.sees('60 × 40')
  await screen.upload('Add pictures', 'words.png', Buffer.from('words'))
  await screen.sees('words.png: Wiblet can’t read that picture')

  await open('/collections/posts')
  await screen.press('New post')
  await screen.type('Title', 'With a picture')
  await screen.press('Create post')
  await screen.type('Summary', 'S')
  await screen.type('Post', 'B')
  await screen.press('Choose from media')
  await screen.press('First')
  await screen.sees('What it shows')
  await screen.press('Publish')
  await screen.sees('Say what the picture shows')
  await screen.until('the box to fix', async () => screen.document.activeElement === await screen.box('What it shows'))
  await screen.type('What it shows', 'A red one')
  await screen.upload('Add a picture', 'Second.png', await png('#00f'))
  await screen.until('the new picture', () => screen.document.querySelector<HTMLImageElement>('.picture > img')?.src.includes('second-'))
  assert.equal((await screen.box('What it shows')).value, '', 'the words were about the other picture')
  await screen.type('What it shows', 'A blue one')
  await screen.sees('Draft saved')
  const preview = await screen.until('the preview', () => { const html = screen.document.querySelector('iframe')?.getAttribute('srcdoc'); return html?.includes('A blue one') && html })
  assert.match(preview, new RegExp(`src="${it.admin.url}/media/second-`), 'the preview gets a draft’s picture from the admin')
  await screen.press('Publish')
  await screen.sees('Published. See it live')
  assert.match((await it.visit('/blog/with-a-picture')).html, /alt="A blue one"/)

  await open('/media')
  await screen.sees('On With a picture')
  assert.equal(screen.button('Delete Second'), undefined)
  await screen.press('Delete First')
  await screen.sees('Deleted (1)')
  await screen.press('Bring this back')
  await screen.until('it is back', () => screen.button('Delete First'))
})

test('a first start without a website says what to do', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  await it.site.stop()
  it.admin = await it.openAdmin(it.site.url, ':memory:')
  const answer = await it.call('list_pages')
  assert.deepEqual([answer.status, answer.body.pages, answer.body.website.on], [200, [], false])
})
