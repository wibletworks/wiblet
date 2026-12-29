// One person editing one page. Saves as they type, and joins in what an agent or another tab changed meanwhile.
import type { Content } from 'wiblet'
import { sameContent } from 'wiblet/content'
import type { PageDetails } from '../src/operations.ts'
import { ApiError, type call as Call } from './api.ts'

const pick = (content: Content, names: Iterable<string>) => Object.fromEntries([...names].map((name) => [name, content[name]]))

export class DraftSession {
  page: PageDetails | undefined
  /** What the form shows. It runs ahead of page.draft while something is unsaved. */
  content: Content = {}
  phase: 'saved' | 'unsaved' | 'saving' | 'failed' = 'saved'
  failure: ApiError | undefined
  /** Fields that someone else changed while they were being edited here. */
  clash: { names: string[]; theirs: PageDetails } | undefined
  /** The draft before the last discard or restore. */
  undo: { said: string; content: Content } | undefined

  #unsaved = new Set<string>()
  /** What's been changed since the cursor went into a field, saved or not. Nobody else's words may replace these without asking. */
  #touched = new Set<string>()
  #timer: ReturnType<typeof setTimeout> | undefined
  #soon: ReturnType<typeof setTimeout> | undefined
  #queue: Promise<unknown> = Promise.resolve()
  readonly #id: string
  readonly #call: typeof Call
  readonly #changed: () => void
  readonly #pause: number

  constructor(id: string, call: typeof Call, changed: () => void, pause = 600) {
    this.#id = id
    this.#call = call
    this.#changed = changed
    this.#pause = pause
  }

  get busy() { return this.#unsaved.size > 0 || this.phase === 'saving' }

  /** With soon, the screen catches up a moment later. Typing on the page can be faster than a screen can be drawn. */
  edit(name: string, value: unknown, soon = false) {
    this.content = { ...this.content, [name]: value }
    this.#unsaved.add(name)
    this.#touched.add(name)
    this.undo = undefined
    if (this.phase !== 'saving') this.phase = 'unsaved'
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.save(), this.#pause)
    if (!soon) return this.#changed()
    this.#soon ??= setTimeout(() => { this.#soon = undefined; this.#changed() })
  }

  /** The cursor has left the field. */
  leave() { this.#touched.clear() }

  /** Gives true once everything typed is saved. */
  save() { return this.#next(() => this.#save()) }

  /** Picks up changes made elsewhere, and tries again if the last save failed. */
  refresh() {
    return this.#next(async () => {
      if (this.clash) return
      if (this.phase === 'failed') return void await this.#save()
      if (this.#unsaved.size) return
      try {
        const page = await this.#call('get_page', { page: this.#id })
        this.failure = undefined
        if (!this.page) this.#take(page)
        // If something was typed meanwhile, the save that follows sorts out the rest.
        else if (!this.#unsaved.size) this.#join(page)
      } catch (error) { this.failure = error as ApiError }
    })
  }

  publish() {
    return this.#next(async () => {
      if (!await this.#save()) return false
      return this.#try(async () => {
        this.#take(await this.#call('publish_page', { page: this.#id, revision: this.page!.revision }))
        this.undo = undefined
      })
    })
  }

  discard() { return this.#replace('Changes discarded.', () => this.#call('discard_draft', { page: this.#id, revision: this.page!.revision })) }
  restore(version: string) { return this.#replace('That version is in your draft. Publish it to make it live.', () => this.#call('restore_version', { page: this.#id, revision: this.page!.revision, version })) }

  takeDown() {
    return this.#next(async () => {
      if (!await this.#save()) return false
      return this.#try(async () => this.#take(await this.#call('take_down_page', { page: this.#id })))
    })
  }
  /** Shows a problem from something done outside the draft. */
  fail = (error: ApiError) => { this.failure = error; this.#changed() }

  undoLast() {
    if (!this.undo) return
    const { content } = this.undo
    for (const [name, value] of Object.entries(content)) this.edit(name, value)
    return this.save()
  }

  settle(keep: 'mine' | 'theirs') {
    if (!this.clash) return
    const { names, theirs } = this.clash
    for (const name of names) {
      if (keep === 'mine') this.#unsaved.add(name)
      else { this.#unsaved.delete(name); this.#touched.delete(name) }
    }
    this.clash = undefined
    this.#take(theirs)
    return this.save()
  }

  #next<Result>(work: () => Promise<Result>) {
    const turn = this.#queue.then(work).finally(() => this.#changed())
    this.#queue = turn.catch(() => undefined)
    return turn
  }

  #take(page: PageDetails) {
    this.page = page
    this.content = { ...page.draft, ...pick(this.content, this.#unsaved) }
  }

  async #try(work: () => Promise<void>) {
    try {
      await work()
      this.failure = undefined
      return true
    } catch (error) {
      this.failure = error as ApiError
      // Show the newest draft beside the message, so the next try is on what's really there.
      if (this.failure.code === 'changed_since') await this.#call('get_page', { page: this.#id }).then((page) => this.#take(page), () => undefined)
      return false
    }
  }

  #replace(said: string, work: () => Promise<PageDetails & { discarded: Content }>) {
    return this.#next(async () => {
      if (!await this.#save()) return false
      return this.#try(async () => {
        const { discarded, ...page } = await work()
        this.#take(page)
        this.undo = { said, content: discarded }
      })
    })
  }

  async #save(): Promise<boolean> {
    clearTimeout(this.#timer)
    while (this.page && this.#unsaved.size && !this.clash) {
      const names = [...this.#unsaved]
      this.#unsaved.clear()
      this.phase = 'saving'
      this.#changed()
      try {
        this.#take(await this.#call('save_draft', { page: this.#id, revision: this.page.revision, changes: pick(this.content, names) }))
        this.failure = undefined
      } catch (error) {
        for (const name of names) this.#unsaved.add(name)
        try {
          if (!(error instanceof ApiError) || error.code !== 'changed_since') throw error
          this.#join(await this.#call('get_page', { page: this.#id }))
        } catch (failure) {
          this.phase = 'failed'
          this.failure = failure as ApiError
          return false
        }
      }
    }
    this.phase = this.#unsaved.size ? 'unsaved' : 'saved'
    return !this.#unsaved.size
  }

  /** Their changes and these go together unless both touched the same field. */
  #join(theirs: PageDetails) {
    const names = [...new Set([...this.#unsaved, ...this.#touched])].filter((name) => !sameContent(theirs.draft[name], this.page!.draft[name]) && !sameContent(theirs.draft[name], this.content[name]))
    if (names.length) this.clash = { names, theirs }
    else this.#take(theirs)
  }
}
