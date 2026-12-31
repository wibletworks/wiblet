import { definePage, field, RichText } from 'wiblet'

export default definePage({
  title: 'About',
  path: '/about',
  fields: {
    heading: field.text({ label: 'Heading', max: 70 }),
    body: field.richText({ label: 'Words' }),
  },
  start: {
    heading: 'About us',
    body: `Say who you are and how you started. Write it the way you’d tell someone at the door.

## Give each part a heading

- Lists are good for things that go together
- **Bold** is good for the one thing to remember

> Something that someone said about you goes well in a quote.`,
  },
  component: ({ content }) => (
    <article>
      <h1>{content.heading}</h1>
      <RichText content={content.body} className="prose" />
    </article>
  ),
})
