// A page of the draft website that's open in a browser goes along with what changes, and never loses what someone typed.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { JSDOM, VirtualConsole } from 'jsdom'
import { openFresh } from '../packages/wiblet/src/fresh.ts'

const draw = (words: string) => `<!doctype html><html><body><p>${words}</p><form><input name="_at" value="${Date.now()}"><textarea name="message"></textarea></form></body></html>`

/** Opens a page, and says how often it looked and loaded itself again. */
function open(t: TestContext, words = 'One') {
  const host = openFresh()
  t.after(() => host.stop())
  const it = { words, looked: 0, loaded: 0, hears: undefined as ((event: { data: string }) => void) | undefined, listening: 0, answer: () => host.page(draw(it.words), host.now()) }
  const quiet = new VirtualConsole()
  // jsdom can't load a page again, and says so when one tries.
  quiet.on('jsdomError', (error) => { if (/navigation/.test(error.message)) it.loaded++; else throw error })
  const { window } = new JSDOM(it.answer(), { url: 'https://draft.example.com/contact', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: quiet, beforeParse(window) {
    Object.assign(window, {
      fetch: async () => { it.looked++; return { text: async () => it.answer() } },
      EventSource: class { constructor() { it.listening++; it.hears = undefined } set onmessage(hears: typeof it.hears) { it.hears = hears } close() { it.listening-- } },
    })
  } })
  t.after(() => window.close())
  const change = async (words: string) => { it.words = words; host.changed(); it.hears?.({ data: host.now() }); await new Promise((done) => setTimeout(done, 50)) }
  return { it, window, host, change }
}

test('an open draft page loads again when it has changed, and not when another one has', async (t) => {
  const { it, host, change } = open(t)
  it.hears!({ data: host.now() })
  await change('One')
  assert.deepEqual([it.looked, it.loaded], [1, 0], 'it only looks when something changed, and this page didn’t')
  await change('Two')
  assert.deepEqual([it.looked, it.loaded], [2, 1])
})

test('what someone typed on a draft page stays, and the page offers to load again', async (t) => {
  const { it, window, change } = open(t)
  const box = window.document.querySelector('textarea')!
  box.value = 'Half a mess'
  box.dispatchEvent(new window.Event('input', { bubbles: true }))
  await change('Two')
  await change('Three')
  assert.deepEqual([it.loaded, box.value], [0, 'Half a mess'])
  const offers = window.document.querySelectorAll<HTMLButtonElement>('wiblet-fresh button')
  assert.deepEqual([...offers].map((one) => one.textContent), ['This page has changed. Load it again'])
  offers[0]!.click()
  assert.equal(it.loaded, 1)
})

test('a draft page that nobody sees keeps no connection, and catches up once it’s seen', async (t) => {
  const { it, window, host, change } = open(t)
  const see = (seen: boolean) => { Object.defineProperty(window.document, 'hidden', { value: !seen, configurable: true }); window.document.dispatchEvent(new window.Event('visibilitychange')) }
  see(false)
  assert.equal(it.listening, 0)
  it.hears = undefined
  await change('Two')
  assert.equal(it.loaded, 0)
  see(true)
  assert.equal(it.listening, 1)
  it.hears!({ data: host.now() })
  await new Promise((done) => setTimeout(done, 50))
  assert.equal(it.loaded, 1)
})
