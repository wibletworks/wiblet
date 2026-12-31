// Two forms, which test/settings.test.ts adds to the website beside this. They need a database, and the rest doesn't.
import { definePage } from 'wiblet'
import { defineForm, Form, forms } from 'wiblet/forms'

const hire = defineForm({
  title: 'Hire us',
  fields: {
    name: { kind: 'text', label: 'Your name' },
    what: { kind: 'choice', label: 'What for?', options: ['A move', 'A clear-out'] },
    news: { kind: 'tick', label: 'Send me news', optional: true },
  },
})
export const contact = definePage({ title: 'Contact', path: '/contact', component: () => <main><h1>Hire us</h1><Form form={hire} /></main> })
/** No page has this one. */
const later = defineForm({ title: 'Later', fields: { when: { kind: 'text', label: 'When?' } } })

export const plugins = [forms({ forms: { hire, later } })]
