import { defineCollection, definePage, field, useEntries, type Entry, type ContentOf } from 'wiblet'

const fields = {
  title: field.text({ label: 'Title', max: 80 }),
  summary: field.longText({ label: 'Summary', help: 'Shown wherever the post is listed.', max: 200 }),
  picture: field.media({ label: 'Picture', help: 'Shown above the post.', optional: true }),
  body: field.longText({ label: 'Post', help: 'Leave an empty line between paragraphs.' }),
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
      {content.body.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    </article>
  ),
})

/** A post as it's shown in a list. It only ever has published words in it. */
export const PostRow = ({ post }: { post: Entry<ContentOf<typeof fields>> }) => (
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
  component: function Blog() {
    const all = useEntries(posts)
    return (
      <div className="blog">
        <h1>Blog</h1>
        {all.length ? <ul className="rows">{all.map((post) => <PostRow key={post.id} post={post} />)}</ul> : <p>There are no posts yet.</p>}
      </div>
    )
  },
})
