# Building a website

A Wiblet website is a React project. You write the pages, and each page says which parts people can edit. Wiblet makes the form from that. [Build it so Wiblet can use it](build-it-for-wiblet.md) has the rules in short. If your company runs Wiblet already, [start here](getting-started.md).

## Start a website

You need Node 24 or newer. In Wiblet’s folder, say where the new website goes:

```sh
npx wiblet init ~/Developer/my-website
cd ~/Developer/my-website
npm install
npm run dev
```

That starts two things, and both are only for you:

- **The website,** at `http://localhost:4800`. [Open pages follow the code](#see-changes-as-you-make-them).
- **An admin of its own,** at `http://localhost:4700`, to [edit its content](#edit-it-in-wiblet) and see what its plugins add.

**Ctrl+C** stops both. The website is a project of its own, so give it its own git repository.

### What a new website has

It’s small, and it already works: a home page, a page of rich text, a blog with two posts, a contact form, and [a plugin](writing-a-plugin.md#a-whole-plugin) that keeps a list of subscribers. Build yours from those. Each one is a file or a folder of its own, and the website’s `README.md` says where, and how to take one out.

The two posts are in `posts.json`. The first time you run `npm run dev`, its admin brings them in, only on your computer. That’s because `package.json` has `"wiblet": { "examples": "posts.json" }`, and you can name [a file of your own](moving-a-website.md#bring-many-entries-at-once) there. A website that’s [connected to its Wiblet](#run-the-whole-site-with-its-real-content) gets its real content instead.

### Or clone it

If you have access to the repository `wibletworks/wiblet-starter`, you don’t need Wiblet’s folder. It has the same files. On GitHub, press **Use this template** to make a repository of your own from it, clone that, then run `npm install` and `npm run dev` as above. Change the name in `package.json`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the website and its admin on this computer |
| `npm run check` | Finds mistakes in the code, such as a field that doesn’t exist, and says what [people or agents can’t use well](build-it-for-wiblet.md#what-wiblet-tells-you) |
| `npm run build` | Checks it, then makes the live website in `dist` |
| `npm start` | Builds it and runs that build, the way a server would, with its admin |
| `npx wiblet connect` | Says which Wiblet it belongs to, and [copies what’s live](#run-the-whole-site-with-its-real-content) |
| `npx wiblet pull` | Copies what’s live again |
| `npx wiblet media` | Lists the media library, and [adds to it](#use-a-picture-by-name) |

- **`wiblet.tgz` and `wiblet-admin.tgz`** are the website’s own copy of Wiblet and of its admin, because Wiblet isn’t on npm yet. Commit them with the code. Changing Wiblet doesn’t change your website. To give it newer ones, run `npx wiblet update ~/Developer/my-website` in Wiblet’s folder. Without that folder, replace both files with newer ones, such as those in the starter’s repository, and run `npm install ./wiblet.tgz ./wiblet-admin.tgz` and then `npx wiblet update`.
- **`AGENTS.md`** tells a coding agent how the website works, with [Wiblet’s rules](build-it-for-wiblet.md) in a part of their own. Those change with `npx wiblet update`. Add whatever you like around that part, and it stays. The guides come with Wiblet’s package, so an agent can read them there.

### What stays on your computer

Your website can be in three places, and each has an address and content of its own:

| | Where it runs | Its code | Its content |
| --- | --- | --- | --- |
| **Dev** | Your computer | What’s in your folder now, committed or not | A copy that’s yours to change |
| **Draft** | [The Wiblet server](deploying.md) | The commit that someone brought into Wiblet | What’s published, and every draft from the admin there |
| **Live** | The website’s server | The build that you put live | What’s published |

So nothing that you try in dev reaches the other two by itself:

- **Code** goes up only when you push it with git, and someone brings that commit into Wiblet there.
- **Content** only comes down, [as a copy](#run-the-whole-site-with-its-real-content). What you draft and publish in your own admin stays with you.
- **Pictures** go up only when you run [`npx wiblet media add`](#use-a-picture-by-name).
- **Entries from a file** go up only when you [say where with `--to`](moving-a-website.md#bring-many-entries-at-once).

The page’s corner says **Dev**, and your own admin says **On this computer** under its name.

## See changes as you make them

Save a file, and pages that are open show the change without loading again. You keep your place on the page, and anything you’d opened or typed there.

- **What changed** gets an outline for a few seconds, with the name of its React component. A page goes by its title. If the change could affect the whole component, the whole component is outlined.
- **A mistake in the code** covers the page with what’s wrong, the file and the line. Press the file’s name to open it in your editor. The page comes back when you’ve fixed it.
- **The corner** says where the page stands, such as **Home: Published**. A page that isn’t published still shows here, with the words its code starts with, and the corner says that visitors can’t see it. After a change, press it to go to what changed.
- **See what’s published,** beside it, shows the website the way visitors see it, with no drafts, until you press **Show drafts**. To try the finished build as well, use `npm start`.

That outline shows what was changed, whoever changed it. It doesn’t know if that was you or an agent.

None of this is in the live website.

### See an agent at work

Open pages also show what people and agents are doing in [your admin](#edit-it-in-wiblet), as it happens.

- **Words and pictures** come from the draft, so an agent’s changes show before anyone publishes them. The corner says when a page is a draft. Entries that a page shows from elsewhere are still the published ones.
- **Cursors and highlights** show where each one is, in the same colours as in the admin.
- **A component that an agent is working on** has a green outline with the agent’s name, before anything in it has changed. The agent says which one with `show_work`, and the website’s `AGENTS.md` asks it to. The outline goes a minute after the agent last said so or saved that file.
- **The corner** says who’s doing what. If that’s on another page, press it to go there.

## Edit it in Wiblet

`npm run dev` starts the website’s own admin with it, at `http://localhost:4700`. It has everything that the one on a server has for editing: the pages, the collections, the media library and the screens of the website’s plugins. So you see how a new field, collection or plugin works there before you commit its code.

It keeps its drafts, history and media in the website’s `.wiblet` folder, which git leaves out. An agent connects to it [with a name of its own](connecting-an-agent.md#connect-one), `wiblet-local`.

- **If a port is taken,** Wiblet says what has it and how to stop that. You can also set `WIBLET_ADMIN_PORT` or `WIBLET_SITE_PORT` to another number.
- **For the website alone,** run `npm run dev -- --no-admin`.
- **If it says that the website has no admin,** the website is from before it came with one. Run the `npx wiblet update` that it gives you, once.

The admin is a program beside your website and never part of it. A build has nothing of it. It’s under [a licence of its own](https://www.gnu.org/licenses/agpl-3.0.html), which doesn’t change whose website it is.

To work on Wiblet itself, run `npm run dev -- ~/Developer/my-website` in Wiblet’s folder. That uses the admin from there. Without a folder, it’s Wiblet’s own docs website, `sites/docs`.

## Run the whole site with its real content

When a website is live, copy what visitors see to your own computer. Then every page, entry and picture is there while you work on the code. In the website’s folder, give the address that you open its admin at:

```sh
npx wiblet connect https://admin.example.com
```

Your browser opens and asks you to let this computer in, the same way as [an agent](connecting-an-agent.md). It only asks to look, so nothing on your computer can change the real website.

- **The address goes in `package.json`.** Commit it. Everyone who clones the website then gets the content the first time they run `npm run dev`, once they’ve said yes in their browser.
- **After that it works offline.** The copy is in `.wiblet`, which git leaves out.
- **To copy it again,** run `npx wiblet pull`. A website that’s running shows it at once.
- **What you publish on this computer stays on this computer.** Another copy leaves those pages alone and says which they are. `npx wiblet pull --all` replaces them too.
- **Drafts aren’t copied,** only what’s live.
- **Where there’s no browser,** such as in CI, make a token that can only look, under **Settings**, **Agents**, **Connect an agent**, **A script** in the admin, and set it as `WIBLET_TOKEN`.

To try changes to the content as well, use [your own admin](#edit-it-in-wiblet). It starts from the copy.

## Make a page

```tsx
// src/pages/team.tsx
import { definePage, field } from 'wiblet'

export default definePage({
  title: 'Team',
  path: '/team',
  fields: {
    heading: field.text({ label: 'Heading', max: 60 }),
    people: field.list({
      label: 'People',
      item: 'person',
      fields: {
        name: field.text({ label: 'Name' }),
        bio: field.longText({ label: 'About them', optional: true }),
      },
    }),
  },
  start: { heading: 'Who we are', people: [] },
  component: ({ content }) => (
    <>
      <h1>{content.heading}</h1>
      {content.people.map((person, index) => <p key={index}>{person.name}: {person.bio}</p>)}
    </>
  ),
})
```

Then add it to `pages` in `src/site.tsx`:

```tsx
import team from './pages/team.tsx'

export default defineSite({
  // …
  pages: { home, team },
})
```

It’s in the admin the next time you look. **Visitors can’t see it until someone publishes it there.** On your own computer you see it at once, and the corner says that it isn’t published.

TypeScript knows what `content` holds from the fields.

- `start` is what the draft says before anyone edits it. Give it every field, with `''` or `[]` for an empty one, and every field in each item of a list. Only pictures, days, numbers and choices can be left out.
- The name in `pages`, such as `team`, ties the page to its content. Keep it when you change the title or the path. The live website then sees that the page moved, and its old address leads to the new one.
- `title` and `path` are what the page starts with. People can give it another name and address in the admin, under **Settings** beside its form, and then theirs stay. [What goes where](#what-goes-in-the-code-and-what-in-the-admin) says how that works.
- A page with no `fields` works too. Its words are in the code, so it’s public as soon as its code is, and its [settings](#options) are in the admin like any other page’s. The admin lists it under **Words in the code**. Give it a `source`, such as `source: 'src/pages/terms.tsx'`, and the admin and agents say which file has the words. Write it from the top of the repository.
- By default no other website can show yours inside a frame, which stops click-through tricks. To let one, add `embed` to `defineSite` with the origins that may, such as `embed: ['https://partner.example']`.

## What goes in the code, and what in the admin

People who write, look after search or change how a page looks a little shouldn’t have to open the code. So the code says what there is, and the admin is where it’s changed. **Don’t put something in the code that the table gives to the admin.** Give it a field or an option.

| What | Where |
| --- | --- |
| Words, pictures, links and lists on a page | The admin, in the page’s `fields`. The code’s `start` is what they say until someone changes them |
| A page’s name and address | The admin. The code’s `title` and `path` are what they start with |
| The title, description and picture for search and sharing, and whether search engines may have it | The admin. The code’s `seo` is what’s used until someone writes something |
| A choice about how a page or an entry looks: a switch, a side, a colour, a number | The admin, in its `options` |
| Posts, projects, people and anything else there are more of | The admin, as entries of a collection |
| The menu, the footer, the words for a missing page, and anything else that’s on every page | The admin, in what’s [`shared`](#what-every-page-has). The code’s `start` is what they start with |
| What a form asks and says: its questions, help, choices, button and thanks | The admin, on the form’s page under **Forms**. The code’s `defineForm` is what they start as |
| Other words that a plugin shows visitors | The admin, if the plugin has them in its [`words`](writing-a-plugin.md#let-people-change-what-visitors-read) |
| The website’s name, its icon, how page titles are made, the picture for sharing, and whether search engines may have any of it | The admin, under **Settings**, **Website**. The code’s `name`, `titles` and `picture` are what they start with |
| A collection’s name, its address, and the options and search settings that all its entries start with | The admin, under **Settings** in its list. The code’s `title`, `path` and `start` are what they start with |
| Redirects | The admin |
| How it looks: the layout, components and styles | The code |
| Which pages, collections, fields, options and questions in a form there are | The code |
| Plugins, the website’s own API, and which websites may show it in a frame | The code |
| Keys and secrets | The admin, under **Settings**, **Secrets** |

### When both have something to say

The code can change a page’s words in `start` after people have written on that page. Wiblet decides field by field, and it never compares dates:

| The field in Wiblet | What visitors get when the new code goes live |
| --- | --- |
| Nobody changed it | What the new code says |
| Someone changed it, and it’s published | What they wrote |
| Someone changed it, but only in a draft | What visitors saw before. The draft keeps what they wrote |

- **In the last two, there’s a choice to make:** the editor and **Publish** show both, with **Keep ours** and **Take the new words**. Nothing waits for it. It’s asked once for each time that the code changes the field.
- **It’s the same for a page’s settings:** its name, its address, whether search engines may have it, its options, what’s set about the website or a collection, and what a form says. Change `title` in the code, and the page’s name changes with it, unless someone gave it another name in the admin. **Go back to “About”**, under a setting, hands it back to the code.
- **A list is one value,** and so is a text with everything in it. If someone changed one item of a list, the whole list is theirs.
- **Putting the code’s own words back** hands the field back to the code too.
- **Entries aren’t part of this.** The code has no words for a post, only for pages.
- **On your own computer** the website shows the code as it is, so there’s no moment between a draft and the new code. A field that nobody published says what the code says.

They’re drafts like everything else. They’re published, undone and kept in the page’s history with its words. Only redirects work at once.

## Options

An option is something people choose about a page, beside what it says. Give a page or a collection `options`, from the same kinds of field:

```tsx
export default definePage({
  title: 'About',
  path: '/about',
  options: {
    wide: field.toggle({ label: 'Use the whole width' }),
    side: field.choice({ label: 'Picture on', options: { left: 'The left', right: 'The right' } }),
    band: field.colour({ label: 'Colour of the band', from: {
      ink: { label: 'Ink', value: '#1c1c1f' },
      sea: { label: 'Sea', value: '#246a73' },
    } }),
  },
  start: { band: 'sea' },
  component: ({ options }) => <main className={`band-${options.band}`} data-wide={options.wide}>…</main>,
})
```

- **Your component gets `options`** beside `content`, and TypeScript knows them. `useEntries` gives each entry’s too.
- **`start` says what each one starts with.** One that’s left out is off, empty, or the first of its choices.
- **They work at once.** Nobody has to publish a page for its options to do what the code says, so a page with its words in the code can have them.
- **They’re under Settings** beside the page’s form, and not in the form. Anything visitors read is better as one of the `fields`, because people can then type it on the page.
- **`field.colour`** is a choice from your website’s own colours, with a dot of the chosen one beside it in the admin. The page gets its name, such as `sea`, so your stylesheet decides what that means.
- **Any kind of field works,** except sections. An option can’t have the same name as one of the fields.

## Links to a page

People can move a page, so ask where it is:

```tsx
import { useAddress } from 'wiblet'
import contact from './pages/contact.tsx'

const Menu = () => <a href={useAddress(contact)}>Contact</a>
```

Use it in any component, and in the layout. It takes a collection too, such as `useAddress(posts)` for a link to your list of posts, because people can move those as well. A link with the address written in it still works after the page moves, because the old address leads to the new one, but it takes visitors the long way round.

## Fields

| Field | What the page gets |
| --- | --- |
| `field.text` | One line of text |
| `field.longText` | Text, with its line breaks |
| `field.richText` | Headings, lists, tables, links and pictures, for `<RichText>`. See [Rich text](#rich-text) |
| `field.link` | `{ label, href }` |
| `field.media` | `{ src, srcSet, alt, width, height }`, or `undefined` until there’s a picture |
| `field.toggle` | `true` or `false`, from a box to tick |
| `field.date` | A day such as `'2026-12-30'`, or `undefined` until there’s one |
| `field.number` | A number, or `undefined` until there’s one |
| `field.choice` | The name of one of its options |
| `field.colour` | The name of one of your website’s own colours. See [Options](#options) |
| `field.entry` | The id of one entry in a collection. See below |
| `field.list` | A list of items, each with the same fields. An item can’t hold another list |
| `field.sections` | Parts of the page that people add and put in order. See [Sections](#sections) |

Each one takes a `label`, and can take `help` and `optional`. Text and lists can take `max`. Fields must be filled in before publishing unless they’re `optional`. Any one text, link, or media field holds at most 100,000 characters; a draft with a longer one is refused, so a single huge field can’t slow a page down.

### Days, numbers and choices

```tsx
import { defineCollection, field, showDate } from 'wiblet'

fields: {
  title: field.text({ label: 'Title' }),
  day: field.date({ label: 'Day' }),
  price: field.number({ label: 'Price', min: 0, optional: true }),
  size: field.choice({ label: 'Size', options: { small: 'Small room', large: 'Main room' } }),
},
component: ({ content }) => (
  <article className={content.size}>
    <h1>{content.title}</h1>
    {content.day && <time dateTime={content.day}>{showDate(content.day, 'en-AU')}</time>}
    {content.price !== undefined && <p>{content.price === 0 ? 'Free' : `$${content.price}`}</p>}
  </article>
),
```

- **Write a day out with `showDate`.** It takes the language, and then how, as [`Intl.DateTimeFormat`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/DateTimeFormat#options) does: `showDate(content.day, 'en-AU', { weekday: 'long', day: 'numeric', month: 'long' })`. Your own `new Date(content.day)` can come out a day early, depending on where the server is. People can also click a day on the page if `showDate` wrote it.
- **A day has no time.** Put a time in a text field beside it.
- **A number can be 0,** so check for `undefined`. It can have a `min` and a `max`, and `whole: true` for no decimals. Someone can go past those in a draft, but can’t publish it.
- **A choice starts on its first option,** so your code always gets one of the names, and TypeScript knows which. Make it `optional` if choosing nothing means something. Then it starts as `undefined`.
- **The words in `options` are for people.** You can change them at any time. The names on the left are what’s saved, so keep those.

## Rich text

Use it for articles and anything else that’s more than a paragraph. People and agents write it, and your code decides how it looks.

```tsx
import { defineCollection, field, RichText } from 'wiblet'

fields: { title: field.text({ label: 'Title' }), body: field.richText({ label: 'Post' }) },
component: ({ content }) => (
  <article>
    <h1>{content.title}</h1>
    <RichText content={content.body} className="prose" />
  </article>
),
```

`<RichText>` draws a `<div>` with plain elements in it, so CSS is often all you need: `.prose h2`, `.prose blockquote`. It holds headings, bold, italic, code, links, lists, quotes, tables, blocks of code, pictures and lines across the page. There are no columns or buttons in it, because layout belongs in your code.

**To draw a part your own way,** give it a component:

```tsx
<RichText
  content={content.body}
  components={{
    h2: ({ id, children }) => <h2 id={id}><a href={`#${id}`}>{children}</a></h2>,
    img: ({ caption, ...picture }) => <Photo picture={picture} caption={caption} />,
  }}
/>
```

You can replace `p`, `h2`, `h3`, `h4`, `ul`, `ol`, `li`, `blockquote`, `pre`, `img`, `hr`, `table`, `th`, `td`, `a`, `strong`, `em` and `code`. TypeScript knows what each one gets.

- **Headings start at `h2`,** because the page has its own `h1`. Each has an `id` from its words, for links such as `/blog/a-post#prices`.
- **A wide table** makes a phone’s whole page scroll sideways. Put it in an element that scrolls by itself: `table: ({ children }) => <div className="wide"><table>{children}</table></div>`, with `overflow-x: auto` on `.wide`. A cell holds words and links, and no pictures or lists.
- **`content.body.blocks`** has the parts in order, such as for a list of the headings. `content.body.text` has the words alone.
- **While someone types,** each part is drawn from a sample of your component. One that works with the words themselves, such as a code highlighter, shows them plain in the editor and properly everywhere else.
- **In code it’s Markdown:** `start: { body: '## Hello\n\nSome **words**.' }`. That’s also how it’s saved, and how agents send it. A new line is a line break. A table is written with `|` between its cells and a line of `| - | - |` under its head. HTML isn’t used, and would show as it’s written.

**To change a `longText` field to rich text,** change its kind in the code and draw it with `<RichText>`. What’s in it comes along: an empty line still starts a paragraph and a new line is still a new line. It’s read as Markdown, so `**this**` turns bold, a line that starts with `- ` or `1. ` becomes a list, and a `\` before a sign goes. Live pages show it that way as soon as the new code is live, so look through them on the draft website first. To go back, change the code back. The words are then the Markdown.

## Sections

Use sections when people or agents should decide what goes on a page, and in which order. You build each kind once in React. They add it, fill it in and move it, and nobody touches the code.

```tsx
// src/sections.tsx
import { defineSection, field } from 'wiblet'

export const hero = defineSection({
  title: 'Big heading',
  help: 'For the top of a page.',
  fields: {
    heading: field.text({ label: 'Heading', max: 60 }),
    photo: field.media({ label: 'Photo', optional: true }),
  },
  start: { heading: 'Say what this is' },
  component: ({ content }) => (
    <header>
      <h1>{content.heading}</h1>
      {content.photo && <img {...content.photo} />}
    </header>
  ),
})

export const quote = defineSection({
  title: 'Quote',
  fields: { words: field.longText({ label: 'Quote' }), name: field.text({ label: 'Who said it' }) },
  component: ({ content }) => <blockquote>{content.words}<cite>{content.name}</cite></blockquote>,
})
```

Say which kinds a page may have, and draw them where they go:

```tsx
import { definePage, field, Sections } from 'wiblet'
import { hero, quote } from './sections.tsx'

export default definePage({
  title: 'About us',
  path: '/about',
  fields: {
    sections: field.sections({ label: 'Sections', of: { hero, quote } }),
  },
  start: {
    sections: [{ section: 'hero', heading: 'We build stages' }],
  },
  component: ({ content }) => <main><Sections of={content.sections} /></main>,
})
```

- **A collection can have them too,** and a page can have other fields beside them, such as its title.
- **`title` and `help`** are what people see when they choose one, and `start` is what a new one says.
- **A section can hold a list,** but not sections of its own. No field in one can be called `section`.
- **To draw something around each one,** go through them yourself: `content.sections.map(({ section, content, component: Component }, index) => <Component key={index} content={content} />)`.
- **The name in `of` ties what people wrote to its kind,** so keep it. If you take a kind out of the code, the sections of that kind go: visitors and the admin stop showing them. The page’s draft keeps what they say, in its place, for when the kind is back.

## Editing on the page

In the admin, people type right on the page. You don’t have to do anything for this. Wiblet draws the draft with invisible marks in its words, sees which element each one came out in, and takes them out again. Visitors never get any of it.

How a field can be edited there depends on what your code does with it:

| Your code | On the page |
| --- | --- |
| Shows the words by themselves in an element, or split into one element for each paragraph | People type in it |
| Draws rich text with `<RichText>` | People type in it, with a bar for headings, links and the rest |
| Shows them with other words, such as `By {content.author}`, or changes them, such as to capitals | A small box opens at the words |
| Makes a decision from them, such as `content.size === 'large'`, or cuts them short | The field is only in the form. So are numbers, choices and boxes to tick |

Your page always looks the same either way.

## Pictures

People choose a picture from the media library and describe it. The page gets what an `<img>` takes:

```tsx
import harbour from './harbour.jpg'

fields: { photo: field.media({ label: 'Photo', optional: true }) },
start: { photo: { src: harbour, alt: 'The harbour at night' } },
component: ({ content }) => <>{content.photo && <img {...content.photo} />}</>,
```

- Set `height: auto` in the CSS if you change the width. The page then keeps the picture’s space while it loads.
- A picture has to be described before the page can be published. If it adds nothing to the words around it, use `decorative: true` and nobody is asked.
- A picture that only a developer changes doesn’t need a field. [Use it by name](#use-a-picture-by-name). Logos and drawings go in the website’s `public` folder.

### Start with a picture

`start` can give the slot a file from the code, so you see a real picture while you build. Import the file, or give its address in the `public` folder, such as `/harbour.jpg`. Leave `photo` out of `start` to begin with none.

Wiblet copies the file into the media library, where it works like any other picture. If nobody replaces it, publishing the page publishes it, with the `alt` from the code. People can change that description in the admin.

Once the page is published, it keeps the picture it has. Changing the file in the code only changes pages that nobody has edited or published yet. If you add a slot to a page that’s already live, visitors see the code’s own file until the page is next published.

### Use a picture by name

Once the website is [connected to its Wiblet](#run-the-whole-site-with-its-real-content), put a picture in the media library from the website’s folder:

```sh
npx wiblet media add harbour.jpg --alt "The harbour at night"
```

It goes in `src/media.ts` under a name, and TypeScript knows every name in there:

```tsx
import { media } from '../media.ts'

<img {...media.harbour} />                  // anywhere in the code
start: { photo: media.harbour },            // or what a field starts with
```

- **The file isn’t in git.** It’s in the library, and on your computer in `.wiblet`. Commit `src/media.ts`. Someone else gets the file with `npx wiblet pull`.
- **For one that’s in the library already,** `npx wiblet media` lists them all with their ids, and `npx wiblet media use <id>` gives one a name.
- **The names and descriptions are yours to change** in `src/media.ts`. Keep the ids.
- **The admin sends these pictures to the live website,** within half a minute of a new build starting. Until then that picture is missing, so have the admin on when you deploy.
- **Adding one needs more than looking.** The first time, your browser asks to let this computer change drafts too, because that’s the level that can add media.

### Sizes for phones

Wiblet makes copies 480, 960 and 1600 pixels wide, and `{...content.photo}` lists them in `srcSet`, so a phone doesn’t download what a desktop needs. The browser assumes the picture fills the window. If it doesn’t, say how wide it is and it can choose a smaller one:

```tsx
<img {...content.photo} sizes="(min-width: 900px) 450px, 100vw" />
```

GIFs only come in the size they were added.

## Collections

Use a page when there’s one of it. Use a collection when people will add more, such as posts, projects or team members. You write one template, and they make the entries in the admin, or an agent does over MCP. Nobody has to touch the code.

```tsx
// src/posts.tsx
import { defineCollection, field, RichText } from 'wiblet'

export const posts = defineCollection({
  title: 'Blog posts',
  item: 'post',
  path: '/blog',
  fields: {
    title: field.text({ label: 'Title' }),
    summary: field.longText({ label: 'Summary' }),
    body: field.richText({ label: 'Post' }),
  },
  titledBy: 'title',
  component: ({ content, entry }) => (
    <article>
      <h1>{content.title}</h1>
      <p>{content.summary}</p>
      <RichText content={content.body} />
    </article>
  ),
})
```

Add it to the site, next to the pages:

```tsx
export default defineSite({
  // …
  collections: { posts },
})
```

- An entry lives at the collection’s `path` and its own last part, such as `/blog/first-post`. If a page has the same path, the page wins.
- `titledBy` is the text field that names an entry in the admin and in the browser’s tab.
- `start` is optional. It fills in some fields of each new entry.
- An entry can move to another address, and its `id` stays the same. Use `entry.path` for links, and never make one from the `id`.
- `entry` has the `id`, `slug`, `path`, `publishedAt` and `firstPublishedAt`, and in a [nested collection](#put-entries-under-each-other) its `parent` and `depth`. A preview of a new entry has no dates.
- The name in `collections` ties entries to their template, so keep it.
- **`title` and `path` are what it starts with.** People can change both in the admin, so ask for its address with [`useAddress`](#links-to-a-page). When the address changes, every entry moves along and the old addresses lead to the new ones.
- **An entry goes along with its collection’s options and search settings** until someone chooses something else for that entry.

To add many at once, such as from an older website, [put them in a JSON file](moving-a-website.md#bring-many-entries-at-once).

## Put entries under each other

Add `nested` to a collection when its entries belong in a tree, such as the sections and pages of a guide, or services within services. People then move entries under each other in the admin, and put them in the order they like. Any entry can have others under it, as deep as you want.

```tsx
export const guides = defineCollection({
  title: 'Guides',
  item: 'guide',
  path: '/guides',
  nested: true,
  fields: { title: field.text({ label: 'Title' }), body: field.richText({ label: 'Words' }) },
  titledBy: 'title',
  component: Guide,
})
```

| `nested` | An entry’s address | When it moves under another one |
| --- | --- | --- |
| `true` | Starts with the one it’s under: `/guides/start/first-page` | Its address changes, and the old one leads to the new one. So do those of everything under it |
| `'flat'` | Only its own: `/guides/first-page` | Its address stays the same |

Use `useTree` for a menu, and `useParents` for the links above a title:

```tsx
import { useParents, useTree, type Branch, type EntryInfo } from 'wiblet'
import { guides } from './guides.tsx'

const Items = ({ all }: { all: Branch<{ title: string }>[] }) => (
  <ul>{all.map(({ id, path, content, children }) => <li key={id}><a href={path}>{content.title}</a>{children.length > 0 && <Items all={children} />}</li>)}</ul>
)
export const Menu = () => <Items all={useTree(guides)} />
export const Above = ({ entry }: { entry: EntryInfo }) => <nav>{useParents(guides, entry).map(({ id, path, content }) => <a key={id} href={path}>{content.title}</a>)}</nav>
```

- `useEntries` gives a nested collection in reading order: each entry, then everything under it. So the one before and the one after are its neighbours in that list. Each has a `depth`, and the id of its `parent`.
- Where an entry is belongs to its draft, like its words. Visitors see it move once it’s published, and undoing that puts it back.
- An entry can only go live once the one it’s under is. Search engines get the ones above it as its breadcrumbs.
- A template that shows its own collection, such as a menu in a guide, needs a type for its content that doesn’t come from the collection: `ContentOf<typeof fields>`, with the fields in a constant of their own.
- You can add `nested` to a collection that has entries already. They all start at the top. With `true`, no other collection can have a path inside this one’s.

## Show entries on other pages

A page gets only its own `content`. To show entries from a collection, use these inside any component:

```tsx
import { definePage, field, useEntries, useEntry } from 'wiblet'
import { posts } from './posts.tsx'

export default definePage({
  title: 'Home',
  path: '/',
  fields: { featured: field.entry({ label: 'Featured post', from: posts, optional: true }) },
  start: { featured: '' },
  component: function Home({ content }) {
    const featured = useEntry(posts, content.featured)
    const all = useEntries(posts)
    return (
      <>
        {featured && <h1><a href={featured.path}>{featured.content.title}</a></h1>}
        <ul>{all.map((post) => <li key={post.id}>{post.content.title}</li>)}</ul>
      </>
    )
  },
})
```

Both give you published content only, from the website’s own copy. Drafts never show in them, and the admin doesn’t have to be on. `useEntries` puts the newest first, by when each was first published, unless the collection is nested. `useEntry` gives `undefined` when nothing is chosen or the entry has been taken down, so handle that.

To give an entry or a list of them to a component of your own, use `EntryOf`:

```tsx
import { useEntries, type EntryOf } from 'wiblet'
import { posts } from './posts.tsx'

function PostList({ all }: { all: EntryOf<typeof posts>[] }) {
  return <ul>{all.map((post) => <li key={post.id}><a href={post.path}>{post.content.title}</a></li>)}</ul>
}

export const Latest = () => <PostList all={useEntries(posts).slice(0, 3)} />
```

`src/blog.tsx` in a new website is a whole blog made this way.

## Change the fields later

You can change them at any time. A new field gets its value from `start`. A removed field disappears from the admin and the website, but the draft keeps what it held. If the field comes back under the same name, or you go back to code that has it, so do its words.

A field can also become another kind. A text field that holds `2026-12-30` can become a date, and one that holds `25` can become a number. Anything that doesn’t fit starts again from `start`. If you take away an option that someone had chosen, the choice goes back to `start`, or to the first option.

## Search engines

This works with nothing to set up. Wiblet finishes each page’s `<head>` with a description, one lasting address (`canonical`), and the title, words and picture for share previews. The website also has a `/sitemap.xml` of what visitors can see, and a `/robots.txt`.

- **The address** in those is `WIBLET_SITE_ADDRESS`, such as `https://www.example.com`. Set it on the live website. You can also put `address` in `defineSite`. Without either, a live website leaves them out. On your own computer, it’s `localhost`.
- **The description** is the page’s first long text, and **the picture** is its first picture. If those are the wrong ones, say so with `seo`:

```tsx
export const people = defineCollection({
  // …
  seo: (content) => ({ description: `${content.name}, ${content.role}`, picture: '/team.png' }),
})
```

- **What someone writes in the admin wins** over `seo`, and `seo` wins over the page’s own words.
- **`seo: { title, description, picture, hidden }`** says it for a page once and for all. `hidden` is what the box in the admin starts with.
- **What a page is** goes in too, as [schema.org](https://schema.org) data, so search engines can show more than a link. An entry that’s a post, an article, a story, news or a guide is an `Article` with its dates. Every page but the home page says where it is in the website, and the home page says whose website it is. For anything else, only your code knows:

```tsx
seo: (content) => ({ structured: { '@type': 'Event', name: content.title, startDate: content.date } }),
```

- **`structured` in `defineSite`** says more about who the website is for, such as `{ '@type': 'LocalBusiness', telephone: '…' }`. Say only what visitors can also see.
- **`picture` in `defineSite`** is for pages that have none, and **`titles`**, such as `'{page} | {site}'`, is how each page’s title is made. Without it, that’s up to your layout. People can change both in the admin.
- **People add the phone number, the email address and the other pages about them** in the admin, for the same data. Theirs win over `structured`.
- **Your layout’s own tags stay.** If it already has a description or a canonical, Wiblet doesn’t add another.

Every page and collection gets four more fields for this. Their names start with `seo_`, so yours can’t. Names that start with `nest_`, and `page_title` and `page_address`, are Wiblet’s too. Your component never sees them.

## Let other programs read it

A website can also give its pages and entries as data, to an app or another website. Say what, and for whom:

```tsx
export default defineSite({
  // …
  api: { gear: 'anyone', pages: 'key' },
})
```

Then `/api/gear` has every piece of gear. [The website’s own API](using-the-api.md#the-websites-own-api) says how it works. Without `api`, there isn’t one.

## Ask for a key or a setting

Code that needs a key, or anything else that differs from one server to another, lists it in the site and reads it from `process.env`:

```tsx
export default defineSite({
  // …
  settings: {
    SHOP_KEY: { label: 'the key for the shop’s stock list' },
    SHOP_NAME: { label: 'what the shop is called', optional: true, public: true },
  },
})
```

```ts
const stock = await fetch('https://shop.example/stock', { headers: { authorization: `Bearer ${process.env.SHOP_KEY}` } })
```

The admin then asks an owner for each one, and [the website gets it from there](plugins.md#settings-and-secrets). That goes for [the admin on your own computer](plugins.md#on-your-own-computer) too.

- **`label`** says what it is, for whoever has to find it.
- **`optional`** means that the website works without it, so nobody is told that it’s missing.
- **`title`**, **`find`** and **`link`** are for whoever has to get it: what people call it, where it is, and the page to open.
- **`plain`** means that it isn’t a secret, so the admin and agents can read it.
- **`public`** means that visitors may see it, so it’s plain too. A page that shows any other one can’t go live, if it has 8 letters or more, so a key doesn’t end up there by mistake.

Read it where it’s used, not at the top of a file. Otherwise the whole website stops when it’s missing, and the admin can’t tell what it needs. Don’t start its name with `VITE_`, because those end up in the code that visitors’ browsers get.

## The layout

`layout` in `src/site.tsx` is a React component for the whole document, from `<html>` down. Put the header and footer there. Files in `public` are served from `/`.

It gets the page’s `title` and `path`, and `site.name`, which is what people call the website now. Don’t write the name in the code a second time, or the two won’t match once someone changes it. People can also choose the icon in the browser’s tab. Theirs goes in place of your layout’s `<link rel="icon">`.

### What every page has

The menu, the footer and the words for a missing page belong to no page, so `shared` makes them fields of the website itself:

```tsx
// src/site.tsx
import { defineShared, defineSite, field, useShared, type LayoutProps } from 'wiblet'

const shared = defineShared({
  fields: {
    menu: field.list({ label: 'Menu', item: 'link', fields: { link: field.link({ label: 'Link' }) } }),
    footer: field.longText({ label: 'Words at the foot of each page' }),
    missing: field.text({ label: 'What a missing page says' }),
  },
  start: { menu: [{ link: { label: 'About', href: '/about' } }], footer: 'Made in Sydney.', missing: 'There’s no page here' },
})

function Layout({ title, site, children }: LayoutProps) {
  const { menu, footer } = useShared(shared)
  return (
    <html lang="en">
      <head><title>{`${title} | ${site.name}`}</title></head>
      <body>
        <header><a href="/">{site.name}</a> {menu.map(({ link }) => <a key={link.href} href={link.href}>{link.label}</a>)}</header>
        <main>{children}</main>
        <footer>{footer}</footer>
      </body>
    </html>
  )
}

export default defineSite({
  name: 'My website',
  layout: Layout,
  shared,
  notFound: () => <h1>{useShared(shared).missing}</h1>,
  pages: { home },
})
```

- **`useShared` works anywhere:** in the layout, in `notFound`, and in any component.
- **People change them** in the admin, under **Settings**, **Website**, with the page beside them. One publish changes every page.
- **They work at once,** like options. Nobody has to publish anything for `start` to show.
- **Any kind of field works,** except sections. Names that start with `site_` are Wiblet’s own.
- **There’s one `shared` for a website.** For more of something, such as a team, make a collection.

### Stylesheets and fonts

Both ways of adding CSS work, and the admin’s preview shows both:

- **`import './card.css'`** in any component puts that file on every page. So does a CSS module, such as `import styles from './card.module.css'`.
- **`import styles from './site.css?url'`** gives its address, for a `<link rel="stylesheet" href={styles} />` that you place in the layout yourself. A new website starts with one.

Imported files come at the end of the head, after the ones that the layout links to, so they win when two say something about the same thing. For a font of your own, put the file beside the CSS and name it with `url('./my-font.woff2')`.

Pages are drawn on the server and send no JavaScript of their own, so state, effects and click handlers don’t work in them yet. For a form, use [the Forms plugin](plugins.md#forms).

## The Bridge

The admin asks the website which pages it has, and sends it finished content. The website never calls the admin. A website that runs from its code on the same computer also gets the drafts and who’s working on them, which it forgets when it stops. A live one refuses them. Both use a key that Wiblet makes in the website’s `.wiblet/keys.json` on first run.

A [live website](#go-live) belongs to itself. It has its own code, its own copy of what was published, and its own copy of the parts of Wiblet it runs on. Changing, updating or breaking the admin doesn’t change it. Only publishing, taking something down, deploying a new build or changing one of its secrets does.

If the admin and the website are from versions that can’t work together, the admin says so and leaves the website as it is.

Before it accepts new content, the website draws the page with it. If your code fails, the old version stays live and the admin shows the error.

What was published is kept in `.wiblet` in the website’s folder, pictures included. The admin keeps the drafts, the history and the media library in `.wiblet/admin` there. For the docs website, that part is `.wiblet` in Wiblet’s own folder. Back all of it up, because git doesn’t have it.

## Update from the first version

Pages used to show their `start` content before they were published. Now they’re private until then. After you update, any page that was never published gives visitors “not found”.

The terminal lists those pages when the website starts. Open each one in the admin and press **Publish**, or ask an agent to. Pages you had already published stay as they were, and so do your drafts.

## Go live

> **To have Wiblet build your commits, with a draft website first, read [Deploying a website](deploying.md).** This is the way to do it by hand. The admin then has no copy of the code, so the website draws the drafts itself, and nothing tries them out before they’re published.

`npm run dev` runs the website from its source, for working on it. A live website runs from a build.

```sh
npm run build
```

That makes `dist` in the website’s folder. For the docs website, it’s `npm run build:site` in Wiblet’s folder. It holds everything the website needs, Wiblet’s part included, so a server needs Node 24, and a Postgres database if a plugin keeps something. It never looks at your repository or the admin. If a build fails, the last one stays as it was.

To try it on your own computer, run `npm start` in the website’s folder. That builds the website and runs it from `dist` alone, with the content you’ve already published. Stop `npm run dev` first. It doesn’t follow the code: after a change, stop it and start it again. When something in `src` or `public` is newer than the build, the admin says so. The website’s own admin runs with it, to publish to it. For the docs website, run `npm run live` and `npm run admin` in Wiblet’s folder.

On a server, copy `dist` there and run it:

```sh
node dist/server.js
```

| Setting | What it’s for |
| --- | --- |
| `WIBLET_SITE_KEY` | Needed. The key that the admin publishes with, at least 24 characters |
| `WIBLET_DATA` | Needed. A folder for the published content |
| `WIBLET_SITE_ADDRESS` | Where visitors open it, such as `https://www.example.com`. Search engines need it |
| `WIBLET_DATABASE_URL` | Only if a plugin keeps something, as Forms does. [More about the database](deploying.md#the-websites-database) |
| `PORT` | The port, 4800 unless you say |
| `HOST` | `127.0.0.1` unless you say, which only this computer can reach. Use `0.0.0.0` in a container |

- **Keep `WIBLET_DATA` outside `dist`,** on storage that outlasts a deploy. It’s the only copy of the content that the website uses. Back it up.
- **Put it behind HTTPS.** Wiblet doesn’t do that itself, and the key would otherwise travel in the open.
- **To deploy a new version** by hand, replace `dist` and restart. The content stays. To go back, put the old `dist` in place.
- **To publish to it,** run [the admin on a server](on-a-server.md) too, or start the one on your computer with `WIBLET_SITE_URL` set to the website’s address and `WIBLET_SITE_KEY` set to the same key. An admin works with one website at a time.
