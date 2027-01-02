# Plugins

A plugin adds something to a website that Wiblet’s core doesn’t have, such as forms. You choose each one in the website’s code, and it goes live the same way as the rest of the code: through [the draft website first](deploying.md).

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

Wiblet’s own plugins, [Forms](#forms), [Email](#email), [PostHog](#posthog) and [Google Search Console](#google-search-console), come with it, so there’s nothing else to install. If a plugin has a screen, it’s in the admin’s menu. **Settings**, **Plugins** lists what the website has, whether anything is missing, and the ones of Wiblet’s own that it could have. Its tools are there for [agents](connecting-an-agent.md) and in [the API](using-the-api.md) too, with the plugin’s name in front, such as `forms_list_answers`.

On a server, a plugin works on the draft website and in the admin as soon as Wiblet has brought its code in. [Try it there](#try-a-plugin-before-its-live) before visitors get it.

If a plugin needs another one that isn’t there, the build stops and says what to add.

One that somebody else made comes as a package. [Install it from a file in the website’s folder](writing-a-plugin.md#share-it-as-a-package), or from npm at an exact version, and add it to `plugins` in the same way. Its own guide says which settings it needs.

### Try a plugin before it’s live

Once a commit is in Wiblet, its plugins run on [the draft website](deploying.md), which is a website of its own. So a new plugin, or a newer version of one, can be tried out with nothing at stake.

- **A new one** is in the menu right away, marked **Draft**, and its screens say that it isn’t live yet. They show what the draft website’s has. Send the form there, and the answer is on its screen.
- **One that’s live in an older version** has **Live** and **Draft** at the top of its screens. Live is what visitors use now. Draft is the version in Wiblet.
- **One that the new code doesn’t have** is gone from the draft website. It carries on for visitors until you publish that code, and its screen says so. What it kept stays in the database.

What you do on draft stays there:

- **It keeps its own things,** in a database of its own. It starts empty, and nothing in it goes along when you publish. The live plugin starts with what it had, or with nothing if it’s new.
- **A plugin that changes its tables** changes draft’s first. If its new steps don’t fit what’s in there, draft starts again with empty tables. The live ones are only ever added to, once you publish.
- **It has keys of its own,** and never gets the live ones. You can give the live website its keys before the code is live. They go straight to its own server, encrypted, and wait there.
- **Email sends nothing from it.** A plugin that somebody else made, or your own, [has to hold back by itself](writing-a-plugin.md#try-it-on-the-draft-website) when it talks to another service.

Dashboards, and a plugin’s own tools for agents, always have the live website’s. An agent tries one on draft with `try_plugin`.

If new code [goes live by itself](deploying.md#have-new-commits-come-in-by-themselves), there’s only a moment to try it. Turn off **Put its code live too** to get longer.

### Where they keep things

Forms, Email and Google Search Console keep things in [the website’s Postgres database](deploying.md#the-websites-database). On your own computer there’s nothing to install or set up, because Wiblet brings one. A live website needs its address, in `WIBLET_DATABASE_URL`.

Each plugin only gets its own tables there. One that reads another’s says so in its code, and its screen in the admin shows it.

### Settings and secrets

A plugin’s keys and settings are on its own page, under **Settings**, **Plugins**. Each one says where to find it. An owner pastes it there, once. That’s the same on a server and [on your own computer](#on-your-own-computer). **Never put a key in the code or in the content.**

If a plugin is taken out of the website’s code, its settings go too. Its key is kept in case it comes back. To remove it, open **Secrets**, then **Not used now**.

The website’s own code [can ask for keys too](building-a-website.md#ask-for-a-key-or-a-setting). Those are under **Settings**, **Secrets**. If the code and a plugin ask for the same name, it’s one value, and it’s on the plugin’s page. Secrets says so.

On a server, the website starts again with it by itself, and draws every page first. If that breaks a page, nothing changes and the screen says why. Visitors notice nothing.

- **The draft website and the live one each have their own.** Wiblet’s own plugins only use theirs on the live one, so they ask for one. Use a test key or a made-up value for the draft one, because code that nobody has looked at yet runs there. Drafts are drawn with the test value too.
- **Nobody can read it again.** The admin only shows whether it’s set, who set it and when, and it keeps no copy. An agent can see which ones are missing, and can’t set one.
- **Some settings aren’t secret,** such as the number of a PostHog project. Those show what they say, and an agent that may publish can change them with `change_plugin_setting`.
- **To change or stop one,** press **Replace** or **Take it out**. It works at once, with no deploy. [Going back to an older build](deploying.md#go-back-to-an-older-commit) keeps what’s set now.

If you’d rather not use the admin, set it in the settings of the website’s own server, not the admin’s, and start the website again. With Wiblet’s `compose.yaml`, that’s a file called `website.env` beside it, which git leaves out. What’s set there always wins. The admin then says **Set on the server**, and can’t change it.

### On your own computer

Set them in the same places, in the admin that `npm run dev` starts. The website’s code runs again with a new one at once. They’re only for this computer: nothing sends them to a server, and `npx wiblet pull` doesn’t bring the server’s here. Use test keys.

- **`npm start` has them too.** It gets them as it starts, so to change one, stop it and set it while `npm run dev` is running.
- **A `.env` file still works,** in the website’s folder, with a line for each, such as `RESEND_API_KEY=…`. Only `npm run dev` reads it.
- **`.env` wins over the admin, and the terminal wins over both.** The admin says **Set in .env** or **Set in the terminal** beside it. To move one into the admin, take its line out of `.env`, then set it there.
- **If a package that you installed reads one by itself** as it starts, start the website again after you change it.

### Where secrets are kept

They’re in a file called `secrets.json` in the website’s data folder, encrypted. The key for them is worked out from `WIBLET_SITE_KEY`, which is only in the server’s settings.

On your own computer, that folder is `.wiblet` in the website’s folder, which git leaves out. The key is in there too, in `keys.json`. So a value doesn’t show by accident when you or an agent open a file, but anyone who can read the whole folder could work it out.

- **A stolen copy of that folder or of a database** gives nothing away, as long as `WIBLET_SITE_KEY` isn’t stored with it. The database has none of them in it.
- **If you change `WIBLET_SITE_KEY`,** each one has to be set again. The website runs without them until then, and the admin asks for each one again.
- **On the way there,** they only travel over HTTPS, or inside one server. The admin refuses to send one to an `http://` address that others could listen in on.
- **Messages and logs** leave out any that has 8 letters or more, and a page that would show one of those to visitors can’t go live. A shorter one would match too many ordinary words, so don’t use one that short.
- **The website’s code can read them, because it uses them.** So can code that anyone puts live, plugins included. Only connect a repository whose authors you trust, and only let an agent publish if you’d trust it with that. A plugin is given only the ones it names, but nothing stops it from looking for others, so only add plugins you trust.

### Give a plugin’s page a tidy address

What a plugin shows visitors is at an address like `/_plugins/shop/basket`. To put it somewhere better, name the plugin and its route in `src/site.tsx`:

```tsx
export default defineSite({
  // …
  plugins: [shop()],
  pluginAddresses: { '/basket': 'shop/basket' },
})
```

- **If something else is at that address,** or the plugin has no such route, the website doesn’t build, and your local preview says what’s wrong.
- **The plugin’s own links and forms** use the new address, if the plugin asks for it.
- **The one under `/_plugins/` keeps working,** and never changes. Give that one to other services, such as one that sends you payments.
- **If you change it later,** people who open `/basket` go to the new address by themselves.
- **Search engines leave it out,** unless the plugin says otherwise with an `x-robots-tag` header.

## Forms

[A new website](building-a-website.md#what-a-new-website-has) has one, in `src/contact.tsx`. To make another, write it in the code and put it on a page:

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

- **People change the words in the admin:** the form’s name, each question, its help and its choices, the button and the thanks. The code says what they start as, and theirs stay from then on. Which questions there are, their kind, and whether they’re `optional` is up to the code.
- **The kinds** are `text`, `email`, `phone`, `longText`, `choice` and `tick`. Each has to be filled in unless it’s `optional`. Each can have `help`, and the ones that hold words can have `max`.
- **The name in `forms({ forms: { contact } })`** ties the form to its answers. Keep it.
- **To style it,** use plain CSS. It’s a `form` with a `div` for each field. `data-problem` marks what’s wrong with one, and `data-form="sent"` marks the thanks.
- **To lay it out yourself,** `useForm(contact)` gives everything that `<Form>` uses. Take `button`, `thanks` and each question from there and not from `contact`, which only has what they start as.

### Change what a form says

Open the form under **Forms**, then **The form**, and press **Change the words**. The page that it’s on shows beside the boxes, and you can type the questions there too. Visitors see it once you publish, and **History** has what it said before.

Answers that came before keep the words that were sent with them. So if you change a choice, **Results** counts the old ones as something the form no longer offers.

An agent or a script does the same with `get_page`, `save_draft` and `publish_page`. The form called `contact` in `forms({ forms: { contact } })` has the id `_forms.contact`, and its fields are `title`, `button`, `thanks`, `captcha`, and `ask_`, `help_` and `choices_` with the name of each question.

### What visitors send

It’s kept in [the website’s database](deploying.md#the-websites-database). It stays through new builds, and through going back to an older one. **[Back it up](backups.md).** It’s the only place these are.

In the admin, **Forms** lists every form in the website’s code, with the last 30 days and who gets an email. **Newest answers** has what came in last, whichever form it’s from. With only one form, it opens on that form. If two forms have the same title, each has its name from the code beside it, there and in the subject of its emails. A form has:

- **Answers:** what people wrote, as mail is read. The list is on the left, and all of one answer is on the right. Reply by email, delete it, or say whether it’s spam. **Download a spreadsheet** gives a CSV file.
- **Results:** how many came each day, how often each choice was picked, and which pages they came from.
- **Emails:** who hears about each answer.
- **The form:** what it asks and where it is, and the way to [change its words](#change-what-a-form-says).

A page’s editor lists the forms that are on it. Agents get the same with `forms_list_forms`, `forms_results` and `forms_list_answers`.

- **Spam:** what a machine probably sent goes in its own list, so nothing real is lost. A form also stops for a moment if more than 30 arrive in a minute.
- **A form that’s taken out of the code** stays in the list while it has answers, so you can still read, download and delete them. Nobody can send it any more. If it comes back under the same name, its answers are in place again.
- **Deleting old ones:** `forms({ forms, keepDays: 180 })` does that by itself. Without it, they stay until someone deletes them.
- **They’re personal.** Anyone who can sign in to the admin can read them. An agent that was only let in to look can’t.
- **On the draft website and on your own computer,** answers stay there, apart from the real ones. The admin shows the live website’s. While a newer version of the form’s code waits to go live, it [shows draft’s too](#try-a-plugin-before-its-live).

A form can be on several pages, and **Results** says how many came from each. A page can have several forms. For two forms that ask the same, call `defineForm` twice: one form can’t have two names.

Forms can’t take files yet.

### Ask for a captcha

A form can have Cloudflare check that a person is sending it, with [Turnstile](https://www.cloudflare.com/products/turnstile/). It’s free, and most people only see a box that ticks itself. It’s off until someone switches it on for a form.

1. In Cloudflare, under **Turnstile**, add a widget with the website’s address. It doesn’t matter where the domain is. **Managed** is the mode to choose.
2. In the admin, open **Settings**, **Plugins**, **Forms**, and paste both keys. An owner has to do this.
3. Open the form under **Forms**, press **Change the words**, turn on **Captcha** and publish.

An agent does the last step with `captcha` in `save_draft`. In the code, `captcha: true` in `defineForm` is what a form starts as. An agent can set the site key, which visitors’ browsers get anyway. It can’t read or set the secret one.

- **The website’s server checks it,** before an answer is kept or emailed. A check works once and lasts five minutes, and the browser gets a new one by itself.
- **Someone who doesn’t get past it** is back on the page with what they wrote still there, and can try again. Those tries aren’t kept anywhere.
- **If it can’t be checked,** because a key is missing or wrong or Cloudflare can’t be reached, the form works without it and **Forms** says why. A real message matters more than some spam.
- **It needs JavaScript,** which the rest of the form doesn’t. The page says so to whoever has none, or blocks it.
- **It loads from `challenges.cloudflare.com`,** and only on pages that show such a form. Say so in your privacy policy. If you put a `Content-Security-Policy` in front of the website, let that address into `script-src` and `frame-src`, and let inline scripts through.
- **It takes the page’s light or dark look** where the form is, works with the keyboard and a screen reader, and speaks the visitor’s language.
- **The draft website doesn’t ask,** and neither does your own computer, unless its `.env` has both keys. Cloudflare has [keys for trying it](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) that always say yes or no.
- **The other spam checks stay.** What fills in the hidden box or is sent within two seconds still goes to **Spam**.

If you lay out a form with `useForm`, it shows where `hidden` is, so put that just above the button.

### Get an email about each one

Say who gets it, and add [Email](#email):

```tsx
export const contact = defineForm({
  // …
  notify: 'office@example.com',   // or a list of addresses
})
```

An owner can change who gets it under **Forms**, then **Emails**, in the admin, without touching the code. That wins from then on, until they choose **Use what the code says**. Whoever is on that list reads everything that people write in the form. So only an owner can see or change it, no agent gets a tool for it, and the screen shows who changed it and when. It belongs to the form’s name in `forms({ … })`, so a new name starts with what the code says again. So does going back to a build from before Wiblet had this.

An answer to that email goes to whoever filled in the form, if the form asks for their address. If an email can’t be sent, the answer is still kept, and **Forms** says why and can send it again.

## Email

This sends email for other plugins, through [Resend](https://resend.com).

1. In Resend, add the domain that you’ll send from, and add the DNS records that it shows to your domain. Wait until Resend says it’s **verified**. Until then it only sends to your own address.
2. Make an API key there that can only send, and only for that domain.
3. Paste it on the page of **Email**, under **Settings**, **Plugins**. It’s called `RESEND_API_KEY`.
4. Add the plugin:

```tsx
import { email } from 'wiblet/email'

plugins: [forms({ forms: { contact } }), email({ from: 'The Harbour <hello@example.com>' })],
```

**Settings**, **Plugins**, **Email** in the admin can send a test. An owner can change the address that emails come from there, and its domain has to be verified in Resend too. It also lists what was sent in the last 90 days and why something didn’t go. It doesn’t keep what an email said.

- **Nothing is sent from the draft website.** On your own computer, it’s only sent if you set a key there. To see your emails without a Resend account, use [a stand-in](writing-a-plugin.md#try-it-without-the-real-service).
- **It isn’t for newsletters.** It sends one plain email at a time, when something on the website asks for it.

## PostHog

This counts visits to the live website with [PostHog](https://posthog.com). It uses no cookies, and collects only which pages people open and which forms they send, never what they write.

1. In PostHog, open the project’s settings. Under **Web analytics**, turn on **cookieless tracking**. Until that’s on, PostHog drops every visit.
2. Paste the project’s API key, which starts with `phc_`, on the page of **Visitors**, under **Settings**, **Plugins**. It’s called `POSTHOG_PROJECT_KEY`.
3. Add the plugin, with where your project is: `'eu'`, `'us'`, or the address of a PostHog that you run yourself.

```ts
import { posthog } from 'wiblet/posthog'

plugins: [posthog({ region: 'eu' })],
```

Nothing is counted on the draft website, on a developer’s computer or in the admin’s preview. Someone whose browser sends Do Not Track or Global Privacy Control isn’t counted either.

### See the numbers in the admin

Set two more on the same page, and **Visitors** in the admin’s menu shows the last 30 days: how many came, the pages they opened most and where they came from. Each page then says how often it was opened on each day.

- `POSTHOG_PERSONAL_KEY`: a personal API key from your PostHog account, with only the permission to read queries, for only this project.
- `POSTHOG_PROJECT_ID`: the project’s number, from its settings.

The keys stay with the website. An agent or [a script](using-the-api.md) can read the same numbers with `posthog_visits`, and one page’s with `posthog_page_visits`. Both can look back up to a year.

### Collect more

Without cookies, PostHog can’t tell that someone came back on another day. Each of these is off until the code turns it on, whatever the settings in PostHog say:

- **`cookies: 'ask'`** asks each visitor, with a small question at the bottom of the page. Whoever says no is still counted, without cookies, and the question says so. People change its words in the admin, under **Visitors**, and `question` is what they start as. Put `data-posthog-ask` on a link or button, such as one in the footer, so people can change their answer.
- **`clicks: true`** also collects what people click.
- **`recordings: true`** also records visits of the people who said yes. What they type is always hidden. It needs `cookies: 'ask'`, and recordings turned on in PostHog.

Say on the website’s privacy page what you collect. What the law asks for depends on where you and your visitors are, so check that yourself.

## Google Search Console

This adds what Google knows about the website to the admin’s **SEO** screens:

- **Google**, a tab under SEO: clicks from Google, how often it was shown and where, the searches people used, pages gaining and losing visitors, pages that are shown often and seldom opened, searches that are close to the first page, and searches that two pages compete for.
- **In Google**, inside that tab: whether Google shows each page, and why not.
- **On Google**, beside each page in the editor: the searches that find that page.

Search Console is free. Wiblet’s other SEO tools work the same without it. It takes about ten minutes to set up, once, and Wiblet only asks Google for permission to look, unless you let it in [with a DNS record](#let-the-key-in-with-a-dns-record).

1. Add the website to [Search Console](https://search.google.com/search-console) if it isn’t there, and prove that it’s yours the way Google asks.
2. In [Google Cloud](https://console.cloud.google.com), make a project, find **Google Search Console API** and turn it on.
3. In that project, make a **service account**. It needs no roles. Under its **Keys**, add a new key of the kind **JSON**. A file downloads.
4. In Search Console, open the website’s property, then **Settings** and **Users and permissions**. Add the service account’s address, which ends in `iam.gserviceaccount.com`, as a **Restricted** user. If **In Google** later says that the key isn’t allowed, change it to **Full**.
5. Paste everything that’s in the file on the page of **Google Search Console**, under **Settings**, **Plugins**. It’s called `GOOGLE_SEARCH_KEY`. Then delete the file, because anyone who has it can read your numbers.

If you use `.env`, which takes one line for each setting, this gives the same as one line:

```sh
base64 < the-key-file.json | tr -d '\n'
```

6. Add the plugin:

```ts
import { searchConsole } from 'wiblet/search-console'

plugins: [searchConsole()],
```

Copy only the address, with no full stop or space after it. Once the key is in, the **Google** tab shows it with a **Copy** button for as long as Google doesn’t let the key in.

**If Search Console says “email not found”, or that the address isn’t valid,** wait a few hours and try again. Since April 2026, Google can take a while to recognise a new service account. If it still doesn’t take the address, use a DNS record.

### Let the key in with a DNS record

With this, the service account proves to Google by itself that the website is yours, so nobody has to add it in Search Console. You need to be able to change the domain’s DNS.

1. In the Google Cloud project that the key is from, find **Google Site Verification API** and turn it on.
2. Open the **Google** tab under **SEO**. Under **If Google doesn’t take the address**, it shows a `TXT` record. Add that where the domain’s DNS is kept, beside what’s there already.
3. Press **Check the record**. If Google hasn’t found it yet, Wiblet says what Google answered. A new record can take from some minutes to two days.

Keep the record. Google looks for it again now and then, and [takes the access away](https://support.google.com/webmasters/answer/9008080) some time after it’s gone. That’s also how you undo this.

**The service account is then an owner in Search Console,** and not only someone who may look. Wiblet still only looks. But whoever has the key could do what an owner can, so keep it as safe as a password.

The record is for the website’s own domain, without `www`. Some DNS services don’t take a `TXT` record for a name that has a `CNAME`, such as `docs.example.com`. Name the whole domain then, with `searchConsole({ property: 'sc-domain:example.com' })`, and the record is for `example.com`.

It finds the property from the website’s address. If you have more than one and it picks the wrong one, name it: `searchConsole({ property: 'sc-domain:example.com' })`.

Google’s numbers are two or three days behind, and it leaves out rare searches to protect people’s privacy. It also allows about 2,000 questions a day about whether it has a page, so Wiblet asks about each page once a week, or when you press **Ask Google again**.

Agents get the same with `google_search_overview`, `google_search_page`, `google_search_index` and `google_search_check_index`, and the DNS record with `google_search_dns_record` and `google_search_check_dns`.

## Write your own

[A new website](building-a-website.md#what-a-new-website-has) comes with a small one to start from. [Writing a plugin](writing-a-plugin.md) explains it, everything that a plugin can do, and how to share it with others.
