// Rich text in the items of a list, on a page that's drawn again while the items move.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import * as Y from 'yjs'
import { markdownIn, rewriteRich } from '../apps/admin/src/rich.ts'

test('an editor goes with its own words when the items of a list move', async (t) => {
  const { window } = new JSDOM('<!doctype html>', { pretendToBeVisual: true })
  for (const name of ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'DOMParser', 'MutationObserver', 'AbortController', 'getComputedStyle'] as const) Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true, writable: true })
  Object.defineProperty(globalThis, 'CSS', { value: { escape: (text: string) => text }, configurable: true })
  const { PageTyping } = await import('../apps/admin/ui/page-typing.ts')
  const { RichEditor } = await import('../apps/admin/ui/rich-editor.ts')

  const doc = new Y.Doc()
  let items = ['Alpha', 'Beta', 'Gamma'].map((words) => { const one = doc.getXmlFragment(words); rewriteRich(one, words); return one })
  const page = (look = '') => `<!doctype html><body><ul>${items.map((one, at) => `<li><div${look} data-wiblet-field="answers.${at}.text" data-wiblet-rich="{}"><p>${markdownIn(one)}</p></div></li>`).join('')}</ul></body>`
  const at = (path: string) => items[Number(path.split('.')[1])]
  const { document } = window
  document.open(); document.write(page()); document.close()
  const nothing = () => {}
  const typing = new PageTyping(document, {
    text: () => undefined, replace: nothing, back: nothing, step: nothing, long: () => true, went: nothing, at: nothing, resized: nothing, say: nothing,
    richPath: ({ shared }) => { const found = items.indexOf(shared); return found < 0 ? undefined : `answers.${found}.text` },
    rich: (place, path) => new RichEditor(place, at(path)!, { went: nothing, at: nothing, back: () => false, say: nothing, addPicture: async () => undefined, askLink: nothing, changed: nothing } as never, { label: 'Answer' }),
  })
  t.after(() => { typing.stop(); window.close() })
  const shows = () => [...document.querySelectorAll('li')].map((one) => one.textContent)
  assert.deepEqual(shows(), ['Alpha', 'Beta', 'Gamma'])

  items = [items[2]!, items[1]!]
  assert.equal(typing.redraw(page(' class="wide"')), true)
  assert.deepEqual(shows(), ['Gamma', 'Beta'])
  assert.equal(typing.editors.length, 2)
  const places = [...document.querySelectorAll('li > div')]
  assert.deepEqual(places.map((one) => [one.classList.contains('wide'), one.classList.contains('ProseMirror')]), [[true, true], [true, true]])
  const first = typing.editors.find(({ view }) => view.dom === places[0])!
  first.view.dispatch(first.view.state.tr.insertText('!', 6))
  assert.deepEqual(items.map(markdownIn), ['Gamma!', 'Beta'])
})
