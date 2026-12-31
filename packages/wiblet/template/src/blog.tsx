// The blog: a collection, whose posts people write in the admin, and the page that lists them.
import { defineCollection, definePage, field, RichText, useEntries, type EntryOf } from 'wiblet'

export const posts = defineCollection({
  title: 'Posts',
  item: 'post',
  path: '/blog',
  fields: {
    title: field.text({ label: 'Title', max: 80 }),
    summary: field.longText({ label: 'Summary', help: 'Shown wherever the post is listed.', max: 200 }),
    picture: field.media({ label: 'Picture', optional: true }),
    body: field.richText({ label: 'Post' }),
  },
  titledBy: 'title',
  component: ({ content, entry }) => (
    <article>
      <Day at={entry.firstPublishedAt} />
      <h1>{content.title}</h1>
      <p className="summary">{content.summary}</p>
      {content.picture && <img {...content.picture} />}
      <RichText content={content.body} className="prose" />
    </article>
  ),
})

export const blog = definePage({
  title: 'Blog',
  path: '/blog',
  fields: { heading: field.text({ label: 'Heading', max: 70 }) },
  start: { heading: 'Blog' },
  component: function Blog({ content }) {
    const all = useEntries(posts)
    return (
      <>
        <h1>{content.heading}</h1>
        {all.length ? <PostList all={all} /> : <p>There are no posts yet.</p>}
      </>
    )
  },
})

/** The newest ones, for the home page. It shows nothing while there are none. */
export function LatestPosts({ most }: { most: number }) {
  const latest = useEntries(posts).slice(0, most)
  return latest.length > 0 && <section><h2>From the blog</h2><PostList all={latest} /></section>
}

const PostList = ({ all }: { all: EntryOf<typeof posts>[] }) => (
  <ul className="posts">
    {all.map(({ id, path, content, firstPublishedAt }) => (
      <li key={id}><Day at={firstPublishedAt} /><h3><a href={path}>{content.title}</a></h3><p>{content.summary}</p></li>
    ))}
  </ul>
)

/** The day a post went live, as people write it where the website is from. A draft has none yet. */
const Day = ({ at }: { at: string | undefined }) => at && <time dateTime={at}>{new Date(at).toLocaleDateString('en-AU', { dateStyle: 'long', timeZone: 'Australia/Sydney' })}</time>
