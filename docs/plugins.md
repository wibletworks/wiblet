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

Wiblet’s own plugins, [Forms](#forms), [Email](#email), [PostHog](#posthog) and [Google Search Console](#google-search-console), come with it, so there’s nothing else to install. If a plugin has a screen, it’s in the admin’s menu. Its tools are there for [agents](connecting-an-agent.md) too, with the plugin’s name in front, such as `forms_list_answers`.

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

## PostHog

This counts visits to the live website with [PostHog](https://posthog.com). It uses no cookies, and collects only which pages people open and which forms they send, never what they write.

1. In PostHog, open the project’s settings. Under **Web analytics**, turn on **cookieless tracking**. Until that’s on, PostHog drops every visit.
2. Set `POSTHOG_PROJECT_KEY` in [the website’s environment](#settings-and-secrets) to the project’s API key, which starts with `phc_`.
3. Add the plugin, with where your project is: `'eu'`, `'us'`, or the address of a PostHog that you run yourself.

```ts
import { posthog } from 'wiblet/posthog'

plugins: [posthog({ region: 'eu' })],
```

Nothing is counted on the test website, on a developer’s computer or in the admin’s preview. Someone whose browser sends Do Not Track or Global Privacy Control isn’t counted either.

### See the numbers in the admin

Set two more, and **Visitors** in the admin’s menu shows the last 30 days. Each page’s editor then shows how often that page was opened.

- `POSTHOG_PERSONAL_KEY`: a personal API key from your PostHog account, with only the permission to read queries, for only this project.
- `POSTHOG_PROJECT_ID`: the project’s number, from its settings.

The keys stay with the website. An agent can read the same numbers with `posthog_visits`.

### Collect more

Without cookies, PostHog can’t tell that someone came back on another day. Each of these is off until the code turns it on, whatever the settings in PostHog say:

- **`cookies: 'ask'`** asks each visitor, with a small question at the bottom of the page. Whoever says no is still counted, without cookies, and the question says so. Change its words with `question`, and put `data-posthog-ask` on a link or button, such as one in the footer, so people can change their answer.
- **`clicks: true`** also collects what people click.
- **`recordings: true`** also records visits of the people who said yes. What they type is always hidden. It needs `cookies: 'ask'`, and recordings turned on in PostHog.

Say on the website’s privacy page what you collect. What the law asks for depends on where you and your visitors are, so check that yourself.

## Google Search Console

This adds what Google knows about the website to the admin’s **SEO** screens:

- **Google**, a tab under SEO: clicks from Google, how often it was shown and where, the searches people used, pages gaining and losing visitors, pages that are shown often and seldom opened, searches that are close to the first page, and searches that two pages compete for.
- **In Google**, inside that tab: whether Google shows each page, and why not.
- **On Google**, beside each page in the editor: the searches that find that page.

Search Console is free. Wiblet’s other SEO tools work the same without it. It takes about ten minutes to set up, once, and Wiblet only ever asks Google for permission to look.

1. Add the website to [Search Console](https://search.google.com/search-console) if it isn’t there, and prove that it’s yours the way Google asks.
2. In [Google Cloud](https://console.cloud.google.com), make a project, find **Google Search Console API** and turn it on.
3. In that project, make a **service account**. It needs no roles. Under its **Keys**, add a new key of the kind **JSON**. A file downloads.
4. In Search Console, open the website’s property, then **Settings** and **Users and permissions**. Add the service account’s address, which ends in `iam.gserviceaccount.com`, as a **Restricted** user. If **In Google** later says that the key isn’t allowed, change it to **Full**.
5. Turn the file into one line, and put that in [the website’s environment](#settings-and-secrets) as `GOOGLE_SEARCH_KEY`. Then delete the file, because anyone who has it can read your numbers.

```sh
base64 < the-key-file.json | tr -d '\n'
```

6. Add the plugin:

```ts
import { searchConsole } from 'wiblet/search-console'

plugins: [searchConsole()],
```

**If Search Console says “email not found” in step 4,** wait a few hours and try again. Since April 2026, Google can take a while to recognise a new service account.

It finds the property from the website’s address. If you have more than one and it picks the wrong one, name it: `searchConsole({ property: 'sc-domain:example.com' })`.

Google’s numbers are two or three days behind, and it leaves out rare searches to protect people’s privacy. It also allows about 2,000 questions a day about whether it has a page, so Wiblet asks about each page once a week, or when you press **Ask Google again**.

Agents get the same with `google_search_overview`, `google_search_page`, `google_search_index` and `google_search_check_index`.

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
