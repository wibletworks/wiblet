// Many entries at once, from a JSON file on this computer. Wiblet's admin checks and saves them. This reads the file, sends the pictures and says what happened.
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, relative, resolve } from 'node:path'
import { ConnectProblem, openConnection, operate, type Where } from './connect.ts'

interface Given { slug: string; content: object }
interface Saved { id: string; path: string; does: 'added' | 'changed' | 'same' | 'kept'; state: string; revision: number; differs?: string[]; left?: string[] }
interface Sent { page: string; published: boolean; message?: string; problems?: { field: string; message: string }[] }
export interface Imported { saved: Saved[]; published: string[]; failed: Sent[] }

/** Changes each {"path", "alt"}, wherever it is. */
const mapFiles = (value: unknown, change: (path: string, alt: string) => object): unknown => {
  if (Array.isArray(value)) return value.map((one) => mapFiles(one, change))
  if (typeof value !== 'object' || !value) return value
  const { path, alt, ...rest } = value as { path?: unknown; alt?: unknown }
  if (typeof path === 'string' && typeof alt === 'string' && !Object.keys(rest).length) return change(path, alt)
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
  const save = async (some: Given[], only: object) => (await operate<{ entries: Saved[] }>(ask, where.address, 'save_entries', { collection, entries: some, replace, ...only })).entries
  // Everything is checked before a single picture goes there.
  const saved = await save(entries, { check: true })
  if (check) return { saved, published: [], failed: [] }

  // What's there already needs nothing, unless it's to be replaced. Its pictures may be new ones by the same name.
  const wanted = entries.filter((_, index) => saved[index]!.does === 'added' || replace)
  mapFiles(wanted, (path) => { files.set(path, ''); return {} })
  if (files.size) say(`Sending ${files.size === 1 ? 'a picture' : `${files.size} pictures`}…`)
  for (const path of files.keys()) {
    try { files.set(path, (await operate<{ id: string }>(ask, where.address, 'add_media', { name: basename(path), data: readFileSync(full(path)).toString('base64') })).id) } catch (error) { throw error instanceof ConnectProblem ? new ConnectProblem(`No entry was saved, because of ${path}. ${error.message}`) : error }
  }
  const now = new Map((wanted.length ? await save(mapFiles(wanted, (path, alt) => ({ id: files.get(path), alt })) as Given[], {}) : []).map((one) => [one.id, one]))
  const all = saved.map((one) => now.get(one.id) ?? one)

  const [published, failed]: [string[], Sent[]] = [[], []]
  // What someone else changed since isn't this file's to publish.
  const ready = publish ? all.filter(({ does, state }) => does !== 'kept' && (does === 'same' ? state === 'not_published' : state !== 'live')) : []
  for (let from = 0; from < ready.length; from += 10) {
    const { pages } = await operate<{ pages: Sent[] }>(ask, where.address, 'publish_pages', { pages: ready.slice(from, from + 10).map(({ id, revision }) => ({ page: id, revision })) }, 600)
    for (const one of pages) if (one.published) published.push(one.page); else failed.push(one)
    if (ready.length > 10) say(`Published ${published.length} of ${ready.length}…`)
  }
  return { saved: all, published, failed }
}
