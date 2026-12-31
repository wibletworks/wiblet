// Where the entries of a nested collection are: which one each is under, and in what order. Two fields of Wiblet's own say it in the entry's content, so it's drafted, published and undone like everything else. No files and no network.
// Someone may take down what others are under, or two people may put two entries under each other. So nothing here trusts what's saved: whatever can't be so is at the top.
import type { Content } from './index.ts'

/** The fields that say where an entry is: the id of the one that it's under, and a number that puts it between the ones beside it. */
export const UNDER = 'nest_under', ORDER = 'nest_order'
export const isNest = (name: string) => name === UNDER || name === ORDER

/** The one that some content says it's under, whether or not that's there. */
export const underOf = (content: Content | undefined) => { const id = content?.[UNDER]; return typeof id === 'string' && id ? id : undefined }

/** The ones that this is under, nearest first. The second one says what each is under, if that's there. */
export function above(id: string, parent: (id: string) => string | undefined): string[] {
  const chain: string[] = []
  for (let next = parent(id); next && !chain.includes(next); next = parent(next)) {
    // It's under itself, so it's at the top.
    if (next === id) return []
    chain.push(next)
  }
  // Further up some are in a circle, and the first one of those is at the top.
  const end = parent(chain.at(-1) ?? id)
  return end === undefined ? chain : chain.slice(0, chain.indexOf(end) + 1)
}

export interface Nested<One> { one: One; /** The one it's under. */ parent?: string; /** How many it's under. */ depth: number }
/** Puts entries in the order that people read them: each one, then everything under it. They come oldest first, and ones that nobody has put anywhere stay so, after the others. */
export function inReadingOrder<One extends { id: string }>(all: One[], contentOf: (one: One) => Content | undefined): Nested<One>[] {
  const known = new Map(all.map((one) => [one.id, underOf(contentOf(one))]))
  const parent = (id: string) => { const under = known.get(id); return under !== undefined && known.has(under) ? under : undefined }
  const beside = new Map<string | undefined, One[]>()
  for (const one of all) { const [under] = above(one.id, parent); beside.set(under, [...beside.get(under) ?? [], one]) }
  const order = (one: One) => { const number = contentOf(one)?.[ORDER]; return typeof number === 'number' ? number : Infinity }
  const out: Nested<One>[] = []
  const walk = (under: string | undefined, depth: number) => {
    // The sort leaves those that are alike as they were.
    for (const one of (beside.get(under) ?? []).toSorted((a, b) => { const [x, y] = [order(a), order(b)]; return x === y ? 0 : x - y })) { out.push({ one, depth, ...(under !== undefined && { parent: under }) }); walk(one.id, depth + 1) }
  }
  walk(undefined, 0)
  return out
}
