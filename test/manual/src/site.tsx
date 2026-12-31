// A small website for tests whose entries are under each other: in one collection their addresses are too, and in the other they stay side by side.
import { defineCollection, definePage, defineSite, field, useParents, useTree, type Branch, type Collection } from 'wiblet'

const fields = { title: field.text({ label: 'Title' }), about: field.longText({ label: 'About', optional: true }) }
export const services = defineCollection({
  title: 'Services', item: 'service', path: '/services', nested: true, fields, titledBy: 'title',
  component: ({ content, entry }) => <main><nav>{useParents(services, entry).map((one) => <a key={one.id} href={one.path}>{one.content.title}</a>)}</nav><h1>{content.title}</h1><p>{content.about}</p></main>,
})
export const guides = defineCollection({
  title: 'Guides', item: 'guide', path: '/guides', nested: 'flat', fields, titledBy: 'title',
  component: ({ content }) => <h1>{content.title}</h1>,
})

const Menu = ({ of }: { of: Branch<{ title: string }>[] }) => <>{of.map(({ id, path, content, children }) => <li key={id}><a href={path}>{content.title}</a>{children.length > 0 && <ul><Menu of={children} /></ul>}</li>)}</>
const All = ({ of }: { of: Collection<typeof fields> }) => <ul id={of.path.slice(1)}><Menu of={useTree(of)} /></ul>

export default defineSite({
  name: 'Manual',
  layout: ({ title, children }) => <html lang="en"><head><title>{title}</title></head><body>{children}</body></html>,
  pages: { home: definePage({ title: 'Home', path: '/', component: () => <><All of={services} /><All of={guides} /></> }) },
  collections: { services, guides },
  api: { services: 'anyone' },
})
