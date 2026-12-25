# Working on this site

A website for Wiblet. Its pages are React components in TypeScript. In them you mark the words and pictures that people change, and Wiblet gives those people an editor for them. **All you need is in [`docs/`](docs/README.md).** Before you write anything, read [Pages](docs/2-pages.md) and [Fields](docs/3-fields.md), and for many things alike [Collections](docs/4-collections.md). Don’t go by what you know of Next.js or of other systems for content.

```sh
npm install
npm run dev     # a live preview. It keeps running. Open the address it prints as it is, not with localhost
npm run check   # what is wrong, with its line and how to mend it. It ends
```

**Run `npm run check` after each change,** and mend all it says, also under “Worth a look”. If one of those is as it should be, begin a comment on the line above it with `on purpose`. [What the messages mean](docs/5-errors.md).

## A page in short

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

Then `page('visit', '/visit', 'Visit', Visit)` in `pages` in `template/site.tsx`.

## What goes wrong most

- **Ask for a field at the top of a component, like a hook,** and never in one that is only drawn sometimes.
- **`hours` is an object.** `hours && …` is always true, and the check can’t tell you. Write `hours.filled && …`, and `hours.value === 'x'` to compare. For an editor `filled` is always true, so `value` can be `null` even then.
- **Print the field itself, `{hours}`,** or `{hours.as(words => …)}`. `` `${hours}` `` and `hours.value` can’t be pressed on the page.
- **Any field can be empty, and any list.** The page still has to make sense.
- **An ID means one thing on the whole site,** and is for good once the site is in use. A page and an entry can’t share one, and nor can two collections. [Which can](docs/3-fields.md#ids).
- **No scripts for visitors:** no `useState`, `onClick` or `'use client'`. No form, no `<iframe>`, no package from npm, no file from another site.
- **Nothing that follows the clock or chance.** `new Date()` would stand still from the day someone publishes. The check doesn’t say so. [What to do for events](docs/4-collections.md#what-is-coming-up).
- **There is no `public` folder.** Import a picture, a font or a style sheet.

## Before you hand it over

1. `npm run check` says that the site is sound, with nothing under “Worth a look” that you can’t explain.
2. Every piece of words that someone may want to change is a field, with a label that they would understand.
3. You have looked at each page, at the width of a phone too, and before anything is written.
4. Commit, `wiblet.json` too. There is no build result to commit.

Leave these to whoever looks after the site: importing it into Wiblet, updating it there, and publishing.
