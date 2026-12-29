// Where old addresses lead. When a page moves, its old address starts leading to the new one by itself. Also the addresses that visitors asked for and didn't find.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Redirect { from: string; /** Where it leads. Null says that what was there is gone for good. */ to: string | null; at: string; by: string }
export interface Missing { path: string; count: number; last: string; /** The page of this website that links to it. */ from?: string }

/** What scanners ask every website for. */
const JUNK = /\.(php\d?|aspx?|jsp|cgi|env|git|sql|bak|ya?ml|ini|zip|gz|tar|rar)\b|\/\.|\/wp-|cgi-bin|phpmyadmin/i
const MOST = 200

export function openAddresses(data: string) {
  const read = <Kept>(name: string, empty: Kept): Kept => {
    try { return JSON.parse(readFileSync(join(data, name), 'utf8')) as Kept } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return empty; throw new Error(`${join(data, name)} can’t be read. ${(error as Error).message}`) }
  }
  const write = (name: string, value: unknown) => {
    mkdirSync(data, { recursive: true })
    writeFileSync(join(data, `${name}.next`), JSON.stringify(value, null, 2))
    renameSync(join(data, `${name}.next`), join(data, name))
  }
  /** Where each page was last seen, by its id, and the redirects by the address they're for. */
  let kept = read<{ pages: Record<string, string>; redirects: Record<string, Omit<Redirect, 'from'>> }>('addresses.json', { pages: {}, redirects: {} })
  const missing = new Map(read<Missing[]>('missing.json', []).map((one) => [one.path, one]))
  let saving: ReturnType<typeof setTimeout> | undefined
  const save = () => write('addresses.json', kept)
  const saveMissing = () => { saving ??= setTimeout(() => { saving = undefined; try { write('missing.json', [...missing.values()]) } catch (error) { console.error(error) } }, 5000).unref() }

  /** Everything that led to the old address goes straight to the new one, so nobody is sent twice. */
  function lead(from: string, to: string | null, by: string) {
    const [path = '', rest = ''] = to === null ? [] : [to.split(/[?#]/)[0], to.slice(to.split(/[?#]/)[0]!.length)]
    const next = to === null ? undefined : kept.redirects[path]
    const end = next ? next.to && (/[?#]/.test(next.to) ? next.to : next.to + rest) : to
    if (end === from) return false
    kept.redirects[from] = { to: end, at: new Date().toISOString(), by }
    for (const one of Object.values(kept.redirects)) if (one.to === from) one.to = end; else if (one.to && (one.to.startsWith(`${from}#`) || one.to.startsWith(`${from}?`))) one.to = end && (/[?#]/.test(end) ? end : end + one.to.slice(from.length))
    missing.delete(from)
    return true
  }

  return {
    find: (path: string) => (Object.hasOwn(kept.redirects, path) ? kept.redirects[path] : undefined),
    list: () => ({ redirects: Object.entries(kept.redirects).map(([from, one]): Redirect => ({ from, ...one })).sort((a, b) => b.at.localeCompare(a.at)), missing: [...missing.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)) }),
    /** Looks at where the pages are now. One that has moved since the last time leaves its old address leading to it. */
    look(places: { id: string; path: string }[]) {
      const before = JSON.stringify(kept)
      const taken = new Set(places.map(({ path }) => path))
      for (const { id, path } of places) {
        const old = Object.hasOwn(kept.pages, id) ? kept.pages[id]! : path
        kept.pages[id] = path
        // There's a page here now, so this can't lead anywhere else.
        delete kept.redirects[path]
        missing.delete(path)
        if (old !== path && !taken.has(old)) lead(old, path, 'Wiblet')
      }
      if (JSON.stringify(kept) !== before) save()
    },
    set(from: string, to: string | null, by: string) { const done = lead(from, to, by); if (done) { save(); saveMissing() } return done },
    remove(from: string) { delete kept.redirects[from]; save() },
    /** Takes someone else's list in place of its own. */
    replace(redirects: Redirect[]) { kept = { ...kept, redirects: Object.fromEntries(redirects.map(({ from, ...one }) => [from, one])) }; save() },
    notFound(path: string, from: string | undefined) {
      if (JUNK.test(path) || path.length > 300) return
      const now = missing.get(path)
      missing.set(path, { path, count: (now?.count ?? 0) + 1, last: new Date().toISOString(), ...((from ?? now?.from) && { from: from ?? now!.from! }) })
      if (missing.size > MOST) missing.delete([...missing.values()].sort((a, b) => a.count - b.count || a.last.localeCompare(b.last))[0]!.path)
      saveMissing()
    },
    forget(path: string) { missing.delete(path); saveMissing() },
  }
}
