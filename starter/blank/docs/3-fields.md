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
- **An ID means one thing on the whole site.** [Which can be the same](#ids).
- **An ID is for good** once the site is in use, because people’s words are kept under it. Change the label as you like.
- **What a field starts with is for a new site.** Once the site is in Wiblet the words belong to its editors, and yours never write over them.
- **Text is plain.** There are no links or bold words in a field. Write those in the code, with a field before, in and after them.

## Use a field

| Write | What you get |
| --- | --- |
| `{hours}` | Prints it. People can press it on the page to change it |
| `hours.filled` | Whether to draw what is round it. For visitors: whether there is something in it. For an editor always true, so that they see where it goes. **So `value` can be `null` all the same** |
| `hours.value` | What is in it, or `null`. To decide something with, not to print |
| `{hours.as(words => …)}` | Prints it your own way, and people can still press it. It isn’t asked when the field is empty |
| `` `${hours}` `` | Only its words. For an attribute, `<title>` or a style |

For an address, that is `` {phone.filled && <a href={`tel:${(phone.value ?? '').replaceAll(' ', '')}`}>{phone}</a>} ``. With `phone.value && …` it would work for visitors, and an editor wouldn’t see where an empty number goes.

**`hours` itself is an object.** So `hours && …` is always true, and `hours === 'x'` never is. Write `hours.filled && …` and `hours.value === 'x'`.

What `as` gives comes in an element of its own, so put paragraphs in a `<div>` and not in a `<p>`.

## Every kind

Each takes an ID, then what it starts with, then `{ label, help }`. Leave out the last two as you like. **Make the label a short name for the thing,** such as `Opening hours`: an editor sees “No opening hours yet” where it is empty. With `By car` that would be “No by car yet”, so write `Directions by car`. What else to say about it goes in `help`. With no start, write `undefined` before the label, but for `document`, which never has one.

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

**The label comes from the ID** when you give none: `openingHours` is “Opening hours”. People find the fields of a page in the order in which it prints them.

## What works where

| | On a page | `details`, `design` | [An entry](4-collections.md#an-entry) | “Page not found” |
| --- | --- | --- | --- | --- |
| `text`, `longText`, `date`, `picture`, `document`, `video` | Yes | Yes | Yes | Only as `details` |
| `choice` | From a list in `wiblet.json` | The same | An entry of another collection | Only as `details` |
| `option`, `colour` | Yes | Yes | No | Only as `details` |
| `label` | Yes | Yes | Yes | |
| `help`, and what it starts with | Yes | Yes | No. It has `sample` | |

## IDs

| | Written with | Can be the same as |
| --- | --- | --- |
| A field of a page | A small letter first, then letters, digits, `-` and `_` | The same field on another page. Each page has its own words in it, and it is one kind with one label |
| In `details` or `design`, and a menu | The same | Nothing else |
| A page, a collection, a field of an entry | Small letters, digits and `-` | Nothing else. **Two collections can’t both have `about`:** call one `bio` |

**The check says so when two fields, two pages or two menus meet, and when a collection has the ID of a field.** It says nothing when a page or a menu has the ID of something of another kind, so give each one of its own.

## What the whole site has once

**`details`** has the same kinds, and one value for the whole site: `details.text('phone', '01632 960 142')`. Use it in any component. It is for the site’s name, a phone number, an address.

**`design`** is the same, for what goes into a style: `design.colour('accent', '#7a3b1d')`, and then `` <style>{`:root{--accent:${accent}}`}</style> ``. What you start it with can be anything, such as `design.text('font', '"Gill Sans", serif')`. What people put in its place can only be a colour, a number or plain words, so nothing they write breaks the sheet.

## Menus

`menu('main', 'Main menu', links)` prints a link for each item, with `aria-current="page"` on the page that is open. People change the items in Wiblet. An item that it starts with is a page from `template/site.tsx`, `{ label: 'Come and see', entry: visit }`, or `{ label: 'The harbour', href: 'https://harbour.example' }`. **That is only for a new site.** Once the site is in Wiblet, a page that you add goes into the menu there.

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
