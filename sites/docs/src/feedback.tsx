import { defineForm, Form } from 'wiblet/forms'

export const feedback = defineForm({
  title: 'Feedback on the guides',
  fields: {
    words: { kind: 'longText', label: 'What’s missing, or wrong?', max: 4000 },
    email: { kind: 'email', label: 'Your email address', help: 'Only if you’d like an answer.', optional: true },
  },
  thanks: 'Thank you. Whoever looks after these guides will read it.',
})

export const Feedback = ({ ask }: { ask: string }) => (
  <details className="feedback">
    <summary>{ask}</summary>
    <Form form={feedback} />
  </details>
)
