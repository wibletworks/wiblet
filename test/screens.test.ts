// Uses the admin's real screens, in a pretend browser, against a real admin and website.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { JSDOM } from 'jsdom'
import sharp from 'sharp'
import { createServer } from 'vite'
import * as Y from 'yjs'
import { startHost } from 'wiblet/host'
import { connectWebsite } from '../apps/admin/src/website.ts'
import { startSite } from '../packages/wiblet/src/site.ts'
import { openDraftSite } from './draft-site.ts'
import { guides, addPackages, freePort, install, keys, openDatabaseFor, plainWebsite, startAlone } from './install.ts'
import { packShop, repository } from './repository.ts'
import { shop } from './shop.ts'
import { openTab } from './tab.ts'
import { openWebsite } from './website.ts'

const root = join(import.meta.dirname, '..')

async function openScreens(t: TestContext, adminUrl: string, path = '/', cookies: string[] = []) {
  const { window, cookieJar } = new JSDOM('<!doctype html><div id="app"></div>', { url: adminUrl + path, pretendToBeVisual: true })
  const real = globalThis.fetch
  const add = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  for (const name of ['window', 'document', 'location', 'history', 'navigator', 'Element', 'HTMLElement', 'HTMLIFrameElement', 'Node', 'FileReader', 'WebSocket', 'DOMParser', 'AbortController', 'DOMRect'] as const) add(name, name === 'window' ? window : window[name as keyof typeof window])
  add('matchMedia', () => ({ matches: true }))
  /** Nothing has a size or a place here, so everything is at the top left. */
  const flat = (one: { Element: typeof Element; Range: typeof Range; DOMRect: typeof DOMRect }) => {
    one.Element.prototype.scrollIntoView = () => {}
    one.Range.prototype.getClientRects = () => [new one.DOMRect(0, 0, 1, 1)] as unknown as DOMRectList
    one.Range.prototype.getBoundingClientRect = () => new one.DOMRect(0, 0, 1, 1)
  }
  flat(window as never)
  add('requestAnimationFrame', window.requestAnimationFrame.bind(window))
  add('getComputedStyle', window.getComputedStyle.bind(window))
  add('addEventListener', window.addEventListener.bind(window))
  add('removeEventListener', window.removeEventListener.bind(window))
  add('CSS', { escape: (text: string) => text.replaceAll('.', '\\.') })
  /** What the website or the admin says in place of a drawing of the page, or nothing if they can't be reached. */
  let broken: { code: string; message: string } | 'gone' | undefined
  let databaseOff = false
  add('fetch', async (path: string, options?: RequestInit) => {
    if (databaseOff) return new Response(JSON.stringify({ code: 'database_off', message: 'The admin can’t reach its database right now.' }), { status: 503 })
    if (broken && String(path).endsWith('/preview_page')) { if (broken === 'gone') throw new TypeError('fetch failed'); return new Response(JSON.stringify(broken), { status: 502 }) }
    const { href } = new URL(path, adminUrl)
    const response = await real(href, { ...options, headers: { ...options?.headers, ...(options?.method === 'POST' && { origin: adminUrl }), cookie: cookieJar.getCookieStringSync(href) } })
    for (const one of response.headers.getSetCookie()) cookieJar.setCookieSync(one, adminUrl)
    return response
  })
  for (const one of cookies) cookieJar.setCookieSync(one, adminUrl)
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
  /** A view's button can say how many things to look at it has, as soon as that's known. */
  const button = (name: string) => [...document.querySelectorAll('button')].find((one) => one.textContent?.trim() === name || one.getAttribute('aria-label') === name || (one.closest('.views') && one.textContent!.replace(/\d+$/, '') === name))
  const press = async (name: string) => { (await until(`button ${name}`, () => { const one = button(name); return one && !one.disabled && one })).click() }
  /** Follows a link. */
  const follow = async (name: string) => { (await until(`link ${name}`, () => [...document.querySelectorAll('a')].find((one) => one.textContent?.trim() === name))).click() }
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
  /** Puts some Markdown in rich text, the way pasting it does. */
  const typeRich = async (label: string, words: string) => {
    const place = await until(`rich text ${label}`, () => document.querySelector<HTMLElement>(`.rich [aria-label="${label}"]`))
    place.focus()
    const event = Object.assign(new window.Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: (kind: string) => (kind === 'text/plain' ? words : ''), files: [] } })
    place.dispatchEvent(event)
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
  /** This pretend browser doesn't load the page into its frame, so this does. */
  const openPage = async (one?: HTMLIFrameElement) => {
    const frame = one ?? await until('the page', () => { const found = document.querySelector('iframe'); return found?.getAttribute('srcdoc') ? found : undefined })
    const page = frame.contentDocument!
    page.open()
    page.write(frame.getAttribute('srcdoc')!.replace(/<script[\s\S]*?<\/script>|<link[^>]*>/g, ''))
    page.close()
    flat(page.defaultView as never)
    frame.dispatchEvent(new window.Event('load'))
    // It says so itself a moment later.
    await new Promise((done) => setTimeout(done, 100))
    const make = (kind: 'Event' | 'MouseEvent' | 'KeyboardEvent' | 'InputEvent', name: string, more: object = {}) => new (page.defaultView as any)[kind](name, { bubbles: true, cancelable: true, ...more }) as Event
    const see = (selector: string, words: string) => until(`${selector} saying ${words}`, () => [...page.querySelectorAll<HTMLElement>(selector)].find((one) => one.textContent === words))
    const cursor = (element: Element, at: number) => page.getSelection()!.collapse(element.firstChild ?? element, at)
    return {
      page, see, cursor,
      at: () => [page.activeElement?.textContent, page.getSelection()!.focusOffset],
      click: (element: Element) => { const event = make('MouseEvent', 'click'); element.dispatchEvent(event); assert.ok(event.defaultPrevented, 'a link on the page doesn’t go anywhere') },
      /** Types some words at a place in an element. */
      type: (element: HTMLElement, words: string, at = element.textContent!.length) => {
        element.focus()
        element.textContent = element.textContent!.slice(0, at) + words + element.textContent!.slice(at)
        cursor(element, at + words.length)
        element.dispatchEvent(make('InputEvent', 'input'))
      },
      press: (key: string, more: object = {}) => page.activeElement!.dispatchEvent(make('KeyboardEvent', 'keydown', { key, ...more })),
      enter: () => page.activeElement!.dispatchEvent(make('InputEvent', 'beforeinput', { inputType: 'insertParagraph' })),
      paste: (text: string) => { const event = make('Event', 'paste'); Object.assign(event, { clipboardData: { getData: () => text } }); page.activeElement!.dispatchEvent(event) },
    }
  }
  return { fail: (how: typeof broken) => { broken = how }, database: (isOn: boolean) => { databaseOff = !isOn }, document, typeRich, upload, until, button, press, follow, sees, box, type, choose, openPage }
}

test('someone edits, publishes, works beside someone else, goes back a version and loses the website', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await screen.sees('Not live yet')
  ;(await screen.until('Home', () => screen.document.querySelector<HTMLAnchorElement>('.to-edit a'))).click()

  await screen.type('Heading', 'Typed by a person')
  await screen.sees('Draft saved')
  await screen.until('a preview of the draft', () => screen.document.querySelector('iframe')?.getAttribute('srcdoc')?.includes('Typed by a person'))
  await screen.press('Publish')
  await screen.sees('Published. See it live')
  assert.match((await it.visit()).html, /Typed by a person/)

  // A required field is empty. What to fix stays on the screen while someone else works on the page.
  const change = async (changes: object) => {
    const { revision } = (await it.call('get_page', { page: 'home' })).body
    assert.equal((await it.call('save_draft', { page: 'home', revision, changes })).status, 200)
  }
  await screen.type('Heading', '')
  await screen.sees('Live, with changes waiting')
  await screen.press('Publish')
  await screen.sees('Some fields need fixing')
  await screen.sees('Fill this in.')
  const intro = () => screen.document.querySelector('textarea')!.value
  await change({ intro: 'From elsewhere, for now' })
  await screen.until('their words', () => intro() === 'From elsewhere, for now')
  await new Promise((done) => setTimeout(done, 400))
  assert.match(screen.document.body.textContent!, /Some fields need fixing/)
  assert.match((await it.visit()).html, /Typed by a person/)
  await screen.press('Discard changes')
  await screen.sees('Changes discarded.')
  assert.equal((await screen.box('Heading')).value, 'Typed by a person')

  // Someone else changes another field, and then this one gets both changes.
  await change({ intro: 'From elsewhere' })
  await screen.type('Heading', 'Typed by one person')
  await screen.until('both changes', () => intro() === 'From elsewhere')
  // The screen can say "Draft saved" about the change before for a moment, so this asks the admin.
  await screen.until('it’s saved', async () => (await it.call('get_page', { page: 'home' })).body.draft.heading === 'Typed by one person')
  await change({ heading: 'Typed quickly by one person' })
  await screen.until('their word', async () => (await screen.box('Heading')).value === 'Typed quickly by one person')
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
  await screen.until('the draft is back', () => screen.document.querySelector<HTMLInputElement>('.work input')?.value === 'Typed quickly by one person')

  await it.site.stop()
  await screen.sees('The website is off')
  await screen.type('Heading', 'Written while it was off')
  await screen.until('saved anyway', async () => (await it.call('get_page', { page: 'home' })).body.draft.heading === 'Written while it was off')
})

const openHome = async (screen: Awaited<ReturnType<typeof openScreens>>) => {
  ;(await screen.until('Home', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/pages/home/edit"]'))).click()
  await screen.sees('Click any words on the page to type there')
}

test('someone types on the page, and the form, the draft and the page keep up without taking the cursor', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await openHome(screen)
  const on = await screen.openPage()
  const draft = async () => (await it.call('get_page', { page: 'home' })).body.draft

  const heading = on.page.querySelector<HTMLElement>('h1')!
  on.type(heading, 'Really. ', 0)
  await screen.until('the mark', () => screen.document.querySelector('.mark')?.textContent === 'Heading, 55 of 70')
  assert.match((await screen.box('Heading')).value, /^Really\. Build/)
  await screen.sees('Draft saved')
  assert.match((await draft()).heading, /^Really\. Build/)
  await new Promise((done) => setTimeout(done, 200))
  assert.ok(heading.isConnected, 'the page isn’t loaded again under the cursor')
  assert.deepEqual([on.page.activeElement, on.at()[1]], [heading, 8])
  assert.notEqual(screen.document.activeElement, await screen.box('Heading'))

  // One-line words have no line breaks, and pasted ones lose theirs.
  on.paste('a\nb ')
  assert.match(heading.textContent!, /^Really\. a b Build/)
  on.press('z', { metaKey: true })
  assert.match(heading.textContent!, /^Really\. Build/)
  on.press('z', { metaKey: true })
  assert.match(heading.textContent!, /^Build/)
  on.press('z', { metaKey: true, shiftKey: true })
  assert.match((await screen.box('Heading')).value, /^Really\. Build/)
  on.enter()
  assert.notEqual(on.page.activeElement, heading)

  // A link's words are typed in place, with its address beside them.
  const link = on.page.querySelector<HTMLElement>('.rows li:nth-child(2) a')!
  on.click(link)
  on.type(link, ' now')
  await screen.until('its address', () => screen.document.querySelector('.pop'))
  await screen.type('Goes to', '/somewhere')
  await screen.sees('Draft saved')
  assert.deepEqual((await draft()).guides[1].link, { label: 'Read about building now', href: '/somewhere' })

  // A picture gets a small box with the library in it.
  on.click(on.page.querySelector('img.wide')!)
  await screen.until('the library', () => screen.document.querySelector('.pop .shelf button'))
  await screen.press('Done')
  assert.equal(screen.document.querySelector('.pop'), null)
  on.click(on.page.querySelector('.top nav a')!)
  await screen.sees('That part isn’t one of this page’s fields')
})

test('an agent’s changes come in at once while someone types, in other fields and in the same words', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await openHome(screen)
  const on = await screen.openPage()
  const agent = async (changes: object) => {
    const { revision } = (await it.call('get_page', { page: 'home' })).body
    assert.equal((await it.call('save_draft', { page: 'home', revision, changes })).status, 200)
  }
  const heading = on.page.querySelector<HTMLElement>('h1')!
  on.type(heading, 'My ', 0)
  await screen.sees('Draft saved')
  const start = Date.now()
  await agent({ intro: 'From an agent' })
  await on.see('.opening p', 'From an agent')
  assert.ok(Date.now() - start < 1500, 'it doesn’t wait for the next look')
  assert.deepEqual([on.page.activeElement, on.at()[1]], [heading, 3])

  // In the same words, both changes stay, and so does the cursor.
  const { heading: now } = (await it.call('get_page', { page: 'home' })).body.draft
  await agent({ heading: now.replace('website', 'whole website').replace('My ', 'My very ') })
  await on.see('h1', 'My very Build the whole website in React. Run it from Wiblet.')
  assert.deepEqual([on.page.activeElement, on.at()[1]], [heading, 3])
  // Typing after a pause is undone by itself.
  await new Promise((done) => setTimeout(done, 800))
  on.type(heading, 'own ', 3)
  await screen.until('saved', async () => (await it.call('get_page', { page: 'home' })).body.draft.heading.startsWith('My own very Build the whole'))
  on.press('z', { metaKey: true })
  await screen.until('only their own words go', () => heading.textContent === 'My very Build the whole website in React. Run it from Wiblet.')
})

test('a page that can’t be drawn for a while stays, and what’s typed lands where it’s typed', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await openHome(screen)
  let on = await screen.openPage()
  const other = await openTab(t, it)
  const said = async () => (await it.call('get_page', { page: 'home' })).body.draft as Record<string, string>
  const agent = async (changes: object) => { const { revision } = (await it.call('get_page', { page: 'home' })).body; assert.equal((await it.call('save_draft', { page: 'home', revision, changes })).status, 200) }
  const frame = () => screen.document.querySelector('iframe')
  const notice = () => screen.document.querySelector('.preview .notice')?.textContent
  const first = frame()
  let round = 0
  // Its code fails on the draft, the website stops for a moment, and the admin can't be reached.
  for (const how of [{ code: 'website_refused', message: 'The page’s own code failed.' }, { code: 'website_off', message: 'The website isn’t answering.' }, 'gone'] as const) {
    round++
    await agent({ heading: `Round ${round} here`, intro: 'Before' })
    await on.see('h1', `Round ${round} here`)
    screen.fail(how)
    const heading = on.page.querySelector<HTMLElement>('h1')!
    on.type(heading, 'My ', 0)
    await screen.until('why not', () => /couldn’t be drawn again/.test(notice() ?? ''))
    assert.equal(frame(), first, 'the same page is there')
    assert.deepEqual([on.page.activeElement, on.at()[1]], [heading, 3])

    // Someone else and an agent change things while it can't be drawn, in the same words and in others.
    other.type('heading', ' and theirs', 'here')
    await on.see('h1', `My Round ${round} here and theirs`)
    await agent({ intro: `From an agent, ${round}` })
    await on.see('.opening p', `From an agent, ${round}`)
    on.type(heading, 'own ', 3)
    await screen.until('all of it', async () => (await said()).heading === `My own Round ${round} here and theirs`)

    screen.fail(undefined)
    if (how !== 'gone' && how.code === 'website_refused') await screen.press('Try again')
    await screen.until('it’s drawn again', () => !notice())
    assert.equal(frame(), first)
    on.type(heading, 'very ', 3)
    on.type(on.page.querySelector<HTMLElement>('.opening p')!, 'Then ', 0)
    await screen.until('each in its place', async () => { const { heading, intro } = await said(); return heading === `My very own Round ${round} here and theirs` && intro === `Then From an agent, ${round}` })
    on.page.activeElement!.dispatchEvent(new (on.page.defaultView as any).FocusEvent('blur'))
    ;(on.page.activeElement as HTMLElement).blur()
  }

  // The website starts again, with new code. The page changes for a new one, but not under someone's cursor.
  const heading = on.page.querySelector<HTMLElement>('h1')!
  on.type(heading, 'Still ', 0)
  await it.site.stop()
  await screen.sees('Not answering')
  on.type(heading, 'typing ', 6)
  await screen.until('saved', async () => /^Still typing My/.test((await said()).heading!))
  await it.restartSite()
  await screen.until('the website is back', () => !screen.document.body.textContent!.includes('Not answering'))
  await new Promise((done) => setTimeout(done, 700))
  assert.equal(frame(), first, 'it waits until the cursor leaves')
  on.type(heading, 'here. ', 13)
  await screen.until('saved', async () => /^Still typing here\. My/.test((await said()).heading!))
  await new Promise((done) => setTimeout(done, 700))
  heading.blur()
  await screen.until('the new page', () => frame() !== first)

  // Someone types before the new page has loaded, so its words are old. It can't be typed in until it's drawn again.
  const second = frame()
  other.type('heading', 'Quick! ')
  await screen.until('the form has it', async () => (await screen.box('Heading')).value.startsWith('Quick! '))
  on = await screen.openPage(second!)
  assert.equal(on.page.querySelector('[contenteditable]'), null)
  await screen.until('a newer page', () => frame() !== second)
  on = await screen.openPage()
  const now = on.page.querySelector<HTMLElement>('h1')!
  assert.match(now.textContent!, /^Quick! Still typing here\. My/)
  on.type(now, 'Yes. ', 7)
  await screen.until('in its place', async () => /^Quick! Yes\. Still typing here\. My/.test((await said()).heading!))
})

test('rich text can be typed in while the page can’t be drawn, and after', async (t) => {
  const it = await install(t)
  const { body: made } = await it.call('create_entry', { collection: 'posts', title: 'Rich' })
  await it.call('save_draft', { page: made.id, revision: made.revision, changes: { summary: 'S', body: 'One\n\n- Two' } })
  const screen = await openScreens(t, it.admin.url, '/pages/posts%2Frich/edit')
  let on = await screen.openPage()
  const says = async () => (await it.call('get_page', { page: 'posts/rich' })).body.draft.body as string
  const editor = () => screen.until('somewhere to type', () => on.page.querySelector<HTMLElement>('.prose[contenteditable=true]'))
  const add = async (words: string, after: string) => {
    const place = await editor()
    const walk = on.page.createTreeWalker(place, 4)
    let node = walk.nextNode()
    while (node && !node.nodeValue!.includes(after)) node = walk.nextNode()
    place.focus()
    on.page.getSelection()!.collapse(node!, node!.nodeValue!.indexOf(after) + after.length)
    on.page.dispatchEvent(new (on.page.defaultView as any).Event('selectionchange'))
    await new Promise((done) => setTimeout(done, 60))
    place.dispatchEvent(Object.assign(new (on.page.defaultView as any).Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: (kind: string) => (kind === 'text/html' ? '' : words), files: [] } }))
  }
  const other = await openTab(t, it, 'posts/rich')
  const theirs = (words: string) => { const item = (other.draft.view.rich.get('body')!.get(1) as Y.XmlElement).get(0) as Y.XmlElement; const text = (item.get(0) as Y.XmlElement).get(0) as Y.XmlText; other.draft.doc.transact(() => text.insert(text.length, words), 'mine') }
  const first = screen.document.querySelector('iframe')

  screen.fail({ code: 'website_refused', message: 'The page’s own code failed.' })
  await add(' mine', 'One')
  await screen.until('why not', () => screen.document.querySelector('.preview .notice'))
  theirs(' theirs')
  await screen.until('both', async () => await says() === 'One mine\n\n- Two theirs')
  const { revision } = (await it.call('get_page', { page: 'posts/rich' })).body
  await it.call('save_draft', { page: 'posts/rich', revision, changes: { body: 'One mine\n\n- Two theirs\n\nAn agent’s' } })
  await on.see('.prose > p:last-child', 'An agent’s')
  await add(' again', 'mine')
  screen.fail(undefined)
  await screen.press('Try again')
  await screen.until('it’s drawn', () => !screen.document.querySelector('.preview .notice'))
  assert.equal(screen.document.querySelector('iframe'), first)
  await add('!', 'Two theirs')
  await screen.until('each in its place', async () => await says() === 'One mine again\n\n- Two theirs!\n\nAn agent’s')

  await it.site.stop()
  await screen.sees('Not answering')
  await add(' Off.', 'agent’s')
  await it.restartSite()
  await screen.until('the website is back', () => !screen.document.body.textContent!.includes('Not answering'))
  await new Promise((done) => setTimeout(done, 700))
  assert.equal(screen.document.querySelector('iframe'), first, 'it waits until the cursor leaves')
  ;(await editor()).blur()
  await screen.until('the new page', () => screen.document.querySelector('iframe') !== first)
  on = await screen.openPage()
  await add(' On.', 'Off.')
  await screen.until('in its place', async () => await says() === 'One mine again\n\n- Two theirs!\n\nAn agent’s Off. On.')
})

test('a cursor and a highlight show to everyone else, and stay while someone looks at another tab', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await openHome(screen)
  const on = await screen.openPage()
  const other = await openTab(t, it)
  const seen = () => { const { cursor } = other.draft.others[0] ?? {}; return cursor && `${cursor.path} ${cursor.from} to ${cursor.index}` }
  const sees = (where: string | undefined) => screen.until(`the other tab seeing ${where}`, () => seen() === where)
  const look = (document: Document, element: HTMLElement, away: boolean) => {
    // The browser says that the words lost the focus, but they still have it as soon as someone comes back.
    Object.defineProperty(screen.document, 'hasFocus', { value: () => !away, configurable: true })
    element.dispatchEvent(new (document.defaultView as any).FocusEvent(away ? 'focusout' : 'focusin', { bubbles: true }))
  }

  // On the page. Nothing is typed.
  const heading = on.page.querySelector<HTMLElement>('h1')!
  heading.focus()
  on.cursor(heading, 6)
  await sees('heading 6 to 6')
  on.page.getSelection()!.setBaseAndExtent(heading.firstChild!, 0, heading.firstChild!, 5)
  await sees('heading 0 to 5')
  look(on.page, heading, true)
  await new Promise((done) => setTimeout(done, 300))
  await sees('heading 0 to 5')
  // What someone else types moves it along and doesn't take it away.
  other.type('heading', 'We ')
  await on.see('h1', 'We Build the website in React. Run it from Wiblet.')
  await sees('heading 3 to 8')
  assert.equal(on.page.getSelection()!.toString(), 'Build')
  look(on.page, heading, false)
  heading.blur()
  await sees(undefined)

  // In the form.
  const intro = await screen.box('Introduction') as unknown as HTMLTextAreaElement
  intro.focus()
  intro.setSelectionRange(2, 7, 'backward')
  intro.dispatchEvent(new (screen.document.defaultView as any).KeyboardEvent('keyup', { bubbles: true, key: 'ArrowLeft' }))
  await sees('intro 7 to 2')
  look(screen.document, intro, true)
  await new Promise((done) => setTimeout(done, 300))
  await sees('intro 7 to 2')

  // The other way round: a badge at the top, the name at the field, and the highlight over the box.
  await screen.until('a badge', () => screen.document.querySelector('.badge[aria-label="Another tab is on this page"]'))
  other.draft.at(other.text('intro'), 4, 1)
  const words = other.text('intro').toString()
  await screen.until('their highlight', () => screen.document.querySelector('.theirs mark')?.textContent === words.slice(1, 4))
  assert.notEqual(screen.document.querySelector<HTMLElement>('.theirs')!.dataset.who, String(other.draft.others[0]!.colour), 'each has a colour of their own')
})

test('paragraphs can be started, joined and pasted on the page', async (t) => {
  // A website whose code splits a longer text into paragraphs by itself.
  const place = mkdtempSync(join(tmpdir(), 'wiblet-site-'))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const website = join(place, 'test/example')
  cpSync(join(root, 'test/example'), website, { recursive: true, filter: (from) => !/node_modules|dist|\.wiblet/.test(from.slice(root.length)) })
  for (const name of ['node_modules', 'docs']) symlinkSync(join(root, name), join(place, name))
  const posts = join(website, 'src/posts.tsx')
  writeFileSync(posts, readFileSync(posts, 'utf8').replace('field.richText', 'field.longText').replace(/<RichText [^>]+>/, '{content.body.split(/\\n\\s*\\n/).map((one, index) => <p key={index}>{one}</p>)}'))
  const it = await install(t, website)
  const screen = await openScreens(t, it.admin.url)
  assert.equal((await it.call('create_entry', { collection: 'posts', title: 'Paragraphs' })).status, 200)
  assert.equal((await it.call('save_draft', { page: 'posts/paragraphs', revision: 1, changes: { summary: 'S', body: 'One two\n\nThree' } })).status, 200)
  await screen.press('Collections1')
  ;(await screen.until('Blog posts', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/collections/posts"]'))).click()
  ;(await screen.until('the post', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/pages/posts%2Fparagraphs/edit"]'))).click()
  const on = await screen.openPage()
  const body = () => it.call('get_page', { page: 'posts/paragraphs' }).then((answer) => answer.body.draft.body as string)
  const saved = (words: string) => screen.until(JSON.stringify(words), async () => await body() === words)

  const first = await on.see('article p', 'One two')
  first.focus()
  on.cursor(first, 3)
  on.enter()
  assert.deepEqual(on.at(), ['two', 0])
  await saved('One\n\ntwo\n\nThree')
  on.type(on.page.activeElement as HTMLElement, 'and ', 0)
  await saved('One\n\nand two\n\nThree')
  on.press('Home')
  on.cursor(on.page.activeElement!, 0)
  on.press('Backspace')
  assert.deepEqual(on.at(), ['Oneand two', 3])
  await saved('Oneand two\n\nThree')
  on.press('z', { ctrlKey: true })
  await saved('One\n\nand two\n\nThree')
  await on.see('article p', 'and two')

  // Faster than any screen can be drawn, such as from dictation or a held key.
  const burst = on.page.activeElement as HTMLElement
  for (let count = 0; count < 200; count++) on.type(burst, 'x')
  await saved(`One\n\nand two${'x'.repeat(200)}\n\nThree`)
  on.press('z', { ctrlKey: true })
  await saved('One\n\nand two\n\nThree')

  const last = await on.see('article p', 'Three')
  last.focus()
  on.cursor(last, 5)
  on.paste('!\n\nFour\n\nFive')
  await saved('One\n\nand two\n\nThree!\n\nFour\n\nFive')
  on.enter()
  await saved('One\n\nand two\n\nThree!\n\nFour\n\nFive\n\n')
  ;(on.page.activeElement as HTMLElement).blur()
  await saved('One\n\nand two\n\nThree!\n\nFour\n\nFive')
  assert.equal(on.page.querySelectorAll('article p').length, 7)

  // The summary is one paragraph in the page's code, so a second one can't be there.
  const summary = on.page.querySelector<HTMLElement>('.summary')!
  summary.focus()
  on.cursor(summary, 1)
  on.enter()
  on.type(on.page.activeElement as HTMLElement, 'more')
  await screen.sees('This part of the page is one paragraph.')
  await screen.until('joined', async () => (await it.call('get_page', { page: 'posts/paragraphs' })).body.draft.summary === 'S more')
  assert.deepEqual(on.at(), ['S more', 6])
})

const png = (color: string) => sharp({ create: { width: 60, height: 40, channels: 3, background: color } }).png().toBuffer()

test('someone writes rich text on the page, with an agent and someone else in it', async (t) => {
  const it = await install(t)
  const { body: made } = await it.call('create_entry', { collection: 'posts', title: 'Rich' })
  await it.call('save_draft', { page: made.id, revision: made.revision, changes: { summary: 'S', body: 'One two\n\n- Three' } })
  const screen = await openScreens(t, it.admin.url, '/pages/posts%2Frich/edit')
  const on = await screen.openPage()
  const says = async () => (await it.call('get_page', { page: 'posts/rich' })).body.draft.body as string
  const saved = (words: string) => screen.until(JSON.stringify(words), async () => await says() === words)
  const page = await screen.until('somewhere to type', () => on.page.querySelector<HTMLElement>('.prose[contenteditable=true]'))
  assert.equal(page.innerHTML, '<p>One two</p><ul><li><span style="display: block;">Three</span></li></ul>')
  assert.equal(page.getAttribute('aria-label'), 'Post')
  const paste = (words: string, html = '') => page.dispatchEvent(Object.assign(new (on.page.defaultView as any).Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: (kind: string) => (kind === 'text/html' ? html : words), files: [] } }))
  const select = async (words: string, from = 0, to = words.length) => {
    const walk = on.page.createTreeWalker(page, 4)
    let node = walk.nextNode()
    while (node && !node.nodeValue!.includes(words)) node = walk.nextNode()
    const start = node!.nodeValue!.indexOf(words)
    page.focus()
    on.page.getSelection()!.setBaseAndExtent(node!, start + from, node!, start + to)
    on.page.dispatchEvent(new (on.page.defaultView as any).Event('selectionchange'))
    await new Promise((done) => setTimeout(done, 60))
  }

  // The bar shows for what's selected, and the words change on the page, in the form and in the draft.
  await select('two')
  assert.ok(await screen.until('the bar', () => screen.document.querySelector('.words-bar [role=toolbar]')))
  const bar = (label: string) => screen.until(label, () => screen.document.querySelector<HTMLButtonElement>(`.words-bar button[aria-label^="${label}"]`))
  ;(await bar('Bold')).click()
  await saved('One **two**\n\n- Three')
  await screen.until('pressed', async () => (await bar('Bold')).getAttribute('aria-pressed') === 'true')
  ;(await bar('Link')).click()
  await screen.until('where to', () => screen.document.querySelector<HTMLInputElement>('.words-bar input'))
  const link = screen.document.querySelector<HTMLInputElement>('.words-bar input')!
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(link, 'example.org')
  link.dispatchEvent(new window.Event('input', { bubbles: true }))
  await new Promise((done) => setTimeout(done, 50))
  link.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await saved('One [**two**](https://example.org)\n\n- Three')
  assert.equal(screen.document.querySelector('.rich a')?.getAttribute('href'), 'https://example.org', 'the form has it too')
  on.press('z', { ctrlKey: true })
  await screen.until('no link', async () => !(await says()).includes('example.org'))

  // An agent writes above, and the cursor stays where it was.
  await select('Three', 5)
  const { revision } = (await it.call('get_page', { page: 'posts/rich' })).body
  await it.call('save_draft', { page: 'posts/rich', revision, changes: { body: `## From an agent\n\n${await says()}` } })
  await on.see('.prose h2', 'From an agent')
  paste(' and more')
  await screen.until('both', async () => /^## From an agent\n\nOne[^]*- Three and more$/.test(await says()))

  // Pasted from Google Docs, which wraps everything in a <b>, and from Word, which says lists in its own way.
  await select('more', 4)
  on.press('Enter')
  on.press('Enter')
  paste('', '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h1><span style="font-weight:400">Title</span></h1><p><span style="font-weight:700">Heavy</span><span style="font-style:italic"> slanted</span> <a href="https://a.example/"><span>there</span></a></p><br><p>Next</p></b>')
  await screen.until('Google’s', async () => /## Title\n\n\*\*Heavy\*\* \*slanted\* \[there\]\(https:\/\/a\.example\/\)\n\nNext$/.test(await says()))
  await select('Next', 4)
  on.press('Enter')
  const item = (level: number, mark: string, words: string) => `<p class=MsoListParagraph style='mso-list:l0 level${level} lfo1'><!--[if !supportLists]--><span style='mso-list:Ignore'>${mark}<span>&nbsp; </span></span><!--[endif]-->${words}<o:p></o:p></p>`
  paste('', `<html xmlns:o="x"><body>${item(1, '1.', 'First')}${item(2, '·', 'Inside')}${item(1, '2.', 'Second')}</body></html>`)
  await screen.until('Word’s', async () => (await says()).endsWith('Next\n\n1. First\n   - Inside\n2. Second'))

  // Lines and tables keep their words apart.
  const last = async () => (await says()).split('\n\n').at(-1)
  await select('Second', 6)
  on.press('Enter')
  on.press('Enter')
  paste('', 'One<br>Two<p>Three</p><table><tr><td>Mon</td><td>9am</td></tr><tr><td>Tue</td><td>10am</td></tr></table>')
  await screen.until('each row', async () => /One\nTwo\n\nThree\n\n\| Mon \| 9am \|\n\| --- \| --- \|\n\| Tue \| 10am \|$/.test(await says()))

  // Two lines that become a heading keep a space between them.
  await select('Two', 1)
  ;(await bar('Heading')).click()
  await screen.until('one heading', async () => (await says()).includes('## One Two\n'))
  assert.equal(page.querySelector('h2:last-of-type')!.innerHTML, 'One Two')

  // In a table, Tab and Enter go from cell to cell, and the bar changes its rows and columns.
  const table = async () => { const [, found = ''] = /(\|[^]*\|)(?:\n\n|$)/.exec(await says()) ?? []; return found }
  await select('10am', 4)
  on.press('Tab')
  paste('Wed')
  await screen.until('a new row', async () => (await table()).endsWith('| Tue | 10am |\n| Wed | |'))
  ;(await bar('Add a column')).click()
  paste('Late')
  await screen.until('a new column', async () => await table() === '| Mon | | 9am |\n| --- | --- | --- |\n| Tue | | 10am |\n| Wed | Late | |')
  ;(await bar('Delete this column')).click()
  ;(await bar('Delete this row')).click()
  await screen.until('as it was', async () => await table() === '| Mon | 9am |\n| --- | --- |\n| Tue | 10am |')
  assert.equal(page.querySelector('table')!.outerHTML.replaceAll(/<br[^>]*>/g, ''), '<table><tbody><tr><th>Mon</th><th>9am</th></tr><tr><td>Tue</td><td>10am</td></tr></tbody></table>')
  await select('10am', 4)
  on.press('Enter')
  on.press('Enter')
  paste('Closed')
  await screen.until('out of the table', async () => (await says()).endsWith('| Tue | 10am |\n\nClosed'))

  // A picture at the very end can be undone, by someone or by an agent, while it's selected.
  await select('Closed', 6)
  const file = new window.File([new Uint8Array(await png('#0f0'))], 'Boats.png', { type: 'image/png' })
  // Undo takes back what was done in one go, and this is something new.
  await new Promise((done) => setTimeout(done, 700))
  page.dispatchEvent(Object.assign(new (on.page.defaultView as any).Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => '', files: [file] } }))
  await screen.until('the picture', async () => /!\[\]\(\/media\/boats-/.test(await says()))
  on.press('z', { ctrlKey: true })
  await screen.until('no picture', async () => !(await says()).includes('/media/'))
  assert.equal(page.querySelector('img'), null)
  paste(' after')
  await screen.until('only words', async () => /Closed after$/.test(await says()))
  on.press('Enter')
  paste('-')
  await screen.until('a dash', async () => await last() === '\\-')

  // Someone else's cursor shows on the page and in the form.
  const tab = await openTab(t, it, 'posts/rich', { me: { id: 'ana', name: 'Ana Ruiz' } as never })
  const shared = tab.draft.view.rich.get('body')!
  const at = JSON.parse(JSON.stringify(Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex((shared.get(0) as Y.XmlElement).get(0) as Y.XmlText, 4))))
  tab.draft.atRich(at, at)
  await screen.until('Ana on the page', () => screen.document.querySelector('.preview .cursor')?.textContent === 'Ana Ruiz')
  await screen.until('Ana in the form', () => screen.document.querySelector('.rich .theirs-cursor[title="Ana Ruiz"]'))

  const drawn = await screen.until('the website’s own drawing', async () => { const html = (await it.call('preview_page', { page: 'posts/rich' })).body.html as string; return html.includes('<li>First<ul>') && html })
  assert.match(drawn, /<ol><li>First<ul><li>Inside<\/li><\/ul><\/li><li>Second<\/li><\/ol>/)
  await screen.press('Publish')
  await screen.sees('Published. See it live')
})

test('someone sees what search engines would get, and changes it', async (t) => {
  const it = await install(t)
  const { document, press, sees, box, type, until } = await openScreens(t, it.admin.url, '/pages/home/edit')
  const result = (words: string) => until(words, () => document.querySelector('.result')?.textContent?.includes(words))
  await result('Your pages and templates stay in code.')
  assert.ok(document.querySelector('.search')!.closest('[hidden]'), 'the form stays short until someone wants more')
  await press('Search')
  assert.ok(!document.querySelector('.search')!.closest('[hidden]'))
  await type('Description in search results', 'Too short')
  await result('Too short')
  await sees('The description is very short.')
  const tick = await box('Keep this out of search engines')
  tick.click()
  await sees('Search engines are told to leave this page out.')
  assert.equal((await it.call('get_page', { page: 'home' })).body.draft.seo_hidden, true)
})

test('the editor opens at what needs fixing, and shows the page as on a phone', async (t) => {
  const it = await install(t)
  const post = (await it.call('create_entry', { collection: 'posts', title: 'Half done' })).body
  const { document, press, until } = await openScreens(t, it.admin.url, `/pages/${encodeURIComponent(post.id)}/edit?field=seo_description`)
  const shown = () => [...document.querySelectorAll('.panel [aria-pressed=true]')].map((one) => one.textContent!.replace(/\d+$/, '')).join()
  await until('the field to fix', () => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') === 'seo_description')
  assert.equal(shown(), 'Search')
  assert.ok(document.querySelector('[data-field=summary]')!.closest('[hidden]'))
  // Publishing leads to what’s missing, and its tab says how much there is.
  await press('Publish')
  await until('what’s missing', () => document.activeElement?.closest('[data-field]')?.getAttribute('data-field') === 'summary')
  assert.equal(shown(), 'Content')
  assert.match([...document.querySelectorAll('.panel button')].find((one) => one.textContent?.startsWith('Content'))!.getAttribute('aria-label')!, /^Content, \d+ to look at$/)
  // As on a computer, and as on a phone.
  await press('A computer')
  await until('as on a computer', () => !document.querySelector('.preview[data-phone]'))
  await press('A phone')
  await until('as on a phone', () => document.querySelector('.preview[data-phone]'))
  // Its name opens the list of the others.
  await press('Half done')
  await until('the list', () => document.querySelector('[role=dialog] input'))
})

test('the table of pages is searched, filtered, sorted, ticked and used from the keyboard', async (t) => {
  const it = await install(t)
  await it.call('save_draft', { page: 'home', revision: 0, changes: { heading: 'Something new' } })
  const { document, press, until, sees, button } = await openScreens(t, it.admin.url)
  const titles = () => [...document.querySelectorAll('.names a')].map((one) => one.textContent!)
  const { pages } = (await it.call('list_pages')).body
  await until('every page', () => titles().length === pages.length)
  await sees(`${pages.length} pages`)
  const key = (name: string, on: Element = document.activeElement!) => on.dispatchEvent(new (document.defaultView as any).KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

  // A slash goes to the search, and an arrow from there to the first row.
  key('/', document.body)
  const search = document.activeElement as HTMLInputElement
  assert.equal(search.getAttribute('aria-label'), 'Find a page')
  const type = (words: string) => { Object.getOwnPropertyDescriptor((document.defaultView as any).HTMLInputElement.prototype, 'value')!.set!.call(search, words); search.dispatchEvent(new (document.defaultView as any).Event('input', { bubbles: true })) }
  type('deploy')
  await until('fewer pages', () => titles().length < pages.length && titles().length > 0 && titles().every((title) => /deploy|coolify/i.test(title)))
  type('nothing says this')
  await sees('No page matches')
  await press('Clear')
  await until('every page again', () => titles().length === pages.length)

  // The ones with words in the code are under their own tab.
  await press(`Words in Wiblet ${pages.filter((one: any) => !one.inCode).length}`)
  await until('only Home', () => titles().join() === 'Home')
  await press(`All ${pages.length}`)
  await press('Page')
  await until('in order', () => titles().length === pages.length && titles().join() === [...titles()].sort((a, b) => a.localeCompare(b)).join())
  const order = titles()
  await press('Page')
  await until('the other way', () => titles().join() === order.toReversed().join())
  await press('Page')
  await until('as they were', () => titles()[0] === 'Home')

  // A column that starts out of sight.
  assert.ok(![...document.querySelectorAll('th')].some((one) => one.textContent === 'Written in'))
  await press('Columns')
  const box = [...document.querySelectorAll<HTMLLabelElement>('.drop label')].find((one) => one.textContent === 'Written in')!
  box.querySelector('input')!.click()
  await sees('docs/using-the-admin.md')

  // Home isn't live, and the guide has nothing to publish, so only one of the two goes.
  const rows = document.querySelectorAll<HTMLElement>('.rows tbody tr')
  rows[0]!.focus()
  key('x')
  key('ArrowDown')
  await until('the next row', () => document.activeElement === rows[1])
  key('x')
  await sees('2 ticked')
  assert.ok(button('Copy addresses'))
  await press('Publish 1 of 2')
  await sees('Only what you ticked in the list is ticked here.')
  await press('Publish 1 change')
  await until('Home is live', async () => (await it.call('get_page', { page: 'home' })).body.state === 'live')

  // What someone took down doesn't wait for anyone, but ticking it is enough to bring it back.
  assert.equal((await it.call('take_down_page', { page: 'home' })).status, 200)
  document.querySelector<HTMLAnchorElement>('nav a[href="/"]')!.click()
  await sees('Taken down')
  await sees('Waiting to go live 0')
  document.querySelector<HTMLInputElement>('[aria-label="Tick Home"]')!.click()
  await press('Publish')
  await press('Publish 1 change')
  await until('Home is back', async () => (await it.call('get_page', { page: 'home' })).body.state === 'live')

  // Coming back, a row opens with Enter.
  document.querySelector<HTMLAnchorElement>('nav a[href="/"]')!.click()
  await until('the list', () => titles().length === pages.length)
  document.querySelector<HTMLElement>('.rows tbody tr')!.focus()
  key('Enter')
  await until('the page', () => document.defaultView!.location.pathname === '/pages/home')
})

test('a page is looked over before anyone edits it: what waits, what it says, search, links and history', async (t) => {
  const it = await install(t)
  const post = (await it.call('create_entry', { collection: 'posts', title: 'Hello' })).body
  const save = async (id: string, changes: object) => { const { revision } = (await it.call('get_page', { page: id })).body; return (await it.call('save_draft', { page: id, revision, changes })).body }
  const publish = async (id: string) => assert.equal((await it.call('publish_page', { page: id, revision: (await it.call('get_page', { page: id })).body.revision })).status, 200)
  await publish('home')
  await save(post.id, { summary: 'First words', body: 'See [the home page](/).' })
  await publish(post.id)
  await it.call('check_site')
  await save('home', { heading: 'A better heading' })

  const look = (await it.call('page_overview', { page: 'home' })).body
  assert.deepEqual(look.waiting.map(({ label, draft }: any) => [label, draft]), [['Heading', 'A better heading']])
  assert.equal(look.says.find((one: any) => one.field === 'heading').words, 'A better heading')
  assert.ok(look.links.from.some((one: any) => one.id === post.id), 'the post links here')
  assert.ok(look.links.to.some((one: any) => one.id === 'building-a-website'))
  assert.ok(look.search.words > 20 && look.beside.at === 1)
  const guide = (await it.call('page_overview', { page: 'using-the-admin' })).body
  assert.deepEqual([guide.inCode, guide.source, guide.says, guide.toFix], [true, 'docs/using-the-admin.md', [], []])
  assert.equal((await it.call('page_overview', { page: 'nowhere' })).status, 404)

  const { document, press, sees, follow, until } = await openScreens(t, it.admin.url, '/pages/home')
  await sees('Waiting to go live')
  assert.equal(document.querySelector('.differences ins')!.textContent, 'A better heading')
  await until('a small picture of the page', () => document.querySelector('.picture-of iframe')?.getAttribute('srcdoc')?.includes('A better heading'))
  await press(`Links${look.links.from.length + look.links.to.length}`)
  await sees('Pages that link here')
  await follow('Hello')
  await until('the post, still at its links', () => document.querySelector('.details h1')?.textContent === 'Hello' && document.body.textContent!.includes('Where it links to'))
  await press('Overview')
  await sees('First words')
  assert.equal(document.defaultView!.location.pathname, '/pages/posts%2Fhello')

  // An older version comes back into the draft, and what the draft said can come back too.
  await save(post.id, { summary: 'Second words' })
  await publish(post.id)
  await save(post.id, { summary: 'Third words' })
  await press('History')
  await sees('Bring this back')
  await press('Bring this back')
  await sees('That version is in the draft now.')
  assert.equal((await it.call('get_page', { page: post.id })).body.draft.summary, 'First words')
  await press('Undo')
  await until('the draft as it was', async () => (await it.call('get_page', { page: post.id })).body.draft.summary === 'Third words')
  await follow('Edit page')
  await until('the form', () => document.querySelector('form [data-field=summary]'))
  assert.equal(document.defaultView!.location.pathname, '/pages/posts%2Fhello/edit')
  document.querySelector<HTMLAnchorElement>('[aria-label="Back to Hello"]')!.click()
  await sees('Nothing yet')

  // The arrows go through the list it's in, and a page in the code says who can change it.
  await follow('Blog posts')
  document.querySelector<HTMLAnchorElement>('nav a[href="/"]')!.click()
  ;(await until('a guide', () => document.querySelector<HTMLAnchorElement>('a[href="/pages/using-the-admin"]'))).click()
  await sees('They’re in docs/using-the-admin.md.')
  await press('The one before')
  await until('the guide before it', () => document.querySelector('.details h1')?.textContent === 'Building a website')

  // One that went live after the last check has no links to show yet, and doesn't say that nobody links to it.
  const later = (await it.call('create_entry', { collection: 'posts', title: 'Later' })).body
  await save(later.id, { summary: 'New', body: 'New' })
  await publish(later.id)
  assert.equal((await it.call('page_overview', { page: later.id })).body.links, undefined)
})

test('every page is in one list, and one with its words in the code opens with its settings, and says where the words are', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await screen.sees('Words in the code')
  const { pages } = (await it.call('list_pages')).body
  assert.deepEqual([...screen.document.querySelectorAll('.names a')].map((one) => one.textContent), pages.map((one: { title: string }) => one.title))
  assert.equal(pages.length, 19)
  ;(await screen.until('a guide', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/pages/using-the-admin/edit"]'))).click()
  await screen.sees('The words on this page are in the website’s code, in docs/using-the-admin.md.')
  await screen.until('its name', () => screen.document.querySelector<HTMLInputElement>('[data-field=page_title] input')?.value === 'Using the admin')
  await screen.until('a preview of the guide', () => screen.document.querySelector('iframe')?.getAttribute('srcdoc')?.includes('it has an address of its own'))
  assert.ok(screen.button('Published'))
})

test('each setting of a page has a box of its own, and a way back to what the code says', async (t) => {
  const it = await install(t, join(root, 'test/settings'))
  const { document, press, sees, until } = await openScreens(t, it.admin.url, '/pages/about/edit')
  const window = document.defaultView!
  const box = (name: string) => until(`the box for ${name}`, () => document.querySelector<HTMLInputElement>(`[data-field=${name}] :is(input, select, textarea)`))
  const change = async (name: string, value: string | boolean) => {
    const one = await box(name)
    if (typeof value === 'boolean') return one.click()
    const proto = one.tagName === 'SELECT' ? window.HTMLSelectElement : one.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(one, value)
    one.dispatchEvent(new window.Event(one.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  const draft = async () => (await it.call('get_page', { page: 'about' })).body.draft
  await sees('The words on this page are in the website’s code')
  const first = await box('banner')
  await change('banner', 'C')
  await until('a way back', () => document.querySelector('[aria-label^="Line at the top: go back"]'))
  assert.equal(await box('banner'), first, 'it’s still the box that someone’s typing in')
  assert.deepEqual([...document.querySelectorAll('.views button')].map((one) => one.textContent!.replace(/\d+$/, '')), ['Settings', 'Search', 'History', 'Page'], 'nothing to write, so no tab for it')
  assert.deepEqual([...document.querySelectorAll('.in:not([hidden]) [data-field]')].map((one) => (one as HTMLElement).dataset.field), ['wide', 'side', 'tone', 'columns', 'banner', 'page_title', 'page_address'])
  const values = { page_title: 'About us', page_address: '/about-us', wide: true, side: 'right', tone: 'ink', columns: '3', banner: 'Closed on Monday', seo_title: 'Two people', seo_description: 'And a van.', seo_hidden: true }
  for (const [name, value] of Object.entries(values)) {
    await change(name, value)
    await until(`${name} in the draft`, async () => String((await draft())[name]) === String(value))
  }
  // What the admin says about it is what a program was told, and the other way round.
  await it.call('save_draft', { page: 'about', revision: (await it.call('get_page', { page: 'about' })).body.revision, changes: { tone: 'sea', banner: 'Open' } })
  await until('what a program changed', async () => (await box('tone')).value === 'sea' && (await box('banner')).value === 'Open')
  await until('the page with it', () => document.querySelector('iframe')?.getAttribute('srcdoc')?.includes('Open'))
  await press('Page name: go back to “About”')
  await press('Use the whole width: go back to off')
  await press('Columns: go back to “2”')
  await until('the code’s own again', async () => { const { page_title, wide, columns } = await draft(); return page_title === 'About' && wide === false && columns === 2 })
  assert.equal(document.querySelector('[aria-label^="Page name: go back"]'), null)
  await press('Publish')
  await sees('Published.')
  assert.match((await it.visit('/about-us')).html, /<title>Two people<\/title>.*noindex.*Open/)
})

test('the code has new words where someone wrote their own, and they choose in the editor or on Publish', async (t) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-words-')))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(root, 'test/settings'), folder, { recursive: true })
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
  const it = await install(t, folder)
  const code = async (from: string, to: string) => { const file = join(folder, 'src/site.tsx'); writeFileSync(file, readFileSync(file, 'utf8').replace(from, to)); await it.site.stop(); await it.restartSite() }
  const home = async () => (await it.call('get_page', { page: 'home' })).body
  const { revision } = (await it.call('save_draft', { page: 'home', revision: 0, changes: { heading: 'Ours', news: false } })).body
  await it.call('publish_page', { page: 'home', revision })
  await code("heading: 'Welcome'", "heading: 'Come in'")

  const { document, press, sees, until, follow } = await openScreens(t, it.admin.url, '/publish')
  await sees('Nothing is waiting')
  const row = await until('the choice', () => document.querySelector('.both-words li'))
  assert.deepEqual([...row.querySelectorAll('dd')].map((one) => one.textContent), ['Ours', 'Come in'])
  await press('Keep ours: Heading on Home')
  await until('no choice', () => !document.querySelector('.both-words'))
  await sees('Nothing is waiting')
  // Another change of the code asks once more, and leads to the field.
  await code("heading: 'Come in'", "heading: 'Come on in'")
  await until('the choice', () => document.querySelector('.both-words dd + dd, .both-words div + div dd')?.textContent === 'Come on in')
  await follow('Heading')
  const note = () => document.querySelector('.in:not([hidden]) .says-now')
  await until('the note at the field', () => note()?.querySelector('.said')?.textContent === 'Come on in')
  await press('Take the new words')
  await until('the code’s words in the draft', async () => { const { draft, newInCode } = await home(); return draft.heading === 'Come on in' && !newInCode })
  assert.equal(note(), null)
  // It’s one step to undo, with whose words they are.
  document.activeElement!.dispatchEvent(new document.defaultView!.KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))
  await until('ours again', async () => { const { draft, newInCode } = await home(); return draft.heading === 'Ours' && newInCode?.length === 1 })
  await until('the note again', note)
  await press('Keep ours')
  await until('kept', async () => { const { state, newInCode } = await home(); return state === 'live' && !newInCode })
  assert.match((await it.visit()).html, /<h1>Ours<\/h1>/)
})

test('the website and each collection have their settings where people look, and the big one asks first', async (t) => {
  const it = await install(t, join(root, 'test/settings'))
  const { document, press, sees, until } = await openScreens(t, it.admin.url, '/')
  const window = document.defaultView!
  const box = (name: string) => until(`the box for ${name}`, () => document.querySelector<HTMLInputElement>(`[data-field="${name}"] :is(input, select, textarea)`))
  const change = async (name: string, value: string) => {
    const one = await box(name)
    const proto = one.tagName === 'SELECT' ? window.HTMLSelectElement : one.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(one, value)
    one.dispatchEvent(new window.Event(one.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  const open = async (href: string) => (await until(`a link to ${href}`, () => document.querySelector<HTMLAnchorElement>(`a[href="${href}"]`))).click()
  const draft = async (page: string) => (await it.call('get_page', { page })).body.draft
  const shown = () => [...document.querySelectorAll('.in:not([hidden]) [data-field]')].map((one) => (one as HTMLElement).dataset.field)
  const tabs = () => [...document.querySelectorAll('.panel .views button')].map((one) => one.textContent!.replace(/\d+$/, ''))

  await open('/settings')
  await sees('Settings for the website')
  await box('site_name')
  assert.deepEqual(tabs(), ['Settings', 'Search', 'History', 'Page'])
  assert.deepEqual(shown().filter((one) => !one!.includes('.')), ['site_name', 'site_icon', 'menu', 'footer', 'missing', 'accent'])
  await change('site_name', 'Three people')
  await change('footer', 'Made by three people.')
  await until('both in the draft', async () => { const { site_name, footer } = await draft('_site'); return site_name === 'Three people' && footer === 'Made by three people.' })
  await until('the page with them', () => document.querySelector('iframe')?.getAttribute('srcdoc')?.includes('Made by three people.'))

  await press('Search')
  assert.deepEqual(shown().filter((one) => !one!.includes('.')), ['site_titles', 'site_picture', 'site_phone', 'site_email', 'site_profiles', 'site_hidden'])
  await change('site_titles', '{page} at {site}')
  await until('the pattern in the draft', async () => (await draft('_site')).site_titles === '{page} at {site}')
  ;(await box('site_hidden')).click()
  await sees('Every page of this website goes out of Google')
  assert.equal((await draft('_site')).site_hidden, false, 'it only asked')
  await press('Cancel')
  assert.equal((await box('site_hidden')).checked, false)
  ;(await box('site_hidden')).click()
  await press('Yes, turn it on')
  await until('it on in the draft', async () => (await draft('_site')).site_hidden === true)
  // Turning it off is nothing to think twice about.
  ;(await box('site_hidden')).click()
  await until('it off again', async () => (await draft('_site')).site_hidden === false)
  await press('Publish')
  await sees('Published.')
  assert.match((await it.visit('/about')).html, /<title>About at Three people<\/title>.*Made by three people\./)

  await open('/')
  if (!document.querySelector('a[href="/collections/posts"]')) await press('Collections')
  await open('/collections/posts')
  await open('/collections/posts/settings')
  await sees('Settings for Posts')
  await box('page_title')
  assert.deepEqual(shown(), ['page_title', 'page_address', 'big'])
  await change('page_address', '/stories')
  await until('the address in the draft', async () => (await draft('_posts')).page_address === '/stories')
  await press('Search')
  assert.deepEqual(shown(), ['seo_picture', 'seo_hidden'])
  await open('/publish')
  await sees('Settings for Posts')
  ;(await until('its row', () => document.querySelector<HTMLButtonElement>('button[aria-controls="in-_posts"]'))).click()
  await until('the way back to it', () => document.querySelector('a[href="/collections/posts/settings"][aria-label="Edit Settings for Posts"]'))
})

for (const command of ['dev', 'start']) test(`the preview has the website’s own styles and fonts, with wiblet ${command}`, async (t) => {
  const it = await install(t)
  const place = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-styles-')))
  t.after(() => rmSync(place, { recursive: true, force: true }))
  const folder = join(place, 'site')
  const cli = join(folder, 'node_modules/wiblet/src/cli.js')
  plainWebsite(folder)
  addPackages(folder)
  mkdirSync(join(folder, 'public'), { recursive: true })
  for (const file of ['public/plain.woff2', 'src/own.woff2']) writeFileSync(join(folder, file), Buffer.alloc(9000, file))
  writeFileSync(join(folder, 'public/more.css'), 'p { color: red }')
  writeFileSync(join(folder, 'src/parts.css'), "@font-face { font-family: Own; src: url('./own.woff2') }")
  writeFileSync(join(folder, 'src/site.css'), `@import './parts.css';\n@font-face { font-family: Plain; src: url('/plain.woff2') }\n${readFileSync(join(folder, 'src/site.css'), 'utf8')}`)
  // One whose address is only asked for goes nowhere by itself, whatever it's called.
  writeFileSync(join(folder, 'src/imported.css'), 'main { display: none }')
  const site = `import unused from './imported.css?url'\n${readFileSync(join(folder, 'src/site.tsx'), 'utf8')}\nexport const address = unused\n`
  // Some are imported the way most React code does it, with nothing that says where they go.
  writeFileSync(join(folder, 'src/plain.pcss'), 'main { outline: 9px solid red }')
  writeFileSync(join(folder, 'src/look.module.css'), '.wide { width: 90% }')
  writeFileSync(join(folder, 'src/site.tsx'), `import './plain.pcss'\nimport look from './look.module.css'\n${site.replace('<link rel="stylesheet"', '<link rel="stylesheet" href="/more.css" /><link rel="stylesheet"').replace('<main>', '<main className={look.wide}>')}`)

  const key = 'a-key-for-tests-that-is-long-enough'
  const website = await startAlone(t, [cli, command], { WIBLET_SITE_PORT: '0', WIBLET_SITE_KEY: key }, folder)
  const admin = await it.openAdmin(website.url, command, key)
  t.after(() => admin.stop())
  const screen = await openScreens(t, admin.url, '/pages/home/edit')
  const html = await screen.until('the preview', () => screen.document.querySelector('iframe')?.getAttribute('srcdoc'))
  // The page is at the admin's address, and nothing in it may be looked for there.
  const { document } = new JSDOM(html, { url: `${admin.url}/pages/home` }).window
  const get = async (address: string) => { assert.ok(address.startsWith(website.url), `${command}: ${address}`); const answer = await fetch(address, { headers: { accept: 'text/css,*/*;q=0.1', origin: admin.url } }); assert.equal(answer.status, 200, address); return answer }
  const sheets = [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')].map(({ href }) => href)
  const fonts: string[] = []
  let css = ''
  for (const address of sheets) {
    const answer = await get(address)
    assert.match(answer.headers.get('content-type')!, /^text\/css/)
    const words = await answer.text()
    css += words
    for (const [, font] of words.matchAll(/url\(["']?([^"')]+)/g)) fonts.push(new URL(font!, address).href)
  }
  for (const rule of [/color:\s*red/, /main\s*{\s*outline/, new RegExp(`\\.${document.querySelector('main')!.className}\\s*{\\s*width`)]) assert.match(css, rule)
  assert.doesNotMatch(css, /display:\s*none/)
  // Visitors get the same ones, and each only once.
  const page = new JSDOM(await (await fetch(website.url)).text(), { url: website.url }).window.document
  assert.deepEqual([...page.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')].map(({ href }) => href), sheets)
  assert.equal(new Set(sheets).size, sheets.length, sheets.join())
  assert.equal(fonts.length, 2)
  for (const font of fonts) { const answer = await get(font); assert.deepEqual([answer.headers.get('content-type'), ['*', admin.url].includes(answer.headers.get('access-control-allow-origin')!)], ['font/woff2', true], font) }
})

test('someone adds a post, features it, takes it down and deletes it', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  await screen.press('Collections')
  ;(await screen.until('Blog posts', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/collections/posts"]'))).click()
  await screen.sees('No blog posts yet')
  await screen.press('New post')
  await screen.type('Title', 'My first post')
  assert.equal((await screen.box('Address')).value, 'my-first-post')
  await screen.press('Create post')
  await screen.type('Summary', 'What it’s about')
  await screen.typeRich('Post', 'Hello')
  await screen.sees('Draft saved')
  assert.equal((await it.visit('/blog/my-first-post')).status, 404)
  await screen.press('Publish')
  await screen.sees('Published. See it live')
  assert.match((await it.visit('/blog')).html, /My first post/)

  ;(await screen.until('Pages', () => screen.document.querySelector<HTMLAnchorElement>('nav a[href="/"]'))).click()
  ;(await screen.until('Home', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/pages/home/edit"]'))).click()
  const picker = await screen.until('the picker', () => screen.document.querySelector('select'))
  assert.deepEqual([...picker.options].map((one) => one.textContent), ['None', 'My first post'])
  await screen.choose(picker, 'posts/my-first-post')
  await screen.press('Publish')
  await screen.sees('Published. See it live')
  assert.match((await it.visit()).html, /What it’s about/)

  ;(await screen.until('Blog posts', () => screen.document.querySelector<HTMLAnchorElement>('a[href="/collections/posts"]'))).click()
  ;(await screen.until('the post', () => screen.document.querySelector<HTMLAnchorElement>('.to-edit a'))).click()
  await screen.press('Change its address')
  await screen.type('New address', 'the-first-one')
  await screen.press('Move it')
  await screen.until('it moved', async () => (await it.visit('/blog/the-first-one')).status === 200)
  await screen.press('Take it down')
  await screen.press('Take it down')
  await screen.until('it is down', async () => (await it.visit('/blog/the-first-one')).status === 404)
  assert.ok(!(await it.visit()).html.includes('My first post'))
  await screen.press('Delete')
  await screen.press('Deleted 1')
  await screen.press('Bring this back')
  await screen.press('All 1')
  await screen.until('it is back', () => screen.document.querySelector('.names a')?.textContent?.includes('My first post'))
})

test('someone fixes what the check of the website finds, from one place', async (t) => {
  const it = await install(t)
  const saved = (await it.call('save_draft', { page: 'home', revision: 0, changes: { start: { label: 'Start', href: '/lost' } } })).body
  await it.call('publish_page', { page: 'home', revision: saved.revision })
  const { document, press, sees, type, until } = await openScreens(t, it.admin.url, '/seo')
  await press('Check now')
  // What there is to do is put together by what it is, and opens in place.
  await until('the broken link', () => [...document.querySelectorAll<HTMLElement>('.tasks .opens')].find((one) => one.textContent!.includes('A link leads nowhere')))
  ;[...document.querySelectorAll<HTMLElement>('.tasks .opens')].find((one) => one.textContent!.includes('A link leads nowhere'))!.click()
  await sees('It links to /lost, and there’s no page there.')
  await press('Ignore: Home. It links to /lost, and there’s no page there.')
  await until('it leaves the list', () => !document.querySelector('.tasks')?.textContent?.includes('A link leads nowhere'))
  // Ignoring one doesn't make it fine.
  assert.ok(!document.querySelector('.fine')!.textContent!.includes('No links are broken'))
  ;(await until('everything to do', () => document.querySelector<HTMLAnchorElement>('.views a[href="/seo/to-do"]'))).click()
  await sees('Ignored (1)')
  ;(await until('the pages', () => document.querySelector<HTMLAnchorElement>('.views a[href="/seo/pages"]'))).click()
  await until('Home, with how long its title is', () => [...document.querySelectorAll('.rows tr')].some((row) => /Home/.test(row.textContent!) && /\d+ of 60/.test(row.textContent!)))
  ;(await until('the titles', () => document.querySelector<HTMLAnchorElement>('a[href="/seo/titles"]'))).click()
  const box = await until('the title', () => document.querySelector<HTMLInputElement>('input[aria-label="Title of Home"]'))
  assert.equal(box.placeholder, 'Wiblet docs')
  await type('Title', 'Wiblet, the docs')
  // What it would look like changes with it.
  await until('the result', () => document.querySelector('.serp strong')?.textContent === 'Wiblet, the docs')
  box.dispatchEvent(new (document.defaultView as unknown as { FocusEvent: typeof FocusEvent }).FocusEvent('focusout', { bubbles: true }))
  await press('Publish the change')
  await until('it is live', async () => (await it.visit()).html.includes('<title>Wiblet, the docs</title>'))
  // Someone else's words aren't written over by only going into a box and out again.
  await it.call('save_seo', { pages: [{ page: 'home', title: 'From an agent' }] })
  const again = await until('the title', () => document.querySelector<HTMLInputElement>('input[aria-label="Title of Home"]'))
  again.dispatchEvent(new (document.defaultView as unknown as { FocusEvent: typeof FocusEvent }).FocusEvent('focusout', { bubbles: true }))
  await new Promise((done) => setTimeout(done, 300))
  assert.equal((await it.call('seo_report')).body.pages.find((one: any) => one.id === 'home').written.title, 'From an agent')
})

test('someone reads what visitors sent, and deletes one', async (t) => {
  const it = await install(t)
  await fetch(`${it.site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: 'feedback', _page: '/guides/deploying', _at: '1', _more: '', words: 'It left out Podman.', email: 'ana@example.com' }) })
  const { document, press, follow, sees, until, openPage } = await openScreens(t, it.admin.url)
  ;(await until('the menu', () => document.querySelector<HTMLAnchorElement>('a[href="/plugins/forms"]'))).click()
  // There's only one form, so there's nothing to choose. The first one is open already, with all of what someone wrote beside the list.
  await sees('It left out Podman.')
  await sees('Reply by email')
  assert.deepEqual([...document.querySelectorAll('.mailbox li')].map((one) => one.textContent!.includes('ana@example.com')), [true])
  assert.equal([...document.querySelectorAll('.mailbox a')].find((one) => one.textContent!.startsWith('Reply'))!.getAttribute('href'), 'mailto:ana%40example.com?subject=Re%3A%20Feedback%20on%20the%20guides')
  await follow('Results')
  await sees('Answers each day')
  assert.equal(document.querySelector('.views [aria-current]')!.textContent, 'Results')
  // The arrow keys go from day to day, and each says what it counts.
  const days = [...document.querySelectorAll<HTMLButtonElement>('.days button')]
  assert.deepEqual([days.length, days.at(-1)!.getAttribute('aria-label')!.startsWith('1 on '), days.filter((one) => one.tabIndex === 0).length], [30, true, 1])
  document.defaultView!.history.back()
  await press('It’s spam')
  await sees('Nothing but spam so far.')
  await follow('Spam1')
  await press('Delete')
  await sees('gone for good')
  await press('Delete')
  await sees('Nobody has sent it yet')
  await sees('Try it yourself')
  // A website can fold the form shut, as Wiblet's own guides do. What visitors see of it is open.
  const frame = await until('the guide it’s on', () => document.querySelector<HTMLIFrameElement>('.shown-page iframe[srcdoc]'))
  frame.setAttribute('srcdoc', frame.getAttribute('srcdoc')!.replace(/<form id="form-feedback"[\s\S]*?<\/form>/, '<details><summary>Tell us</summary>$&</details>'))
  const { page } = await openPage(frame)
  assert.equal(page.querySelector('#form-feedback')!.closest('details')!.open, true)
})

test('someone sends visitors on from an address that has no page', async (t) => {
  const it = await install(t)
  await it.visit('/old-page')
  const { document, box, button, press, sees, type, until } = await openScreens(t, it.admin.url, '/seo/redirects')
  await sees('/old-page')
  await press('Send visitors of /old-page somewhere')
  await type('Leads to', 'blog')
  await press('Add it')
  await sees('Start the new address with /')
  await type('Leads to', '/blog')
  await press('Add it')
  await sees('Someone set it')
  assert.match((await it.visit('/old-page')).html, /<h1>Blog/)

  // It's changed where it is, and what was just done can be undone.
  const leads = async (path: string) => { const response = await fetch(it.site.url + path, { redirect: 'manual' }); return `${response.status} ${response.headers.get('location')}` }
  const change = async (path: string) => { (await until(`Change ${path}`, () => document.querySelector<HTMLAnchorElement>(`a[aria-label="Change ${path}"]`))).click(); await sees('Change this redirect') }
  await change('/old-page')
  assert.equal((await until('Save', () => button('Save') as HTMLButtonElement)).disabled, true, 'nothing is different yet')
  await type('Old address', '/older-page')
  await type('Leads to', 'search')
  await press('Save')
  await sees('Start the new address with /')
  await type('Leads to', '/search')
  await press('Save')
  await sees('The redirect from /older-page is changed.')
  assert.deepEqual([await leads('/older-page'), await leads('/old-page')], ['301 /search', '404 null'])
  await press('Undo')
  await until('it is back', async () => await leads('/old-page') === '301 /blog' && await leads('/older-page') === '404 null')
  await change('/old-page')
  ;(await box('It’s gone for good')).click()
  await press('Save')
  await until('it is gone for good', async () => await leads('/old-page') === '410 null')
  await press('Remove the redirect from /old-page')
  await sees('The redirect from /old-page is gone.')
  assert.equal(await leads('/old-page'), '404 null')
  await press('Undo')
  await until('it is back as it was', async () => await leads('/old-page') === '410 null')
  await press('Remove the redirect from /old-page')
  await until('it is gone', async () => (await it.visit('/old-page')).status === 404)
})

test('someone adds pictures, uses one on a post and tidies up', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url)
  const open = async (href: string) => (await screen.until(href, () => screen.document.querySelector<HTMLAnchorElement>(`a[href="${href}"]`))).click()
  await open('/media')
  await screen.sees('On Home')
  await screen.upload('Add pictures', 'First.png', await png('#f00'))
  await screen.until('it’s on the wall', () => screen.document.querySelector('a[aria-label="Open First"]'))
  await screen.upload('Add pictures', 'words.png', Buffer.from('words'))
  await screen.sees('words.png: Wiblet can’t read that picture')

  await screen.press('Collections')
  await open('/collections/posts')
  await screen.press('New post')
  await screen.type('Title', 'With a picture')
  await screen.press('Create post')
  await screen.type('Summary', 'S')
  await screen.typeRich('Post', 'B')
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
  // Each has a page, with what it shows on each page that uses it.
  const openPicture = async (name: string) => (await screen.until(name, () => screen.document.querySelector<HTMLAnchorElement>(`a[aria-label="Open ${name}"]`))).click()
  await openPicture('Second')
  await screen.sees('It can’t be deleted while a page shows it')
  await screen.press('Rename')
  await screen.type('Name', 'Blue square')
  await screen.press('Save')
  await screen.until('its new name', () => screen.document.querySelector('h1')?.textContent === 'Blue square' && !screen.document.querySelector('[role=dialog]'))
  await screen.press('Rename')
  await screen.type('Name', 'Second')
  await screen.press('Save')
  await screen.until('its old name', () => screen.document.querySelector('h1')?.textContent === 'Second' && !screen.document.querySelector('[role=dialog]'))
  const words = await screen.until('its words', () => screen.document.querySelector<HTMLTextAreaElement>('textarea[aria-label="What Second shows on With a picture"]'))
  assert.equal(words.value, 'A blue one')
  // Its address is its own, and not the picture's file, so it opens after a reload too.
  assert.match(screen.document.location.pathname, /^\/media\/second-[0-9a-f]{12}-60x40$/)
  assert.match((await globalThis.fetch(screen.document.location.pathname)).headers.get('content-type')!, /^text\/html/)
  await screen.type('On With a picture', '')
  await screen.sees('Saved to the draft')
  // The ones that say nothing are a list to type in, and one stays there once it says something.
  await screen.follow('Media')
  await screen.follow('No description1')
  await screen.sees('One picture is on a page without saying what it shows')
  await screen.type('On With a picture', 'A bluer one')
  await screen.sees('Saved to the draft')
  await screen.sees('All of them say what they show now')
  await screen.follow('Review and publish')
  await screen.sees('With a picture')

  await open('/media')
  await screen.follow('Not used1')
  ;(await screen.until('its box', () => screen.document.querySelector<HTMLInputElement>('input[aria-label="Tick First"]'))).click()
  await screen.press('Delete 1')
  await screen.sees('Every picture is used somewhere')
  await screen.follow('Deleted1')
  await screen.press('Bring back First')
  await screen.sees('Nothing has been deleted')
  await screen.follow('Not used1')
  await openPicture('First')
  await screen.press('Delete it')
  await screen.until('it’s off the wall', () => screen.document.querySelector('.wall') && !screen.document.querySelector('a[aria-label="Open First"]'))
})

test('someone turns on sign-in, invites someone, and sees them by name', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url, '/people')
  await screen.sees('Nobody has to sign in yet')
  await screen.type('Your name', 'Sam Lee')
  await screen.type('Email address', 'sam@example.com')
  await screen.type('Choose a password', 'too short')
  await screen.press('Turn on sign-in')
  await screen.type('Choose a password', 'correct horse battery')
  await screen.press('Turn on sign-in')
  await screen.sees('Sam Lee you')
  // What a sign-in provider asks for is there before anyone fills anything in.
  await screen.follow('Sign in')
  await screen.sees(`Redirect URI${it.admin.url}/signed-in`)
  assert.ok(screen.button('Copy Redirect URI') && screen.button('Set up a provider'))
  await screen.press('Set up a provider')
  await screen.until('the panel', () => screen.document.querySelector('[role=dialog] input[type=url]'))
  await screen.press('Cancel')
  // Their name at the bottom leads to what's only about them.
  await screen.follow('Sam Lee')
  await screen.sees('How you sign in')
  await screen.press('Ink')
  assert.equal(screen.document.documentElement.dataset.look, 'ink')
  await screen.follow('People')
  await screen.follow('Who can do what')
  await screen.sees('Only owners')
  await screen.press('Close')
  await screen.follow('Invite someone')
  await screen.type('Who is it for?', 'Kim Park')
  await screen.press('Make an invite link')
  await screen.sees('Send this to Kim Park yourself')
  const token = screen.document.querySelector('.command code')!.textContent!.split('#')[1]!
  await screen.press('Done')
  await screen.sees('Invited by Sam Lee')
  await screen.follow('Kim Park')
  await screen.sees('Kim Park hasn’t used the link yet')
  await screen.press('Close')

  // Kim makes an account and opens the same page as Sam.
  const joined = await it.call('join', { token, name: 'Kim Park', email: 'kim@example.com', password: 'correct horse battery' })
  assert.equal(joined.status, 200)
  await screen.sees('kim@example.com')
  // Each person has a page with what they changed.
  await it.call('save_draft', { page: 'home', changes: { heading: 'Kim was here' }, revision: (await it.call('get_page', { page: 'home' }, { cookie: joined.cookie })).body.revision }, { cookie: joined.cookie })
  await screen.follow('Kim Park')
  await screen.sees('What they changed')
  await screen.until('it has what Kim changed', () => /Home page.*Edited/.test(screen.document.querySelector('.feed')?.textContent ?? ''))
  assert.ok(screen.button('Make an owner') && screen.button('New password') && screen.button('Remove'))
  const kim = await openTab(t, { ...it, call: (name: string, input: unknown) => it.call(name, input, { cookie: joined.cookie }) }, 'home', { me: joined.body.me, cookie: joined.cookie })
  ;(await screen.until('Pages', () => screen.document.querySelector<HTMLAnchorElement>('nav a[href="/"]'))).click()
  ;(await screen.until('Home', () => screen.document.querySelector<HTMLAnchorElement>('.to-edit a'))).click()
  await screen.until('Kim’s initials', () => screen.document.querySelector('.who .badge[aria-label="Kim Park is on this page"]')?.textContent === 'KP')
  kim.type('heading', 'From Kim. ')
  await screen.until('Kim’s words', async () => (await screen.box('Heading')).value.startsWith('From Kim. '))

  // Sam is signed out somewhere else, and signs in again without losing the page.
  const { cookie } = await it.call('sign_in', { email: 'sam@example.com', password: 'correct horse battery' })
  const { body } = await it.call('list_people', {}, { cookie })
  const link = (await it.call('new_password_link', { person: body.people[0].id }, { cookie })).body.link
  assert.equal((await it.call('join', { token: link.split('#')[1], password: 'a new long password' })).status, 200)
  await screen.sees('You were signed out.')
  assert.ok(screen.document.querySelector('.editor'), 'the page is still open under it')
  await screen.type('Password', 'a new long password')
  await screen.type('Email address', 'sam@example.com')
  // One more look at who is signed in starts before that, and its answer comes back after it.
  const through = globalThis.fetch
  let late: (() => void) | undefined
  globalThis.fetch = async (path, options) => {
    const answer = await through(path, options)
    if (path === '/api/me' && !late) await new Promise<void>((done) => { late = done })
    return answer
  }
  await screen.until('the late look', () => late)
  await screen.press('Sign in')
  await screen.until('the page again', () => !screen.document.querySelector('.door'))
  late!()
  await new Promise((done) => setTimeout(done, 200))
  assert.ok(!screen.document.querySelector('.door'), 'the sign-in box stays away')
  await screen.until('Kim is still here', () => screen.document.querySelector('.who .badge')?.textContent === 'KP')
})

test('someone lets an agent in, as far as they choose', async (t) => {
  const it = await install(t)
  // An agent registers, and opens this in the browser.
  const { client_id } = await (await fetch(`${it.admin.url}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Codex', redirect_uris: ['http://localhost/callback'], token_endpoint_auth_method: 'none' }) })).json() as { client_id: string }
  const asked = await fetch(`${it.admin.url}/oauth/authorize?${new URLSearchParams({ client_id, response_type: 'code', redirect_uri: 'http://localhost:51234/callback', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256' })}`, { redirect: 'manual' })
  const approving = await openScreens(t, it.admin.url, asked.headers.get('location')!, asked.headers.getSetCookie())
  await approving.sees('Let Codex in?')
  await approving.sees('What it changes shows as “Codex”')
  await approving.type('What to call it', 'My Codex')
  // What it could do is in the card, above the buttons, and the card is as tall as what's in it.
  const card = approving.document.querySelector('.door main')!
  const [can, buttons] = [card.querySelector('.can')!, card.querySelector('.actions')!]
  assert.ok(can.compareDocumentPosition(buttons) & 4)
  approving.document.head.append(Object.assign(approving.document.createElement('style'), { textContent: readFileSync(join(root, 'apps/admin/ui/admin.css'), 'utf8') }))
  const { overflow, minHeight, height } = getComputedStyle(card)
  assert.deepEqual([overflow, minHeight, height], ['visible', 'auto', 'auto'])
  approving.document.querySelectorAll<HTMLInputElement>('.levels input')[1]!.click()
  await approving.press('Let it in')
  await approving.until('the answer', async () => ((await (await fetch(`${it.admin.url}/api/agents`)).json()) as any).agents.some(({ name, level }: { name: string; level: string }) => name === 'My Codex' && level === 'edit'))
})

test('people’s names, email addresses and invites are changed where they are', async (t) => {
  const it = await install(t)
  const { cookie } = await it.call('start', { name: 'Jo Prak', email: 'jo@example.com', password: 'correct horse battery' })
  const { link } = (await it.call('invite_person', { name: 'Kim' }, { cookie })).body
  const screen = await openScreens(t, it.admin.url, '/settings/people', [cookie])
  const saved = () => screen.until('it’s saved', () => !screen.document.querySelector('[role=dialog]'))
  await screen.follow('Kim')
  await screen.type('Who is it for?', 'Kim Reyes')
  await screen.press('Save the name')
  await saved()
  await screen.follow('Kim Reyes')
  await screen.press('Close')
  const kim = await it.call('join', { token: link.split('#')[1], name: 'Kim Reyes', email: 'kim@example.com', password: 'correct horse battery' })
  await screen.until('Kim is in', () => [...screen.document.querySelectorAll('td .when')].some((one) => one.textContent === 'kim@example.com'))
  await screen.follow('Kim Reyes')
  await screen.press('Change name or email')
  await screen.type('Email', 'jo@example.com')
  await screen.press('Save')
  await screen.sees('Someone already signs in with that email address.')
  await screen.type('Email', 'reyes@example.com')
  await screen.type('Name', 'Kim R')
  await screen.press('Save')
  await saved()
  await screen.sees('reyes@example.com')
  assert.equal(screen.document.querySelector('h1')!.textContent, 'Kim R')
  assert.equal(kim.status, 200)
})

test('an owner gives a guest a code, and then another one', async (t) => {
  const { it, ask, me, draft } = await openDraftSite(t)
  const cookies = [...me.cookies()].map(([name, value]) => `${name}=${value}`)
  const screen = await openScreens(t, it.admin.url, '/settings/people', cookies)
  await screen.follow('Add a guest')
  await screen.type('Who is it for?', 'Ana Ruiz')
  await screen.press('Make a code')
  await screen.sees('Give Ana Ruiz this code yourself')
  const code = screen.document.querySelector('.command code')!.textContent!
  assert.match(code, /^\w{4}-\w{4}-\w{4}$/)
  assert.ok(screen.document.querySelector('.command')!.textContent!.includes(new URL(draft).host))
  await screen.press('Done')
  await screen.sees('Guest, sees the draft website')
  await screen.sees('Added by Jo')
  await screen.follow('Ana Ruiz')
  await screen.type('Name', 'Ana R')
  await screen.press('Save')
  await screen.until('the new name', async () => (await ask('list_people')).guests[0].name === 'Ana R')
  await screen.press('Make a new code')
  await screen.until('another code', () => { const now = screen.document.querySelector('.command code')?.textContent; return now && now !== code })
  await screen.press('Remove')
  await screen.press('Remove Ana R')
  await screen.until('nobody is a guest', async () => !(await ask('list_people')).guests.length)
})

test('a guest types their code on the way to the draft website', async (t) => {
  const { it, ask, draft } = await openDraftSite(t)
  const { code } = await ask('add_guest', { name: 'Ana Ruiz' })
  const door = await openScreens(t, it.admin.url, '/open-draft?to=%2Fabout')
  await door.sees('Sign in to see the draft website')
  // This browser can't go to another address, so what it was told to open is looked at in place of that.
  let sent: any
  const through = globalThis.fetch
  globalThis.fetch = async (path, options) => { const answer = await through(path, options); if (path === '/api/guest') sent = { status: answer.status, given: JSON.parse(String(options!.body)), said: await answer.clone().json() }; return answer }
  await door.type('Guest code', 'CCCC-CCCC-CCCC')
  await door.press('Look as a guest')
  await door.sees('That code doesn’t work')
  await door.type('Guest code', code)
  await door.press('Look as a guest')
  await door.until('a way in', () => sent?.status === 200)
  assert.equal(sent.given.to, '/about')
  assert.ok(sent.said.url.startsWith(`${draft}/_wiblet/open?pass=`) && sent.said.url.endsWith('&to=%2Fabout'))
})

test('someone who isn’t an owner puts their own name right', async (t) => {
  const it = await install(t)
  const { cookie } = await it.call('start', { name: 'Jo Park', email: 'jo@example.com', password: 'correct horse battery' })
  const { link } = (await it.call('invite_person', { name: 'Kim' }, { cookie })).body
  const kim = await it.call('join', { token: link.split('#')[1], name: 'Kim Reyes', email: 'kim@example.com', password: 'correct horse battery' })
  const own = await openScreens(t, it.admin.url, '/settings/account', [kim.cookie])
  await own.press('Change your name')
  await own.sees('What you change shows under it')
  assert.equal(own.document.querySelector('#person-email'), null)
  await own.type('Name', 'Kim Lee')
  await own.press('Save')
  await own.until('the name is theirs', async () => (await it.call('list_people', {}, { cookie })).body.people.some(({ name }: { name: string }) => name === 'Kim Lee'))
})

test('someone makes a token for a script, and removes it', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url, '/agents')
  // With no agents at all, the way to connect one is all there is. It stays once the first is in, because its token shows only once.
  await screen.follow('Agent')
  await screen.press('Remove')
  await screen.press('Remove Agent')
  await screen.sees('An agent such as Claude Code can do what you do here')
  await screen.sees(`claude mcp add --transport http wiblet-local ${it.admin.url}/mcp`)
  await screen.press('A script')
  await screen.press('Make a token')
  await screen.type('What is it for?', 'Nightly check')
  await screen.press('Make the token')
  await screen.sees('This is the token for Nightly check')
  assert.match(screen.document.querySelector('[role=status] code')!.textContent!, /^wiblet_/)
  // What it changes is on its own page, under its name.
  const token = screen.document.querySelector('[role=status] code')!.textContent!
  await it.call('save_draft', { page: 'home', changes: { heading: 'From a script' }, revision: (await it.call('get_page', { page: 'home' })).body.revision }, { authorization: `Bearer ${token}` })
  await screen.press('See every agent')
  await screen.follow('Nightly check')
  await screen.until('it has what it changed', () => screen.document.querySelector('.feed a')?.textContent === 'Home')
  // Its name and what it can do change where it is, and it keeps what it did.
  await screen.press('Change')
  await screen.type('Name', 'Weekly check')
  screen.document.querySelectorAll<HTMLInputElement>('.levels input')[1]!.click()
  await screen.press('Save')
  await screen.until('its new name', () => screen.document.querySelector('h1')?.textContent === 'Weekly check' && !screen.document.querySelector('[role=dialog]'))
  await screen.until('it still has what it changed', () => screen.document.querySelector('.feed a')?.textContent === 'Home')
  await screen.sees('Never: put anything live')
  await screen.press('Remove')
  await screen.press('Remove Weekly check')
  await screen.until('it’s gone', () => !screen.document.body.textContent!.includes('Weekly check'))
})

test('an owner connects a repository, and sees why it doesn’t build', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  const repository = join(it.folder, 'repository')
  mkdirSync(repository)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', ...args], { cwd: repository })
  git('init', '-q', '-b', 'main')
  git('commit', '-q', '--allow-empty', '-m', 'Nothing yet')
  const port = await freePort()
  it.admin = await it.openAdmin(it.site.url, undefined, undefined, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(it.folder, 'server'), test: { address: 'http://localhost', port: 0 } } })
  const { cookie } = await it.call('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo Park', email: 'jo@example.com', password: 'correct horse battery' })
  const page = await openScreens(t, it.admin.url, '/settings/repository', [cookie])
  await page.type('Repository', 'not an address')
  await page.press('Connect')
  await page.sees('That isn’t a repository’s address.')
  // One that it isn't let into.
  mkdirSync(join(it.folder, 'locked'))
  await page.type('Repository', join(it.folder, 'locked'))
  await page.press('Connect')
  await page.sees('Let Wiblet into the repository')
  await page.sees('ssh-ed25519')
  await page.sees('carries on by itself')
  await page.press('Use another address')
  await page.type('Repository', repository)
  await page.press('Connect')
  await page.sees('The website didn’t build')
  await page.sees('it has no src/site.tsx')
  // This website runs from its code, so nothing can be sent to it.
  await page.sees('runs a build that was copied there by hand')
  await page.press('Use another repository')
  await page.sees('only connect one whose authors you trust')
})

test('an owner sets a secret, hears why one doesn’t work, and never sees it again', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  const key = 'a-key-that-is-long-enough'
  const host = await startHost({ key, data: join(it.folder, 'live'), port: 0, env: { PATH: process.env.PATH, SHOP_NAME: 'The shop' } })
  t.after(() => host.stop())
  const file = await packShop(it.folder)
  await connectWebsite(host.url, key).sendBuild('one', new Blob([file]).stream(), file.length)
  const port = await freePort()
  it.admin = await it.openAdmin(host.url, undefined, key, undefined, { port, address: `http://localhost:${port}` })
  const { cookie } = await it.call('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo Park', email: 'jo@example.com', password: 'correct horse battery' })
  await it.call('publish_page', { page: 'home', revision: 0 }, { cookie })
  const page = await openScreens(t, it.admin.url, '/secrets', [cookie])
  await page.sees('The live website still needs one')
  await page.sees('Set on the server')
  await page.follow('SHOP_NAME')
  await page.sees('It can only be changed there')
  assert.ok(!page.button('Replace SHOP_NAME, Live'), 'the server’s own can only be changed there')
  await page.press('Close')
  // The box is open already on the one that the website waits for.
  await page.follow('SHOP_KEY')
  await page.type('New value for Live', 'bad-key-12345')
  await page.press('Set it')
  await page.sees('The shop said no to [SHOP_KEY]')
  await page.type('New value for Live', 'good-key-12345')
  await page.press('Set it')
  await page.sees('SHOP_KEY is set')
  await page.until('who set it', () => page.document.querySelector('.rows [title^="Jo Park"]')?.textContent?.includes('just now'))
  assert.doesNotMatch(page.document.body.innerHTML, /key-12345/)
  assert.match(await (await globalThis.fetch(host.url)).text(), /The shop with a key of 14/)
  await page.follow('SHOP_KEY')
  await page.press('Remove SHOP_KEY, Live')
  await page.press('Take it out')
  await page.sees('The live website still needs one')
})

test('a first start without a website says what to do', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  await it.site.stop()
  it.admin = await it.openAdmin(it.site.url, ':memory:')
  const answer = await it.call('list_pages')
  assert.deepEqual([answer.status, answer.body.pages, answer.body.website.on], [200, [], false])
})

test('secrets are set in the admin on your own computer too, and it says when .env wins', async (t) => {
  const it = await install(t)
  await it.site.stop()
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-mine-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'src'))
  symlinkSync(join(import.meta.dirname, '../node_modules'), join(root, 'node_modules'))
  writeFileSync(join(root, 'package.json'), '{"name":"mine","type":"module"}')
  writeFileSync(join(root, '.env'), 'SHOP_NAME=The shop\n')
  writeFileSync(join(root, 'src/site.tsx'), "import { defineSite } from 'wiblet'\nexport default defineSite({ name: 'Mine', layout: ({ children }) => <html><body>{children}</body></html>, pages: {}, settings: { SHOP_KEY: { label: 'the key' }, SHOP_NAME: { label: 'the name' } } })\n")
  it.site = await startSite({ root, port: Number(new URL(it.site.url).port), key: keys.site, watch: true })
  const screen = await openScreens(t, it.admin.url, '/secrets')
  await screen.sees('The website still needs one')
  await screen.sees('Set in .env')
  await screen.sees('None of them is ever sent to a server')
  await screen.follow('SHOP_NAME')
  await screen.sees('To set it here, take it out of there')
  assert.ok(!screen.button('Replace SHOP_NAME'))
  await screen.press('Close')
  await screen.follow('SHOP_KEY')
  await screen.type('New value', 'good-key-12345')
  await screen.press('Set it')
  await screen.sees('SHOP_KEY is set.')
  await screen.until('who set it', () => screen.document.querySelector('.rows [title^="You"]')?.textContent?.includes('just now'))
  assert.doesNotMatch(screen.document.body.innerHTML, /key-12345|on the server|live website|Draft/)
  // While its code doesn't run, it's still the website on this computer.
  writeFileSync(join(root, 'src/site.tsx'), "throw new Error('Not today')\n")
  await screen.follow('SHOP_KEY')
  await screen.press('Replace SHOP_KEY')
  await screen.type('New value', 'other-key-12345')
  await screen.press('Replace it')
  await screen.sees('The website’s code doesn’t run')
  await screen.sees('Not today')
  await screen.follow('SHOP_KEY')
  await screen.press('Replace SHOP_KEY')
  await screen.sees('It’s only for this computer')
  assert.doesNotMatch(screen.document.body.innerHTML, /for Live|visitors/)
})

test('a plugin’s keys are fields on its own page, and other screens lead there', async (t) => {
  const it = await install(t)
  await it.site.stop()
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-mine-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'src'))
  symlinkSync(join(import.meta.dirname, '../node_modules'), join(root, 'node_modules'))
  writeFileSync(join(root, 'package.json'), '{"name":"mine","type":"module"}')
  writeFileSync(join(root, '.env'), 'POSTHOG_PROJECT_ID=4321\n')
  writeFileSync(join(root, 'src/site.tsx'), "import { defineSite } from 'wiblet'\nimport { posthog } from 'wiblet/posthog'\nexport default defineSite({ name: 'Mine', layout: ({ children }) => <html><body>{children}</body></html>, pages: {}, plugins: [posthog({ region: 'eu' })] })\n")
  it.site = await startSite({ root, port: Number(new URL(it.site.url).port), key: keys.site, watch: true })
  const screen = await openScreens(t, it.admin.url, '/plugins/posthog')
  await screen.sees('Visitors isn’t set up yet')
  await screen.follow('Set up Visitors')
  await screen.sees('Needs a key')
  await screen.sees('in the website’s .env, and that one wins')
  const names = () => [...screen.document.querySelectorAll('.setting > div:first-child > :is(label, strong)')].map((one) => one.textContent)
  assert.deepEqual(names(), ['Project API key', 'Personal API key (optional)', 'Project number'])
  assert.equal((screen.document.activeElement as HTMLElement).id, 'set-POSTHOG_PROJECT_KEY', 'the cursor is where it goes')
  await screen.type('Project API key', 'phc_seen_by_all')
  await screen.press('Save')
  await screen.sees('Project API key is saved.')
  await screen.sees('phc_seen_by_all')
  await screen.sees('Ready')
  await screen.type('Personal API key (optional)', 'phx_for_nobody')
  await screen.press('Save')
  await screen.sees('Personal API key is saved.')
  await screen.press('Replace Personal API key')
  await screen.sees('The one that’s there works until this one is saved')
  await screen.press('Cancel')
  assert.doesNotMatch(screen.document.body.innerHTML, /phx_for|on the server|On draft/)
  await screen.press('Take out Personal API key')
  await screen.press('Yes, take it out')
  await screen.sees('Personal API key is taken out.')
  // One that isn't on the website says how to add it, and asks for nothing.
  await screen.follow('Plugins')
  await screen.follow('Email')
  await screen.sees('Plugins come from the website’s code')
  assert.ok(!screen.document.querySelector('.setting, .over input, .over textarea') && !/key/i.test(screen.document.querySelector('.over')!.textContent!))
})

test('someone who’s writing hears once that the admin’s database is off, and what that means for their words', async (t) => {
  const it = await install(t)
  const screen = await openScreens(t, it.admin.url, '/pages/home/edit')
  await screen.openPage()
  screen.database(false)
  await screen.sees('The admin can’t reach its database')
  await screen.sees('You can keep typing here')
  assert.deepEqual([...screen.document.querySelectorAll('.notice strong')].map((one) => one.textContent), ['The admin can’t reach its database'])
  await screen.press('Publish')
  await screen.sees('Nothing was published. Press Publish again once the database is back.')
  screen.database(true)
  await screen.until('it goes away', () => !screen.document.querySelector('.notice'))
})

test('someone fills in a day, a number and a choice, beside an agent', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const id = (await it.call('create_entry', { collection: 'gigs', title: 'First night' })).body.id as string
  const screen = await openScreens(t, it.admin.url, `/pages/${encodeURIComponent(id)}/edit`)
  const draft = async () => (await it.call('get_page', { page: id })).body.draft
  const saved = (what: string, look: (draft: any) => boolean) => screen.until(what, async () => look(await draft()))
  const leave = (input: Element) => input.dispatchEvent(new (input.ownerDocument.defaultView as any).FocusEvent('focusout', { bubbles: true }))
  const price = await screen.box('Price')
  const day = await screen.box('Day')
  const size = await screen.box('Size') as unknown as HTMLSelectElement
  assert.deepEqual([price.value, day.value, day.type, size.value], ['25', '', 'date', 'small'])
  assert.deepEqual([...size.options].map((one) => one.textContent), ['Small room', 'Main room'])
  assert.deepEqual([...(await screen.box('Mood') as unknown as HTMLSelectElement).options].map((one) => one.textContent), ['None', 'Loud', 'Quiet'])

  await screen.press('Publish')
  await screen.sees('Choose a day.')
  await screen.type('Day', '2027-02-28')
  await saved('the day', (one) => one.day === '2027-02-28')
  // Chrome makes the year 26 of what's typed as 26. It stays there to be put right, and the day that's saved stays too.
  await screen.type('Day', '0026-12-30')
  leave(day)
  await screen.sees('Fill in the whole day, with all four numbers of the year, such as 2026. What’s saved is February 28, 2027.')
  assert.deepEqual([day.value, (await draft()).day], ['0026-12-30', '2027-02-28'])
  await screen.type('Day', '2027-02-28')
  await screen.until('it’s put right', () => !screen.document.body.textContent!.includes('Fill in the whole day'))
  await screen.type('Price', '30.5')
  await saved('the price', (one) => one.price === 30.5)
  // Part of a number isn't one yet, and what isn't one is never saved.
  await screen.type('Price', '30.5 dollars')
  leave(price)
  await screen.sees('Type a number such as 12 or 4.5. What’s saved is 30.5.')
  assert.equal((await draft()).price, 30.5)
  await screen.type('Price', '1,200')
  leave(price)
  await screen.until('it’s put right', () => price.value === '1200' && !screen.document.body.textContent!.includes('Type a number'))
  await screen.press('Publish')
  await screen.sees('The highest this can be is 500.')
  screen.choose(size, 'large')
  await saved('the size', (one) => one.size === 'large')

  // An agent's change shows in the boxes at once.
  const { revision } = (await it.call('get_page', { page: id })).body
  const answer = await it.call('save_draft', { page: id, revision, changes: { price: 0, day: '2027-03-01', mood: 'loud', breaks: [{ minutes: 20, after: 'second' }] } })
  assert.equal(answer.status, 200, JSON.stringify(answer.body))
  await screen.until('the boxes', () => price.value === '0' && day.value === '2027-03-01')
  await screen.press('Add break')
  await saved('a new break', (one) => one.breaks.length === 2)
  assert.deepEqual((await draft()).breaks, [{ minutes: 20, after: 'second' }, { minutes: '', after: 'first' }])
  await screen.press('Publish')
  // The notice is still there from the last time, so it only means something once this answer is in.
  await screen.sees('Publishing…')
  await screen.until('the answer', () => !screen.document.body.textContent!.includes('Publishing…'))
  await screen.sees('Fill in a number.')
  await screen.press('Remove Break 2')
  await saved('one break', (one) => one.breaks.length === 1)
  await screen.press('Publish')
  await screen.sees('Published. See it live')
  const { html } = await it.visit('/gigs/first-night')
  for (const words of ['<main class="large">', '<time dateTime="2027-03-01">1 March 2027</time>', '<p id="price">Free</p>', '<p id="mood">Bring earplugs</p>', '20 minutes of breaks']) assert.ok(html.includes(words), `${words} in ${html}`)

  for (const [changes, field] of [[{ price: '12' }, 'price'], [{ day: 'tomorrow' }, 'day'], [{ size: 'huge' }, 'size']] as const) {
    const refused = await it.call('save_draft', { page: id, revision: (await it.call('get_page', { page: id })).body.revision, changes })
    assert.deepEqual([refused.status, refused.body.problems[0].field], [422, field])
  }
  // Emptied, it asks for a number again before it can be published.
  await screen.type('Price', '')
  await saved('no price', (one) => one.price === '')
  await screen.press('Publish')
  await screen.sees('Fill in a number.')
})

test('a writer and someone who looks after search run Wiblet’s own website, and never open its code', async (t) => {
  const it = await install(t, join(root, 'sites/docs'), guides())
  // They start where the admin opens, and only ever press what they see.
  const { document, press, follow, sees, until, type, box } = await openScreens(t, it.admin.url)
  const window = document.defaultView!
  /** The box for a part of a list, which has the same label as the others. */
  const write = async (field: string, value: string, which = 0) => {
    const one = await until(`the box for ${field}`, () => document.querySelectorAll<HTMLInputElement>(`[data-field="${field}"] input`)[which])
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(one, value)
    one.dispatchEvent(new window.Event('input', { bubbles: true }))
  }
  const saved = async (page: string, has: (draft: any) => unknown) => until(`${page} saved`, async () => !!has((await it.call('get_page', { page })).body.draft))
  const menu = (html: string) => [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map(([, to, words]) => [words, to])

  // The writer: the menu and the footer.
  await follow('Settings')
  await sees('Settings for the website')
  await write('menu.1.link', 'News')
  await press('Add link')
  await write('menu.2.link', 'Wiblet Works')
  await write('menu.2.link', 'https://wiblet.example', 1)
  await type('Words at the foot of each page', 'Written by people.')
  await saved('_site', ({ menu, footer }) => menu[1].link.label === 'News' && menu[2]?.link.href === 'https://wiblet.example' && footer === 'Written by people.')
  // The heading of the blog, which has no words of its own to write.
  await follow('Settings')
  await follow('Pages')
  await follow('Blog')
  await follow('Edit page')
  await type('Heading', 'What’s new')
  await saved('blog', ({ heading }) => heading === 'What’s new')
  // The form under each guide, and the question that opens it.
  document.querySelector<HTMLAnchorElement>('[aria-label="Back to Blog"]')!.click()
  await follow('Forms')
  await follow('The form')
  await follow('Change the words')
  await type('Question “What’s missing, or wrong?”', 'What should we fix?')
  await saved('_forms.feedback', ({ ask_words }) => ask_words === 'What should we fix?')
  await press('Collections')
  await follow('Guides')
  await until('its settings', () => document.querySelector<HTMLAnchorElement>('.list-screen header a.button')?.textContent === 'Settings' && document.querySelector<HTMLAnchorElement>('.list-screen header a.button')).then((one) => one!.click())
  await type('Question at the end', 'Anything wrong here?')
  await saved('_guides', ({ ask }) => ask === 'Anything wrong here?')
  assert.match((await it.visit('/guides/backups')).html, /Did this guide leave something out\?/, 'visitors see none of it yet')

  // Whoever looks after search: titles, what one page says there, its address, and a page that search engines should leave out.
  await follow('Settings')
  await until('the website’s settings', () => box('Website’s name'))
  await press('Search')
  await type('Title of each page', '{page}, from {site}')
  await saved('_site', ({ site_titles }) => site_titles === '{page}, from {site}')
  await follow('Settings')
  await follow('Pages')
  await follow('Blog')
  await follow('Edit page')
  await press('Search')
  await type('Description', 'Short notes on what changed.')
  await press('Settings')
  await type('Address', '/news')
  await saved('blog', ({ page_address, seo_description }) => page_address === '/news' && seo_description === 'Short notes on what changed.')
  document.querySelector<HTMLAnchorElement>('[aria-label="Back to Blog"]')!.click()

  // One publish for all of it.
  await follow('Publish5')
  await sees('Settings for Guides')
  await press('Publish 5 changes')
  await sees('It’s live')
  const news = (await it.visit('/news')).html
  assert.match(news, /<title>Blog, from Wiblet docs<\/title>.*<meta name="description" content="Short notes on what changed\.".*<h1>What’s new<\/h1>.*Written by people\./s)
  assert.deepEqual(menu(/<nav aria-label="Docs">.*?<\/nav>/s.exec(news)![0]), [['Guides', '/guides/getting-started'], ['News', '/blog'], ['Wiblet Works', 'https://wiblet.example']])
  assert.equal((await fetch(`${it.site.url}/blog`, { redirect: 'manual' })).headers.get('location'), '/news')
  assert.match((await it.visit('/guides/backups')).html, /<title>[^<]*, from Wiblet docs<\/title>.*Anything wrong here\?.*What should we fix\?/s)

  // An address from an older website, which leads somewhere at once.
  await follow('SEO')
  await follow('Redirects')
  await sees('Redirects work at once')
  await press('New redirect')
  await type('Old address', '/manual')
  await type('Leads to', '/guides/building-a-website')
  await press('Add it')
  await until('it leads there', async () => (await fetch(`${it.site.url}/manual`, { redirect: 'manual' })).headers.get('location') === '/guides/building-a-website')
})

test('someone changes what a form says, from the form’s own page', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const { document, follow, press, sees, until, type } = await openScreens(t, it.admin.url, '/plugins/forms')
  await follow('Play here')
  await follow('The form')
  await sees('What it asks')
  await follow('Change the words')
  await sees('The form “Play here”')
  assert.equal(document.location.pathname, '/plugins/forms/words/play')
  assert.deepEqual([...document.querySelectorAll('.panel .views button')].map((one) => one.textContent!.replace(/\d+$/, '')), ['Words', 'History', 'Page'])
  await type('Question “Name”', 'Who’s playing?')
  await type('Button', 'Send it to us')
  await until('both in the draft', async () => { const { ask_name, button } = (await it.call('get_page', { page: '_forms.play' })).body.draft; return ask_name === 'Who’s playing?' && button === 'Send it to us' })
  // The question can be typed on the page beside it too.
  await until('the page with it', () => /<label[^>]*data-wiblet-words="0-14"[^>]*>Who’s playing\?/.test(document.querySelector('iframe')?.getAttribute('srcdoc') ?? ''))
  await press('Publish')
  await sees('Published.')
  document.querySelector<HTMLAnchorElement>('[aria-label="Back to the form"]')!.click()
  await sees('What it asks')
  await sees('Who’s playing?')
})

test('an owner changes who hears about a form, and one form’s addresses never go to another', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  await fetch(`${it.site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: 'play', _page: '/', _at: '1', _more: '', name: 'The Tides', email: 'tides@example.com', about: 'Four of us, and a loud drummer.' }) })
  const screen = await openScreens(t, it.admin.url, '/plugins/forms')
  // With more than one, the start says how each is doing, and what came last whichever it's for.
  await screen.sees('1 in 30 days, 1 this week')
  await screen.sees('bookings@gigs.example')
  await screen.follow('Newest answers')
  await screen.follow('The Tides')
  await screen.sees('from Home')
  await screen.follow('Forms')
  await screen.follow('Hire the room')
  await screen.sees('Nobody has sent it yet')
  await screen.follow('Emails')
  const { document } = screen
  const listed = () => [...document.querySelectorAll('.each strong')].map((one) => one.textContent)
  const shows = (...addresses: string[]) => screen.until(addresses.join() || 'nobody', () => JSON.stringify(listed()) === JSON.stringify(addresses))
  const recipients = async (form: string) => JSON.stringify((await it.call('plugin_screen', { plugin: 'forms', place: 'menu', page: 'emails', params: { form } })).body.blocks.at(-1).left.flatMap((one: any) => (one.kind === 'rows' ? one.items.map(({ title }: any) => title) : [])))
  await shows('office@gigs.example')
  await screen.type('Add an address', 'sam@gigs.example')
  // Going on to another form leaves what was typed behind.
  await screen.follow('Forms')
  await screen.follow('Play here')
  await screen.follow('Emails')
  await shows('bookings@gigs.example')
  assert.equal(document.querySelector<HTMLInputElement>('#plugin-addresses')!.value, '')
  await screen.type('Add an address', 'ana@gigs.example')
  await screen.press('Add')
  await shows('bookings@gigs.example', 'ana@gigs.example')
  await screen.press('Take it off')
  await shows('ana@gigs.example')
  assert.deepEqual([await recipients('hire'), await recipients('play')], ['["office@gigs.example"]', '["ana@gigs.example"]'])

  // The last one asks first, because nobody hears about the form after that.
  await screen.press('Take it off')
  await screen.sees('nobody hears about them')
  ;[...document.querySelectorAll<HTMLButtonElement>('.sure button')][0]!.click()
  await shows()
  await screen.sees('Nobody. The answers wait here')
  await screen.press('Use what the code says')
  ;(await screen.until('it asks', () => document.querySelector<HTMLButtonElement>('.sure button'))).click()
  await shows('bookings@gigs.example')
})

test('someone gives a dashboard a filter, and picks something in it', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  await fetch(`${it.site.url}/_plugins/forms/send`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ _form: 'hire', _page: '/', _at: '1', _more: '', name: 'Ana' }) })
  const { id } = (await it.call('save_dashboard', { title: 'Forms', blocks: [{ show: 'number', data: 'forms/answers' }, { show: 'number', data: 'forms/answers', input: { form: 'play' }, title: 'To play' }] })).body
  const { document, press, box, until } = await openScreens(t, it.admin.url, `/dashboards/${id}?change`)
  const numbers = () => [...document.querySelectorAll('.figures .says')].map((one) => one.textContent)
  await until('the numbers', () => numbers().join() === '1last 30 days,0last 30 days')
  await press('Filters')
  await press('FormFor 2 parts')
  await until('the picker', () => [...document.querySelectorAll('.filters button')].map((one) => one.textContent).join() === 'All,Hire the room,Play here')
  await press('PeriodFor 2 parts')
  await press('Play here')
  await until('only what follows', () => numbers().join() === '0last 30 days,0last 30 days')
  await press('7 days')
  await until('both, for a week', () => numbers().join() === '0last 7 days,0last 7 days')
  assert.equal(document.location.search, '?form=play&days=7', 'so that it can be sent to someone')
  // A part can stop following.
  await press('Change Answers to a form')
  const by = await box('Form') as unknown as HTMLSelectElement
  assert.equal(by.selectedOptions[0]!.textContent, 'What’s picked in Form')
})

test('a dashboard shows how things changed since the days before', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const admin = await it.openAdmin((await openWebsite(t, [shop()], {})).url, 'shop', 'key')
  t.after(() => admin.stop())
  const days = { name: 'days', title: 'Period', options: [30, 60].map((value) => ({ value, title: `${value} days` })), start: 30 }
  const made = await fetch(`${admin.url}/api/save_dashboard`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Compared', filters: [days], blocks: [{ show: 'number', data: 'shop/sold' }, { show: 'chart', data: 'shop/each_day', compare: true }, { show: 'bars', data: 'shop/things', compare: true }] }) })
  const { document, press, box, until } = await openScreens(t, admin.url, `/dashboards/${(await made.json() as any).id}?change`)
  const says = () => [...document.querySelectorAll('.dashboard .says')].map((one) => one.textContent)
  await press('Change Sold')
  await press('With the days before')
  await until('the changes', () => says()[0] === '30−40%from 50, last 30 days' && says()[2]!.includes('30−40%'))
  assert.match(says()[2]!, /Scarf1new on the list/)
  assert.equal(document.querySelectorAll('.beside path.was').length, 1)
  const of = await box('As a percentage of') as unknown as HTMLSelectElement
  of.value = 'shop/visitors'
  of.dispatchEvent(new (document.defaultView as unknown as { Event: typeof Event }).Event('change', { bubbles: true }))
  await until('the percentage', () => says()[0] === '10%from 16.7%, 30 of 300, last 30 days')
  await press('Done')
  await press('As a table')
  await until('the table', () => [...document.querySelectorAll('.dashboard th')].slice(0, 3).map((one) => one.textContent).join() === 'Day,How many,30 days earlier')
  await press('60 days')
  await until('why not', () => document.querySelectorAll('.none-before').length === 1 && document.querySelector('.none-before')!.textContent === 'This only goes back 60 days, so there’s nothing to compare the last 60 days with.')
})

test('someone puts a dashboard together, and sees an agent change it', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const { document, press, follow, sees, type, box, choose, until } = await openScreens(t, it.admin.url, '/dashboards')
  // With none yet, there are a few to start with, and each leaves out what this website can't say.
  await until('the starts', () => [...document.querySelectorAll('.tiles li > button > strong')].map((one) => one.textContent).join() === 'Before I publish,What changed' && document.querySelector('.tiles .figures strong'))
  // Without anyone counting visits, the first one says what that takes.
  assert.equal(document.querySelector('.tiles li:last-child > a')!.getAttribute('href'), '/settings/plugins/add/posthog')
  await press('Start with an empty one')
  await sees('What do you want to keep an eye on?')
  await press('Every formTable')
  await press('Bars')
  await until('bars', () => document.querySelector('.dashboard .bars'))
  await type('Title', 'The forms')
  ;(await box('Title')).dispatchEvent(new (document.defaultView as unknown as { FocusEvent: typeof FocusEvent }).FocusEvent('focusout', { bubbles: true }))
  await until('its title', () => document.querySelector('.dashboard h2')?.textContent === 'The forms')
  assert.deepEqual([...document.querySelectorAll('.bars dt')].map((one) => one.textContent), ['Hire the room', 'Play here'])
  const [{ id }] = (await it.call('list_dashboards')).body.dashboards
  const { revision, blocks } = (await it.call('get_dashboard', { dashboard: id })).body
  assert.equal((await it.call('save_dashboard', { dashboard: id, revision, title: 'This month', blocks: [{ show: 'number', data: 'wiblet/live', title: 'Live now' }, ...blocks.map(({ gives: _, ...one }: any) => one)] })).status, 200)
  await sees('Live now')
  await press('Change The forms')
  await press('Earlier')
  await until('the forms come first', () => document.querySelector('.dashboard section')?.textContent?.includes('The forms'))
  await press('Change Live now')
  await press('Remove')
  await until('one is left', () => document.querySelectorAll('.dashboard section').length === 1)
  await press('Done')
  // Its title leads to where the numbers are from.
  assert.equal(document.querySelector<HTMLAnchorElement>('.dashboard h2 a')!.getAttribute('href'), '/plugins/forms')
  await press('Change')
  await press('Settings')
  await press('Delete this dashboard')
  await press('Bring this back')
  ;(await until('its picture', () => [...document.querySelectorAll<HTMLAnchorElement>('.tiles a')].find((one) => one.textContent!.endsWith('This month')))).click()
  await sees('The forms')
})

test('someone adds a section, fills it in and moves it up', async (t) => {
  const it = await install(t, join(import.meta.dirname, 'gigs'))
  const { document, press, sees, type, until } = await openScreens(t, it.admin.url, '/pages/visit/edit')
  await sees('Big heading: Come and see us')
  await press('Add a section')
  await sees('For the top of a page.')
  await press('Questions')
  await press('Add question')
  await type('Question', 'Is there parking?')
  await type('Answer', 'Yes.')
  const draft = async () => (await it.call('get_page', { page: 'visit' })).body.draft.parts
  await until('it is saved', async () => (await draft())[1]?.questions[0]?.answer === 'Yes.')
  await press('Move Questions up')
  await until('it comes first', async () => (await draft()).map(({ section }: any) => section).join() === 'faq,hero')
  await press('Remove Big heading: Come and see us')
  await until('one is left', async () => (await draft()).length === 1)
  await until('the keyboard is at the next one', () => document.activeElement?.getAttribute('aria-label') === 'Remove Questions')
  document.activeElement!.dispatchEvent(new (document.defaultView as any).KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))
  await until('undo brings it back', async () => (await draft()).length === 2)
  await press('Add a section')
  await press('Cancel')
  await until('the keyboard is where it was', () => document.activeElement?.textContent === ' Add a section')
  await press('Add a section')
  await press('Big headingFor the top of a page.')
  await until('the keyboard is in the new one', () => (document.activeElement as HTMLInputElement).value === 'Say what this is')
  assert.equal(document.querySelectorAll('.list .list').length, 1)
})

test('one missed look in the background says nothing, and what two say goes away by itself', async (t) => {
  const it = await install(t)
  const { document, sees, until } = await openScreens(t, it.admin.url, '/publish')
  await sees('Home')
  const through = globalThis.fetch
  let [asked, off] = [0, true]
  globalThis.fetch = async (path, options) => { if (!String(path).endsWith('/waiting_changes')) return through(path, options); asked++; return off ? new Response('<h1>502</h1>', { status: 502 }) : through(path, options) }
  const look = async () => { const before = asked; document.dispatchEvent(new (document.defaultView as unknown as { Event: typeof Event }).Event('visibilitychange')); await until('it asked', () => asked > before); await new Promise((done) => setTimeout(done, 50)) }
  await look()
  assert.equal(document.querySelector('.notice'), null)
  await look()
  await sees('This may be out of date')
  assert.ok(document.querySelector('.changes'), 'the list stays')
  off = false
  await look()
  await until('it says nothing', () => !document.querySelector('.notice'))
})

test('someone looks over what’s waiting, leaves one out, publishes the rest and takes it back', async (t) => {
  const it = await install(t)
  await it.call('publish_page', { page: 'home', revision: 0 })
  const { body: post } = await it.call('create_entry', { collection: 'posts', title: 'Not ready' })
  await it.call('save_draft', { page: 'home', revision: (await it.call('get_page', { page: 'home' })).body.revision, changes: { heading: 'New words' } })
  const { document, press, sees, until, box, follow } = await openScreens(t, it.admin.url, '/publish')
  await sees('1 page needs fixing first')
  await sees('Heading changed')
  const row = (title: string) => [...document.querySelectorAll<HTMLElement>('.opens')].find((one) => one.querySelector('strong')!.textContent === title)!
  assert.equal(document.querySelector('del'), null, 'a row is shut until someone presses it')
  row('Home').click()
  await until('what changed', () => /\w/.test(document.querySelector('del')?.textContent ?? ''))
  assert.equal(document.querySelector('ins')!.textContent, 'New words')
  const tick = (id: string) => document.querySelector<HTMLInputElement>(`[aria-label="Publish ${id === 'home' ? 'Home' : 'Not ready'}"]`)!

  // Before and after, side by side, with what differs marked. The post isn't live, so there's nothing before it.
  await follow('See before and after')
  const drawn = (label: string) => document.querySelector(`iframe[title="${label}"]`)?.getAttribute('srcdoc') ?? ''
  await until('both pages', () => drawn('Live now') && drawn('After you publish'))
  assert.ok(!drawn('Live now').includes('New words') && drawn('After you publish').includes('New words'))
  await press('Next change')
  await sees('Visitors can’t see this page yet.')
  await sees('The others can go without it.')
  await follow('Back to the list')
  await until('the list', () => document.querySelector('.changes'))

  // Discarding is one press, and so is taking that back.
  if (!document.querySelector('ins')) row('Home').click()
  await press('Discard these changes')
  await sees('says what visitors see again')
  assert.equal((await it.call('get_page', { page: 'home' })).body.state, 'live')
  await press('Undo')
  await until('the words are back', async () => (await it.call('get_page', { page: 'home' })).body.draft.heading === 'New words')
  await until('Home is waiting again', () => tick('home'))
  // A post with nothing in it has to be fixed first, so it can't be ticked.
  assert.deepEqual([tick('home').checked, tick(post.id).checked, tick(post.id).disabled], [true, false, true])
  tick('home').click()
  await until('only what’s ticked goes', () => [...document.querySelectorAll('button')].some((one) => /^Publish \d/.test(one.textContent!) || one.textContent === 'Nothing ticked'))
  for (const one of document.querySelectorAll<HTMLInputElement>('.changes input:checked')) one.click()
  await sees('Nothing ticked')
  tick('home').click()
  await press('Publish 1 change')
  await sees('published Home')
  await sees('1 change stays here, waiting')
  assert.match((await it.call('get_page', { page: 'home' })).body.state, /^live$/)
  await press('Undo all of it')
  await press('Undo it')
  await sees('undid the last publish')
  const { body } = await it.call('get_page', { page: 'home' })
  assert.deepEqual([body.state, body.draft.heading], ['changed', 'New words'])
  // What went before says so too, and the first publish of the page was one by itself.
  const past = (await it.call('list_publishes')).body.publishes
  assert.deepEqual(past.map((one: any) => [one.pages.map(({ title, first }: any) => [title, first]), !!one.undone, one.canUndo]), [[[['Home', undefined]], true, undefined], [[['Home', true]], false, undefined]])
  await until('Home is waiting', () => row('Home'))
  if (!document.querySelector('a[aria-label="Edit Home"]')) row('Home').click()
  ;(await until('its buttons', () => document.querySelector<HTMLAnchorElement>('a[aria-label="Edit Home"]'))).click()
  await until('the page opens', () => box('Heading'))
})

test('every page and the code can be ticked and unticked at once, and a page that needs the code waits without it', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  const site = join(repo.folder, 'src/site.tsx')
  const plain = readFileSync(site, 'utf8')
  repo.commit('Begin')
  const key = 'a-key-that-is-long-enough'
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const { cookie } = await it.call('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo Park', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const response = await fetch(`${it.admin.url}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: it.admin.url, cookie }, body: JSON.stringify(input) }); const body = await response.json() as any; assert.equal(response.status, 200, body.message); return body }
  const everything = async () => { const { code, changes } = await ask('waiting_changes'); return { ...(code && { build: code.build }), pages: changes.map(({ id, revision }: any) => ({ page: id, revision })) } }
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  await ask('publish_changes', await everything())
  // A new page comes with the code, and someone edits one that's there already.
  writeFileSync(site, `import { definePage, field } from 'wiblet'\nconst team = definePage({ title: 'Team', path: '/team', fields: { names: field.text({ label: 'Names' }) }, start: { names: 'Us' }, component: ({ content }) => <h1>{content.names}</h1> })\n${plain.replace('pages: { home }', 'pages: { home, team }')}`)
  repo.commit('Add the team page')
  await ask('build_now')
  await it.admin.deploys!.idle()
  await ask('save_draft', { page: 'home', revision: (await ask('get_page', { page: 'home' })).revision, changes: { heading: 'New words' } })

  const { document, press, sees, until } = await openScreens(t, it.admin.url, '/publish', cookie.split('; '))
  const box = (name: string) => document.querySelector<HTMLInputElement>(`input[aria-label="Publish ${name}"]`)!
  const ticks = () => ['Home', 'Team', 'Add the team page'].map((name) => (box(name).checked ? 1 : 0) + (box(name).disabled ? ' off' : ''))
  const shows = (what: unknown[]) => until(`ticks ${what.join()}`, () => box('Home') && ticks().join() === what.join()).catch((error: Error) => { throw new Error(`${ticks().join()} in place of ${error.message}`) })
  const press1 = (group: string, name: string) => until(`${name} for ${group}`, () => { const one = [...document.querySelectorAll<HTMLButtonElement>(`[aria-label="${group}"] button`)].find((each) => each.textContent === name); return one && !one.disabled && (one.click(), true) })
  await shows(['1', '1', '1'])
  await sees('3 of 3 ticked')

  // Without the code, the page that came with it can't go, and says why. It gets its tick back along with the code.
  box('Add the team page').click()
  await shows(['1', '0 off', '0'])
  await sees('It needs the code “Add the team page”, which isn’t ticked.')
  await sees('1 page needs the code, and waits for it')
  box('Add the team page').click()
  await shows(['1', '1', '1'])

  await press1('Everything', 'Deselect all')
  await shows(['0', '0 off', '0'])
  await sees('Nothing ticked')
  assert.equal([...document.querySelectorAll('button')].find((one) => one.textContent === 'Nothing ticked')!.disabled, true)
  await press1('Every page', 'Select all')
  await shows(['1', '0 off', '0'])
  await press1('Everything', 'Select all')
  await shows(['1', '1', '1'])
  await press1('Every page', 'Deselect all')
  await shows(['0', '0', '1'])

  // Only the code goes, and both pages stay drafts. Then only the pages.
  await press('Publish 1 change')
  await sees('Jo Park published the code')
  let now = await ask('waiting_changes')
  assert.deepEqual([now.code, now.changes.map(({ id, needsCode }: any) => [id, needsCode])], [undefined, [['home', undefined], ['team', undefined]]])
  assert.doesNotMatch(await (await fetch(live.url)).text(), /New words/)
  await press('See what’s waiting')
  await press('Publish 2 changes')
  await sees('Nothing else is waiting')
  assert.match(await (await fetch(live.url)).text(), /New words/)
  assert.match(await (await fetch(`${live.url}/team`)).text(), /Us/)
  now = await ask('waiting_changes')
  assert.deepEqual([now.code, now.changes], [undefined, []])
})

test('a plugin can be set up as soon as its code is in Wiblet, and starts when that’s live', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  const site = (plugins: string) => writeFileSync(join(repo.folder, 'src/site.tsx'), `import { defineSite } from 'wiblet'
import { defineForm, forms } from 'wiblet/forms'
import { email } from 'wiblet/email'
import { posthog } from 'wiblet/posthog'
import home from './pages/home.tsx'
const contact = defineForm({ title: 'Contact', fields: { name: { kind: 'text', label: 'Name' } } })
export const used = [forms, email, posthog, contact]
export default defineSite({ name: 'Mine', layout: ({ children }) => <html><body>{children}</body></html>, pages: { home }, plugins: [${plugins}] })
`)
  const both = "forms({ forms: { contact } }), email({ from: 'Us <hello@example.com>' })"
  site(both)
  repo.commit('Begin')
  const key = 'a-key-that-is-long-enough'
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0, env: { ...process.env, WIBLET_DATABASE_URL: await openDatabaseFor(t) } })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const { cookie } = await it.call('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo Park', email: 'jo@example.com', password: 'correct horse battery' })
  const ask = async (name: string, input: object = {}) => { const response = await fetch(`${it.admin.url}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: it.admin.url, cookie }, body: JSON.stringify(input) }); return { status: response.status, body: await response.json() as any } }
  const plugins = async () => (await ask('list_pages')).body.plugins.map(({ name, notLive, settings }: any) => [name, notLive, settings.map(({ name, set }: any) => [name, set])])
  const captcha = [['TURNSTILE_SITE_KEY', false], ['TURNSTILE_SECRET_KEY', false]]
  await ask('connect_repository', { address: repo.folder })
  await it.admin.deploys!.idle()
  assert.deepEqual(await plugins(), [['forms', true, captcha], ['email', true, [['RESEND_API_KEY', false]]]])

  const page = await openScreens(t, it.admin.url, '/', [cookie])
  await page.sees('Forms')
  await page.follow('FormsDraft')
  // It works on the draft website already, and says that it isn't live.
  await page.sees('Forms isn’t live yet')
  await page.sees('Nothing here changes what’s live')
  await page.sees('The form')
  // Its key goes to the live website's own server, which has no code yet, and waits there.
  await page.follow('Settings')
  await page.follow('Plugins')
  await page.sees('Needs a key')
  await page.follow('Email')
  await page.sees('Email isn’t live yet')
  await page.type('Resend API key', 're_nobody_reads_this_again')
  await page.press('Save')
  await page.sees('Resend API key is saved')
  await page.sees('On draft, not live')
  const kept = readFileSync(join(repo.place, 'live/secrets.json'), 'utf8')
  assert.ok(kept.includes('RESEND_API_KEY') && !kept.includes('re_nobody_reads_this_again'))
  assert.deepEqual((await plugins())[1], ['email', true, [['RESEND_API_KEY', true]]])
  assert.ok(!JSON.stringify([(await ask('list_plugin_settings')).body, (await ask('deploys')).body]).includes('re_nobody'))
  // Nothing has changed for visitors, and a tool says what it waits for.
  assert.equal((await globalThis.fetch(live.url)).status, 503)
  assert.match((await ask('use_plugin', { plugin: 'forms', tool: 'list_forms' })).body.message, /starts working for visitors once the code in Wiblet is live/)
  assert.ok(!(await ask('list_data')).body.data.some(({ data }: any) => data.startsWith('forms/')))

  const { code, changes } = (await ask('waiting_changes')).body
  const published = await ask('publish_changes', { build: code.build, pages: changes.map(({ id, revision }: any) => ({ page: id, revision })) })
  assert.deepEqual([published.status, published.body.code?.trouble, published.body.trouble], [200, undefined, undefined])
  assert.deepEqual(await plugins(), [['forms', undefined, captcha], ['email', undefined, [['RESEND_API_KEY', true]]]])
  assert.equal((await ask('use_plugin', { plugin: 'forms', tool: 'list_forms' })).status, 200)

  // The same goes for one that a later commit adds, while the others carry on.
  site(`${both}, posthog({ region: 'eu' })`)
  repo.commit('Count visits')
  await ask('build_now')
  await it.admin.deploys!.idle()
  assert.deepEqual((await plugins()).map(([name, notLive]: any) => [name, notLive]), [['forms', undefined], ['email', undefined], ['posthog', true]])
  assert.equal((await ask('change_plugin_setting', { plugin: 'posthog', name: 'POSTHOG_PROJECT_KEY', where: 'live', value: 'phc_mine' })).status, 200)
  assert.equal((await plugins())[2][2][0][1], true)
  // One that's live in an older commit has both, and each says which it is.
  await page.follow('Settings')
  await page.until('Forms in the menu', () => [...page.document.querySelectorAll('aside a')].find((one) => one.textContent === ' Forms'))
  await page.follow('Forms')
  await page.until('the live one', () => location.pathname === '/plugins/forms' && page.document.querySelector('.seg [aria-current=page]')?.textContent === 'Live')
  assert.ok(!page.document.body.textContent!.includes('This is Forms in the code'))
  await page.follow('Draft')
  await page.sees('This is Forms in the code that isn’t live yet')
  assert.equal(location.pathname, '/draft/plugins/forms')
  await page.until('its pages stay on draft', () => [...page.document.querySelectorAll('aside a.under')].every((one) => one.getAttribute('href')!.startsWith('/draft/plugins/forms/')))
  // Once that code is live, there's only one again, and whoever had draft open is on it.
  const next = (await ask('waiting_changes')).body
  assert.deepEqual(next.code.plugins.adds, [{ name: 'posthog', title: 'Visitors' }])
  await ask('publish_changes', { build: next.code.build, pages: [] })
  await page.until('the live one again', () => location.pathname === '/plugins/forms' && !page.document.querySelector('.seg'))
  // Before its database and its folder go.
  await live.stop()
})

test('an owner connects a repository, puts the whole website live, and goes back to an older commit', async (t) => {
  const it = await install(t)
  await it.admin.stop()
  const repo = repository(t)
  writeFileSync(join(repo.folder, '.gitignore'), 'node_modules\ndist\n')
  mkdirSync(join(repo.folder, 'public'), { recursive: true })
  writeFileSync(join(repo.folder, 'public/logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"/>')
  repo.commit('Begin')
  const code = join(repo.folder, 'src/site.tsx')
  writeFileSync(code, readFileSync(code, 'utf8').replace(/import \{ definePage.*/, '').replace('pages: { home', "pages: { rules: definePage({ title: 'Rules', path: '/rules', component: () => <h1>Rules</h1> }), home").replace(/^/, "import { definePage } from 'wiblet'\n"))
  repo.commit('Say more', (code) => code.replace('<h1>', '<h1 id="more">'))
  const key = 'a-key-that-is-long-enough'
  const live = await startHost({ key, data: join(repo.place, 'live'), port: 0 })
  t.after(() => live.stop())
  const [port, testPort] = [await freePort(), await freePort()]
  it.admin = await it.openAdmin(live.url, undefined, key, undefined, { port, address: `http://localhost:${port}`, deploys: { data: join(repo.place, 'server'), test: { address: `http://localhost:${testPort}`, port: testPort } } })
  const { cookie } = await it.call('join', { token: it.admin.firstLink!.split('#')[1], name: 'Jo Park', email: 'jo@example.com', password: 'correct horse battery' })
  const page = await openScreens(t, it.admin.url, '/', [cookie])
  await page.sees('Your pages appear here when Wiblet has read the code')
  assert.equal(page.document.querySelector('aside :is(.brand, .end a)[target]'), null, 'there’s no website to open yet')
  await page.follow('Connect the repository')
  await page.type('Repository', repo.folder)
  await page.press('Connect')
  await page.sees('Wiblet is setting up')
  await page.sees('Everything in the code is in this admin now')
  await page.follow('Review and publish')
  await page.sees('This puts all of it up at once')
  await page.press('Put the website live')
  await page.sees('Jo Park published the code and Home')
  assert.match(await (await globalThis.fetch(live.url)).text(), /id="more"/)
  // A picture that's only in the code is in Media too, and says that it's changed there.
  await page.follow('Media')
  await page.sees('logo.svg')
  page.document.querySelector<HTMLAnchorElement>('a[aria-label="Open public/logo.svg"]')!.click()
  await page.sees('It’s in the website’s code')
  await page.sees('public/logo.svg')
  assert.ok(![...page.document.querySelectorAll('main button')].some((one) => /Rename|Delete/.test(one.textContent!)))
  await page.follow('Publish')
  await page.follow('Commits')
  // Git, Wiblet and live have the same one, and each commit has a page that says what it does.
  await page.sees('Wiblet has the newest commit, and so do visitors')
  // One that only changes a readme makes the same website, so there's nothing to publish once it's in Wiblet.
  writeFileSync(join(repo.folder, 'README.md'), 'Read this')
  repo.commit('Write a readme', (code) => code.replace('<h1>', '<h1 id="more">'))
  await it.admin.deploys!.look()
  await page.press('Bring it in')
  await page.sees('makes the same website as the one that’s live')
  await page.sees('In Wiblet, same as live')
  await page.sees('Same website as in Wiblet')
  assert.ok(!/Review and publish|not live/.test(page.document.querySelector('main')!.textContent!))
  await page.follow('Begin')
  await page.sees('Wiblet builds it first')
  await page.sees('src/pages/home.tsx')
  await page.press('Go back to this')
  await page.sees('It’s in Wiblet now')
  await page.sees('Takes 1 page off your live website once you publish it')
  await page.sees('By Jo Park')
  await page.follow('Review and publish')
  await page.sees('This is older than what’s live')
  // It takes a page off that visitors can open now, so it says which one, and asks once more.
  await page.sees('Takes 1 page off your live website')
  assert.equal(page.document.querySelector('.gone')!.textContent, '/rules')
  await page.press('Publish 1 change')
  await page.press('Cancel')
  await page.press('Publish 1 change')
  assert.equal((await globalThis.fetch(`${live.url}/rules`)).status, 200)
  await page.press('Take it off and publish')
  await page.until('the older code is live', async () => !/id="more"/.test(await (await globalThis.fetch(live.url)).text()))
  await page.sees('Nothing else is waiting')
  await page.follow('Went live before')
  await page.sees('The code and Home')
  // The website opens from the top of the menu, and the draft one from the bottom. Each one gets a tab of its own.
  assert.deepEqual([...page.document.querySelectorAll('aside .brand, aside .end a')].map((one) => [one.getAttribute('href'), one.getAttribute('target')]), [[live.url, '_blank'], ['/open-draft', '_blank'], ['/settings', null], ['/settings/account', null]])
  assert.equal([...page.document.querySelectorAll('.open-rows li')].length, 2)

  // Where the code comes from says how far each commit is, and can follow another branch.
  await page.follow('Settings')
  await page.follow('Repository')
  await page.sees('The newest on main')
  await page.sees('Every page drew')
  await page.press('Branchmain')
  await page.type('Branch', 'nowhere')
  await page.press('Save')
  await page.sees('The repository has no branch called “nowhere”')
  // The repository can be somewhere else now. Until Wiblet can read it there, everything stays as it is.
  const rowOf = async (name: string) => (await page.until(name, () => [...page.document.querySelectorAll<HTMLElement>('button')].find((one) => one.textContent?.startsWith(name) && one.getAttribute('aria-expanded') !== null))).click()
  await rowOf('Repository')
  await page.type('Address', join(it.folder, 'nothing-here'))
  await page.press('Save')
  await page.sees('That isn’t a repository’s address')
  await page.sees('The newest on main')

  // New commits come in, and go live, by themselves once the owner says so. The second one needs the first.
  const tick = (id: string) => page.document.querySelector<HTMLInputElement>(`#${id}`)!
  assert.deepEqual([tick('bring-in').checked, tick('publish-too').checked, tick('publish-too').disabled], [false, false, true])
  tick('bring-in').click()
  await page.until('the second one can be turned on', () => tick('bring-in').checked && !tick('publish-too').disabled)
  tick('publish-too').click()
  await page.until('both are on', () => tick('publish-too').checked && !tick('publish-too').disabled)
  await page.follow('Publish')
  await page.follow('Commits')
  await page.follow('Begin')
  await page.press('Go back to this')
  await page.sees('It’s in Wiblet now')
  await page.follow('Settings')
  await page.follow('Repository')
  await page.sees('Jo Park went to another commit than the newest')
  await page.press('Turn it on again')
  await page.until('it’s on again', () => !/Jo Park went to another commit/.test(page.document.body.textContent!))
  assert.deepEqual([tick('bring-in').checked, tick('publish-too').checked], [true, true])
  await it.admin.deploys!.idle()

  await page.press('Disconnect')
  await page.press('Disconnect it')
  await page.sees('only connect one whose authors you trust')
})

test('everything can be found by its name, from anywhere', async (t) => {
  const it = await install(t)
  const { document, until, type, sees, press } = await openScreens(t, it.admin.url, '/media')
  const key = (key: string, more: object = {}) => (document.activeElement ?? document.body).dispatchEvent(new (document.defaultView as any).KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }))
  await press('Find anything Ctrl K')
  const list = () => [...document.querySelectorAll('[role=option]')].map((one) => one.textContent)
  const find = async (words: string) => { const box = await until('the box', () => document.querySelector<HTMLInputElement>('.finding input')); Object.getOwnPropertyDescriptor((document.defaultView as any).HTMLInputElement.prototype, 'value')!.set!.call(box, words); box.dispatchEvent(new (document.defaultView as any).Event('input', { bubbles: true })) }
  await until('where to go', () => list().includes('PagesGo to'))
  // What starts with it comes before what only has it, and entries are in it too.
  await find('re')
  await until('screens and entries', () => list()[0] === 'RedirectsSEO')
  await find('no such thing')
  await sees('Nothing by that name.')
  await find('new post')
  await until('what can be added', () => list()[0] === 'New postAdd')
  key('Enter')
  await until('the panel', () => document.querySelector('[role=dialog][aria-label="New post"]'))
  assert.equal(document.location.pathname + document.location.search, '/collections/posts')
  await type('Title', 'Found')
  await press('Create post')
  await sees('Not live yet')
  key('k', { ctrlKey: true })
  await find('found')
  await until('the new post', () => list()[0] === 'FoundBlog posts')
  key('Escape')
  await until('it’s shut', () => !document.querySelector('.finding'))
})

test('the menu keeps collections under one entry, and what’s set up once in Settings', async (t) => {
  const it = await install(t)
  const { document, press, follow, sees, until } = await openScreens(t, it.admin.url, '/agents')
  // Where a screen was before leads to where it is now.
  await sees('Connect an agent')
  assert.equal(document.location.pathname, '/settings/agents')
  assert.deepEqual([...document.querySelectorAll('aside nav a')].map((one) => one.textContent!.trim()), ['Settings', 'Website', 'Plugins', 'People', 'Agents', 'Look'])
  await follow('Settings')
  await sees('Using the admin')
  const places = () => [...document.querySelectorAll('aside nav :is(a, button)')].map((one) => one.textContent!.trim())
  assert.deepEqual(places(), ['Pages', 'Collections', 'Media', 'Publish1', 'SEO', 'Forms', 'Dashboards'])
  await press('Collections')
  await until('its collections', () => places()[2]?.startsWith('Blog'))
  await press('Collections')
  await until('it closes', () => places()[2] === 'Media')
})
