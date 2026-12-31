// One page that this screen shares with everyone else on it. Changes show here at once, go to the admin as they're made, and wait here while the admin can't be reached.
import { readVarUint, readVarUint8Array, type Decoder } from 'lib0/decoding'
import type { Content } from 'wiblet'
import { fit, type MediaChoice } from 'wiblet/content'
import { isSetting } from 'wiblet/settings'
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness'
import * as Y from 'yjs'
import type { PageDetails } from '../src/operations.ts'
import type { Me } from '../src/people.ts'
import { ySyncPluginKey } from 'y-prosemirror'
import { richChanged } from '../src/rich.ts'
import { addItem, choose, contentOf, cursorAt, emptyView, isAsked, moveItem, placeOfCursor, read, SAY, type, write, writeField, type Here, type Splice, type View } from '../src/shared.ts'
import type { ApiError, call as Call } from './api.ts'
import type { join as Join, say as Say } from './live.ts'

/** Marks what was done on this screen, so that undo leaves everyone else's changes alone. */
const MINE = 'mine'
const SERVER = 'server'

/** How many colours there are to tell people apart. */
const COLOURS = 4

export interface Other extends Here { id: number; cursor: { /** The words that it's in. Rich text has a tree of them instead, and there "at" and "from" say where. */ text?: Y.Text; rich?: Y.XmlFragment; path: string; index: number; /** Where what they've highlighted starts. It's the cursor itself if they haven't. */ from: number } | undefined }
/** Hears each change to some words. It's undoing when it was made by undo or redo on this screen. */
export type Heard = (text: Y.Text, change: Splice, undoing: boolean) => void

export class SharedDraft {
  /** What the admin says about the page. */
  page: PageDetails | undefined
  view = emptyView()
  /** The admin's number for what's in the draft now. */
  revision = -1
  /** Whether the draft has arrived. */
  ready = false
  connected = false
  /** What went wrong last. It stays until it's put right or something else is done. */
  failure: ApiError | undefined
  /** The draft before the last discard or restore. */
  undone: { said: string; content: Content } | undefined
  readonly doc = new Y.Doc()
  readonly heard = new Set<Heard>()

  #sent = 0
  #kept = 0
  /** Something was typed that the admin hasn't been sent. */
  #waiting = false
  #settled = new Set<() => void>()
  #soon: ReturnType<typeof setTimeout> | undefined
  /** Who else is here. */
  #awareness: Awareness | undefined
  #here: Here
  readonly #undo = new Y.UndoManager(contentOf(this.doc), { trackedOrigins: new Set<unknown>([MINE, ySyncPluginKey]), captureTimeout: 700 })
  readonly #id: string
  readonly #call: typeof Call
  readonly #say: typeof Say
  readonly #changed: () => void

  constructor(id: string, { call, say }: { call: typeof Call; say: typeof Say }, changed: () => void, me: Pick<Me, 'id' | 'name'> = { id: '', name: 'You' }) {
    this.#here = { name: me.name, person: me.id }
    this.#id = id
    this.#call = call
    this.#say = say
    this.#changed = changed
    this.doc.on('update', (update: Uint8Array, from: unknown) => { if (from !== SERVER) this.#send(update) })
    contentOf(this.doc).observeDeep((events, { origin }) => {
      if (origin === ySyncPluginKey) this.#started()
      richChanged(events)
      for (const { target, delta } of events) if (target instanceof Y.Text) this.#tell(target, delta, origin === this.#undo)
      this.#read()
      this.#later()
    })
  }

  /** Whether something typed here isn't in the admin yet. */
  get busy() { return this.#waiting || this.#kept < this.#sent }

  /** Starts sharing the page, until the function it gives back is called. */
  start(join: typeof Join) {
    const awareness = this.#awareness = new Awareness(this.doc)
    // Someone is here for as long as their socket is, which the server sees to. By itself this would also forget a tab in the background.
    clearInterval(awareness._checkInterval)
    awareness.setLocalState(this.#here)
    awareness.on('update', ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>, from: unknown) => {
      if (from !== SERVER && this.#joined) this.#say(this.#id, SAY.here, encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed]))
      this.#later()
    })
    const leave = join(this.#id, {
      opened: () => { this.connected = true; if (this.page) this.#open() },
      lost: () => { this.connected = false; this.#joined = false; this.#waiting ||= this.#kept < this.#sent; this.#sent = this.#kept = 0; forget(awareness); this.#later() },
      heard: (kind, rest) => this.#hear(kind, rest),
    })
    return () => { this.#say(this.#id, SAY.leave); this.#joined = false; leave(); this.#awareness = undefined; awareness.destroy() }
  }
  #joined = false
  #open() { this.#joined = this.#say(this.#id, SAY.open, Y.encodeStateVector(this.doc)) }

  #hear(kind: number, rest: Decoder) {
    if (kind === SAY.saved) {
      const count = readVarUint(rest)
      this.#kept = Math.max(this.#kept, count)
      this.revision = readVarUint(rest)
    } else if (kind === SAY.here) {
      if (!this.#awareness) return
      applyAwarenessUpdate(this.#awareness, readVarUint8Array(rest), SERVER)
      if (this.#here.colour !== undefined) return
      const taken = new Set(this.others.map(({ colour }) => colour))
      const free = Array.from({ length: COLOURS }, (_, colour) => colour).find((colour) => !taken.has(colour))
      return this.#tellHere({ ...this.#here, colour: free ?? this.doc.clientID % COLOURS })
    } else {
      this.revision = readVarUint(rest)
      Y.applyUpdate(this.doc, readVarUint8Array(rest), SERVER)
      if (kind === SAY.state) {
        const missing = Y.encodeStateAsUpdate(this.doc, readVarUint8Array(rest))
        this.ready = true
        this.#read()
        // Whatever was typed while the admin was away.
        if (this.#waiting) { this.#waiting = false; this.#send(missing) }
        if (this.#awareness) this.#say(this.#id, SAY.here, encodeAwarenessUpdate(this.#awareness, [this.doc.clientID]))
      }
    }
    if (!this.busy) { for (const one of this.#settled) one(); this.#settled.clear() }
    this.#later()
  }
  #send(update: Uint8Array) {
    if (this.#joined && this.#say(this.#id, SAY.update, this.#sent + 1, update)) this.#sent++
    else this.#waiting = true
  }

  #read() { if (this.page) this.view = read(contentOf(this.doc), this.page.fields) }
  /** The screen catches up a moment later. Typing can be faster than a screen can be drawn. */
  #later() { this.#soon ??= setTimeout(() => { this.#soon = undefined; this.#changed() }) }
  #tell(text: Y.Text, delta: { retain?: number; insert?: unknown; delete?: number }[], undoing: boolean) {
    let index = 0
    for (let at = 0; at < delta.length; at++) {
      const { retain, insert, delete: remove } = delta[at]!
      if (retain) { index += retain; continue }
      // Words put in place of others come as two steps, and are one change.
      const next = delta[at + 1]
      const words = typeof insert === 'string' ? insert : typeof next?.insert === 'string' && remove ? next.insert : ''
      const gone = remove ?? (insert !== undefined ? next?.delete : 0) ?? 0
      if (next && (next.insert !== undefined || next.delete)) at++
      for (const one of this.heard) one(text, { index, remove: gone, insert: words }, undoing)
      index += words.length
    }
  }

  /** Someone does something new here. */
  #started() {
    this.undone = undefined
    // What to fix stays on the screen while it's being fixed.
    if (this.failure?.code !== 'invalid') this.failure = undefined
  }
  #mine(work: () => void) {
    this.#started()
    this.doc.transact(work, MINE)
  }
  /** Puts words in place of others. */
  replace(text: Y.Text, from: number, to: number, words: string) {
    this.#mine(() => { if (to > from) text.delete(from, to - from); if (words) text.insert(from, words) })
  }
  /** Takes in what someone typed in a box that showed something else before. */
  type(text: Y.Text | undefined, saw: string, wrote: string, cursor?: number) { if (text) this.#mine(() => type(text, saw, wrote, cursor)) }
  /** Chooses something else, such as another picture, entry or day. */
  set({ slots }: View, path: string, value: MediaChoice | string | number | boolean) { const slot = slots.get(path); if (slot) this.#mine(() => writeField(slot.map, slot.name, slot.field, value)) }
  /** Puts a setting back to what the code starts it with. */
  reset(name: string) { const field = this.page?.fields[name]; if (field && isSetting(field)) { this.step(); this.#mine(() => choose(contentOf(this.doc), this.page!.fields, name, field.start, true)) } }
  /** What the code says now in a field where someone wrote their own words, until someone chooses. */
  newWords(name: string) { const one = this.page?.newInCode?.find(({ field }) => field === name); return one && isAsked(contentOf(this.doc), this.view.content, name, one.words) ? one : undefined }
  /** Chooses between those and the words in the draft. */
  settleWords(name: string, take: boolean) { const one = this.newWords(name); if (one) { this.step(); this.#mine(() => choose(contentOf(this.doc), this.page!.fields, name, one.words, take)); this.step() } }
  // Each of these is a step of its own for undo, however quickly it's done.
  /** Adds one to a list, or a section of some kind. */
  add({ lists }: View, path: string, section?: string) {
    const list = lists.get(path)
    const [item] = list ? fit(list.field, [{ section }]) as Content[] : []
    if (list && item) { this.step(); this.#mine(() => addItem(list, item)) }
  }
  move({ lists }: View, path: string, from: number, to: number) { const list = lists.get(path); if (list) { this.step(); this.#mine(() => moveItem(list, from, to)) } }
  remove({ lists }: View, path: string, index: number) { const list = lists.get(path); if (list) { this.step(); this.#mine(() => list.map.delete(list.ids[index]!)) } }
  /** Goes back over what was done on this screen, or forward again. */
  back(again: boolean) { if (again) this.#undo.redo(); else this.#undo.undo() }
  /** Starts a new step for undo, such as when the cursor goes somewhere else. */
  step() { this.#undo.stopCapturing() }

  /** Tells the others where the cursor is, and what's highlighted from another place up to it. */
  at(text: Y.Text | undefined, index = 0, from = index) {
    const { name, person, colour } = this.#here
    this.#tellHere({ name, person: person!, ...(colour !== undefined && { colour }), ...(text && { at: cursorAt(text, index, index > from) }), ...(text && from !== index && { from: cursorAt(text, from, from > index) }) })
  }
  /** The same in rich text, where the editor says where. */
  atRich(at: unknown, from: unknown) {
    const { name, person, colour } = this.#here
    this.#tellHere({ name, person: person!, ...(colour !== undefined && { colour }), at, ...(JSON.stringify(from) !== JSON.stringify(at) && { from }) })
  }
  #tellHere(here: Here) {
    if (JSON.stringify(here) === JSON.stringify(this.#here)) return
    this.#here = here
    this.#awareness?.setLocalState(here)
  }
  /** Everyone else on the page. */
  get others(): Other[] {
    return [...this.#awareness?.getStates() ?? []].filter(([id]) => id !== this.doc.clientID).map(([id, state]) => {
      const here = state as Here
      const cursor = placeOfCursor(this.doc, this.view, here.at)
      const from = placeOfCursor(this.doc, this.view, here.from)
      return { ...here, ...(here.person === this.#here.person && { name: 'Another tab' }), id, cursor: cursor && { ...cursor, from: from?.path === cursor.path ? from.index : cursor.index } }
    })
  }

  #unread: ApiError | undefined
  /** Asks the admin about the page, such as whether it's live and what to fix. */
  async refresh() {
    try {
      this.page = await this.#call('get_page', { page: this.#id })
      // This runs every few seconds, so it only clears its own trouble, and what has been fixed.
      if (this.failure === this.#unread || this.failure?.code === 'database_off' || (this.failure?.code === 'invalid' && !this.page.mustFixToPublish.length)) this.failure = undefined
      this.#unread = undefined
      this.#read()
      if (this.connected && !this.#joined && Object.keys(this.page.fields).length) this.#open()
    } catch (error) { this.failure = this.#unread = error as ApiError }
    this.#changed()
  }
  /** Shows a problem from something done outside the draft. */
  fail = (error: ApiError) => { this.failure = error; this.#changed() }

  /** Gives true once everything typed is in the admin, or false if that takes too long. */
  async #settle() {
    if (!this.busy) return true
    return new Promise<boolean>((done) => {
      const timer = setTimeout(() => { this.#settled.delete(yes); done(false) }, 5000)
      const yes = () => { clearTimeout(timer); done(true) }
      this.#settled.add(yes)
    })
  }
  /** Does something to the draft as it is now. If someone types at the same moment, it looks again and does it to that. */
  async #now(work: (revision: number) => Promise<PageDetails>) {
    try {
      if (!await this.#settle()) throw Object.assign(new Error('Your last changes haven’t reached the admin yet. Check that it’s still running, then try again.'), { code: 'admin_off', problems: [] })
      for (let tries = 0; ; tries++) {
        try {
          this.page = await this.#call('get_page', { page: this.#id })
          this.page = await work(this.page.revision)
          break
        } catch (error) { if ((error as ApiError).code !== 'changed_since' || tries > 5) throw error }
      }
      this.failure = undefined
      return true
    } catch (error) {
      this.failure = error as ApiError
      return false
    } finally { this.#changed() }
  }
  publish() { this.undone = undefined; return this.#now((revision) => this.#call('publish_page', { page: this.#id, revision })) }
  takeDown(sendTo?: string, everythingUnder = false) { return this.#now(() => this.#call('take_down_page', { page: this.#id, ...(sendTo && { send_to: sendTo }), ...(everythingUnder && { everything_under: true }) })) }
  discard() { return this.#swap('Changes discarded.', (revision) => this.#call('discard_draft', { page: this.#id, revision })) }
  restore(version: string) { return this.#swap('That version is in your draft. Publish it to make it live.', (revision) => this.#call('restore_version', { page: this.#id, revision, version })) }
  async #swap(said: string, work: (revision: number) => Promise<PageDetails & { discarded: Content }>) {
    return this.#now(async (revision) => {
      const { discarded, ...page } = await work(revision)
      this.undone = { said, content: discarded }
      return page
    })
  }
  undoLast() {
    const { undone, page } = this
    if (undone && page) this.#mine(() => write(contentOf(this.doc), page.fields, undone.content, true))
  }

  end() { clearTimeout(this.#soon); this.#soon = undefined }
}

/** Forgets who else was here, because nobody will say when they go. */
function forget({ states, meta, clientID }: Awareness) {
  for (const id of [...states.keys()]) if (id !== clientID) { states.delete(id); meta.delete(id) }
}
