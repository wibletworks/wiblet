# Build a site

For a developer who knows React. You write components in TypeScript and mark the words that people change. Wiblet draws them to plain HTML, and gives people an editor for them.

```tsx
<h1>{text('lead', 'Come and make something under a tin roof.')}</h1>
```

That line names a field, says what it starts with, prints it and lets people press it on the page. There is no second place to list it in.

The [plain way](../projects/gallery/README.md), without React, goes on working and gives the same site.

## 1. Start from the starter

**For a site in a repository of its own,** with nothing of Wiblet beside it, start from [the empty project](site-project.md) instead. What follows is the fuller example, inside this repository.

You need Node 24 and this repository after `pnpm install --frozen-lockfile --ignore-scripts`. Choose a new, unused folder for the site; don’t copy the starter over someone’s project. From the repository root:

```sh
cp -R starter/site projects/lighthouse
pnpm wiblet preview projects/lighthouse
```

Open the address it prints, as it is. `localhost` isn’t the same one. The page follows each time you save, and the bar at its foot also shows it as an editor has it, and before anything is written. It stays that way for each page until you choose another. Then, in `projects/lighthouse/wiblet.json`, give your site its own `"id"` and `"name"`. **The ID is for good** once the site is imported, and the starter’s own is refused.

[With Docker instead of Node](../projects/gallery/README.md#with-docker-instead-of-node), use `PROJECT=projects/lighthouse docker compose up preview`.

| Path | What it is |
| --- | --- |
| `wiblet.json` | The site’s ID and name, the fields of its entries, and its pictures |
| `template/site.tsx` | The list of its pages. It exports `parts`, `pages` and `render`, which is what Wiblet reads |
| `template/layout.tsx`, `site.css` | What is round every page |
| `template/pages/` | A component for each page |
| `fixtures.json` | Invented entries to try the pages with. They are never imported. Keep one with nothing in it and a long title |
| `tsconfig.json` | Leads your editor to the types of `react` and `wiblet`, which come with Wiblet. There is nothing to install |
| `AGENTS.md` | What a coding agent has to know to work on the site |

`projects/` is left out of this repository’s Git. Run `git init` in your site’s folder to keep its history.

### What `wiblet.json` takes

| | |
| --- | --- |
| `"format"` | `1` |
| `"id"`, `"name"` | The ID has small letters, digits and dashes |
| `"template"`, `"fixtures"` | Their files, from this folder. A template that ends in `.tsx` or `.jsx` is in React |
| `"schema"` | The site’s collection: `"label"`, `"plural"`, `"titleField"` and `"fields"` |
| A field | `"id"`, `"label"`, `"type"`, and `"help"` if you like. The type is `text`, `long-text`, `date`, `choice`, `image`, `document` or `video`. [Their values](reference/project-files.md#types-and-values) show how to write fixtures. The title has `"display": "title"`. A date can have `"notBefore"`, the ID of another date. A choice has `"records"`, the name of a list |
| `"pictures"` | Those that the site brings: `"id"`, `"label"` and `"file"`, an SVG, PNG, JPEG or WebP of at most 1 MB |
| `"records"` | Lists that a choice picks from: `{ "artists": [{ "id": "ada", "label": "Ada Quill" }] }` |

## 2. Write a page

```tsx
import { longText, page, picture, text, title } from 'wiblet';

function Visit() {
  const hours = text('hours', 'Friday to Sunday, eleven until dusk', { label: 'Opening hours' });
  return <article>
    <h1>{title}</h1>
    {hours.filled && <p className="hours">Open {hours}</p>}
    {picture('photo', { asset: 'cut-stone', alt: 'Three pale steps cut into a grey rock face.' })}
    <p>{longText('words', 'There are ninety steps and one lift.')}</p>
  </article>;
}
export const visit = page('visit', '/visit', 'Visit', Visit);
```

`page` takes an ID, the address, the title and the component.

- **Ask for a field at the top of a component, like a hook.** Then use it in any condition, loop or component below. `{open && <Panel />}` with a field inside `Panel` is refused, with its line: Wiblet wouldn’t find it while `Panel` isn’t drawn.
- **`hours.filled`** is for what goes round a field. Visitors get nothing round an empty one, and an editor always does, to fill it in.
- **`hours.value`** is what is in it, to decide something with. It is `null` when it is empty. The field itself is never empty and equals no word: write `hours.filled &&`, not `hours &&`, and `tone.value === 'bold'`.
- **What it starts with is written once,** when this comes to your site. After that the words belong to whoever edits them.
- **IDs are for good,** and the label comes from the ID unless you give one. [The other rules for IDs and words](editable-pages.md#2-write-the-page) are the same.

| Kind | |
| --- | --- |
| `text`, `longText`, `date` | Words. `date` is 2027-03-06, and `day.as(d => inWords(d))` prints it as you like |
| `picture` | An `<img>` with its description and crop. `asset` is an ID under `"pictures"` in `wiblet.json`. For one of your own: `photo.as(p => <img {...p} className="wide" loading="lazy" />)` |
| `document('guide')` | A link with its name, kind and size. Add the file in Media and choose it in the field. It starts empty |
| `video('tour')` | A [YouTube or Vimeo film](editable-pages.md#a-document-or-a-film). Give it a title and address in the admin. The preview shows a still. The player loads when a visitor presses it |
| `option('tone', { calm: 'Calm', bold: 'Bold' }, 'calm')` | One of a few. `tone.value === 'bold'`. It is never empty when you say which one it starts with |
| `colour`, `choice` | A colour, and one of a list under `"records"` |

**Every ID is there once on a site,** also those of an entry in `wiblet.json`. So if a workshop has a `cover`, call the front page’s picture `photo`, and the site’s own name `siteName` if entries have a `name`. Two pages can both have `lead`: it is one field, and each page has its own words in it.

### Text with several paragraphs

`{summary}` prints each new line as a line break. For a paragraph at each empty line, print it your own way, inside a `<div>`:

```tsx
const paragraphs = (words: string) => words.split(/\n\s*\n/).map((part, n) => <p key={n}>{part}</p>);

<div>{summary.as(paragraphs)}</div>
```

It can still be pressed. `as` works for every field, and isn’t asked when there is nothing in it.

## 3. Write what is round every page

```tsx
import type { ReactNode } from 'react';
import { design, details, entryPages, menu, site, usePage } from 'wiblet';

function Layout({ children }: { children?: ReactNode }) {
  const name = details.text('name', 'Quarry Steps');
  return <html lang="en">
    <head>
      <meta charSet="utf-8" /><meta name="viewport" content="width=device-width" />
      <title>{usePage().title} | {name}</title>
      <style>{`:root{--accent:${design.colour('accent', '#7a3b1d')}} h1{color:var(--accent)}`}</style>
    </head>
    <body>
      <header><a href="/">{name}</a><nav>{menu('main', 'Main menu', [home, visit])}</nav></header>
      <main>{children}</main>
      <footer>{details.text('phone', '01632 960 118')}</footer>
    </body>
  </html>;
}
export const { parts, pages, render } = site({
  layout: Layout,
  pages: [home, visit, entryPages('/exhibitions', Exhibition)],
  notFound: NotFound,
});
```

- **`details`** are kept once for the whole site, and **`design`** is for its styles. Neither is listed anywhere. Wiblet finds them where you use them.
- **`menu`** prints a link for each item. For your own, use `as`: `{nav.as(links => links.map(l => <li key={l.href}><a href={l.href}>{l.label}</a></li>))}`, with `l.here` on the page that is open. Then people can still press it.
- **`pages`** is the list of pages, as a router has. `template('words', 'Words', Words)` is a design that people can choose for new pages, and `words.page('about', '/about', 'About', { lead: '…' })` a page that has it from the start.
- **Write the pages above `site(…)`.** It draws them right away.
- **The name of any page is `usePage().title`,** also for an entry and for “Page not found”. `{title}` is the field that people can press: the title of a page that they edit, and on the page of an entry its name.

### Styles and fonts

Import a style sheet as words, and print it in the layout:

```tsx
import style from './site.css';
import letters from '../brand/letters.woff2';

<style>{`@font-face{font-family:Quarry;src:url("${letters}")}`}{style}</style>
```

Class names stay as you write them. There are no CSS modules, and a sheet can’t bring another file: import the font or picture in your code, as above. The same goes for `<img src="/logo.png">`, as there is no `public` folder: `import logo from './logo.svg'`, then `<img src={logo} alt="…" />`. **Only `design` belongs in a style.** What a setting starts with can be anything, such as `design.text('font', '"Gill Sans", serif')`. What people put in its place can only be a colour, a number or plain words, so nothing breaks the sheet.

## 4. Entries, such as exhibitions

```tsx
import { useEntries, type Entry } from 'wiblet';

const List = () => <ul>{useEntries().map(e => <li key={e.id}><a href={e.path}>{e.title}</a></li>)}</ul>;

function Exhibition({ entry }: { entry: Entry }) {
  const summary = entry.longText('summary');
  return <article><h1>{entry.title}</h1>{entry.picture('cover')}{summary.filled && <p>{summary}</p>}</article>;
}
```

Their fields are in `"schema"` in `wiblet.json`, as in the [plain way](../projects/gallery/README.md). Ask for each by its kind and ID. **Your editor completes the ID and marks a wrong one:** `check` and `preview` write `wiblet-env.d.ts` from `wiblet.json`, so there is no type to keep.

`entry.id` is its ID, and `entry.path` its address. A page of your own can be at `/exhibitions` as well.

**In groups,** by a choice. Its list is in your `wiblet.json`, which you can import. `kind.value` is the ID of what was chosen, and `{kind}` prints its label:

```tsx
import manifest from '../../wiblet.json';

const all = useEntries();
return <>{manifest.records.kinds.map(k => <section key={k.id}>
  <h2>{k.label}</h2>
  <ul>{all.filter(e => e.choice('kind').value === k.id).map(e => <li key={e.id}><a href={e.path}>{e.title}</a></li>)}</ul>
</section>)}</>;
```

The heading is printed from the list and not from an entry. Otherwise someone who presses it would change that one entry.

### A collection made in the admin

An owner can make a collection under **Collections and fields**, such as works. Its entries have no pages by themselves. Name the collection by its ID, and write its fields where the page has them.

```tsx
import { collection, entryPages, useEntries, type CollectionEntry } from 'wiblet';

const works = collection('work', { plural: 'Works' });

function Work({ entry }: { entry: CollectionEntry }) {
  const client = entry.text('client', { sample: 'Ninefold Yard' });
  return <article><h1>{entry.title}</h1>{client.filled && <p>For {client}</p>}<div>{entry.longText('story')}</div>{entry.picture('front')}</article>;
}
const Works = () => <ul>{useEntries(works).map(w => <li key={w.id}><a href={w.path}>{w.title}</a></li>)}</ul>;
```

Then add `entryPages('/work', Work, { of: works })` to the pages of `site(…)`.

After importing the site or bringing in the update, an owner can open **Settings → Collections and fields**, choose **Make works**, check the names and press **Make the collection**. This makes Client, Story and the picture field Front together.

- **The IDs are in the admin,** beside the collection and each of its fields. They stay when someone renames it. You can write the code first: an import says which collections it still waits for.
- **There are** `text`, `longText`, `date`, `picture`, `document`, `video` and `choice`. A choice says which collection it leads to: `entry.choice('made-by', 'artist')`. Your editor can’t complete these IDs, because the project doesn’t have them. `wiblet update` says which of them the site lacks.
- **`sample` is only for trying the pages.** Visitors never see it. Give one where a word decides what is listed: `.filter(w => w.text('state', { sample: 'Finished' }).value === 'Finished')`. Without it Wiblet finds no entry to try there, and misses the fields that come after. `check` lists those under **Worth a look**.
- **An address ends with the entry’s name,** as in `/work/the-long-table`. `{ of: works, address: 'code' }` uses a field of one line instead. Without pages, `w.path` is empty.
- **Only what your code asks for goes out to visitors.** Ask for a field that only chooses or orders in the same way: `useEntries(works).filter(w => w.date('done').value)`.
- **Keep `collection(…)` in a file of its own** when several pages use it, and not in `site.tsx`, which imports them.
- **They come by name.** Sort or cut the list as any other.

## 5. Check it

```sh
pnpm wiblet check <your project>
pnpm wiblet preview <your project>
```

`check` names the file, the line and what to write instead. Under **Worth a look** it lists what stops nothing and is probably a mistake, such as words that people can’t press because they are printed with `` `…` `` or `String(…)`. It tells you of things that React says nothing about, such as an `onClick`: **pages can’t have scripts for visitors yet,** so there is no `useState`, no `'use client'` and no package from npm. Nor can a page use its own forms, video or audio tags, arbitrary frames or a picture, font or style sheet from another site: visitors’ browsers get the files of your own site. A `video` field can show a YouTube or Vimeo film using the host’s generated frame, which loads the player only after the visitor chooses to play it. A `document` field links to the document in Media. [All of them, and why](architecture/01e-pages-in-react.md#what-someone-who-knows-react-would-trip-over).

**When something there is as it should be,** begin a comment on the line above it with `on purpose`, and `check` leaves it out. Between elements that is `{/* on purpose */}`. Above an attribute, or right after `return (`, it is `// on purpose`.

**Ordinary `check` does not run TypeScript.** It still draws and checks the pages and writes `wiblet-env.d.ts` for a project with a regular `tsconfig.json`. The last line says `Not checked: types` when no compiler ran or it gave no usable answer.

If you are the developer, working locally with a project and its configuration that you trust, you can choose to run the full compiler:

```sh
pnpm wiblet check <your project> --trusted-local-types
```

This is deliberately outside the project file guard. TypeScript can follow settings, module paths, references, declaration files and links outside the project, quote what it finds and write build metadata. **Never choose it for an unfamiliar project or as an automatic check for an agent, import, update or server.** It is not available in Docker. What TypeScript finds stops no import or update. How the page looks and whether it is accessible is for you to see.

## 6. Bring it in, and change it later

```sh
pnpm wiblet import projects/lighthouse
```

[Set up Wiblet](setup.md) first, and [claim it](setup.md#claim-it). From then on people edit the site’s words, and nothing in your code writes over them. After you change the code, `pnpm wiblet update projects/lighthouse` says what it would do, and does it when you agree. Visitors see it once someone [publishes](setup.md#publish-to-a-test-site).

[Content that you have already](import.md) comes in from one file, as drafts.

## Move a site that is in use

Write it in React with the same IDs for pages, menus and fields, and run `pnpm wiblet update <your project>`. The update says what it would change before it does. Every word, draft and release stays, and visitors see the new pages once someone publishes them.
