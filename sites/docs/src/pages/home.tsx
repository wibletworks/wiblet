import { definePage, field, useEntry } from 'wiblet'
import { AllGuides } from '../guides.tsx'
import { Art } from '../look.tsx'
import { PostRow, posts } from '../posts.tsx'

export default definePage({
  title: 'Home',
  path: '/',
  fields: {
    heading: field.text({ label: 'Heading', help: 'The first thing people read.', max: 70 }),
    intro: field.longText({ label: 'Introduction', help: 'Two or three sentences under the heading.', max: 320 }),
    start: field.link({ label: 'Main link', help: 'The one thing you most want people to open.' }),
    picture: field.media({ label: 'Picture', help: 'A wide one, above the guides.', optional: true }),
    featured: field.entry({ label: 'Featured post', help: 'Shown under the guides. Choose None to leave it out.', from: posts, optional: true }),
    note: field.longText({ label: 'Note at the end', help: 'Leave it empty to hide it.', optional: true, max: 240 }),
  },
  options: { over: field.text({ label: 'Heading over the featured post' }) },
  start: {
    over: 'From the blog',
    heading: 'Build the website in React. Run it from Wiblet.',
    intro: 'Your pages and templates stay in code. Everyone else gets a clear form for the words, and an agent can do anything they can.',
    start: { label: 'Build a website', href: '/guides/building-a-website' },
    featured: '',
    note: 'Wiblet is still small. The guides cover only what works today.',
  },
  component: function Home({ content, options }) {
    const featured = useEntry(posts, content.featured)
    return (
      <>
        <section className="opening">
          <div>
            <h1>{content.heading}</h1>
            <p>{content.intro}</p>
            <a className="button" href={content.start.href}>{content.start.label}</a>
          </div>
          <Art name="compositor" size={520} />
        </section>
        {content.picture && <img className="wide" {...content.picture} sizes="(min-width: 1240px) 1176px, 100vw" />}
        <div id="guides"><AllGuides /></div>
        {featured && <section className="featured"><h2>{options.over}</h2><ul className="rows"><PostRow post={featured} /></ul></section>}
        {content.note && <p className="note">{content.note}</p>}
      </>
    )
  },
})
