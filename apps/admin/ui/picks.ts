// What's ticked on the Publish screen, and what can't go because of that.
import type { Waiting } from '../src/publishing.ts'

export const CODE = 'code'
type All = 'all' | 'none'
export interface Picks {
  /** What someone ticked or unticked, one by one. It wins over the rest. */
  chosen: Record<string, boolean>
  /** What they'd ticked in a list before they came here. Nothing else starts with a tick then. */
  only?: string[] | undefined
  /** After Select all or Deselect all. It also counts for what comes in later, so nothing gets a tick that nobody saw. */
  pages?: All | undefined
  code?: All | undefined
}

/** What goes live with these ticks, and why the rest doesn't. */
export function pick({ changes, code }: Pick<Waiting, 'changes' | 'code'>, { chosen, only, pages, code: itsCode }: Picks) {
  const byId = new Map(changes.map((one) => [one.id, one]))
  /** Whoever goes back is in a hurry, and what's being written has nothing to do with it. */
  const goesBack = !!code?.goesBack
  const wantsCode = (): boolean => chosen[CODE] ?? (itsCode ? itsCode === 'all' : !code?.problems?.length && (!only || changes.some((one) => only.includes(one.id) && one.needsCode === 'all')))
  const takesCode = !!code && wantsCode()
  const wants = (one: Waiting['changes'][number]) => chosen[one.id] ?? (pages ? pages === 'all' : only ? only.includes(one.id) : one.kind !== 'back' && !goesBack)
  /** What goes along with it: itself, and every entry that it shows and visitors can't see yet. */
  const along = (id: string, found = new Set<string>()) => { if (!found.has(id)) { found.add(id); for (const one of byId.get(id)?.needs ?? []) along(one.id, found) } return [...found] }
  const waitsForCode = (id: string) => byId.get(id)?.needsCode === 'all' && !takesCode
  /** Nothing that someone ticks here changes that, apart from the code. */
  const cannot = (id: string) => !byId.has(id) || byId.get(id)!.problems.length > 0 || waitsForCode(id)
  const blocked = (id: string) => along(id).some(cannot)
  const goes = (id: string) => along(id).every((one) => !cannot(one) && wants(byId.get(one)!))
  /** Why it can't go now, if it can't. */
  const why = (id: string): string | undefined => {
    const one = byId.get(id)!
    if (one.problems.length) return 'Fix this first'
    if (waitsForCode(id)) return code ? `It needs the code “${code.message || code.commit.slice(0, 7)}”, which isn’t ticked` : 'It needs code that isn’t live yet'
    const other = one.needs.find((each) => blocked(each.id))
    if (other) return waitsForCode(other.id) ? `It shows “${other.title}”, which needs the code` : `It shows “${other.title}”, which can’t go yet`
    // Ticking this one ticks those too, so it's only said while someone wants it.
    const left = !goes(id) && wants(one) && one.needs.find((each) => !goes(each.id))
    return left ? `It shows “${left.title}”, which isn’t ticked. Tick this to take both` : undefined
  }
  return {
    takesCode, goes, why, blocked,
    going: changes.filter(({ id }) => goes(id)),
    /** Changes that only wait because the code isn't ticked. */
    needCode: takesCode ? [] : changes.filter(({ id }) => !byId.get(id)!.problems.length && along(id).some(waitsForCode)),
    /** The ticks after someone presses a box. What a page shows gets one too, or it couldn't go. */
    tick: (id: string, on: boolean): Record<string, boolean> => ({ ...chosen, ...Object.fromEntries((on && id !== CODE ? along(id) : [id]).map((one) => [one, on])) }),
  }
}
/** The ticks after Select all or Deselect all, for everything, or only for the pages. Then the code stays the way it's ticked now. */
export const pickAll = (what: All, pagesOnly?: { takesCode: boolean }): Picks => (pagesOnly ? { chosen: { [CODE]: pagesOnly.takesCode }, pages: what } : { chosen: {}, pages: what, code: what })
