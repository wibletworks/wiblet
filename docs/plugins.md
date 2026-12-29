# Plugins

A plugin adds something to a website that Wiblet’s core doesn’t have, such as forms. You choose each one in the website’s code, and it goes live the same way as the rest of the code: through [test first](deploying.md).

- **A plugin runs with the website, never in the admin.** The admin asks the website what a plugin has to show, and draws it. A plugin can’t reach the admin’s keys, its people or its drafts.
- **A page loads nothing from a plugin that it doesn’t use.** Forms work without any JavaScript.
- **Nobody can install one from the admin.** So nobody who gets into the admin can add code to the website.

Wiblet doesn’t lock a plugin away from the rest of the website’s code. **Add only ones you’d trust as much as your own code.**

## Add a plugin

Put it in `plugins` in `src/site.tsx`:

```tsx
import { forms } from 'wiblet/forms'
import { contact } from './contact.ts'

export default defineSite({
  // …
  plugins: [forms({ forms: { contact } })],
})
```

Wiblet’s own plugins, [Forms](#forms) and [Email](#email), come with it, so there’s nothing else to install. If a plugin has a screen, it’s in the admin’s menu. Its tools are there for [agents](connecting-an-agent.md) too, with the plugin’s name in front, such as `forms_list_answers`.

If a plugin needs another one that isn’t there, the build stops and says what to add.

### Settings and secrets

A plugin that needs a secret, such as a key for sending email, reads it from the website’s environment. **Never put one in the code or in the content.**

| Where the website runs | Where the setting goes |
| --- | --- |
| On your computer | A file called `.env` in the website’s folder, which git leaves out |
| With Wiblet’s `compose.yaml` | A file called `website.env` beside it, which git leaves out too |
| Anywhere else | The environment of the website, not the admin’s |

Write each on a line of its own, such as `RESEND_API_KEY=…`, and start the website again. The admin says which settings are missing, and never what they are.

**The test website gets none of them.** So it can’t email anyone or count its visits as real ones.

## Forms

Write a form in the code, and put it on a page:

```tsx
// src/contact.ts
import { defineForm } from 'wiblet/forms'

export const contact = defineForm({
  title: 'Contact',
  fields: {
    name: { kind: 'text', label: 'Your name', autoComplete: 'name' },
    email: { kind: 'email', label: 'Your email address' },
    about: { kind: 'choice', label: 'What’s it about?', options: ['A booking', 'Something else'] },
    message: { kind: 'longText', label: 'Message' },
    news: { kind: 'tick', label: 'Send me news now and then', optional: true },
  },
  button: 'Send it',
  thanks: 'Thank you. We’ll write back within two days.',
})
```

```tsx
import { Form } from 'wiblet/forms'

<Form form={contact} />
```

- **The kinds** are `text`, `email`, `phone`, `longText`, `choice` and `tick`. Each has to be filled in unless it’s `optional`. Each can have `help`, and the ones that hold words can have `max`.
- **The name in `forms({ forms: { contact } })`** ties the form to its answers. Keep it.
- **To style it,** use plain CSS. It’s a `form` with a `div` for each field. `data-problem` marks what’s wrong with one, and `data-form="sent"` marks the thanks.
- **To lay it out yourself,** `useForm(contact)` gives everything that `<Form>` uses.

### What visitors send

It’s kept with the website, in `plugins/forms.db` in its data folder. It stays through new builds, and through going back to an older one. **Back that folder up.** It’s the only place these are.

In the admin, **Forms** lists the answers. Open one to read all of it, delete it, or say whether it’s spam. **Download as a spreadsheet** gives a CSV file.

- **Spam:** what a machine probably sent goes in its own list, so nothing real is lost. A form also stops for a moment if more than 30 arrive in a minute.
- **Deleting old ones:** `forms({ forms, keepDays: 180 })` does that by itself. Without it, they stay until someone deletes them.
- **They’re personal.** Anyone who can sign in to the admin can read them. An agent that was only let in to look can’t.
- **On the test website and on your own computer,** answers stay there, apart from the real ones. The admin shows the ones from the live website.

Forms can’t take files yet.

### Get an email about each one

Say who gets it, and add [Email](#email):

```tsx
export const contact = defineForm({
  // …
  notify: 'office@example.com',   // or a list of addresses
})
```

An answer to that email goes to whoever filled in the form, if the form asks for their address. If an email can’t be sent, the answer is still kept, and **Forms** says why and can send it again.

## Email

This sends email for other plugins, through [Resend](https://resend.com).

1. In Resend, add the domain that you’ll send from, and add the DNS records that it shows to your domain. Wait until Resend says it’s **verified**. Until then it only sends to your own address.
2. Make an API key there that can only send, and only for that domain.
3. Set `RESEND_API_KEY` to it, [where the website finds its settings](#settings-and-secrets).
4. Add the plugin:

```tsx
import { email } from 'wiblet/email'

plugins: [forms({ forms: { contact } }), email({ from: 'The Harbour <hello@example.com>' })],
```

**Email** in the admin’s menu can send a test. It also lists what was sent in the last 90 days and why something didn’t go. It doesn’t keep what an email said.

- **Nothing is sent from the test website.** On your own computer, it’s only sent if you put a key in `.env`.
- **It isn’t for newsletters.** It sends one plain email at a time, when something on the website asks for it.

## Write your own

A plugin is an object. Yours can live in the website’s own code, or in a package that you add at a fixed version.

```tsx
import { definePlugin, defineSite } from 'wiblet'

const hello = definePlugin({
  name: 'hello',
  title: 'Hello',
  settings: { HELLO_KEY: { label: 'the key from hello.example' } },
  // Its own addresses: /_plugins/hello/wave
  routes: { wave: (request, { settings }) => new Response(settings.HELLO_KEY ? 'Hello' : 'Not set up') },
  screens: { menu: () => [{ kind: 'text', text: 'Hello from the website.' }] },
})
```

These are all the ways in:

| | What it does |
| --- | --- |
| `routes` | Answers visitors at `/_plugins/<name>/…`, on the server. `context.page` draws a page again, with something for your own components to show through `useVisit` |
| `everyPage` | Adds elements to the end of every page’s head or body, such as a script |
| `on` | Hears about something on the website, such as `form_sent` |
| `screens` | Shows something in the admin: in the `menu`, as a tab under `seo`, or on a `page`’s form. It gives data, such as a table, and the admin draws it |
| `tools` | Does something for people and agents. `level` says how far an agent has to be let in |
| `offers`, `uses`, `needs` | Lets plugins work together. See below |

Each gets a `context` with its own SQLite `database`, the `settings` that it named, and nothing else of Wiblet’s. A new build and the one before it use the same database, so only ever add tables and columns.

It can also export React components, and collections that people add to `collections` in their own code.

### Use what another plugin does

A plugin asks for the thing, not for the plugin that does it:

```tsx
import { offer, sendsEmail } from 'wiblet'

uses: [sendsEmail],                        // works without it
needs: [sendsEmail],                       // the build stops without it

const email = context.use(sendsEmail)
if (email && !email.trouble()) await email.send({ to, subject, text })
```

Any plugin can do the sending, with `offers: [offer(sendsEmail, (context) => ({ … }))]`. Make a kind of your own with `defineService`. Two plugins that offer the same thing, or that need each other in a circle, stop the build.
