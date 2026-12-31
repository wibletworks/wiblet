import { definePage, field } from 'wiblet'
import { LatestPosts } from '../blog.tsx'

export default definePage({
  title: 'Home',
  path: '/',
  // What people can change in the admin.
  fields: {
    heading: field.text({ label: 'Heading', max: 70 }),
    intro: field.longText({ label: 'Introduction', max: 320 }),
    button: field.link({ label: 'Button', optional: true }),
    photo: field.media({ label: 'Photo', optional: true }),
    steps: field.list({
      label: 'Steps',
      item: 'step',
      optional: true,
      fields: {
        title: field.text({ label: 'Title', max: 50 }),
        text: field.longText({ label: 'Text', max: 200 }),
      },
    }),
  },
  // What the page says until someone changes it.
  start: {
    heading: 'Your website is running',
    intro: 'Its design is in the code. Its words, pictures and posts are in the admin, where people and agents change them.',
    button: { label: 'How it fits together', href: '/about' },
    steps: [
      { title: 'Change some words', text: 'Open localhost:4700 and type on this page. Nobody else sees it until you publish.' },
      { title: 'Change the design', text: 'The colours are at the top of src/site.css. Save it, and this page follows.' },
      { title: 'Join the list below', text: 'It’s an example plugin. Your address shows under Subscribers in the admin.' },
    ],
  },
  component: ({ content }) => (
    <>
      <section className="opening">
        <h1>{content.heading}</h1>
        <p>{content.intro}</p>
        {content.button.href && <a className="button" href={content.button.href}>{content.button.label}</a>}
      </section>
      {content.photo && <img {...content.photo} />}
      {content.steps.length > 0 && (
        <ol className="steps">
          {content.steps.map((step, index) => <li key={index}><h2>{step.title}</h2><p>{step.text}</p></li>)}
        </ol>
      )}
      <LatestPosts />
    </>
  ),
})
