# 01e · Pages in React

Design, 25/12/2026. **Built.** The owner chose [React with TypeScript](25-technology-stack.md#25a--website-authoring-decision) for sites that day, and that today’s plain way stays. Extends [fields in the page’s code](01c-fields-in-code.md), whose rules for what is kept, updated and refused hold here too. [Write a site in React](../react-pages.md) is the guide.

**A page is a component, and a field is written once, where the component has it.**

```tsx
function Home() {
  return <h1>{text('lead', 'Mind the last step.')}</h1>;
}
export const { parts, pages, render } = site({ layout: Layout, pages: [page('home', '/', 'Visit', Home)] });
```

## The contract doesn’t change

A project is in React when its template’s file ends in `.tsx`. The compile step then gives it `wiblet` and React, and takes nothing else away. What comes out is what comes out of any project: **one module with `parts`, `pages` and `render`, which draws in one go and needs nothing round it.** So the editor, `check`, an update, a release and [the wall round a site’s code](07c-compiler.md) don’t know which way a site was written.

- **`wiblet` isn’t a package.** It is [`apps/server/src/react`](../../apps/server/src/react/wiblet.ts), and comes with Wiblet, as React does. A project has no copy.
- **It is in the module, and so in the project’s digest.** A newer React or helper is another design for the site, which an update lists and a release shows before anything changes. An earlier release keeps its own.
- **One of React’s renderers is in it,** `react-dom-server-legacy.browser`, by its file. The names that the package gives bring a second one, or want `MessageChannel`. A module is about 170 KB with it. This has to be looked at when React is updated, and a test fails if the file is gone or the module grows.
- **A project in the plain way gets the same code as before,** byte for byte.

## How the fields are found

The plain way walks a page that was made when the template loaded. A component is a function, so there is nothing to walk. Instead **Wiblet draws each page with its layout when the template loads, and notes each field that is asked for.** Not each one that is drawn: then one in a condition would be missing.

So the rule for a developer is the one React has for hooks: **ask at the top of a component, then use it anywhere,** in a condition, a loop or another component.

Each page is drawn with nothing written in it, with everything, with three entries that stand for all of them, and with each choice of each option. Together they find a field that shows only without entries, or only with round corners. The first of these drawings has to work, because a new site is like that. What goes wrong in the others is left to `check`, which draws the real pages.

**What that can’t see is a component that is drawn only for some entries, or only when someone wrote a certain word.** Such a field is told by `check`, with its line, and never only once an editor’s change brings it up:

1. Every call that names its ID, such as `text('lead', …)`, is looked up in the bundled module, where there are no comments and nothing unused. One that no drawing asked for is refused.
2. An ID that comes from a constant or is made by code can’t be looked up like that. Nor can a component that is always on one page and only sometimes on another. If a drawing comes to it, the page goes on with the words it starts with, and nobody can press them. `check` refuses that as well, and a page that visitors look at never stops for it.

The bundled field scan starts at an identifier’s boundary, rather than retrying it for every letter of a long name or literal. It keeps the first report of each problem and walks the source lines in order for each pass, so repeating the same call or reporting many different calls doesn’t rescan the module for every message. The same blocking field errors and advisory collection warnings keep their first locations. [The bounded scan check](../../apps/server/test/react-bundle.test.ts) includes a 400,000-character run and 3,000 different collection warnings.

**A field that is asked for, and that no page does anything with, is no fault.** The words behind `{shows.length > 40 && …}` are found and kept like any other. `check` lists such a field under **Worth a look** once it has drawn every page, and doesn’t stop.

What a field starts with is kept for each page, as `Welcome to ${usePage().title}` is another on each.

## What a field is

**A field is a React element,** so it can stand wherever one can: in a list, in a prop, as what a component gives back. It is more besides:

| | |
| --- | --- |
| `{lead}` | Its words. The mark goes on the element round it when the field is all that it holds, and on a `<span>` otherwise, or a `<tspan>` in an `<svg>`, which a browser would end at a `<span>`. The span is there for visitors too, so a page is the same for both |
| `lead.filled` | Whether to draw what goes round it. Always true for an editor who may see it, who is told what is missing |
| `lead.value` | What is in it, to decide something with. An option without anything written has what it starts with, as one of them is always chosen |
| `` `${lead}` ``, `alt={String(lead)}` | Its words where only words can stand. There is no element to press there |
| `day.as(d => …)` | The same field or menu, printed another way. When that is one element, such as a `<time>`, the mark goes on it. For a picture it gets the address, the description and the crop |

React makes everything safe that people type between tags and in attributes, and an address that would run something doesn’t. **It does nothing for a style.** So a design setting brings only a colour, a number or plain words with it, wherever it is printed. What it starts with is the project’s own code, and can be anything. Any other field that stands in `style={{ … }}` itself brings no more than that either. A field that is made into words first, as in `` `width:${…}` ``, isn’t looked at: `check` lists it under **Worth a look**.

## Entries

`useEntries()` gives the site’s collection, and `entryPages('/exhibitions', Exhibition)` a page for each. `entry.date('opens')` is a field like any other. Which fields there are stays in `wiblet.json`, for [the reason in 01c](01c-fields-in-code.md#what-stays-in-the-manifest). A name that isn’t there, or that has another kind, is refused with its line when the template loads.

**A collection that an owner made in the admin** is named in the code: `collection('work')`, then `useEntries(works)` and `entryPages('/work', Work, { of: works })`. `CollectionEntry` has the same methods as `Entry`, and nothing knows its fields before the code asks. While the template loads, stand-ins are drawn, and what is asked of them becomes `parts.collections`, as [pages for any collection](01d-pages-for-any-collection.md) has it. That list is also all that a release holds of an entry. So a field that is first asked for in a later drawing isn’t in it. The page goes on without, and the check stops with its line.

**A stand-in can’t pass every condition.** `useEntries(works).filter(w => w.text('state').value === 'Finished')` leaves none of them, so nothing after it is asked for. No drawing can tell that either, as they are tried with the same words. The code itself still says it: an ID that is asked of anything, and that no drawing came to, is under **Worth a look** with its line. It isn’t refused, because something else in the project can have a method with that name. `{ sample: 'Finished' }` lets the stand-ins through. A choice stands for the first stand-in of the collection that it leads to, so lists that lead to each other are followed.

**`{title}` on the page of an entry is the entry’s name,** in both kinds of collection, as it is in [the plain way](../editable-pages.md#7-pages-for-a-collection-made-in-the-admin).

## What someone who knows React would trip over

Each is an error with its file and line. **React by itself drops most of them without a word,** or says a number and a link to its website.

| They write | Why it isn’t there |
| --- | --- |
| `useState`, `useEffect`, `onClick` | Pages have no script for visitors [yet](07c-compiler.md#as-usual) |
| `'use client'`, `'use server'`, `action={fn}`, an `async` component, `<Suspense>`, `lazy` | The same, and no server functions yet |
| A package from npm | [`wiblet pack`](07c-compiler.md#packages) isn’t built |
| `next/link`, `next/image`, `react-dom` | This isn’t Next.js, and Wiblet draws the pages |
| `import './site.css'`, CSS modules | Nothing would print them. A style sheet is imported as words, and printed in `<style>` |
| `style="…"`, a `Date` or an object among the children, something in an `<img>` | React doesn’t take them. The message says what to write |

The two directives are only exact, unescaped string statements in the initial directive prologue, including after complete comments or earlier directives. A comment that talks about one, a quoted value in an expression, or a later string is not a directive. The React worker consumes each leading comment once instead of retrying its slashes; it reports the real directive’s line. [The scanner’s bounded checks](../../apps/server/test/react-bundle.test.ts) use a 40-slash comment without waiting on the worker’s general timeout.

Only the exact names on the React worker’s own module list (`wiblet`, `wiblet/jsx-runtime`, `react`) reach the trusted runtime namespace from a project. A name inherited by an ordinary JavaScript object, such as `constructor`, is not a package: it gets the same refusal and advice as another unlisted import. The runtime itself uses its pinned React modules; this does not open project access to npm.

## Limits

- **A site is in React or it isn’t.** The two can’t share a site page by page: `parts` comes from one place. With the same IDs, every word stays where it is when a site moves.
- **A field is an object, so it is never false.** `{lead && …}` always draws, and nothing says so. `.filled` is what they mean.
- **What a comparison means can’t be known.** `kind.value === 'Clothing'` is never true when the ID is `clothing`, and a group is empty without a word.
- Some things that go wrong inside React itself have no line, only what is wrong.
- **Full TypeScript is an explicit trusted-local developer check only,** not part of the ordinary project check or import. The package for a site’s developer runs it [only for the folder it is installed in](../../tools/site-package/README.md#why-a-package). The native CLI can read outside the project through configurations, paths, references and declarations; validating a single JSON file cannot confine it. It is installed in this repository after an install and not in the Docker image. A site’s `tsconfig.json` extends [`apps/server/site.json`](../../apps/server/site.json), which leads to the types of `wiblet` and of React. So the folder of a site that extends that file has to stand two below the repository’s, as `projects/<name>` does. Anywhere else only the editor misses them. A site in a repository of its own gets the types from the package.
- `useId`, the clock and chance aren’t held still yet. That comes with the wall.

[`react-pages.test.ts`](../../apps/server/test/react-pages.test.ts) has every rule and message here. [`react-pages-site.test.ts`](../../apps/server/test/react-pages-site.test.ts) moves a site that is in use, with a release and drafts, and publishes it.
