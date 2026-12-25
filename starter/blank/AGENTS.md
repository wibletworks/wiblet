# How this site works

A website for Wiblet. Its pages are React components in TypeScript. In them you mark the words and pictures that people change, and Wiblet gives those people an editor for them. Everything you need to know is on this page.

```sh
npm install
npm run dev     # a live preview. It keeps running. Open the address it prints as it is, not with localhost
npm run check   # what is wrong, with its line and how to mend it. It ends
```

**Run `npm run check` after each change,** and mend all it says, also under “Worth a look”. If one of those is as it should be, begin a comment on the line above it with `on purpose`.

## A page

```tsx
// template/pages/visit.tsx
import { longText, picture, text, title } from 'wiblet';

export function Visit() {
  const hours = text('hours', 'Friday to Sunday, eleven until dusk', { label: 'Opening hours' });
  return <article>
    <h1>{title}</h1>
    {hours.filled && <p>Open {hours}</p>}
    <p>{longText('directions', 'Ring the bell by the green door.')}</p>
    {picture('photo')}
  </article>;
}
```

Then list it in `template/site.tsx`: `const visit = page('visit', '/visit', 'Visit', Visit);` and `pages: [home, visit]`. That is an ID, the address, the title and the component.

**A design for many pages,** that people can choose for new ones: `const words = template('words', 'Words', Words);` and, for a page that has it from the start, `words.page('about', '/about', 'About', { body: 'What it says at first.' })`. Put both in `pages`.

## A field

`text('hours', 'What it says at first')` names a field, says what it starts with and prints it. There is no second place to list it.

- **Ask for a field at the top of a component, like a hook.** Then use it below, in any condition or loop.
- **`hours.filled`** says whether to draw what is round it. It is always true for an editor, who has to see the field to fill it in. **`hours.value`** is what is in it, or `null`, also when `filled` is true.
- **`hours` itself is an object.** So `hours && …` is always true and `hours === 'x'` never is, and the check can’t tell you.
- **Print the field itself, `{hours}`,** so that people can press it on the page. `` `${hours}` `` is only for attributes, `<title>` and styles.
- **To print it your own way:** `{day.as(d => inWords(d))}`. It isn’t asked when the field is empty.
- **`text('notice')`** starts empty, for something that isn’t always there.
- **An ID means one thing on the whole site,** and is for good once the site is in use. Two pages can both have `lead`, each with its own words in it. But a page and an entry can’t both have `photo`, and nor can a page and the site details. Change a label as you like, with `{ label: 'Opening hours', help: 'One line.' }` at the end.
- **What a field starts with doesn’t reach a site that is in use.** By then the words belong to its editors.

| Write | For |
| --- | --- |
| `text`, `longText` | Words on one line, or on several. `{about}` prints a new line as a line break. [For paragraphs](#paragraphs), print it yourself |
| `date('day')` | `2027-03-06` |
| `picture('photo')` | A picture that people choose, as an `<img>` with its description. For your own: `photo.as(p => <img {...p} className="wide" />)` |
| `document('guide')`, `video('tour')` | A link to a file, and a film from YouTube or Vimeo |
| `option('tone', { calm: 'Calm', bold: 'Bold' }, 'calm')` | One of a few, to decide with: `tone.value === 'bold'` |
| `title` | The name of the page |

### Paragraphs

```tsx
const paragraphs = (words: string) => words.split(/\n\s*\n/).map((part, n) => <p key={n}>{part}</p>);

<div>{about.as(paragraphs)}</div>
```

Put it in a `<div>` and not in a `<p>`. What `as` gives comes in an element of its own, so that people can press it.

**What the whole site has once,** such as its name or phone number, is `details.text('phone', '01632 960 142')`, in any component. **For styles** there is `design.colour('accent', '#7a3b1d')`, used as `<style>{`:root{--accent:${accent}}`}{style}</style>` in the layout. **A menu** is `menu('main', 'Main menu', links)`, which prints a link for each. Hand it the pages from `template/site.tsx`: `layout: props => <Layout links={[home, visit]} {...props} />`, where `links` is an `Item[]` from `'wiblet'`. For your own markup: `nav.as(links => links.map(l => <li key={l.href}><a href={l.href} aria-current={l.here ? 'page' : undefined}>{l.label}</a></li>))`.

## A picture, a font and styles

- **Part of the design:** put the file in this project and import it. `import logo from './logo.svg'`, then `<img src={logo} alt="…" />`. There is no `public` folder.
- **One that a picture field starts with:** add `"pictures": [{ "id": "door", "label": "The green door", "file": "pictures/door.jpg" }]` to `wiblet.json`, and write `picture('photo', { asset: 'door', alt: 'A green door.' })`.
- **Styles** are in `template/site.css`, imported as words and printed in the layout. For a font, `import letters from '../brand/letters.woff2'` and write its `@font-face` in the layout’s `<style>`, with `src:url("${letters}")`.
- SVG, PNG, JPEG, WebP, GIF, WOFF2, WOFF, TTF and OTF, each at most 1 MB.

## A collection

Many things alike, such as events. Write its pages, and then someone makes the collection in Wiblet with one press.

```tsx
// template/pages/events.tsx
import { collection, useEntries, type CollectionEntry } from 'wiblet';

export const events = collection('event', { plural: 'Events' });

export const EventList = () => <ul>
  {useEntries(events).map(e => <li key={e.id}><a href={e.path}>{e.title}</a> {e.date('day')}</li>)}
</ul>;

export function EventPage({ entry }: { entry: CollectionEntry }) {
  const about = entry.longText('about');
  return <article>
    <h1>{entry.title}</h1>
    <p>{entry.date('day')}</p>
    {about.filled && <p>{about}</p>}
    {entry.picture('cover')}
  </article>;
}
```

Add `entryPages('/events', EventPage, { of: events })` to `pages`, and put `<EventList />` on a page. The preview shows invented entries. Once the site is in Wiblet, an owner opens **Settings → Collections and fields** and presses **Make events**.

- A field of an entry can be `text`, `longText`, `date`, `picture`, `document`, `video`, or `choice('host', 'person')`, which leads to an entry of another collection. **Its ID has only small letters, digits and hyphens,** such as `front-photo`.
- Add `{ label: 'Price', sample: '$ 40' }` for its label in Wiblet, and for words to try it with that look real.
- Where a word decides what is listed, give one to try it with: `.filter(e => e.text('state', { sample: 'Open' }).value === 'Open')`.
- Entries come by name. Sort them as any list.

## What a page can’t do

- **No scripts for visitors:** no `useState`, `useEffect`, `onClick` or `'use client'`. `<details>` opens and closes without one. A form can’t be sent. Offer a `mailto:` link.
- **No packages from npm,** and nothing from outside this folder. `react` and `wiblet` are there. `package.json` is only for the tools.
- **Nothing that follows the clock or chance.** Pages are drawn when someone publishes, not when a visitor comes, so `new Date()` would stand still. The check doesn’t say so.
- **Any field can be empty,** and a list can have nothing in it. Draw the page so that it still makes sense. The bar at the foot of the preview shows the pages as an editor has them, and with every field empty. It stays that way until you choose another. A list with nothing in it isn’t shown there, but the check draws one.

## Before you hand it over

1. `npm run check` says that the site is sound.
2. Every piece of words that someone may want to change is a field, with a label that they would understand.
3. Commit, `wiblet.json` too. There is no build result to commit.

Leave these to whoever looks after the site: importing it into Wiblet, updating it there, and publishing.
