# 2 · Pages

The examples on this page use three files that you don’t have yet: a picture, a drawing and a font. For the first two this will do. Save it as `pictures/door.svg`, and again as `template/mark.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><path fill="#363" d="M0 0h3v2H0z"/></svg>
```

Name the first in `wiblet.json`, after `"template": …`, with a comma between:

```json
"pictures": [
  { "id": "door", "label": "The green door", "file": "pictures/door.svg" }
]
```

The font is `brand/letters.woff2`. If you have none, leave out the line that imports it, and `@font-face{…}`.

## Add a page

Two steps. First the component:

```tsx
// template/pages/visit.tsx
import { longText, picture, text, title } from 'wiblet';

export function Visit() {
  const hours = text('hours', 'Friday to Sunday, eleven until dusk', { label: 'Opening hours' });
  const photo = picture('photo', { asset: 'door', alt: 'A green door in a white wall.' });
  return <article>
    <h1>{title}</h1>
    {hours.filled && <p className="hours">Open {hours}</p>}
    <p>{longText('directions', 'Ring the bell by the green door.')}</p>
    {photo.filled && <div className="frame">{photo}</div>}
  </article>;
}
```

Then list it in `template/site.tsx`, as below. `page('visit', '/visit', 'Visit', Visit)` is an ID, the address, the title and the component. `{title}` prints the title, so that people can change it on the page.

## One design for many pages

People can make new pages in Wiblet, from the design of any page in your list. For one that is only there to make others from:

```tsx
// template/pages/words.tsx
import { longText, title } from 'wiblet';

const paragraphs = (words: string) => words.split(/\n\s*\n/).map((part, n) => <p key={n}>{part}</p>);

export function Words() {
  const body = longText('body');
  return <article className="words">
    <h1>{title}</h1>
    <div>{body.as(paragraphs)}</div>
  </article>;
}
```

`template('words', 'Words', Words)` is the design, and `words.page('about-us', '/about', 'About', { … })` is a page that has it from the start, with the words for its fields.

`paragraphs` begins a new paragraph at each empty line. A single new line in the words stays one with `white-space: pre-line`, as in the style sheet below.

## The list of pages

```tsx
// template/site.tsx
import { page, site, template } from 'wiblet';
import { Layout } from './layout';
import { Home } from './pages/home';
import { NotFound } from './pages/not-found';
import { Visit } from './pages/visit';
import { Words } from './pages/words';

const home = page('home', '/', 'Home', Home);
const visit = page('visit', '/visit', 'Visit', Visit);
const words = template('words', 'Words', Words);
const about = words.page('about-us', '/about', 'About', { body: 'The first lamp burned whale oil.\n\nThe one there now is no bigger than a thumb.' });

export const { parts, pages, render } = site({
  layout: props => <Layout links={[home, visit, about]} {...props} />,
  pages: [home, visit, words, about], // Every page of the site is in this list.
  notFound: NotFound,
});
```

- **Keep the last lines as they are:** Wiblet reads `parts`, `pages` and `render` from this file. Write the pages above them, as `site(…)` draws them right away.
- **An address** is `/` or like `/visit/by-boat`, with small letters, digits and hyphens. Link to it with an ordinary `<a href="/visit">`. The check finds a link that leads nowhere.
- **`notFound`** is what a visitor gets at an address that the site doesn’t have. It isn’t a page of its own, so its words are in the code, or in [`details`](3-fields.md#what-the-whole-site-has-once).

## The layout

What is round every page is one component, with the whole of `<html>`:

```tsx
// template/layout.tsx
import type { ReactNode } from 'react';
import { design, details, menu, usePage, type Item } from 'wiblet';
import manifest from '../wiblet.json';
import letters from '../brand/letters.woff2';
import mark from './mark.svg';
import style from './site.css';

export function Layout({ links, children }: { links: Item[]; children?: ReactNode }) {
  const name = details.text('siteName', manifest.name), phone = details.text('phone', '01632 960 142');
  const accent = design.colour('accent', '#7a3b1d');
  return <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width" />
      <link rel="icon" href="data:," />
      <title>{usePage().title} | {name}</title>
      <style>{`@font-face{font-family:Lamp;src:url("${letters}")} :root{--accent:${accent}}`}{style}</style>
    </head>
    <body>
      <a className="skip" href="#main">Skip to the page</a>
      <header>
        <a href="/"><img src={mark} alt="" width="32" height="32" /> {name}</a>
        <nav aria-label="Main">{menu('main', 'Main menu', links)}</nav>
      </header>
      <main id="main">{children}</main>
      {phone.filled && <footer>Call us: {phone}</footer>}
    </body>
  </html>;
}
```

- **`usePage()`** gives the `title` and `path` of the page that is open, whichever it is: also for an entry, and for “Page not found”.
- **`details`** is what the whole site has once, and **`design`** is for its styles. **`menu`** is a list of links that people change. [More about all three](3-fields.md#what-the-whole-site-has-once).

## Styles

A style sheet comes in as words: `import style from './site.css'`. Print it in the layout’s `<style>`, as above. Class names stay as you write them.

```css
/* template/site.css */
* { box-sizing: border-box }
:root { color-scheme: light dark }
body { margin: 0; font: 1.125rem/1.6 Lamp, system-ui, sans-serif }
header, main, footer { max-width: 42rem; margin: 0 auto; padding: 1.25rem }
nav { display: flex; flex-wrap: wrap; gap: 1rem }
a { color: var(--accent) }
h1 { line-height: 1.15; overflow-wrap: anywhere }
img { max-width: 100%; height: auto }
.frame { aspect-ratio: 3 / 2; overflow: hidden }
.frame img { display: block; width: 100%; height: 100%; object-fit: cover }
.words p { white-space: pre-line }
.skip { position: absolute; left: -99rem }
.skip:focus { left: 1rem; top: 1rem; padding: .5rem 1rem; background: Canvas }
```

- **A sheet can’t bring another file:** no `@import`, and no `url(…)` of a font or a picture. Import that file in your code, and write the one rule that needs it in the layout, like `@font-face` above.
- **For one element,** `style={{ marginTop: 0 }}` works as in any React.
- There are no CSS modules and no Tailwind. Nothing builds them.

## Fonts

Put the file in the project, import it, and write its `@font-face` in the layout, as above. WOFF2, WOFF, TTF or OTF, at most 1 MB. WOFF2 with only the letters that you need is the smallest. A font from another site, such as Google Fonts, doesn’t reach visitors: download it, if its licence lets you.

## Pictures

There are two kinds, and it matters which one you want.

**A part of the design,** which only you change. Import it, and use it as the address: `import mark from './mark.svg'`, then `<img src={mark} alt="" />`. SVG, PNG, JPEG, WebP or GIF, at most 1 MB. There is no `public` folder.

**One that people change** is a field: `{picture('photo')}`. It prints an `<img>` with the description that they give it. It is empty until someone chooses one. To start with one of yours, name it in `wiblet.json`:

```json
"pictures": [
  { "id": "door", "label": "The green door", "file": "pictures/door.svg" }
]
```

Then `picture('photo', { asset: 'door', alt: 'A green door in a white wall.' })` starts with it. SVG, PNG, JPEG or WebP, at most 1 MB.

**Put it in a frame that cuts off what is outside,** like `.frame` in the style sheet above. People can zoom in on a part of a picture, and without a frame the rest of it lies over your page.

For your own `<img>`, `{photo.as(p => <img {...p} className="wide" loading="lazy" />)}`. Keep `{...p}` first: it has the address, the description and the part that people chose to show.

## Films and files

- **A film** from YouTube or Vimeo is a field: `{video('tour')}`. People paste its address in Wiblet. The page shows its name and a button, and nothing is asked of YouTube or Vimeo until a visitor presses it. You can’t write an `<iframe>` or a `<video>` yourself.
- **A file to read,** such as a PDF, is a field as well: `{document('guide')}`. It prints a link with the file’s name, kind and size. People add the file in Wiblet.

Both are empty until someone fills them in, so draw what is round them only when there is something: `{tour.filled && <section><h2>See inside</h2>{tour}</section>}`.

## What a page can’t do

- **No scripts for visitors:** no `useState`, `useEffect`, `onClick` or `'use client'`. For something that opens and closes, use `<details>`. CSS does a lot of the rest.
- **No form.** Give an address to write to: `<a href="mailto:keeper@example.com">`.
- **No packages from npm** in a page. `react` and `wiblet` are there. Copy a small function into the project if you need one.
- **Nothing from another site:** no picture, font, style sheet or map in a frame. Link to it.
- **Nothing that follows the clock or chance.** Pages are drawn when someone publishes, not when a visitor comes, so `new Date()` would stand still. The check doesn’t say so. It stops at `Math.random()` only when two drawings happen to differ. [What to do for events that are over](4-collections.md#what-is-coming-up).

Next: [Fields](3-fields.md).
