# Building a website

A Wiblet website is a React project. You write the pages, and each page says which parts people can edit. Wiblet makes the form from that.

For now a website lives in the Wiblet repository, in the `sites` folder. This one is `sites/docs`.

## Run it

You need Node 24 or newer.

```sh
npm install
npm run dev
```

The admin opens at `http://localhost:4700` and the website at `http://localhost:4800`. Open pages reload when you change the website’s code. Restart the command after changing Wiblet’s own code.

If a port is taken, set `WIBLET_ADMIN_PORT` or `WIBLET_SITE_PORT` to another number.

They are two processes. `npm run site` runs the website alone, and `npm run admin` runs the admin alone.

## Make a page

```tsx
// src/pages/about.tsx
import { definePage, field } from 'wiblet'

export default definePage({
  title: 'About',
  path: '/about',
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
import about from './pages/about.tsx'

export default defineSite({
  name: 'My website',
  layout: Layout,
  pages: { home, about },
})
```

It’s in the admin the next time you look. TypeScript knows what `content` holds from the fields.

- `start` is what the page shows until it’s first published.
- The name in `pages`, such as `about`, ties the page to its content. Keep it when you change the title or the path.
- A page with no `fields` works too. The admin lists it as written in code.

## Fields

| Field | What the page gets |
| --- | --- |
| `field.text` | One line of text |
| `field.longText` | Text, with its line breaks |
| `field.link` | `{ label, href }` |
| `field.list` | A list of items, each with the same fields. An item can’t hold another list |

Each one takes a `label`, and can take `help` and `optional`. Text and lists can take `max`. Fields must be filled in before publishing unless they’re `optional`.

## Change the fields later

You can change them at any time. A new field gets its value from `start`. A removed field disappears from the draft the next time someone saves it, and what it held is still in the versions published before.

## The layout

`layout` in `src/site.tsx` is a React component for the whole document, from `<html>` down. Put the header, footer and stylesheet there. Files in `public` are served from `/`.

Pages are drawn on the server and send no JavaScript of their own, so state, effects and click handlers don’t work in them yet.

## The Bridge

The admin asks the website which pages it has, and sends it finished content. The website never calls the admin. Both use a key that Wiblet makes in `.wiblet/keys.json` on first run.

Before it accepts new content, the website draws the page with it. If your code fails, the old version stays live and the admin shows the error.

What was published is kept in `.wiblet/published.json` in the website’s folder. Back it up with the admin’s `.wiblet/wiblet.db`.

## What isn’t here yet

There’s no build for a live server. `npm run dev` is for your own computer.
