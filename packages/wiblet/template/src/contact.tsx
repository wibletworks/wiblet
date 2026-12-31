// The contact page and its form. What people send is under Forms in the admin.
import { definePage, field } from 'wiblet'
import { defineForm, Form } from 'wiblet/forms'

export const contactForm = defineForm({
  title: 'Contact',
  fields: {
    name: { kind: 'text', label: 'Your name', autoComplete: 'name' },
    email: { kind: 'email', label: 'Your email address' },
    message: { kind: 'longText', label: 'Message' },
  },
  button: 'Send it',
  thanks: 'Thank you. We’ll write back soon.',
})

export const contact = definePage({
  title: 'Contact',
  path: '/contact',
  fields: {
    heading: field.text({ label: 'Heading', max: 70 }),
    intro: field.longText({ label: 'Introduction', max: 320, optional: true }),
  },
  start: { heading: 'Get in touch', intro: 'What you send is only kept on this computer while you’re building. You’ll find it under Forms in the admin.' },
  component: ({ content }) => (
    <>
      <h1>{content.heading}</h1>
      <p>{content.intro}</p>
      <Form form={contactForm} />
    </>
  ),
})
