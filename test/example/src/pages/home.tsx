import { definePage, field, useEntry } from 'wiblet'
import { PostRow, posts } from '../posts.tsx'
import editor from './editor.jpg'

export default definePage({
  title: 'Home',
  path: '/',
  fields: {
    heading: field.text({ label: 'Heading', help: 'The first thing people read.', max: 70 }),
    intro: field.longText({ label: 'Introduction', help: 'Two or three sentences under the heading.', max: 320 }),
    start: field.link({ label: 'Main link', help: 'The one thing you most want people to open.' }),
    picture: field.media({ label: 'Picture', help: 'A wide one works best.', optional: true }),
    guides: field.list({
      label: 'Guides',
      help: 'Shown in this order.',
      item: 'guide',
      fields: {
        title: field.text({ label: 'Title', max: 50 }),
        summary: field.longText({ label: 'What it helps with', max: 160 }),
        link: field.link({ label: 'Link' }),
      },
    }),
    featured: field.entry({ label: 'Featured post', help: 'Shown under the guides. Choose None to leave it out.', from: posts, optional: true }),
    note: field.longText({ label: 'Note at the end', help: 'Leave it empty to hide it.', optional: true, max: 240 }),
  },
  start: {
    heading: 'Build the website in React. Run it from Wiblet.',
    intro: 'Your pages and templates stay in code. Everyone else gets a clear form for the words, and an agent can do anything they can.',
    start: { label: 'Build a website', href: '/guides/building-a-website' },
    picture: { src: editor, alt: 'The Wiblet editor, with the page in the middle being typed on and its form on the right' },
    guides: [
      { title: 'Using the admin', summary: 'Edit a page, preview it, publish it and go back to an earlier version.', link: { label: 'Read about the admin', href: '/guides/using-the-admin' } },
      { title: 'Building a website', summary: 'Make a page in React and choose what people can edit.', link: { label: 'Read about building', href: '/guides/building-a-website' } },
      { title: 'Connecting an agent', summary: 'Give an agent the same controls as the admin, over MCP.', link: { label: 'Read about agents', href: '/guides/connecting-an-agent' } },
    ],
    featured: '',
    note: 'Wiblet is still small. The guides cover only what works today.',
  },
  component: function Home({ content }) {
    const featured = useEntry(posts, content.featured)
    return (
      <>
        <section className="opening">
          <h1>{content.heading}</h1>
          <div>
            <p>{content.intro}</p>
            <a className="button" href={content.start.href}>{content.start.label}</a>
          </div>
        </section>
        {content.picture && <img className="wide" {...content.picture} sizes="(min-width: 1120px) 1056px, 100vw" />}
        <ul className="rows">
          {content.guides.map((guide, index) => (
            <li key={index}>
              <h2>{guide.title}</h2>
              <p>{guide.summary}</p>
              <a href={guide.link.href}>{guide.link.label}</a>
            </li>
          ))}
        </ul>
        {featured && <section className="featured"><h2>From the blog</h2><ul className="rows"><PostRow post={featured} /></ul></section>}
        {content.note && <p className="note">{content.note}</p>}
      </>
    )
  },
})
