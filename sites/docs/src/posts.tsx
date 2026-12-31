import { defineCollection, definePage, field, RichText, useEntries, type EntryOf } from 'wiblet'

const fields = {
  title: field.text({ label: 'Title', max: 80 }),
  summary: field.longText({ label: 'Summary', help: 'Shown wherever the post is listed.', max: 200 }),
  picture: field.media({ label: 'Picture', help: 'Shown above the post.', optional: true }),
  body: field.richText({ label: 'Post' }),
}

const day = (time: string) => new Date(time).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Sydney' })

export const posts = defineCollection({
  title: 'Blog posts',
  item: 'post',
  path: '/blog',
  fields,
  titledBy: 'title',
  component: ({ content, entry }) => (
    <article>
      <h1>{content.title}</h1>
      <p className="date">{entry.firstPublishedAt ? day(entry.firstPublishedAt) : 'Not published'}</p>
      <p className="summary">{content.summary}</p>
      {content.picture && <img {...content.picture} />}
      <RichText content={content.body} className="prose" />
    </article>
  ),
})

/** A post as it's shown in a list. It only ever has published words in it. */
export const PostRow = ({ post }: { post: EntryOf<typeof posts> }) => (
  <li>
    <h2><a href={post.path}>{post.content.title}</a></h2>
    <p>{post.content.summary}</p>
    <time dateTime={post.firstPublishedAt}>{day(post.firstPublishedAt!)}</time>
  </li>
)

export const blog = definePage({
  title: 'Blog',
  path: '/blog',
  source: 'sites/docs/src/posts.tsx',
  seo: { description: 'What’s new in Wiblet, and how its own website is made with it.' },
  options: {
    heading: field.text({ label: 'Heading' }),
    empty: field.text({ label: 'With no posts' }),
  },
  start: { heading: 'Blog', empty: 'There are no posts yet.' },
  component: function Blog({ options }) {
    const all = useEntries(posts)
    return (
      <div className="blog">
        <h1>{options.heading}</h1>
        {all.length ? <ul className="rows">{all.map((post) => <PostRow key={post.id} post={post} />)}</ul> : <p>{options.empty}</p>}
      </div>
    )
  },
})
