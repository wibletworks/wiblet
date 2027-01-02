// Which of its two versions a plugin shows: the one that visitors have, or the one in the code that isn't live yet, as the draft website runs it.
import type { ScreenPlace } from 'wiblet'
import type { Answer } from './api.ts'

export type Plugin = Answer<'list_pages'>['plugins'][number]
export type On = 'draft' | 'live'
/** What's in front of an address in the admin that's about the draft website. */
export const DRAFT = '/draft'
/** Only a plugin has two versions. The screens around it are the same ones. */
export const isOnDraft = (path: string) => /^\/draft\/(plugins|seo\/plugins|settings\/plugins)\/[^/]/.test(path)
export const withoutDraft = (path: string) => (isOnDraft(path) ? path.slice(DRAFT.length) : path)

/** The plugin as it is on one of the two. Of what it needs set, draft only misses what it uses there. */
export const asOn = (plugin: Plugin, on: On): Plugin => (on === 'draft' && plugin.draft ? { ...plugin, ...plugin.draft, settings: plugin.draft.settings.filter(({ onlyLive }) => !onlyLive) } : plugin)
const has = (plugin: Plugin, place: ScreenPlace, on: On) => (on === 'draft' ? !!plugin.draft?.screens.includes(place) : !plugin.notLive && plugin.screens.includes(place))
/** Which one to show somewhere. It's what visitors have, unless someone asked for the other or only that one shows anything there. */
export function versionFor(plugin: Plugin, place: ScreenPlace, asked: On = 'live'): { on: On; /** The other one shows something there too. */ both: boolean } | undefined {
  const [live, draft] = [has(plugin, place, 'live'), has(plugin, place, 'draft')]
  return live || draft ? { on: draft && (asked === 'draft' || !live) ? 'draft' : 'live', both: live && draft } : undefined
}
