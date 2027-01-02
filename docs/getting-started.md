# Getting started

This is for a developer whose company has Wiblet’s admin on a server already. You start a website, add a page, a collection and a form to it, and put it live.

**Short of time?** Leave out steps 8, 9 and 13. The rest takes about half an hour, and all of it takes about an hour.

There are four places, and each step says which one it’s about:

- **Your computer** has your copy of the website and an admin of its own, to try things. Nobody else sees either.
- **The admin on the server** is where your company writes and publishes.
- **The draft website** shows everything that’s in that admin, to people with an account there.
- **The live website** is what visitors get.

## 1. What you need

- **Node 24 or newer.** `node --version` says which one you have.
- **Git, and somewhere to push the code,** such as GitHub. The admin gets your website from there.
- **The address of the admin,** such as `https://admin.example.com`, and an account there. An owner makes you one under **Settings**, **People**.

**No admin on a server yet?** Steps 2 to 4 and 6 to 9 only need your own computer, so you can try those first. To go live, [set Wiblet up on a server](deploying.md#set-it-up). You’re its owner then.

One Wiblet runs one website. In the admin, look under **Settings**, **Repository**. If there’s a repository already, that’s your company’s website: clone that one, run `npm install`, and go on from [step 3](#3-run-it). The first `npm run dev` may open your browser to let your computer copy what’s live. Leave out step 5.

## 2. Make the website

```sh
npm create wiblet our-website
```

The first time, npm asks if it may install `create-wiblet`. Then you get two questions:

- **What’s the website called?** The name that visitors see, such as `Our website`. You can change it later.
- **Where do you open its admin?** Press Enter for now. Step 5 connects the two, once the server has your code.

```sh
cd our-website
npm install
```

You should see `added`, a number and `packages`.

**If it says that Wiblet needs a newer Node,** install one and start this step again.

**If you’d rather start from a repository,** open [`wibletworks/wiblet-starter`](https://github.com/wibletworks/wiblet-starter) on GitHub, press **Use this template** and clone the result. It has the same files. Change the website’s `name` in `src/site.tsx` and in `package.json`.

## 3. Run it

```sh
npm run dev
```

You should see this. Both are only on your computer:

```
Website  http://localhost:4800
         Not published, so visitors can’t see: Home, About, Blog, Contact
Admin    http://localhost:4700
Examples 2 from posts.json, only on this computer
```

Open both. Keep this running, and use another terminal for the other commands. When you save a file, open pages show the change at once. **Ctrl+C** stops it.

**If it says that something is using port 4800,** it also says how to stop that, or which setting takes another port.

## 4. Look around

| Where | What it has |
| --- | --- |
| `src/site.tsx` | What the website is made of, and its name. Everything you add gets a line here |
| `src/layout.tsx` | The header, the menu and the footer |
| `src/site.css` | How it looks. The colours are at the top |
| `src/pages` | A page in each file |
| `src/blog.tsx`, `src/contact.tsx` | A collection, and a form |
| `src/plugins/subscribers` | An example plugin |
| `AGENTS.md` | What a coding agent has to know, with Wiblet’s rules |

The name that you gave is `name` in `src/site.tsx`. Change it there and save, and the top of the page says the new one at once.

The guides that this one links to are in `node_modules/wiblet/docs` as well.

## 5. Connect it to the admin on the server

First put the code somewhere that the server can reach. On GitHub, make a new repository with nothing in it, and keep it private. Then, in the website’s folder, with your own name in place of `you`:

```sh
git init -b main
git add -A
git commit -m "Start our website"
git remote add origin git@github.com:you/our-website.git
git push -u origin main
```

**If git says `Permission denied (publickey)`,** your computer has no key on GitHub yet. [GitHub says how to add one](https://docs.github.com/en/authentication/connecting-to-github-with-ssh).

Now the server gets that code. An owner does this once. If that isn’t you, send them the repository’s address and wait for their word.

1. Open **Settings**, **Repository** in the admin on the server.
2. Paste the repository’s address and press **Connect**. For a private one, that’s the kind that starts with `git@github.com:`.
3. The screen shows a key for a private repository, and a link to where GitHub takes it. Add it there, and leave **Allow write access** off.

You should see it get the code, build it and start a draft website. After a minute or so, **Pages** lists Home, About, Blog and Contact. Visitors see nothing yet.

**If it can’t read the repository,** the key isn’t there yet, or it’s on another repository. Wiblet keeps trying for an hour.

Then tell your copy of the website where that admin is. In its folder, with your own address:

```sh
npx wiblet connect https://admin.example.com
```

Your browser asks if this computer may look. Press **Let it in**. You should see this, because nothing is live yet:

```
Copied what’s live on Our website: 0 pages and entries, 0 pictures.
Kept what you published on this computer: posts/a-first-post, posts/what-a-post-can-hold.
```

The two that it kept are the example posts, which came with `npm run dev` and are only on your computer.

**If it says that Wiblet doesn’t have the website’s code yet,** the first build isn’t done. Wait for it, and run that again.

The address is in `package.json` now, and goes along when you push in step 10. Everyone who clones the website after that gets its content. Later on, `npx wiblet pull` copies what’s live again.

## 6. Make a page

What you put in `fields` is what people can change. Make `src/pages/visit.tsx`:

```tsx
import { definePage, field } from 'wiblet'

export default definePage({
  title: 'Visit us',
  path: '/visit',
  fields: {
    heading: field.text({ label: 'Heading', max: 70 }),
    intro: field.longText({ label: 'Introduction', help: 'Search engines show this too.', max: 320 }),
    photo: field.media({ label: 'Photo of the front door', optional: true }),
    hours: field.list({
      label: 'Opening hours',
      item: 'day',
      fields: {
        day: field.text({ label: 'Day or days', max: 40 }),
        open: field.text({ label: 'Open', help: 'Such as 9 to 5, or closed.', max: 40 }),
      },
    }),
  },
  start: {
    heading: 'Come and see us',
    intro: 'We’re next to the station. Ring the bell and we’ll come down.',
    hours: [{ day: 'Monday to Friday', open: '9 to 5' }, { day: 'Saturday', open: '10 to 2' }],
  },
  component: ({ content }) => (
    <>
      <h1>{content.heading}</h1>
      <p>{content.intro}</p>
      {content.photo && <img {...content.photo} />}
      <ul>{content.hours.map(({ day, open }, index) => <li key={index}><b>{day}</b> <span>{open}</span></li>)}</ul>
    </>
  ),
})
```

In `src/site.tsx`, **add** this under the other imports:

```tsx
import visit from './pages/visit.tsx'
```

And further down, **replace** the line that starts with `pages:`:

```tsx
  pages: { home, about, blog, contact, visit },
```

For the menu, do the same in `src/layout.tsx`. **Add** the import, and **replace** the line that starts with `const MENU`:

```tsx
import visit from './pages/visit.tsx'
```

```tsx
const MENU: Page[] = [about, visit, blog, contact]
```

You should see **Visit us** in the menu at `http://localhost:4800`. Now open **Pages** in the admin on your computer, `http://localhost:4700`, choose **Visit us** and press **Edit page**. Click the heading on the page and type. The box beside it says the same.

**If the page shows an error in place of your website,** it says the file and the line. It’s most often a comma that’s missing in `src/site.tsx`.

[Which kind of field to use](build-it-for-wiblet.md#which-kind-of-field), and [everything a page can do](building-a-website.md#make-a-page).

## 7. Make a collection and a form

A collection is for things that people add more of. Each one gets a page. Make `src/workshops.tsx`, which has a collection, the page that lists it, and a form to ask for a place:

```tsx
import { defineCollection, definePage, field, RichText, showDate, useEntries } from 'wiblet'
import { defineForm, Form } from 'wiblet/forms'

export const booking = defineForm({
  title: 'Ask for a place',
  fields: {
    name: { kind: 'text', label: 'Your name', autoComplete: 'name' },
    email: { kind: 'email', label: 'Your email address' },
  },
  button: 'Ask for a place',
  thanks: 'Thank you. We’ll write back to say if there’s room.',
})

export const workshops = defineCollection({
  title: 'Workshops',
  item: 'workshop',
  path: '/workshops',
  titledBy: 'title',
  fields: {
    title: field.text({ label: 'Title', max: 80 }),
    day: field.date({ label: 'Day' }),
    price: field.number({ label: 'Price in dollars', min: 0 }),
    about: field.richText({ label: 'What we’ll do' }),
  },
  component: ({ content }) => (
    <article>
      <h1>{content.title}</h1>
      <p>{showDate(content.day)}, ${content.price}</p>
      <RichText content={content.about} className="prose" />
      <h2>Ask for a place</h2>
      <Form form={booking} />
    </article>
  ),
})

export const workshopList = definePage({
  title: 'Workshops',
  path: '/workshops',
  fields: { heading: field.text({ label: 'Heading', max: 70 }) },
  start: { heading: 'Workshops' },
  component: function Workshops({ content }) {
    const all = useEntries(workshops)
    return (
      <>
        <h1>{content.heading}</h1>
        {all.length ? <ul>{all.map((one) => <li key={one.id}><a href={one.path}>{one.content.title}</a>, {showDate(one.content.day)}</li>)}</ul> : <p>Nothing is planned yet.</p>}
      </>
    )
  },
})
```

In `src/site.tsx`, **add** the import:

```tsx
import { booking, workshopList, workshops } from './workshops.tsx'
```

And **replace** the lines that start with `pages:`, `collections:` and `plugins:`:

```tsx
  pages: { home, about, blog, contact, visit, workshopList },
  collections: { posts, workshops },
  plugins: [forms({ forms: { contact: contactForm, booking } }), subscribers()],
```

In `src/layout.tsx`, **add** the import and **replace** the menu again:

```tsx
import { workshopList } from './workshops.tsx'
```

```tsx
const MENU: Page[] = [about, visit, workshopList, blog, contact]
```

Try it in the admin on your computer:

1. Open **Collections**, **Workshops** and press **New workshop**. Give it a title, and press **Create workshop**.
2. Fill in the day, the price and what you’ll do, and press **Publish**.
3. On the website, open **Workshops**, then your workshop, and send the form.

You should see what you sent in the admin, under **Forms**, **Newest answers**.

**If it won’t publish,** something isn’t filled in. The form says what. A number beside **Search** is only advice.

[More about collections](building-a-website.md#collections), and [more about forms](plugins.md#forms).

## 8. Change a setting

What’s on every page starts with what the code says, and people can change it without you. In the admin on your computer, open **Settings**, **Website**. Change the words of a link in the **Menu**, and press **Publish**.

You should see the new words in the menu on every page of the website.

**From then on, that menu is what people made it.** A link that you add to `MENU` in the code later doesn’t show by itself. The admin has both menus then, and asks which one to keep. Or add the link there.

A page has settings too, beside its form: its name, its address and whatever else you give it in `options`. [What goes in the code, and what in the admin](building-a-website.md#what-goes-in-the-code-and-what-in-the-admin).

## 9. Make the plugin yours

`src/plugins/subscribers/index.tsx` keeps the email addresses that visitors leave in the footer. Have it say how many came in the last week. Near the top, under the line that starts with `count:`, **add** this one:

```tsx
  lastWeek: async () => (await database<{ count: number }>`SELECT count(*) FROM subscribers WHERE at > now() - interval '7 days'`)[0]!.count,
```

Then show it to people. Further down, **replace** the line that starts with `{ kind: 'numbers'`:

```tsx
        { kind: 'numbers', items: [{ label: 'Subscribers', value: String(count) }, { label: 'In the last 7 days', value: String(await list(context).lastWeek()) }] },
```

And tell agents the same. Under `title: 'List the subscribers'`, **replace** the line that starts with `run:`:

```tsx
      run: async (context, { most = 50 }: { most?: number }) => ({ count: await list(context).count(), lastWeek: await list(context).lastWeek(), newest: await list(context).newest(Math.min(Math.max(1, Math.trunc(most)), 1000)) }),
```

Subscribe on your website. You should see **In the last 7 days** under **Subscribers** in the admin on your computer.

**If the admin says that the plugin has an error,** compare those three lines. The terminal that runs `npm run dev` says which one.

For a plugin of your own, copy the folder and change its `name`. [Writing a plugin](writing-a-plugin.md) goes through each part.

## 10. Check it and push it

```sh
npm run check
npm run build
git add -A
git commit -m "Add workshops and a page for visitors"
git push
```

You should see nothing from the first one but npm’s own lines, and `Built dist` from the second.

**If `check` lists things that people or agents can’t use well,** it says where, and what to do instead. They don’t stop you. An `error TS` does.

## 11. Bring it in and look at it

Open **Publish**, **Commits** in the admin on the server. Your commit shows up there within a minute or two, by itself, as **New in git**. Press **Bring it in**, or **Bring in all 2** if there are more. If an owner has [new commits come in by themselves](deploying.md#have-new-commits-come-in-by-themselves), it’s in already.

You should see **In Wiblet, not live** once it’s built. Press **Open the draft website** to see all of it, as only people with an account and [your guests](signing-in.md#let-a-guest-see-the-draft-website) can.

**If the build fails,** the screen has the end of what it said. Everything stays as it was. Fix it, push, and bring that in.

Only code goes up. So what you wrote, published or set in the admin on your computer isn’t here, such as the workshop. **This is where the real words go.** Open **Pages** here and write them. You can write a new page now, and it goes live together with its code in the next step. After that, **Forms** and **Subscribers** are in this menu too.

## 12. Publish it, and undo it

Open **Publish**. It lists the code, and every page that visitors don’t have yet. Everything is ticked, and a page that nobody has written yet goes live with the starter’s words. So write it first, or untick it. Then press **Put the website live**. Later on, that button says how many changes it publishes.

You should see **It’s live**, and a link to your website.

**If a page can’t go live,** the list says which one and why, and the others still can.

Now change some words on a page and publish that too. To take it back, press **Undo all of it**, then **Undo it**. Visitors get what they had before, code and words together, and your drafts stay.

**The very first time is different.** There’s no older code to go back to, so after undoing that, every address says that there’s no page. Publish again to bring them back.

## 13. Work with an agent

A coding agent can work in the website’s folder. It reads `AGENTS.md`, which has the rules and where the guides are.

Let it use the admin on your computer too, so it can try what it makes. With `npm run dev` running, for Claude Code:

```sh
claude mcp add --transport http wiblet-local http://localhost:4700/mcp && claude mcp login wiblet-local
```

Your browser asks what it may do. Editing and publishing is fine here, because nothing in this admin reaches the server. Start a new session with the agent after that, and ask for something, such as “Add a page about our team, with a list of people”.

An agent can use the admin on the server as well, as far as you let it. [Connecting an agent](connecting-an-agent.md) says how, and has the command for Codex.

## Then

- [Build it so Wiblet can use it](build-it-for-wiblet.md): the rules that keep a website easy to run.
- [Building a website](building-a-website.md): everything that pages, fields and collections can do.
- [Deploying a website](deploying.md): how code goes from a commit to live.
- [Using the admin](using-the-admin.md): for the people who write.
