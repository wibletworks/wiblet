import { definePage, field, RichText } from 'wiblet'

export default definePage({
  title: 'About',
  path: '/about',
  fields: {
    heading: field.text({ label: 'Heading', max: 70 }),
    body: field.richText({ label: 'Words' }),
  },
  start: {
    heading: 'How it fits together',
    body: `Developers own the code and everyone else owns the content, so neither has to wait for the other.

## What lives in the code

- What each page looks like, and which parts of it people can change
- The template for a post
- What the contact form asks
- Plugins, which add things that a page can’t do by itself

## What lives in the admin

- The words and pictures on every page
- The posts
- What visitors send

This page is rich text. Change it in the admin, or start again from an empty one.`,
  },
  component: ({ content }) => (
    <article>
      <h1>{content.heading}</h1>
      <RichText content={content.body} className="prose" />
    </article>
  ),
})
