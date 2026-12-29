import { definePage, field } from 'wiblet'

export default definePage({
  title: 'Home',
  path: '/',
  fields: {
    heading: field.text({ label: 'Heading', help: 'The first thing people read.', max: 70 }),
    intro: field.longText({ label: 'Introduction', help: 'Two or three sentences under the heading.', max: 320 }),
    start: field.link({ label: 'Main link', help: 'The one thing you most want people to open.' }),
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
    note: field.longText({ label: 'Note at the end', help: 'Leave it empty to hide it.', optional: true, max: 240 }),
  },
  start: {
    heading: 'Build the website in React. Run it from Wiblet.',
    intro: 'Your pages and templates stay in code. Everyone else gets a clear form for the words, and an agent can do anything they can.',
    start: { label: 'Build a website', href: '/guides/building-a-website' },
    guides: [
      { title: 'Using the admin', summary: 'Edit a page, preview it, publish it and go back to an earlier version.', link: { label: 'Read about the admin', href: '/guides/using-the-admin' } },
      { title: 'Building a website', summary: 'Make a page in React and choose what people can edit.', link: { label: 'Read about building', href: '/guides/building-a-website' } },
      { title: 'Connecting an agent', summary: 'Give an agent the same controls as the admin, over MCP.', link: { label: 'Read about agents', href: '/guides/connecting-an-agent' } },
    ],
    note: 'Wiblet is at its first piece. The guides cover only what works today.',
  },
  component: ({ content }) => (
    <>
      <section className="opening">
        <h1>{content.heading}</h1>
        <div>
          <p>{content.intro}</p>
          <a className="button" href={content.start.href}>{content.start.label}</a>
        </div>
      </section>
      <ul className="guides">
        {content.guides.map((guide, index) => (
          <li key={index}>
            <h2>{guide.title}</h2>
            <p>{guide.summary}</p>
            <a href={guide.link.href}>{guide.link.label}</a>
          </li>
        ))}
      </ul>
      {content.note && <p className="note">{content.note}</p>}
    </>
  ),
})
