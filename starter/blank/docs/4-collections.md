# 4 · Collections

A collection is for many things alike, such as events or people. One of them is an **entry**. You write how an entry looks and where they are listed. People add the entries in Wiblet.

**You write it first, and make it in Wiblet later.** Your code says which fields an entry has. Once the site is in Wiblet, an owner [makes the collection](#make-it-in-wiblet) from that. If an owner made one there already, use its IDs. **Settings → Collections and fields** shows them, as **ID in code**, for the collection and each field. They stay when someone renames it.

## Name it

In a file of its own, because several pages use it. What more than one page asks for goes there too, so that it has one label:

```tsx
// template/collections.ts
import { collection, useEntries, type CollectionEntry } from 'wiblet';

export const events = collection('event', { label: 'Event', plural: 'Events' });
export const people = collection('person', { label: 'Person', plural: 'People' });

export const dayOf = (event: CollectionEntry) => event.date('day', { label: 'Date' });
export const hostOf = (event: CollectionEntry) => event.choice('host', 'person', { label: 'Host' });

/** People write this themselves, so small and big letters count as the same. */
const isOff = (event: CollectionEntry) => event.text('state', { label: 'State, such as Cancelled', sample: 'Open' }).value?.trim().toLowerCase() === 'cancelled';

/** The events that go ahead, the first one first. One without a date comes last. */
export const useProgramme = () => useEntries(events)
  .filter(event => !isOff(event))
  .sort((a, b) => (dayOf(a).value ?? '9').localeCompare(dayOf(b).value ?? '9'));
```

`collection` takes an ID, and what one and several are called. `useEntries(events)` gives them all, by name. Sort, filter and cut them like any other list.

## A page for each entry

```tsx
// template/pages/event.tsx
import { useEntries, type CollectionEntry } from 'wiblet';
import { dayOf, hostOf, people } from '../collections';

const paragraphs = (words: string) => words.split(/\n\s*\n/).map((part, n) => <p key={n}>{part}</p>);

export function Event({ entry }: { entry: CollectionEntry }) {
  const day = dayOf(entry), host = hostOf(entry), about = entry.longText('about'), cover = entry.picture('cover');
  const price = entry.text('price', { label: 'Price', sample: '$ 12' });
  const person = useEntries(people).find(p => p.id === host.value);
  return <article className="words">
    <h1>{entry.title}</h1>
    {day.filled && <p>On {day}</p>}
    {price.filled && <p>{price}</p>}
    {host.filled && <p>With {person ? <a href={person.path}>{host}</a> : host}</p>}
    {cover.filled && <div className="frame">{cover}</div>}
    {about.filled && <div>{about.as(paragraphs)}</div>}
  </article>;
}
```

`host` leads to an entry of the other collection. `{host}` prints its name, and `host.value` is its ID. Its page can list the events that lead to it:

```tsx
// template/pages/person.tsx
import type { CollectionEntry } from 'wiblet';
import { hostOf, useProgramme } from '../collections';

export function Person({ entry }: { entry: CollectionEntry }) {
  const bio = entry.longText('bio'), theirs = useProgramme().filter(event => hostOf(event).value === entry.id);
  return <article>
    <h1>{entry.title}</h1>
    {bio.filled && <p>{bio}</p>}
    {theirs.length > 0 && <ul>{theirs.map(event => <li key={event.id}><a href={event.path}>{event.title}</a></li>)}</ul>}
  </article>;
}
```

## What is coming up

A page is drawn when someone publishes, so it can’t know what day it is for the visitor. Give people a date to move on instead. When they publish it, what came before leaves the list:

```tsx
// template/pages/events.tsx
import { date, title } from 'wiblet';
import { dayOf, useProgramme } from '../collections';

export function Events() {
  const from = date('from', undefined, { label: 'Show events from', help: 'Move this on, and earlier events leave the page.' });
  const coming = useProgramme().filter(event => !from.value || (dayOf(event).value ?? '9') >= from.value);
  return <>
    <h1>{title}</h1>
    {from.filled && <p>From {from} on</p>}
    {coming.length === 0 && <p>Nothing is planned just now.</p>}
    <ul>{coming.map(event => <li key={event.id}><a href={event.path}>{event.title}</a> {dayOf(event)}</li>)}</ul>
  </>;
}
```

For the next three on the front page, `coming.slice(0, 3)`. Print each date, so that nobody takes an old one for new.

## Put them in the site

`entryPages('/events', Event, { of: events })` gives each entry a page, at an address like `/events/night-walk`. The list is an ordinary page.

```tsx
// template/site.tsx
import { entryPages, page, site, template } from 'wiblet';
import { events, people } from './collections';
import { Layout } from './layout';
import { Event } from './pages/event';
import { Events } from './pages/events';
import { Home } from './pages/home';
import { NotFound } from './pages/not-found';
import { Person } from './pages/person';
import { Visit } from './pages/visit';
import { Words } from './pages/words';

const home = page('home', '/', 'Home', Home);
const visit = page('visit', '/visit', 'Visit', Visit);
const list = page('events', '/events', 'Events', Events);
const words = template('words', 'Words', Words);
const about = words.page('about-us', '/about', 'About', { body: 'The first lamp burned whale oil.\n\nThe one there now is no bigger than a thumb.' });

export const { parts, pages, render } = site({
  layout: props => <Layout links={[home, list, visit, about]} {...props} />,
  pages: [home, visit, list, entryPages('/events', Event, { of: events }), entryPages('/people', Person, { of: people }), words, about],
  notFound: NotFound,
});
```

`npm run dev` shows invented entries, and so does the check. They are never in the site. The check also draws each list with nothing in it, which the preview doesn’t show.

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
| `entry.choice('host', 'person', { label: 'Host' })` | A link to an entry of another collection, by that collection’s ID. It prints that entry’s name. `.value` is its ID, and that is what `as` gives you too |

They work like [any other field](3-fields.md#use-a-field), with `filled`, `value` and `as`. An entry has no `option` and no `colour`, and its fields take no `help`. Keep the label a short name all the same, such as `Years there`, because an editor sees “No years there yet” where it is empty. A hint, as in `State, such as Cancelled` above, is read out there too.

- **The ID of an entry’s field has only small letters, digits and hyphens,** such as `front-photo`. No page and no other collection can have a field with the same ID.
- **`sample`** is only for trying the pages. Visitors never see it. **Give one where a word decides what is listed,** as `state` does above. Otherwise the check may never get there, and Wiblet misses the fields that come after.
- **Only what your code asks for reaches visitors.** Everything else that people write about an entry stays in Wiblet.
- **The address ends with the entry’s name.** `{ of: events, address: 'code' }` takes a field of one line instead.

## Make it in Wiblet

After [the import](6-into-wiblet.md), an owner opens **Settings → Collections and fields**. It lists what your code asks for. **Make** beside Events shows the names and the fields, and **Make the collection** makes it, with everything in one go.

**Make first what others lead to.** The host of an event is a person, so that field waits until People is there. If Events came first, the same screen offers to add it later.

**Who can add and correct them** an owner chooses in the same form: everyone who can create entries, or only owners. It can’t be changed later yet, so tell them which you have in mind.

## Add a field later

People already write in Events, and you want a level on each. A field that you add to a page of its own comes with an update. **One that you add to a collection doesn’t: an owner adds it.** Until then nobody can fill it in, and your pages draw it as empty.

1. In your code, ask for it where the entry’s other fields are, and print it. In `template/pages/event.tsx` that is `entry.text('level', { label: 'Level', sample: 'Beginners' })`. Then run the check.
2. [Send the change](6-into-wiblet.md#send-a-change). It says that Event has no field with the ID `level` here.
3. An owner opens **Settings → Collections and fields → Events**. Level is there under **The site’s code asks for**. They choose **Add it**, or **Add them** for several, and once more in the window that opens.
4. People fill it in, in each event, or an agent that an owner let in does. Then someone publishes. What they wrote before stays.

**Which kind for a level?** One line of text is the simplest, and people can write the same level in two ways.

If it is always one of a few, a collection of levels is better: people choose from a list, and rename a level in one place. Do that as the host is done above, with another ID for the collection than for the field: `collection('levels', { label: 'Level', plural: 'Levels' })`, and `entry.choice('level', 'levels', { label: 'Level' })`. List the levels on a page, or give them pages of their own, or Wiblet doesn’t know that your code asks for them. An owner makes Levels first, and then adds the field. Decide before the field is in Wiblet, because a field can’t change its kind.

Next: [When something is wrong](5-errors.md).
