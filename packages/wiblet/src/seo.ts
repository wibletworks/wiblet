// What search engines and share previews get for each page. It works with nothing filled in, from what the page already says. No files and no network.
import { forPage, isContent, richStart, shorten, tidy } from './content.ts'
import type { Content, Fields, Media, SectionOf, SeoDefaults, Site } from './index.ts'
import { isWrittenInCode, parentsOf, placeById, settled, type Place, type Published, type Settled } from './render.ts'

export interface Seo { /** Only if someone wrote one. Otherwise the layout decides. */ title?: string; description?: string; picture?: { src: string; alt?: string; width?: number; height?: number }; hidden: boolean; structured?: Record<string, unknown> | false }

/** What's written for search engines wins. Then what the code says, and then the page's own words and first picture. */
export function seoOf({ fields, seo }: { fields: Fields; seo?: SeoDefaults | ((content: any) => SeoDefaults) | undefined }, content: Content, sharing?: Media): Seo {
  const values = forPage(fields, content)
  const written = (name: string) => (typeof values[name] === 'string' ? (values[name] as string).trim() : '')
  const coded = typeof seo === 'function' ? seo(values) : seo ?? {}
  // The page's own fields, and those of its sections.
  const all = (fields: Fields, content: Content, values: Content): { kind: string; saved: unknown; shows: unknown }[] => Object.entries(fields).filter(([name, field]) => isContent(name, field)).flatMap(([name, field]) => (field.kind === 'sections'
    ? (values[name] as SectionOf<any>[]).flatMap((one, index) => all(field.of[one.section as string]!.fields, (content[name] as Content[])[index]!, one.content))
    : [{ kind: field.kind, saved: content[name], shows: values[name] }]))
  const own = all(fields, content, values)
  const rich = own.filter(({ kind }) => kind === 'richText').map(({ saved }) => richStart(String(saved ?? '')))
  const longest = [...own.filter(({ kind }) => kind === 'longText').map(({ saved }) => String(saved ?? '').trim()), ...rich.map(({ words }) => words)].find(Boolean)
  const pictures = [...own.filter(({ kind }) => kind === 'media').map(({ shows }) => shows as Media | undefined), ...rich.map(({ picture }) => picture)]
  const picture = [values.seo_picture as Media | undefined, coded.picture ? { src: coded.picture } : undefined, ...pictures, sharing].find((one) => one && !one.src.startsWith('data:') && !/\.svg(?:\?|$)/i.test(one.src))
  const title = written('seo_title') || coded.title
  const description = written('seo_description') || coded.description || (longest && shorten(longest))
  return { ...(title && { title }), ...(description && { description }), ...(picture && { picture }), /* What the code says once for all of them is what the box in the admin starts with. */ hidden: values.seo_hidden === true || typeof seo === 'function' && !!coded.hidden, ...(coded.structured !== undefined && { structured: coded.structured }) }
}

/** What people call an entry that's something to read. Anything else could be a person or a product, and only the code knows. */
const READING = /\b(post|article|story|news|update|guide|tutorial|essay)\b/i

/** Says what the page is in the way that search engines read. It only says what the page itself shows. */
function structured(given: Site, place: Place, seo: Seo, title: string, content: Content, published: Published, origin: string) {
  const site = settled(given, published)
  const address = origin + place.path
  const release = published[place.id]
  const collection = place.slug ? Object.values(site.collections ?? {}).find((one) => place.id.startsWith(`${one.id}/`)) : undefined
  const list = collection && Object.values(site.pages).find((one) => one.path === collection.path)
  // In a nested collection, also everything that it's under.
  const parents = collection?.nested ? parentsOf(place.id, { ...published, [place.id]: { ...release!, content } }).reverse().flatMap((id) => { const one = placeById(site, id, published); return one ? [{ title: one.title(tidy(one.fields, published[id]!.content, one.start, true)), path: one.path }] : [] }) : []
  const crumbs = [Object.values(site.pages).find((one) => one.path === '/'), list, ...parents].filter((one) => one !== undefined && one.path !== place.path) as { title: string; path: string }[]
  const who = { '@type': 'Organization', name: site.name, url: `${origin}/`, ...site.structured, ...site.said.who }
  return [
    ...(place.path === '/' ? [{ '@type': 'WebSite', name: site.name, url: `${origin}/` }, who] : []),
    ...(seo.structured ? [{ '@type': 'Thing', url: address, ...seo.structured }]
      : seo.structured === undefined && collection && release && READING.test(collection.item) ? [{
        '@type': 'Article', headline: title, url: address, datePublished: release.firstPublishedAt ?? release.publishedAt, dateModified: release.publishedAt,
        ...(seo.description && { description: seo.description }), ...(seo.picture && { image: new URL(seo.picture.src, address).href }), publisher: who,
      }] : []),
    ...(place.path !== '/' && crumbs.length ? [{ '@type': 'BreadcrumbList', itemListElement: [...crumbs.map((one) => ({ name: one.title, item: origin + one.path })), { name: place.title(content), item: address }].map((one, index) => ({ '@type': 'ListItem', position: index + 1, ...one })) }] : []),
  ]
}

const safe = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

const TITLE_TAG = /<title[^>]*>[\s\S]*?<\/title>/
/** Puts in what people set about the whole website: how each title is made, and the icon. Those win over the layout's own. */
export function withOwn(html: string, { name, said: { titles, icon } }: Settled, place: Place, content: Content) {
  const end = html.indexOf('</head>')
  if (end < 0 || !titles && !icon) return html
  let head = html.slice(0, end)
  if (titles) {
    const title = `<title>${safe(place.path === '/' ? name : titles.replaceAll('{page}', () => place.title(content)).replaceAll('{site}', () => name))}</title>`
    head = TITLE_TAG.test(head) ? head.replace(TITLE_TAG, () => title) : head + title
  }
  if (icon) head = `${head.replace(/<link\b[^>]*\brel="(?:shortcut |apple-touch-)?icon"[^>]*>/gi, '')}<link rel="icon" href="${safe(icon.src)}"/>`
  return head + html.slice(end)
}

/** Puts it in the page's head, and leaves alone whatever the layout has already put there itself. */
export function withHead(html: string, given: Site, place: Place, content: Content, origin: string, published: Published = {}) {
  const site = settled(given, published)
  const seo = seoOf(place, content, place.sharing ?? site.said.sharing)
  if (site.said.hidden) seo.hidden = true
  const end = html.indexOf('</head>')
  if (end < 0) return html
  let head = html.slice(0, end)
  if (seo.title) head = TITLE_TAG.test(head) ? head.replace(TITLE_TAG, () => `<title>${safe(seo.title!)}</title>`) : `${head}<title>${safe(seo.title)}</title>`
  const has = (what: string) => new RegExp(`<(?:meta|link)\\b[^>]*\\b(?:name|property|rel)="${what}"`, 'i').test(head)
  const meta = (kind: 'name' | 'property', what: string, value: string | number | undefined) => (value && !has(what) ? `<meta ${kind}="${what}" content="${safe(String(value))}"/>` : '')
  const address = origin + place.path
  const { picture } = seo
  // A post goes by its own title, and any other page by what the layout says, because “Home” means nothing in someone's messages.
  const title = seo.title ?? (place.slug ? place.title(content) : readHead(html).title || place.title(content))
  const tags = [
    meta('name', 'description', seo.description),
    seo.hidden ? meta('name', 'robots', 'noindex') : has('canonical') ? '' : `<link rel="canonical" href="${safe(address)}"/>`,
    meta('property', 'og:title', title),
    meta('property', 'og:description', seo.description),
    meta('property', 'og:url', address),
    meta('property', 'og:type', place.slug ? 'article' : 'website'),
    meta('property', 'og:site_name', site.name),
    ...(picture && !has('og:image') ? [meta('property', 'og:image', new URL(picture.src, address).href), meta('property', 'og:image:alt', picture.alt), meta('property', 'og:image:width', picture.width), meta('property', 'og:image:height', picture.height)] : []),
    meta('name', 'twitter:card', picture ? 'summary_large_image' : 'summary'),
  ]
  const about = seo.hidden || html.includes('application/ld+json') ? [] : structured(site, place, seo, title, content, published, origin)
  // A closing tag inside someone's words mustn't end the script.
  if (about.length) tags.push(`<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': about }).replaceAll('<', '\\u003c')}</script>`)
  return head + tags.join('') + html.slice(end)
}

/** Every page that visitors can see, and that isn't hidden from search. */
const open = new WeakMap<Published, { site: Site; places: Place[] }>()
/** The pages that anyone may be told about. It's worked out once for each publish, because there may be hundreds. */
export function openPages(site: Site, published: Published) {
  const known = open.get(published)
  if (known?.site === site) return known.places
  const places = visiblePages(site, published).filter((place) => { try { return !seoOf(place, tidy(place.fields, published[place.id]?.content ?? {}, place.start, true)).hidden } catch { return false } })
  open.set(published, { site, places })
  return places
}
/** Every page that a visitor can open, also those that search engines are kept from. */
export function visiblePages(site: Site, published: Published) {
  const places = [...Object.keys(site.pages), ...Object.keys(published).filter((id) => id.includes('/'))].flatMap((id) => placeById(site, id, published) ?? [])
  return places.filter((place) => published[place.id] || isWrittenInCode(place))
}
export function sitemap(site: Site, published: Published, origin: string) {
  const urls = (settled(site, published).said.hidden ? [] : openPages(site, published))
    // The date is when its words last changed. A page that's written in code doesn't say, because a wrong date is worse than none.
    .map((place) => `<url><loc>${safe(new URL(place.path, origin).href)}</loc>${published[place.id] ? `<lastmod>${published[place.id]!.publishedAt}</lastmod>` : ''}</url>`)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
}
export const robots = (origin?: string) => `User-agent: *\nDisallow: /_wiblet/\nDisallow: /_plugins/\n${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}`

/** What a finished page tells search engines and share previews. */
export interface Head { title: string; description: string; address: string; picture: string; hidden: boolean }
const plain = (text: string) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll(/&#x27;|&#39;/g, "'").replaceAll('&amp;', '&').trim()

export function readHead(html: string): Head {
  const head = html.slice(0, Math.max(html.indexOf('</head>'), 0))
  const tags = [...head.matchAll(/<(?:meta|link)\b[^>]*>/gi)].map(([tag]) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name!.toLowerCase(), plain(value!)])))
  const meta = (what: string) => tags.find((one) => (one.name ?? one.property) === what)?.content ?? ''
  return {
    title: plain(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? ''),
    description: meta('description'),
    address: tags.find((one) => one.rel === 'canonical')?.href ?? '',
    picture: meta('og:image'),
    hidden: /\b(noindex|none)\b/i.test(meta('robots')),
  }
}

/** What's worth a look before publishing. None of it stops anyone. */
export function seoAdvice({ title, description, picture, hidden }: Head): { about: 'title' | 'description' | 'picture' | 'hidden'; message: string }[] {
  if (hidden) return [{ about: 'hidden', message: 'Search engines are told to leave this page out.' }]
  return [
    ...(!title ? [{ about: 'title' as const, message: 'It has no title.' }] : title.length > 60 ? [{ about: 'title' as const, message: `The title is ${title.length} characters. Search results usually cut it off after about 60.` }] : []),
    ...(!description ? [{ about: 'description' as const, message: 'It has no description, so search engines pick some words from the page themselves.' }]
      : description.length > 160 ? [{ about: 'description' as const, message: `The description is ${description.length} characters. Search results usually cut it off after about 160.` }]
      : description.length < 50 ? [{ about: 'description' as const, message: 'The description is very short. One or two full sentences give people a reason to open the page.' }] : []),
    ...(!picture ? [{ about: 'picture' as const, message: 'It has no picture, so it’s only words when someone shares it.' }] : []),
  ]
}
