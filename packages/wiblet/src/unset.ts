// Drafts are drawn beside the admin, without the live website's settings. This notes which ones its code looked for there, so the admin can name them when a page can't be drawn.
// A build loads it before any of the website's own code. Names that Wiblet and Node look for themselves are left out.

/** The names that the code looked for and didn't find. Only where drafts are drawn. */
export const unset = new Set<string>()
export const settings = process.env

if (settings.WIBLET_PREVIEW) process.env = new Proxy(settings, { get(from, name) { if (typeof name === 'string' && !(name in from) && !/^((WIBLET|NODE)_|PG|USER)/.test(name)) unset.add(name); return Reflect.get(from, name) } })
