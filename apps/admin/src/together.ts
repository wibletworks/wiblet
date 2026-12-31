// Where people and agents change the same draft at once. The server has the one copy of each draft that everyone's changes go through, and it keeps it in the store.
import { createDecoder, hasContent, readVarString, readVarUint, readVarUint8Array } from 'lib0/decoding'
import { createEncoder, toUint8Array, writeVarString, writeVarUint, writeVarUint8Array } from 'lib0/encoding'
import type { Content, Fields, Person } from 'wiblet'
import { asKept, sameContent } from 'wiblet/content'
import { startsOf, withWords } from 'wiblet/settings'
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { lastWords } from './rich.ts'
import { begin, choose, contentOf, cursorAt, everythingIn, noteStarts, placeOfCursor, read, remember as noteKinds, rememberStarts, SAY, write, type Here } from './shared.ts'
import type { Me } from './people.ts'
import type { Store } from './store.ts'

/** How long an agent still shows after the last thing it did. */
const AGENT_STAYS = 20_000
/** How many earlier moments of a draft an agent's change can still start from. */
const REMEMBERED = 100

interface Screen { send: (message: Uint8Array) => void }
interface Who { by: string; screen?: Screen }
interface Draft {
  doc: Y.Doc
  fields: Fields
  awareness: Awareness
  screens: Map<Screen, Set<number>>
  /** The draft as it was at each revision that was given out. */
  moments: Map<number, Uint8Array>
  leaving?: ReturnType<typeof setTimeout>
}

const message = (page: string, kind: number, ...parts: (number | Uint8Array)[]) => {
  const out = createEncoder()
  writeVarString(out, page)
  writeVarUint(out, kind)
  for (const one of parts) if (typeof one === 'number') writeVarUint(out, one); else writeVarUint8Array(out, one)
  return toUint8Array(out)
}

export function openTogether(store: Store, changed: () => void, moved = () => {}) {
  const drafts = new Map<string, Draft>()
  const revisionOf = (page: string) => store.draft(page)?.revision ?? 0
  /** What a page's code starts it with. An entry has none. */
  const startOf = (page: string) => withWords(store.website()).find(({ id }) => id === page)?.start

  /** Opens a draft, and fits it to the fields that the code has now. It asks what the draft says at this very moment, because someone may have typed since anyone last looked. */
  function open(page: string, fields: Fields, says: () => Content): Draft {
    let one = drafts.get(page)
    let isNew = false
    if (!one) {
      const doc = new Y.Doc()
      const saved = store.document(page)
      isNew = !saved
      if (saved) Y.applyUpdate(doc, saved)
      const awareness = new Awareness(doc)
      clearInterval(awareness._checkInterval)
      awareness.setLocalState(null)
      one = { doc, fields, awareness, screens: new Map(), moments: new Map() }
      drafts.set(page, one)
      doc.on('update', (update: Uint8Array, who: unknown) => keep(page, update, who as Who | undefined))
      awareness.on('update', ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>, from: unknown) => {
        const news = message(page, SAY.here, encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed]))
        for (const screen of one!.screens.keys()) if (screen !== from) screen.send(news)
        moved()
      })
    }
    one.fields = fields
    const content = says()
    const saved = (store.draft(page) ?? store.live(page))?.content
    // It may have been open before, and the admin stopped before the database had it.
    if (isNew) begin(one.doc, fields, content, saved)
    const now = read(contentOf(one.doc), fields)
    if (now.missing.length || !sameContent(now.content, content)) one.doc.transact(() => write(contentOf(one!.doc), fields, content))
    one.doc.transact(() => { if (saved) noteKinds(contentOf(one!.doc), fields, saved, content); rememberStarts(contentOf(one!.doc), fields, content, saved ?? {}, startOf(page)) })
    return one
  }

  /** Every change comes through here: it's on its way to the database first, and then everyone else gets it. */
  function keep(page: string, update: Uint8Array, who: Who | undefined) {
    const { doc, fields, screens } = drafts.get(page)!
    store.saveDocument(page, Y.encodeStateAsUpdate(doc))
    // With nobody behind it, it's only the draft being opened.
    if (who) store.saveDraft(page, { content: everythingIn(contentOf(doc), fields), revision: revisionOf(page) + 1, editedBy: who.by, editedAt: new Date().toISOString() })
    for (const screen of screens.keys()) if (screen !== who?.screen) screen.send(message(page, SAY.update, revisionOf(page), update))
    if (who) changed()
  }

  return {
    /** Remembers the draft as it is now, so a change made from this revision can be joined with whatever comes after. */
    remember(page: string, fields: Fields, says: () => Content) {
      const { doc, moments } = open(page, fields, says)
      const revision = revisionOf(page)
      if (moments.has(revision)) return
      moments.set(revision, Y.encodeStateAsUpdate(doc))
      if (moments.size > REMEMBERED) moments.delete(moments.keys().next().value!)
    },
    /** Joins a change with everyone else's. Gives false if it was made from a draft too old to tell what it changed. */
    change(page: string, fields: Fields, says: () => Content, from: number, changes: Content, by: string, isAgent = false): boolean {
      const { doc, moments } = open(page, fields, says)
      const moment = from === revisionOf(page) ? Y.encodeStateAsUpdate(doc) : moments.get(from)
      if (!moment) return false
      const copy = new Y.Doc()
      Y.applyUpdate(copy, moment)
      const before = Y.encodeStateVector(copy)
      let place: { text: Y.Text; index: number } | undefined
      contentOf(copy).observeDeep((events) => {
        for (const { target, delta } of events) {
          if (target instanceof Y.Text) {
            // Taking bold off changes nothing in the words, but it's still where the agent was.
            let index = 0
            for (const step of delta) index += step.retain ?? (typeof step.insert === 'string' ? step.insert.length : 0)
            place = { text: target, index }
          } else if (target instanceof Y.XmlFragment) {
            const added = delta.flatMap(({ insert }) => (Array.isArray(insert) ? insert as unknown[] : []))
            place = lastWords(added.at(-1)) ?? place
          }
        }
      })
      copy.transact(() => write(contentOf(copy), fields, changes))
      const cursor = place && cursorAt(place.text, place.index)
      const update = Y.encodeStateAsUpdate(copy, before)
      copy.destroy()
      if (!changesAnything(doc, fields, update)) return true
      Y.applyUpdate(doc, update, { by } satisfies Who)
      if (isAgent) this.here(page, by, cursor)
      return true
    },
    /** Makes the whole draft say this, whatever it says now. */
    replace(page: string, fields: Fields, says: () => Content, next: Content, by: string, /** What says whose words those are, if that isn't what the draft says already. */ from?: Content) {
      const { doc, screens } = open(page, fields, says)
      const before = revisionOf(page)
      doc.transact(() => { write(contentOf(doc), fields, next, true); if (from) noteStarts(contentOf(doc), startsOf(fields, next, from, startOf(page), asKept)) }, { by } satisfies Who)
      if (revisionOf(page) !== before) return
      // Nothing in it changed, but from now on it's a draft of its own.
      store.saveDraft(page, { content: everythingIn(contentOf(doc), fields), revision: before + 1, editedBy: by, editedAt: new Date().toISOString() })
      for (const screen of screens.keys()) screen.send(message(page, SAY.saved, 0, before + 1))
    },
    /** Has a field take the code's words, or keep its own although the code has others now. */
    choose(page: string, fields: Fields, says: () => Content, name: string, words: unknown, take: boolean, by: string) {
      const { doc } = open(page, fields, says)
      doc.transact(() => choose(contentOf(doc), fields, name, words, take), { by } satisfies Who)
    },
    /** Shows everyone on the page that an agent is there, for a while. */
    here(page: string, name: string, at?: unknown) {
      const one = drafts.get(page)
      if (!one) return
      const now = one.awareness.getLocalState() as Here | null
      one.awareness.setLocalState({ name, colour: 'Agent', at: at ?? (now?.name === name ? now.at : undefined) } satisfies Here)
      clearTimeout(one.leaving)
      one.leaving = setTimeout(() => one.awareness.setLocalState(null), AGENT_STAYS)
      one.leaving.unref()
    },
    /** Everyone who's on a page now, and where their cursor is. */
    people: (): Person[] => [...drafts].flatMap(([page, { doc, fields, awareness }]) => {
      const states = [...awareness.getStates().values()] as Here[]
      if (!states.length) return []
      const view = read(contentOf(doc), fields)
      return states.map(({ name, colour, at, from }) => {
        const cursor = placeOfCursor(doc, view, at)
        const start = placeOfCursor(doc, view, from)
        return { page, name: name === 'You' ? 'Someone in Wiblet' : name, ...(colour !== undefined && { colour }), ...(cursor && { path: cursor.path, index: cursor.index, from: start?.path === cursor.path ? start.index : cursor.index }) }
      })
    }),
    /** Listens to one screen. It asks for each page that it wants to work on. */
    join(send: Screen['send'], openPage: (page: string) => Promise<unknown>, { name: by }: Me = { id: '', name: 'You', owner: true }) {
      const screen: Screen = { send }
      const leave = (page: string) => {
        const one = drafts.get(page)
        const ids = one?.screens.get(screen)
        one?.screens.delete(screen)
        if (one && ids) removeAwarenessStates(one.awareness, [...ids], screen)
      }
      return {
        hear: async (given: Uint8Array) => {
          const from = createDecoder(given)
          const page = readVarString(from)
          const kind = readVarUint(from)
          if (kind === SAY.leave) return leave(page)
          if (kind === SAY.open) {
            const has = readVarUint8Array(from)
            await openPage(page)
            const { doc, awareness, screens } = drafts.get(page)!
            screens.set(screen, new Set())
            send(message(page, SAY.state, revisionOf(page), Y.encodeStateAsUpdate(doc, has), Y.encodeStateVector(doc)))
            return send(message(page, SAY.here, encodeAwarenessUpdate(awareness, [...awareness.getStates().keys()])))
          }
          const one = drafts.get(page)
          const ids = one?.screens.get(screen)
          if (!one || !ids) return
          if (kind === SAY.update) {
            const count = readVarUint(from)
            Y.applyUpdate(one.doc, readVarUint8Array(from), { by, screen } satisfies Who)
            // It isn't saved until the database says so, and typing doesn't wait for that. The screen has heard of every change up to then.
            return void store.settled().then(() => send(message(page, SAY.saved, count, revisionOf(page))), () => undefined)
          }
          if (kind === SAY.here) {
            const update = readVarUint8Array(from)
            // So the others hear when this screen goes, even if it had no time to say so.
            const inside = createDecoder(update)
            for (let left = readVarUint(inside); left > 0 && hasContent(inside); left--) { ids.add(readVarUint(inside)); readVarUint(inside); readVarString(inside) }
            applyAwarenessUpdate(one.awareness, update, screen)
          }
        },
        leave: () => { for (const page of drafts.keys()) leave(page) },
      }
    },
    stop: () => { for (const { awareness, doc, leaving } of drafts.values()) { clearTimeout(leaving); awareness.destroy(); doc.destroy() } },
  }
}
export type Together = ReturnType<typeof openTogether>

/** Whether a change says anything new, once it's joined. */
function changesAnything(doc: Y.Doc, fields: Fields, update: Uint8Array) {
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
  Y.applyUpdate(copy, update)
  const anything = !sameContent(read(contentOf(copy), fields).content, read(contentOf(doc), fields).content)
  copy.destroy()
  return anything
}
