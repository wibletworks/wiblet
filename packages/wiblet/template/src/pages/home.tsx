import { definePage, field } from 'wiblet'

export default definePage({
  title: 'Home',
  path: '/',
  // What people can change in the admin.
  fields: {
    heading: field.text({ label: 'Heading', max: 70 }),
    intro: field.longText({ label: 'Introduction', max: 320 }),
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
    intro: 'This is the first page. Its design is in src/pages/home.tsx, and its words can be changed in Wiblet.',
    steps: [
      { title: 'Change the design', text: 'Open src/pages/home.tsx, change something and save it. This page follows.' },
      { title: 'Give people something to edit', text: 'Add a field to the page. Wiblet makes the form for it.' },
      { title: 'Add a page', text: 'Copy home.tsx, give it another path, and add it to pages in src/site.tsx.' },
    ],
  },
  component: ({ content }) => (
    <>
      <h1>{content.heading}</h1>
      <p className="intro">{content.intro}</p>
      {content.photo && <img {...content.photo} />}
      <ol className="steps">
        {content.steps.map((step, index) => (
          <li key={index}>
            <h2>{step.title}</h2>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
    </>
  ),
})
