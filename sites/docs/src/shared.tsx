// What every page has. People change it in the admin, under Settings, Website, and this is only what it says until they do.
import { defineShared, field } from 'wiblet'

export const shared = defineShared({
  fields: {
    menu: field.list({ label: 'Menu', help: 'A link to /guides opens the first guide.', item: 'link', fields: { link: field.link({ label: 'Link' }) } }),
    beside: field.text({ label: 'Word beside the logo', optional: true, max: 20 }),
    search: field.text({ label: 'In the search box', max: 40 }),
    footer: field.longText({ label: 'Words at the foot of each page', optional: true }),
    missing: field.text({ label: 'Heading of a missing page', max: 70 }),
    missing_words: field.longText({ label: 'What a missing page says', optional: true }),
    missing_link: field.link({ label: 'Where a missing page leads', optional: true }),
  },
  start: {
    menu: [{ link: { label: 'Guides', href: '/guides' } }, { link: { label: 'Blog', href: '/blog' } }],
    beside: 'Docs',
    search: 'Search the guides',
    footer: 'These guides describe what Wiblet does today. They’re written and published in Wiblet.',
    missing: 'There’s no page at this address',
    missing_words: 'It may have moved.',
    missing_link: { label: 'Go to the start of the docs', href: '/' },
  },
})
