# 4 · Collections

A collection is for many things alike, such as events or people. One of them is an **entry**. You write how an entry looks and where they are listed. People add the entries in Wiblet.

**You write it first, and make it in Wiblet later.** Your code says which fields an entry has. Once the site is in Wiblet, an owner presses one button and the collection is there, with those fields.

## Name it

In a file of its own, because several pages use it:

```tsx
// template/collections.ts
import { collection } from 'wiblet';

export const events = collection('event', { label: 'Event', plural: 'Events' });
export const people = collection('person', { label: 'Person', plural: 'People' });
```

That is an ID, and what one and several are called.

## A page for each entry

```tsx
// template/pages/event.tsx
import type { CollectionEntry } from 'wiblet';

const paragraphs = (words: string) => words.split(/\n\s*\n/).map((part, n) => <p key={n}>{part}</p>);

export function Event({ entry }: { entry: CollectionEntry }) {
  const day = entry.date('day'), about = entry.longText('about'), host = entry.choice('host', 'person');
  const price = entry.text('price', { label: 'Price', sample: '$ 12' });
  return <article>
    <h1>{entry.title}</h1>
    {day.filled && <p>On {day}</p>}
    {price.filled && <p>{price}</p>}
    {about.filled && <div>{about.as(paragraphs)}</div>}
    {host.filled && <p>With {host}</p>}
    {entry.picture('cover')}
  </article>;
}
```

## A list of them

`useEntries(events)` gives them all. They come by name. Sort, filter and cut them like any other list:

```tsx
// template/pages/events.tsx
import { title, useEntries } from 'wiblet';
import { events } from '../collections';

export function Events() {
  const all = useEntries(events).filter(e => e.text('state', { sample: 'Open' }).value !== 'Cancelled');
  const byDay = [...all].sort((a, b) => (a.date('day').value ?? '9').localeCompare(b.date('day').value ?? '9'));
  return <>
    <h1>{title}</h1>
    {byDay.length === 0 && <p>Nothing is planned just now.</p>}
    <ul>{byDay.map(e => <li key={e.id}><a href={e.path}>{e.title}</a> {e.date('day')}</li>)}</ul>
  </>;
}
```

## Put them in the site

`entryPages('/events', Event, { of: events })` gives each entry a page, at an address like `/events/night-walk`. The list is an ordinary page.

```tsx
// template/site.tsx
import { entryPages, page, site, template } from 'wiblet';
import { events } from './collections';
import { Layout } from './layout';
import { Event } from './pages/event';
import { Events } from './pages/events';
import { Home } from './pages/home';
import { NotFound } from './pages/not-found';
import { Visit } from './pages/visit';
import { Words } from './pages/words';

const home = page('home', '/', 'Home', Home);
const visit = page('visit', '/visit', 'Visit', Visit);
const list = page('events', '/events', 'Events', Events);
const words = template('words', 'Words', Words);
const about = words.page('about', '/about', 'About', { body: 'The first lamp burned whale oil.\n\nThe one there now is no bigger than a thumb.' });

export const { parts, pages, render } = site({
  layout: props => <Layout links={[home, list, visit, about]} {...props} />,
  pages: [home, visit, list, entryPages('/events', Event, { of: events }), words, about],
  notFound: NotFound,
});
```

`npm run dev` shows invented entries, and so does the check. They are never in the site.

## An entry

| Write | What it is |
| --- | --- |
| `entry.title` | Its name. Every entry has one |
| `entry.id`, `entry.path` | Its ID, and the address of its page. Without `entryPages` for the collection there is no address |
| `entry.text('price', { label: 'Price', sample: '$ 12' })` | One line of words |
| `entry.longText('about', { sample: 'A walk in the dark.' })` | Several lines |
| `entry.date('day', { sample: '2027-03-06' })` | A date |
| `entry.picture('cover', { label: 'Cover' })` | A picture |
| `entry.document('programme', { label: 'Programme' })` | A file |
| `entry.video('film', { label: 'Film' })` | A film |
| `entry.choice('host', 'person', { label: 'Host' })` | A link to an entry of another collection, by that collection’s ID. It prints that entry’s name, and `.value` is its ID |

They work like [any other field](3-fields.md#use-a-field), with `filled`, `value` and `as`. An entry has no `option` and no `colour`.

- **The ID of an entry’s field has only small letters, digits and hyphens,** such as `front-photo`. A page can’t have a field with the same ID.
- **`sample`** is only for trying the pages. Visitors never see it. **Give one where a word decides what is listed,** as `state` does above. Otherwise no invented entry gets there, and Wiblet misses the fields that come after.
- **Only what your code asks for reaches visitors.** Everything else that people write about an entry stays in Wiblet.
- **The address ends with the entry’s name.** `{ of: events, address: 'code' }` takes a field of one line instead.
- **To show more of what a choice leads to,** find it in its own list: `useEntries(people).find(p => p.id === host.value)`.

## Make it in Wiblet

After [the import](6-into-wiblet.md), an owner opens **Settings → Collections and fields**, and presses **Make events**. It has every field that your code asks for. If you add one later, the same screen offers to add it.

Next: [When something is wrong](5-errors.md).
