// A small website for tests, with fields that the docs website has no use for.
import { defineCollection, definePage, defineSite, field, showDate, useEntries } from 'wiblet'
import { defineForm, forms } from 'wiblet/forms'

export const gigs = defineCollection({
  title: 'Gigs',
  item: 'gig',
  path: '/gigs',
  fields: {
    title: field.text({ label: 'Title' }),
    day: field.date({ label: 'Day', help: 'The day the doors open.' }),
    price: field.number({ label: 'Price', min: 0, max: 500 }),
    size: field.choice({ label: 'Size', options: { small: 'Small room', large: 'Main room' } }),
    mood: field.choice({ label: 'Mood', options: { loud: 'Loud', quiet: 'Quiet' }, optional: true }),
    breaks: field.list({ label: 'Breaks', item: 'break', optional: true, fields: { minutes: field.number({ label: 'Minutes', whole: true }), after: field.choice({ label: 'After', options: { first: 'The first half', second: 'The second half' } }) } }),
  },
  titledBy: 'title',
  start: { price: 25 },
  component: ({ content }) => (
    <main className={content.size}>
      <h1>{content.title}</h1>
      {content.day && <p id="day"><time dateTime={content.day}>{showDate(content.day, 'en-AU')}</time></p>}
      <p id="price">{content.price === undefined ? 'No price yet' : content.price === 0 ? 'Free' : `$${content.price.toFixed(2)}`}</p>
      <p id="mood">{{ loud: 'Bring earplugs', quiet: 'Seated' }[content.mood ?? 'quiet']}</p>
      <p id="breaks">{content.breaks.reduce((all, { minutes = 0 }) => all + minutes, 0)} minutes of breaks</p>
    </main>
  ),
})

export default defineSite({
  name: 'Gigs',
  layout: ({ title, children }) => <html lang="en"><head><title>{title}</title></head><body>{children}</body></html>,
  pages: {
    home: definePage({ title: 'Home', path: '/', component: () => <ul>{useEntries(gigs).toSorted((a, b) => (a.content.day ?? '').localeCompare(b.content.day ?? '')).map((gig) => <li key={gig.id}>{gig.content.title}</li>)}</ul> }),
  },
  collections: { gigs },
  plugins: [forms({ forms: {
    hire: defineForm({ title: 'Hire the room', fields: { name: { kind: 'text', label: 'Name' } }, notify: 'office@gigs.example' }),
    play: defineForm({ title: 'Play here', fields: { name: { kind: 'text', label: 'Name' } }, notify: 'bookings@gigs.example' }),
  } })],
})
