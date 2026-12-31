// A small website whose pages have every kind of option, for test/settings.test.ts.
import { defineCollection, definePage, defineSite, field, useAddress, useEntries, type Page } from 'wiblet'

const COLOURS = { ink: { label: 'Ink', value: '#1c1c1f' }, sea: { label: 'Sea', value: '#246a73' } }

/** Its words are in the code, and nobody has to publish it. */
const about: Page = definePage({
  title: 'About', path: '/about',
  options: {
    wide: field.toggle({ label: 'Use the whole width' }),
    side: field.choice({ label: 'Picture on', options: { left: 'The left', right: 'The right' } }),
    tone: field.colour({ label: 'Colour of the band', from: COLOURS }),
    columns: field.number({ label: 'Columns', min: 1, max: 4, whole: true }),
    banner: field.text({ label: 'Line at the top', optional: true }),
  },
  start: { columns: 2, tone: 'sea' },
  component: ({ options }) => <main data-wide={options.wide} data-side={options.side} data-tone={options.tone} data-columns={options.columns}>{options.banner && <p className="banner">{options.banner}</p>}<h1>Who we are</h1><p>Two people and a van.</p></main>,
})

const posts = defineCollection({
  title: 'Posts', item: 'post', path: '/news', titledBy: 'title',
  fields: { title: field.text({ label: 'Title' }), body: field.longText({ label: 'Words', optional: true }) },
  options: { big: field.toggle({ label: 'Show it large in the list' }) },
  start: { big: true },
  component: ({ content, options }) => <article data-big={options.big}><h1>{content.title}</h1></article>,
})

const home = definePage({
  title: 'Home', path: '/',
  fields: { heading: field.text({ label: 'Heading' }) },
  options: { news: field.toggle({ label: 'Show the news' }) },
  start: { heading: 'Welcome', news: true },
  component: function Home({ content, options }) {
    const entries = useEntries(posts)
    return <main><h1>{content.heading}</h1><a id="about" href={useAddress(about)}>About us</a>{options.news && <ul id="news">{entries.map((one) => <li key={one.id} data-big={one.options.big}>{one.content.title}</li>)}</ul>}</main>
  },
})
/** The code keeps this one out of search until someone says otherwise. */
const terms = definePage({ title: 'Terms', path: '/terms', seo: { hidden: true }, component: () => <h1>The small print</h1> })

export default defineSite({
  name: 'Two people',
  layout: ({ title, children }) => <html lang="en"><head><title>{`${title} | Two people`}</title></head><body>{children}</body></html>,
  pages: { home, about, terms },
  collections: { posts },
  api: { pages: 'anyone', posts: 'anyone' },
})
