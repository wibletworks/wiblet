# Build a site

For a developer who knows React. You write components in TypeScript and mark the words that people change. Wiblet draws them to plain HTML, and gives people an editor for them.

```tsx
<h1>{text('lead', 'Come and make something under a tin roof.')}</h1>
```

That line names a field, says what it starts with, prints it and lets people press it on the page. There is no second place to list it in.

The [plain way](../projects/gallery/README.md), without React, goes on working and gives the same site.

## 1. Start from the starter

**For a new site, an empty one is the shorter way:** [`wiblet new`](agents.md#from-a-new-site-to-a-test-site) makes it here. The starter below is a fuller example, with workshops to change or take out.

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
| `"schema"` | The site’s collection: `"label"`, `"plural"`, `"titleField"` and `"fields"`. Leave it out together with `"fixtures"` if the site has none |
| A field | `"id"`, `"label"`, `"type"`, and `"help"` if you like. The type is `text`, `long-text`, `date`, `choice`, `image`, `document` or `video`. [Their values](reference/project-files.md#types-and-values) show how to write fixtures. The title has `"display": "title"`. A date can have `"notBefore"`, the ID of another date. A choice has `"records"`, the name of a list |
| `"pictures"` | Those that the site brings: `"id"`, `"label"` and `"file"`, an SVG, PNG, JPEG or WebP of at most 1 MB |
| `"records"` | Lists that a choice picks from: `{ "artists": [{ "id": "ada", "label": "Ada Quill" }] }` |

## 2. Write its pages

**[The guides of the empty project](../starter/blank/docs/README.md) say how,** and hold for the starter as well. They are the one place where this is written, because a developer who has only that project needs them too. Where they say `npm run dev` and `npm run check`, write `pnpm wiblet preview` and `pnpm wiblet check` with your project’s folder.

| For | Read |
| --- | --- |
| A page, one design for many pages, the layout, styles, fonts, pictures and films | [Pages](../starter/blank/docs/2-pages.md) |
| Every kind of field with its options, site details, design settings and menus | [Fields](../starter/blank/docs/3-fields.md) |
| Events, people and other things that an owner adds in the admin | [Collections](../starter/blank/docs/4-collections.md) |
| What a message means | [When something is wrong](../starter/blank/docs/5-errors.md) |

The starter has one thing that the empty project doesn’t: entries whose fields are in `wiblet.json`.

## 3. Entries with fields in `wiblet.json`

```tsx
import { useEntries, type Entry } from 'wiblet';

const List = () => <ul>{useEntries().map(e => <li key={e.id}><a href={e.path}>{e.title}</a></li>)}</ul>;

function Exhibition({ entry }: { entry: Entry }) {
  const summary = entry.longText('summary');
  return <article><h1>{entry.title}</h1>{entry.picture('cover')}{summary.filled && <p>{summary}</p>}</article>;
}
```

**For a new site, write [a collection](../starter/blank/docs/4-collections.md) instead.** A site can have one kind of entry that comes with the project. Its fields are in `"schema"` in `wiblet.json`, as in the [plain way](../projects/gallery/README.md). Ask for each by its kind and ID. **Your editor completes the ID and marks a wrong one:** `check` and `preview` write `wiblet-env.d.ts` from `wiblet.json`, so there is no type to keep.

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

**Every ID is there once on a site,** also those of an entry in `wiblet.json`. So if a workshop has a `cover`, call the front page’s picture `photo`.

## 4. Check it

```sh
pnpm wiblet check <your project>
pnpm wiblet preview <your project>
```

`check` names the file, the line and what to write instead. Under **Worth a look** it lists what stops nothing and is probably a mistake, such as words that people can’t press because they are printed with `` `…` `` or `String(…)`. It tells you of things that React says nothing about, such as an `onClick`: **pages can’t have scripts for visitors yet,** so there is no `useState`, no `'use client'` and no package from npm. Nor can a page use its own forms (only [a search of the site](../internal/publishing/search.md) works), video or audio tags, arbitrary frames or a picture, font or style sheet from another site: visitors’ browsers get the files of your own site. A `video` field can show a YouTube or Vimeo film using the host’s generated frame, which loads the player only after the visitor chooses to play it. A `document` field links to the document in Media. [All of them, and why](architecture/01e-pages-in-react.md#what-someone-who-knows-react-would-trip-over).

**When something there is as it should be,** begin a comment on the line above it with `on purpose`, and `check` leaves it out. Between elements that is `{/* on purpose */}`. Above an attribute, or right after `return (`, it is `// on purpose`.

**Ordinary `check` does not run TypeScript.** It still draws and checks the pages and writes `wiblet-env.d.ts` for a project with a regular `tsconfig.json`. The last line says `Not checked: types` when no compiler ran or it gave no usable answer.

If you are the developer, working locally with a project and its configuration that you trust, you can choose to run the full compiler:

```sh
pnpm wiblet check <your project> --trusted-local-types
```

This is deliberately outside the project file guard. TypeScript can follow settings, module paths, references, declaration files and links outside the project, quote what it finds and write build metadata. **Never choose it for an unfamiliar project or as an automatic check for an agent, import, update or server.** In [a repository of its own](site-project.md), `npm run check` looks at the types without the option, as whoever ran `npm install` there trusts the project already. It is not available in Docker. What TypeScript finds stops no import or update. How the page looks and whether it is accessible is for you to see.

## 5. Bring it in, and change it later

```sh
pnpm wiblet import projects/lighthouse
```

[Set up Wiblet](setup.md) first, and [claim it](setup.md#claim-it). From then on people edit the site’s words, and nothing in your code writes over them. After you change the code, `pnpm wiblet update projects/lighthouse` says what it would do, and does it when you agree. Visitors see it once someone [publishes](setup.md#publish-to-a-test-site).

[Content that you have already](import.md) comes in from one file, as drafts.

## Move a site that is in use

Write it in React with the same IDs for pages, templates, menus and fields. If a page’s template has another ID than the page, name it: `page('home', '/', 'Home', Home, { template: 'front', label: 'Front page' })`. If `wiblet.json` has `"parts"`, take out what is in your code now, all pages together, and `"parts"` itself once it is empty. Then run `pnpm wiblet update <your project>`. The update says what it would change before it does. Every word, draft and release stays, and visitors see the new pages once someone publishes them.
