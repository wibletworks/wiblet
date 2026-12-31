// Commits that come into Wiblet by themselves, and go live by themselves, if an owner has turned that on. This keeps what they chose, and says when code is safe to put live with nobody looking.
import { publishProblems, sameContent, tidy } from 'wiblet/content'
import { asSaved, isOnlyCode, isSetting } from 'wiblet/settings'
import type { Content, SiteDescription } from 'wiblet'
import type { CodeWaiting } from './deploys.ts'
import type { CodeChanges, TakenOff } from './publishing.ts'
import type { Store } from './store.ts'

/** What an owner chose, and why Wiblet has stopped doing it for now. */
export interface ByItself {
  /** Brings in the newest commit of the branch. */
  bringIn: boolean
  /** Puts what it brought in live. Only the code goes, and never a draft. */
  publish: boolean
  /** Someone went back to older code on purpose, so it waits until an owner turns it on again. */
  paused?: { why: 'older' | 'undone'; by: string; at: string }
  by?: string
  at?: string
}
/** Why the newest commit didn't come in or go live by itself. It waits for someone. */
export interface Stays { commit: string; why: string; at: string }

const list = (all: string[]) => (all.length > 3 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)
const named = (all: { title: string }[]) => list(all.map(({ title }) => `“${title}”`))

export function openByItself(store: Pick<Store, 'kept' | 'keep'>) {
  const now = (): ByItself => store.kept<ByItself>('by_itself') ?? { bringIn: false, publish: false }
  return {
    now,
    stays: () => store.kept<Stays>('stays'),
    stay: (commit: string, why: string) => store.keep('stays', { commit, why, at: new Date().toISOString() } satisfies Stays),
    /** Someone did something about it. */
    over: () => { if (store.kept('stays')) store.keep('stays', undefined) },
    /** The build that it brought in, until it's live or stays. */
    going: () => store.kept<string>('goes_live'),
    goes: (build: string | undefined) => { if (store.kept('goes_live') !== build) store.keep('goes_live', build) },
    choose(next: { bringIn: boolean; publish: boolean }, by: string) {
      store.keep('by_itself', { ...next, by, at: new Date().toISOString() } satisfies ByItself)
      store.keep('stays', undefined)
      store.keep('goes_live', undefined)
    },
    pause(why: 'older' | 'undone', by: string) {
      const { bringIn, paused } = now()
      store.keep('goes_live', undefined)
      if (bringIn && !paused) store.keep('by_itself', { ...now(), paused: { why, by, at: new Date().toISOString() } } satisfies ByItself)
    },
    forget() { for (const name of ['by_itself', 'stays', 'goes_live']) store.keep(name, undefined) },
  }
}

/** Why some code shouldn't go live with nobody looking. Nothing, if visitors lose nothing and see nothing empty. */
export function whyNot(store: Store, code: CodeWaiting & CodeChanges & { takesOff: TakenOff[] }, site: SiteDescription): string | undefined {
  if (code.first) return 'Nothing is live yet, so the first time is up to you.'
  if (code.problems) return `${list(code.problems.map(({ path }) => path))} ${code.problems.length === 1 ? 'fails' : 'fail'} on the draft website with this code. ${code.problems[0]!.message}`
  if (code.goesBack) return 'Visitors would lose commits that are live now, because they aren’t on the branch any more.'
  if (code.takesOff.length) return `It takes ${list(code.takesOff.map(({ path }) => path))} off the live website.`
  if (code.takesAway.length) return `It doesn’t have ${named(code.takesAway)} any more.`
  const [hides] = code.hides
  if (hides) return `“${hides.title}” would no longer show ${list(hides.fields)}.`
  const isNew = new Set(code.adds.map(({ id }) => id))
  const pages = site.pages.filter((one) => isNew.has(one.id) && !isOnlyCode(one.fields) && !store.live(one.id))
  const collections = (site.collections ?? []).filter((one) => isNew.has(one.id) && !store.entries(one.id).some(({ id }) => store.live(id)))
  if (pages.length + collections.length) return `${named([...pages, ...collections])} ${pages.length + collections.length === 1 ? 'is new, and nothing in it has' : 'are new, and nothing in them has'} been published.`
  // What the new code would show from what's live, where something would be missing that isn't now.
  const before = store.liveSite()
  const has = { entry: () => true, media: () => true }
  for (const [id, title, old, next] of [
    ...site.pages.map((one) => [one.id, one.title, before?.pages.find(({ id }) => id === one.id), one] as const),
    ...(site.collections ?? []).flatMap((one) => store.entries(one.id).map(({ id }) => [id, `an entry of ${one.title}`, before?.collections?.find((each) => each.id === one.id), one] as const)),
  ]) {
    const live = store.live(id)
    if (!live || !old) continue
    const [was, will] = [old, next].map((one) => tidy(one.fields, asSaved(live.content), one.start)) as [Content, Content]
    const blank = (fields: typeof next.fields, content: Content) => new Set(publishProblems(fields, content, has).filter((one) => one.blank).map(({ field }) => field.split('.')[0]!))
    const already = blank(old.fields, was)
    const empty = [...blank(next.fields, will)].find((name) => !already.has(name))
    if (empty) return `${title.startsWith('an ') ? `There’s ${title} with` : `“${title}” has`} nothing in ${next.fields[empty]!.label} yet.`
    // Someone wrote something for a field that's new, and visitors would see the page without it.
    const draft = store.draft(id)?.content
    const waits = draft && Object.keys(next.fields).find((name) => !Object.hasOwn(old.fields, name) && !isSetting(next.fields[name]) && !name.startsWith('nest_') && draft[name] !== undefined && !sameContent(tidy(next.fields, asSaved(draft), next.start)[name], will[name]))
    if (waits) return `What someone wrote in ${next.fields[waits]!.label}${title.startsWith('an ') ? '' : ` on “${title}”`} is still a draft, and that field is new with this code.`
  }
}
