# 3 · Fields

A field is a piece of a page that people change in Wiblet. This line names one, says what it starts with, and prints it:

```tsx
// template/pages/home.tsx
import { date, longText, option, text } from 'wiblet';

const inWords = (day: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(day));

export function Home() {
  const heading = text('heading', 'A light on the point since 1871');
  const intro = longText('intro', 'Climb the ninety steps, and see three islands on a clear day.');
  const notice = text('notice', undefined, { label: 'Notice', help: 'Only when something is different from usual.' });
  const opens = date('opens', '2027-03-06', { label: 'First day of the season' });
  const tone = option('tone', { calm: 'Calm', bold: 'Bold' }, 'calm');
  return <div className={tone.value === 'bold' ? 'bold' : undefined}>
    {notice.filled && <p role="note">{notice}</p>}
    <h1>{heading}</h1>
    {intro.filled && <p>{intro}</p>}
    {opens.filled && <p>We open on {opens.as(day => inWords(day))}.</p>}
  </div>;
}
```

There is no second place to list a field in. Wiblet draws your pages once and finds them.

## The rules

- **Ask for a field at the top of a component, like a hook.** Then use it below, in any condition or loop. In a component that is only drawn sometimes, Wiblet wouldn’t find it, and the check says so. Ask for it above, and hand it down.
- **Any field can be empty.** Draw the page so that it still makes sense.
- **An ID means one thing on the whole site.** It begins with a small letter, and has letters, digits, `-` and `_`. Two pages can both have `lead`, each with its own words in it, but it is one kind of field with one label. A page and the site details can’t share one, nor can a page and [an entry](4-collections.md).
- **An ID is for good** once the site is in use, because people’s words are kept under it. Change the label as you like.
- **What a field starts with is for a new site.** Once the site is in Wiblet the words belong to its editors, and yours never write over them.
- **Text is plain.** There are no links or bold words in a field. Write those in the code, with a field before, in and after them.

## Use a field

| Write | What you get |
| --- | --- |
| `{hours}` | Prints it. People can press it on the page to change it |
| `hours.filled` | Whether to draw what is round it. For visitors: whether there is something in it. For an editor always true, so that they see where it goes |
| `hours.value` | What is in it, or `null`. To decide something with, not to print |
| `{hours.as(words => …)}` | Prints it your own way, and people can still press it. It isn’t asked when the field is empty |
| `` `${hours}` `` | Only its words. For an attribute, `<title>` or a style |

**`hours` itself is an object.** So `hours && …` is always true, and `hours === 'x'` never is. Write `hours.filled && …` and `hours.value === 'x'`.

What `as` gives comes in an element of its own, so put paragraphs in a `<div>` and not in a `<p>`.

## Every kind

Each takes an ID, then what it starts with, then `{ label, help }`. Leave out the last two as you like. With no start, write `undefined` before the label, but for `document`, which never has one.

| Write | What people get | `.value` |
| --- | --- | --- |
| `text('hours', 'Eleven until dusk', { label: 'Opening hours' })` | One line of words | `string` |
| `longText('story', 'It began with a wreck.', { help: 'Two or three sentences.' })` | Several lines. It prints a new line as a line break | `string` |
| `date('since', '1871-06-01', { label: 'Since' })` | A date | `string`, as `1871-06-01` |
| `picture('view', { asset: 'door', alt: 'A green door.', crop: { x: 50, y: 20, zoom: 100 } }, { label: 'The view' })` | A picture, its description and which part of it to show | `{ asset, alt, crop }`. In `as` you get `{ src, alt, style }` |
| `document('guide', { label: 'The guide' })` | A file, such as a PDF, and what its link says | `{ file, words }` |
| `video('tour', { from: 'vimeo', id: '76979871', title: 'Up the stairs' }, { label: 'The tour' })` | A film on YouTube or Vimeo | `{ from, id, title }` |
| `option('season', { summer: 'Summer', winter: 'Winter' }, 'summer', { label: 'Season' })` | One of a few that you name. Say which one it starts with, and it is never empty | `'summer'` or `'winter'` |
| `colour('sky', '#bcd7e8', { label: 'Colour of the sky' })` | A colour | `string`, as `#bcd7e8` |
| `choice('keeper', 'keepers', 'ada', { label: 'Keeper' })` | One of a list in `wiblet.json` | The ID, as `ada`. It prints the label |
| `title` | The name of the page. It isn’t called, and has no ID | `string` |

For `choice`, the list is in `wiblet.json`:

```json
"records": {
  "keepers": [
    { "id": "ada", "label": "Ada Quill" },
    { "id": "ines", "label": "Ines Marlow" }
  ]
}
```

In a picture’s `crop`, `x` and `y` say which point to keep in sight, in per cent, and `zoom` is from 100 to 400. `asset` is the ID of one of [the project’s pictures](2-pages.md#pictures).

**The label comes from the ID** when you give none: `openingHours` is “Opening hours”.

## What the whole site has once

**`details`** has the same kinds, and one value for the whole site: `details.text('phone', '01632 960 142')`. Use it in any component. It is for the site’s name, a phone number, an address.

**`design`** is the same, for what goes into a style: `design.colour('accent', '#7a3b1d')`, and then `` <style>{`:root{--accent:${accent}}`}</style> ``. What you start it with can be anything, such as `design.text('font', '"Gill Sans", serif')`. What people put in its place can only be a colour, a number or plain words, so nothing they write breaks the sheet.

## Menus

`menu('main', 'Main menu', links)` prints a link for each item, with `aria-current="page"` on the page that is open. People change the items in Wiblet. An item that it starts with is a page from `template/site.tsx`, `{ label: 'Come and see', entry: visit }`, or `{ label: 'The harbour', href: 'https://harbour.example' }`.

For your own markup:

```tsx
// template/pages/not-found.tsx
import { menu } from 'wiblet';

export function NotFound() {
  const elsewhere = menu('lost', 'On the page that isn’t there', [{ label: 'The front page', href: '/' }]);
  return <>
    <h1>There is no page here</h1>
    <ul>{elsewhere.as(links => links.map(l => <li key={l.href}><a href={l.href} aria-current={l.here ? 'page' : undefined}>{l.label}</a></li>))}</ul>
  </>;
}
```

Next: [Collections](4-collections.md).
