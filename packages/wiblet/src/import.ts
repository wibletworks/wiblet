// Many entries at once, from a JSON file on this computer. Wiblet's admin checks and saves them. This reads the file, sends the pictures and says what happened.
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, relative, resolve } from 'node:path'
import { openConnection, operate, type Where } from './connect.ts'
import { ConnectProblem } from './given.ts'

interface Given { slug: string; under?: string; content: object }
interface Saved { id: string; path: string; does: 'added' | 'changed' | 'same' | 'kept'; state: string; revision: number; differs?: string[]; left?: string[]; takenDown?: true }
interface Sent { page: string; published: boolean; message?: string; problems?: { field: string; message: string }[] }
export interface Imported {
  saved: Saved[]
  published: string[]
  failed: Sent[]
  /** Live, with changes in the draft that this file didn't make just now. */
  waiting: string[]
  /** Someone took them down, so they stay down. */
  down: string[]
  /** Whether some say the same but for their picture files, which nobody looked at. */
  unseen: boolean
  /** Why publishing stopped. */
  stopped?: string
}

/** Changes each {"path", "alt"}, wherever it is. */
const mapFiles = (value: unknown, change: (path: string, alt: string) => object): unknown => {
  if (Array.isArray(value)) return value.map((one) => mapFiles(one, change))
  if (typeof value !== 'object' || !value) return value
  const { path, alt, ...rest } = value as { path?: unknown; alt?: unknown }
  if (typeof path === 'string' && !Object.keys(rest).length) {
    if (typeof alt !== 'string') throw new ConnectProblem(`Say what ${path} shows, in an "alt" beside its "path". It can be empty.`)
    return change(path, alt)
  }
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, mapFiles(one, change)]))
}

function read(file: string) {
  if (!existsSync(file)) throw new ConnectProblem(`There’s no file at ${relative(process.cwd(), file) || file}.`)
  let given: { collection?: unknown; entries?: unknown }
  try { given = JSON.parse(readFileSync(file, 'utf8')) as typeof given } catch (error) { throw new ConnectProblem(`${basename(file)} isn’t JSON that can be read. ${(error as Error).message}`) }
  const { collection, entries } = given ?? {}
  if (typeof collection !== 'string' || !Array.isArray(entries) || !entries.every((one) => typeof one?.slug === 'string' && typeof one.content === 'object')) throw new ConnectProblem(`${basename(file)} has to be {"collection": "posts", "entries": [{"slug": "first-post", "content": {"title": "First post"}}]}.`)
  return { collection, entries: entries as Given[] }
}

export async function importEntries(where: Where, file: string, { publish, replace, check, say }: { publish: boolean; replace: boolean; check: boolean; say: (line: string) => void }): Promise<Imported> {
  const { collection, entries } = read(file)
  const files = new Map<string, string>()
  const full = (path: string) => resolve(dirname(file), path)
  const lost = new Set<string>()
  mapFiles(entries, (path) => { if (!existsSync(full(path))) lost.add(path); return {} })
  if (lost.size) throw new ConnectProblem(`Nothing was saved, because these pictures aren’t there: ${[...lost].join(', ')}.`)

  const ask = await openConnection(where, publish && !check ? 'publish' : 'edit')
  const save = async (some: Given[], only: object) => (await operate<{ entries: Saved[] }>(ask, where.address, 'save_entries', { collection, entries: some, replace, ...only }, 600)).entries
  // Everything is checked before a single picture goes there.
  const saved = await save(entries, { check: true })
  const pictured = new Set(entries.flatMap((one, index) => { let any = false; mapFiles(one.content, () => { any = true; return {} }); return any ? [saved[index]!.id] : [] }))
  const answer: Imported = { saved, published: [], failed: [], waiting: [], down: [], unseen: (check || !replace) && saved.some(({ id, does }) => does === 'same' && pictured.has(id)) }
  if (check) return answer

  // What's there already needs nothing, unless it's to be replaced. Its pictures may be new ones by the same name.
  const wanted = entries.filter((_, index) => saved[index]!.does === 'added' || replace)
  mapFiles(wanted, (path) => { files.set(path, ''); return {} })
  if (files.size) say(`Sending ${files.size === 1 ? 'a picture' : `${files.size} pictures`}…`)
  for (const path of files.keys()) {
    try { files.set(path, (await operate<{ id: string }>(ask, where.address, 'add_media', { name: basename(path), data: readFileSync(full(path)).toString('base64') })).id) } catch (error) { throw error instanceof ConnectProblem ? new ConnectProblem(`No entry was saved, because of ${path}. ${error.message}`) : error }
  }
  const now = new Map((wanted.length ? await save(mapFiles(wanted, (path, alt) => ({ id: files.get(path), alt })) as Given[], {}) : []).map((one) => [one.id, one]))
  answer.saved = saved.map((one) => now.get(one.id) ?? one)
  if (!publish) return answer

  const mine = answer.saved.filter(({ does, state }) => does !== 'kept' && state !== 'live')
  answer.down = mine.filter(({ takenDown }) => takenDown).map(({ id }) => id)
  // A live one that says the same may be from an earlier try that broke off, or someone's own changes that aren't ready.
  answer.waiting = mine.filter(({ does, state }) => does === 'same' && state === 'changed' && !replace).map(({ id }) => id)
  const ready = mine.filter(({ id }) => !answer.down.includes(id) && !answer.waiting.includes(id))
  for (let from = 0; from < ready.length; from += 10) {
    try {
      const { pages } = await operate<{ pages: Sent[] }>(ask, where.address, 'publish_pages', { pages: ready.slice(from, from + 10).map(({ id, revision }) => ({ page: id, revision })) }, 600)
      for (const one of pages) if (one.published) answer.published.push(one.page); else answer.failed.push(one)
    } catch (error) {
      // What was saved is worth knowing all the same.
      if (!(error instanceof ConnectProblem)) throw error
      answer.stopped = error.message
      break
    }
    if (ready.length > 10) say(`Published ${answer.published.length} of ${ready.length}…`)
  }
  return answer
}
