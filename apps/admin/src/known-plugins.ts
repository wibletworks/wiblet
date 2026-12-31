// The keys and settings of the plugins that come with Wiblet, so an older website's say where to find each one, and one that's left over says whose it was.
import type { Plugin, SettingDescription } from 'wiblet'
import { email } from 'wiblet/email'
import { posthog } from 'wiblet/posthog'
import { searchConsole } from 'wiblet/search-console'

export interface KnownPlugin { name: string; title: string; settings: Omit<SettingDescription, 'set' | 'value'>[] }
/** Which PostHog someone has is only in their website's code, so there's no link to it here. */
const settingsOf = ({ name: whose, settings = {} }: Plugin) => Object.entries(settings).map(([name, { label, title, find, link, optional, plain, onlyLive, public: seen }]) => ({ name, label, ...(title && { title }), ...(find && { find }), ...(link && whose !== 'posthog' && { link }), ...(optional && { optional }), ...(onlyLive && { onlyLive }), ...((plain || seen) && { plain: true as const }) }))
export const KNOWN: KnownPlugin[] = ([['Email', email({ from: 'hello@example.com' })], ['PostHog', posthog({ region: 'eu' })], ['Google Search Console', searchConsole()]] as const).map(([title, plugin]) => ({ name: plugin.name, title, settings: settingsOf(plugin) }))
