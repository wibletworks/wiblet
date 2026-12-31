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
    body: `We’re a small team, and we like what we do.

## How we work

- We listen first
- We say what we **can’t** do, too
- We finish what we start

> The best part is when someone comes back.`,
  },
  component: ({ content }) => (
    <article>
      <h1>{content.heading}</h1>
      <RichText content={content.body} className="prose" />
    </article>
  ),
})
