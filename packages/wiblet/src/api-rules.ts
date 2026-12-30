// What a site's code may put in the website's own API, checked when it starts.
import type { Site } from './index.ts'

/** Who may ask: anyone at all, or only whoever has the website's own key. */
export type ApiAccess = 'anyone' | 'key'
export const API_KEY = 'WEBSITE_API_KEY'

/** Finds what's wrong with what a site's code puts in its API, when the website starts. */
export function checkApi({ api, pages, collections = {}, plugins = [], pluginAddresses = {} }: Site) {
  if (!api) return
  for (const [what, who] of Object.entries(api)) {
    if (who !== 'anyone' && who !== 'key') throw new Error(`The api of the site has “${String(who)}” for “${what}”. It can be 'anyone' or 'key'`)
    if (what === 'pages' || Object.hasOwn(collections, what)) { if (what === 'pages' && Object.hasOwn(collections, what)) throw new Error('A collection is called “pages”, which is what the api calls the site’s pages. Give the collection another name'); continue }
    const { plugin, tool } = toolOf(plugins, what)
    if (!plugin || !tool) throw new Error(`The api of the site has “${what}”, which isn’t there. It can have: ${['pages', ...Object.keys(collections), ...plugins.flatMap((one) => Object.keys(one.tools ?? {}).map((name) => `${one.name}/${name}`))].join(', ')}`)
    if (tool.onlyOwners) throw new Error(`“${what}” is only for the website’s owners in the admin, so it can’t be in the site’s api`)
    if (who === 'anyone' && (!tool.public || tool.level !== 'read')) throw new Error(`“${what}” may give what isn’t for visitors, so in the site’s api it needs 'key'. For 'anyone', its plugin has to say public: true, and its level has to be 'read'`)
  }
  const there = [...Object.values(pages), ...Object.values(collections)].map(({ path }) => path).concat(Object.keys(pluginAddresses)).find((path) => /^\/api(\/|$)/.test(path))
  if (there) throw new Error(`The path ${there} is where the site’s api is. Change that path, or leave the api out`)
}
export function toolOf(plugins: Site['plugins'] = [], what: string) {
  const [name = '', called = ''] = what.split('/')
  const plugin = plugins.find((one) => one.name === name)
  return { plugin, tool: plugin && Object.hasOwn(plugin.tools ?? {}, called) ? plugin.tools![called]! : undefined, called }
}
