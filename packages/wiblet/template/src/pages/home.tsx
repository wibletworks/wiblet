import { definePage, field } from 'wiblet'
import { LatestPosts } from '../blog.tsx'

export default definePage({
  title: 'Home',
  path: '/',
  // What people can change in the admin.
  fields: {
    heading: field.text({ label: 'Heading', help: 'The first thing people read.', max: 70 }),
    intro: field.longText({ label: 'Introduction', help: 'Search engines show this too.', max: 320 }),
    button: field.link({ label: 'Button', help: 'Where most people should go next. Leave it empty to hide it.', optional: true }),
    photo: field.media({ label: 'Photo', optional: true }),
    offers: field.list({
      label: 'What you do',
      item: 'thing',
      optional: true,
      fields: {
        title: field.text({ label: 'Title', max: 50 }),
        text: field.longText({ label: 'Text', max: 200 }),
      },
    }),
  },
  // What people can choose about how it looks. It’s under Settings, beside the form.
  options: {
    posts: field.number({ label: 'Newest posts to show', min: 0, max: 12, whole: true }),
  },
  // What the page says until someone changes it.
  start: {
    heading: 'Your website is running',
    intro: 'Say here what you do and who it’s for, in two or three sentences. Open this page in the admin and type right over these words.',
    button: { label: 'Say hello', href: '/contact' },
    offers: [
      { title: 'One thing you do', text: 'A sentence about it. Visitors see nothing on this page until someone publishes it.' },
      { title: 'Another one', text: 'Add as many of these as you need, or take them all out.' },
      { title: 'And one more', text: 'People and agents can do that without changing the code.' },
    ],
    posts: 3,
  },
  component: ({ content, options }) => (
    <>
      <section className="opening">
        <h1>{content.heading}</h1>
        <p>{content.intro}</p>
        {content.button.href && <a className="button" href={content.button.href}>{content.button.label}</a>}
      </section>
      {content.photo && <img {...content.photo} />}
      {content.offers.length > 0 && (
        <ul className="offers">
          {content.offers.map((offer, index) => <li key={index}><h2>{offer.title}</h2><p>{offer.text}</p></li>)}
        </ul>
      )}
      <LatestPosts most={options.posts ?? 0} />
    </>
  ),
})
