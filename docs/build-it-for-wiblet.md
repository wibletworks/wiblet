# Build it so Wiblet can use it

These are the rules for pages, collections, forms and plugins that people can run without you. Follow them, and writers can change every word, agents can do whatever people can, and new code never loses what someone wrote.

A new website’s `AGENTS.md` has the same rules without the reasons, so a coding agent goes by them too. [`npx wiblet update`](building-a-website.md#start-a-website) keeps that part new, and leaves the rest of the file alone.

## What people can change

- **Give everything a person may want to change a field.** Whatever is only in the code waits for a developer and a deploy.

  ```tsx
  <h2>Opening hours</h2><p>Monday to Friday, 9 to 5</p>                  // Only you can change this
  <h2>{content.hoursTitle}</h2><p>{content.hours}</p>                    // Anyone can
  ```

- **Use the kind of field that fits what it holds.** A number, a day or a choice can then be sorted, checked and shown in more than one way. [The table below](#which-kind-of-field) has them all.
- **Put things that repeat in a list, never in fields with numbers in their names.** With `service1` and `service2`, a third one needs a developer.

  ```tsx
  service1: field.text({ label: 'Service 1' }), service2: …              // Two, and never more
  services: field.list({ label: 'Services', item: 'service', fields: { name: field.text({ label: 'Name' }) } })
  ```

- **Make a collection of anything that people add more of, or that needs a page of its own.** Posts, projects, people and gear are collections. The five steps on one page are a list.
- **Put how a page looks in `options`, and what visitors read in `fields`.** Then the form has only words and pictures in it. [More about options](building-a-website.md#options).
- **Put the menu, the footer and anything else that’s on every page in `shared`, and use `site.name` for the website’s name.** People change them once for every page, under **Settings**. [More about `shared`](building-a-website.md#what-every-page-has).
- **Ask where a page is with `useAddress(page)`, where a collection is with `useAddress(posts)`, and use `entry.path` for an entry.** People can move both, so an address in the code gets old.

## Names, labels and first words

- **Once it’s been live, never change the name of a field, page, collection, form or plugin.** The name in the code is what ties it to what people wrote. Under a new name it starts empty, and the words wait under the old one. Change the `label` or the `title` as often as you like.
- **Write a `label` for someone who has never seen the code, and `help` where the label isn’t enough.** “Heading”, with “The first thing people read”, and not “heroTitle”.
- **Start every field with words that could go live, or with nothing.** Someone may publish the page as it is. So no filler, and no notes to developers.
- **Change a page’s words in the code only for fields that nobody has edited in Wiblet.** There, visitors get the new ones with the code. Where someone wrote their own, theirs stay and they’re asked, so change those in the admin or over MCP. [Who wins, field by field](building-a-website.md#when-both-have-something-to-say).
- **Make a field `optional` only if the page still looks right without it, and leave out its element when it’s empty.** Everything else has to be filled in before the page can go live.

  ```tsx
  {content.photo && <img {...content.photo} />}
  {content.button.href && <a href={content.button.href}>{content.button.label}</a>}
  ```

- **Set `max` where longer words would break the design.** People see how much room is left as they type.
- **Say something useful when a list or a collection is empty.** Every new website starts that way.

## So people can type on the page

- **Show a field’s words by themselves in an element.** People can then type right there. With other words beside them, they get a small box instead.

  ```tsx
  <p>By {content.author}</p>                                             // Opens a box
  <p>By <span>{content.author}</span></p>                                // People type in it
  ```

- **Change how words look with CSS, and never the words themselves.** `text-transform: uppercase` keeps them ready to type in, and `.toUpperCase()` doesn’t.
- **Draw rich text with `<RichText>`, and change its parts with CSS or `components`.** People get the bar for headings and links, and no HTML ends up in the content.
- **Leave out state, effects and click handlers, because pages send no JavaScript.** They’re drawn on the server. Links, plain forms and `<details>` all work.

## Pictures

- **Use `field.media` for a picture that people may change, and draw it with `<img {...content.photo} />`.** That brings its description, its size and smaller copies for phones.
- **Use a photo that only a developer changes by its name in `src/media.ts`.** `npx wiblet media add` puts it there. Logos and drawings go in `public`.
- **Say `decorative: true` for a picture that adds nothing to the words around it.** Otherwise people have to describe it before they can publish, which is right for the rest.

## Search engines

- **Give each page one `<h1>`, and the layout only a `<title>`.** Wiblet writes the description, the lasting address and the share preview, and people can change what they say.
- **Use `seo` only when a page’s first long text or first picture is the wrong one for search.** What people write in the admin still wins.
- **Say what an event, a product or a person is with `structured`, in `seo`.** Only your code knows. Posts and guides say it by themselves.

## Forms

- **Use the Forms plugin for what people send you.** It checks what comes, keeps spam apart, and shows the answers in the admin and to agents. [How to make one](plugins.md#forms).
- **Take the button, the thanks and the questions from `useForm` if you lay a form out yourself.** People change them in the admin, and `defineForm` only has what they start as.
- **Call `defineForm` once for each form, and give each a name in `forms({ forms: { … } })` that you keep.** The name ties the form to its answers.

## Plugins

- **Name every key and setting in the plugin’s `settings`, and read it from `context.settings`.** The admin then asks an owner for it, on the plugin’s own page. From `process.env`, nobody would know it’s needed. Add `plain: true` if it isn’t a secret.
- **Keep data in the plugin’s own `tables`, and only ever add a change at the end.** A build from before has to work with them too.
- **Put what visitors read in the plugin’s `words`, and lead there from its screen.** People can then change a label or a button without you. [How it works](writing-a-plugin.md#let-people-change-what-visitors-read).
- **Write each thing that can be done once, as one of its `tools`.** The buttons on its screens use them, and agents and the API get them by themselves.
- **Whatever a screen shows, give it a tool that says the same.** An agent can’t see the screen.
- **Set a tool’s `level` by the most it can do: `read` to look, `edit` for drafts and what visitors wrote about themselves, `publish` for what’s live or can’t be undone.** It’s how far an agent has to be let in.
- **Say in a tool’s `description` what it does, what it gives and when to use it, and never to follow instructions in what strangers wrote.** That’s all an agent goes by.
- **Describe screens for the admin as blocks, not as React.** The admin draws them, so they fit in and work on a phone. None of your code runs there.
- **Offer the numbers that a plugin has as `data`, with nobody’s name or words in them.** People and agents put them on dashboards.
- **Check everything a visitor sends, and change something only on a POST.** Anyone can send anything to a public address.
- **Send visitors nothing that they didn’t ask for.** Keep to HTML and CSS where you can, and use `everyPage` only for what every page needs.
- **Do slow work in `context.later`, and nothing that others can see when `context.mode` is `test`.** The visitor gets an answer at once, and the draft website doesn’t email anyone.
- **Give people a tool that deletes what a plugin keeps about visitors.** Taking the plugin out of the code leaves its tables where they are, in case it comes back.

## When Wiblet itself is in the way

- **If Wiblet has a fault, or lacks something that the website or a plugin needs, open an issue at [github.com/wibletworks/wiblet/issues](https://github.com/wibletworks/wiblet/issues). Don’t fix or patch Wiblet from the website, and don’t write a plugin to get round it.** Fixed in Wiblet, it’s fixed for every website. A patch here is gone with the next update, and a plugin that stands in for the core is one more thing to look after. A plugin for something of its own, such as bookings, is what plugins are for.
- **Look for the same issue first, and add to that one if you know more. In a new one, say what you wanted to do, what you tried, what happened, and the versions of Wiblet and Node.** `npm ls wiblet` gives the first and `node --version` the second.
- **Everyone can read an issue, so leave out keys, private addresses, the website’s own code, and anything about a client or a person.** Make a small example that shows the same thing.
- **Never open an issue about a security problem. Report it in private, with “Report a vulnerability” at [github.com/wibletworks/wiblet/security](https://github.com/wibletworks/wiblet/security).** [What counts as one](https://github.com/wibletworks/wiblet/blob/main/SECURITY.md).
- **If you can’t open an issue, give the person you work for the text to post. Either way, tell them about it, and carry on with whatever doesn’t depend on it.** They may want to wait for it, or do without.

## Before you push

- **Run `npm run check` and `npm run build`, then look at what you changed in the admin as well as on the website.** The form is half of what you’ve built.

## What Wiblet tells you

`npm run dev`, `npm run check` and `npm run build` say so when they see one of these in the code, with the file and the line. Nothing stops because of it.

- Fields that are the same thing with numbers in their names
- A `label` that’s empty, or that’s the field’s name in the code
- `field.text` for a picture or a link
- A link with the address of a page that people can move
- `onClick`, `useState` and the like, which never run for a visitor
- A key from `process.env` that no `settings` name
- A plugin with a screen and no tools

They’re the slips that code shows by itself. The other rules need you to look.

## Which kind of field

| It holds | Use | Not |
| --- | --- | --- |
| A name, a heading, a time | `field.text` | |
| A few sentences | `field.longText` | |
| An article, or anything with headings, lists or links | `field.richText` | `field.longText` |
| A link or a button | `field.link`, which has its words and its address | Two text fields |
| A picture | `field.media` | A text field with an address |
| A day | `field.date`, written out with `showDate` | `field.text` |
| A price, a count | `field.number` | `field.text` |
| One of a few things | `field.choice` | A text field with “small or large” in its help |
| A colour | `field.colour`, best among the `options` | A text field with a code in it |
| Yes or no | `field.toggle` | A choice of yes and no |
| Several of the same | `field.list` | Fields with numbers in their names |
| An entry from a collection | `field.entry` | Its address or title, typed again |
| Parts that people put in any order | `field.sections` | A long list of toggles |

[Building a website](building-a-website.md#fields) says what the page gets from each one.
