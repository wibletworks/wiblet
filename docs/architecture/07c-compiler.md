# 07c · From a site’s code to a release

Design for [G3](07d-what-g3-builds.md) and after, 25/12/2026. **Partly there:** Wiblet already bundles a site’s template, keeps it under its digest and draws releases with it ([publishing](../../internal/publishing/README.md)). [Pages can be written in React](01e-pages-in-react.md), and a site’s code runs behind [a wall](#the-two-walls) on the server and in the browser. Live code and tables aren’t built.

**Decided by the owner, 25/12/2026:** a developer builds a site as usual and knows nothing of the Bridge. Building or publishing compiles it to run there ([in their words](../decisions/direction.md#the-bridge-runs-the-published-site--25122026)). The rest here is proposed.

## Two steps, because content changes far more often than code

| | **Build** | **Release** |
| --- | --- | --- |
| When | The code changed: `wiblet update` | The content changed, or someone wants to publish |
| Takes | The site’s project and the plugins it uses | A build and the chosen content |
| Gives | One *build*, named by its digest | Pages as files, around that build |
| Runs | The compiler | Only the drawing code of the build. **Nothing is compiled again** |
| Time now | Not measured by itself | About a tenth of a second for a small site. [About 800 pages is the most](../evidence/g2/README.md#timing) |

## “As usual”

**React with TypeScript, or plain HTML, CSS and JavaScript.** [Decided on 23/12](25-technology-stack.md#25a--website-authoring-decision). So a developer writes components, pages and functions as in other React projects, and marks where code runs with the words React already has.

| They write | It becomes |
| --- | --- |
| A page or component | HTML, drawn when it is published. No script for visitors |
| A field, a form, a collection, a menu | The same, and what the editor sees for it |
| `'use client'` at the top of a component | HTML, and a script that makes it work in the visitor’s browser |
| `'use server'` on a function | An operation on the Bridge, with an address, a check of what comes in, and a form or call that leads to it |
| A component that waits for data, inside `<Suspense>` | A *live part*: the fallback in the file, and the real thing put in when the page is asked for |
| A table | A table in [the site’s own schema](07a-bridge-runtime.md#the-database) |
| A secret’s name, in a server function | [A secret](07b-secrets.md) that a person has to allow and fill in |

Nowhere do they write an address, a stage, a host or the word Bridge.

### How far today is from this

| Today | Then |
| --- | --- |
| One file exports `pages` and `render`, which gives back HTML as text | Goes on working, for good. It is the plain way |
| No packages. A template can import only its own files | Packages, [packed on the developer’s computer](#packages), built in. Nothing is downloaded when building in Wiblet |
| `wiblet.json` declares fields | Fields in the page’s code, which another round is adding now. `wiblet.json` stays valid |
| Everything is handed to `render` at once, and it can’t wait | A live part can wait. The rest still can’t, so the editor can draw it at every letter |
| No script for visitors | Only from `'use client'`, with its weight said on the copy |

**What it isn’t: a Next.js or Astro project that runs unchanged.** Both bring a server of their own, and neither can draw a page in the editor at every letter with drafts in it, which is what editing on the page rests on. An Astro or Next.js site can be moved over component by component where it uses React. [06](06-rendering.md) wanted Astro looked at first. This recommends against it as the base, for that reason, and leaves room for an adapter. The owner [said yes to that](../decisions/direction.md#four-choices-for-g3--25122026) on 25/12/2026.

An existing site’s project needs no change. **It moves to components as a whole,** and keeps every word when the IDs are the same: what people edit is found in one place, so half a site can’t be in React.

### What isn’t like other React projects

Each of these is an error with its file and line, and not something that shows up later:

- **`'use server'` stands at the top of a file.** Its functions can’t use a variable from the page around them, or `.bind`: such a value would have to go through public HTML, where a visitor can change it. **Every argument is something a visitor typed,** and is checked as that.
- **A live part gets plain values** (text, numbers, IDs), and everybody can see them. The release keeps them for each place where the part stands, because the Bridge draws it later.
- **A live part isn’t called while a page is drawn.** React by itself would call it, also in the editor at every letter. So it is written with a wrapper of Wiblet’s, which draws the fallback.
- **An interactive component is an island.** Something around the whole page, such as a theme or most UI kits, makes the whole page one island, or doesn’t reach the ones inside. What is drawn on the server can’t be passed into one.
- A form’s `action={fn}` becomes an ordinary address. React’s own way writes a script into the page, which the page’s policy forbids.

### Packages

The admin’s container has no way to the internet and sees `projects/` only for reading, and a project’s `node_modules` isn’t in it. So `wiblet pack` runs on the developer’s computer: it takes the packages that the site really imports, checks them against the project’s lockfile, and writes them into a folder of the project, with a digest for each. A build reads only that, and refuses one that was changed. React comes with Wiblet and isn’t packed.

## What runs where

One source, up to four places. The compiler splits it, and the developer’s words say where.

| Place | Runs | Can reach |
| --- | --- | --- |
| **The editor’s browser** | Pages and components, with drafts. The same code as in a release | What it is handed: what this person may see |
| **The drawing room** in the admin | The same, for a release and for `check` | What it is handed |
| **Code** on the Bridge | Server functions, live parts | What it asks Live for, and was allowed |
| **The visitor’s browser** | What says `'use client'` | What any script on that page can |

### The two walls

**On the server.** A release was drawn in the admin’s own server process, where a page could print the environment and call other addresses. The round on building sites found that. **Releases, comparisons and copies are now drawn behind the wall** ([how](../../internal/publishing/README.md#where-it-runs)). So is a project’s template, whenever it is checked, imported or updated.

**In the browser.** The admin loaded a site’s code into its own page. There it could do whatever the person can who has it open: approve, publish, give rights, or read a secret while it is typed. **Now it runs in a worker behind a frame with an origin of its own,** for previews, lists of pages, templates side by side and whatever else asks what the site shows ([how](../../apps/admin/README.md#where-the-sites-code-runs)).

Both had to be there before a build takes packages or a plugin’s source, because then the code isn’t only the developer’s own.

| | How | What it holds, and doesn’t |
| --- | --- | --- |
| Server | A process of its own for each call, for loading, checking and drawing. An empty environment, no right to open files or start programs (Node’s own limits). **Every import is refused** once the site’s code is loaded, also one put together while running. No `fetch`, sockets, `process` or a console that leads to them. A limit for time and memory | **With Docker** it happens in a service of its own, `draw`, without any network or volume but a socket it shares with the admin, so there is nothing to call. It starts one process for each call and ends it, so a page without an end holds up nobody else’s. **With Node** the network is closed only by taking away the ways to it, and it hasn’t been proven that none is left |
| Browser | A frame with an origin of its own, and in it a worker, which gets content by message and gives back the page as text. No session, no storage, no calls, no document. Another frame than the one that shows the page. Each answer is looked at like anything from outside | A page that never ends is stopped after five seconds by taking the frame away. The admin isn’t held up, because a worker runs beside it in every browser, but another page that someone types on waits that long, once: the one that didn’t end is left alone from then on. Where the frame can’t be made there is no preview, and everything can still be written and saved. **Not every browser gives such a frame a process of its own,** so the memory of both can be in one. **Shown in Chromium only.** [What isn’t closed](../../apps/admin/README.md#where-the-sites-code-runs) |

**Every load goes through it,** also `import`, `update` and `check` when someone types them in the admin’s container.

Using what isn’t there is an error with its file and line, already in `check`. An operator brings in a site’s code and trusts it. A plugin’s own code isn’t trusted like that and gets [a stronger wall](02a-plugin-system.md#a-plugins-own-code).

**One call for a whole copy,** not one for each page: a page carries its pictures and fonts written into it, up to 1 MB each. Those are taken out on the inside, sent once and checked again outside. The inside gets the content of that copy, which it draws, and what it answers counts only after the same checks as before: whole pages, no editing marks, no address of Wiblet’s, and files that are what their names say.

- **The clock and chance** would make two drawings differ. `new Date()` and `Date.now()` give the moment the copy was made, and `Math.random()` always the same row of numbers. That moment is kept with the copy **only if the code asked for it,** so everything else still gives the same digest every time. A copy for another stage takes the first one’s, and “nothing differs from what is served now” is asked with the moment of what is served. Time zone and language are the site’s, not the browser’s. For “the next open day”, which has to change by itself, there is the live part.
- A secret’s name in code that draws a page, a server function that reaches a browser script, and an import that nothing uses but doesn’t exist are errors too.

## What a build holds

```text
build <digest>
  format, compiler version, contract version
  draw      the pages’ code, for the browser and the drawing room
  live      the server functions’ and live parts’ code
  client    scripts for visitors, named by their bytes
  editor    fields, page templates, menus, settings
  forms     each with its fields, its target and its digest
  operations  each with what goes in, what comes out, and whether it reads or acts
  tables    what the site’s own should look like
  asks      secrets by name, outside addresses, mail, accounts
  plugins   which, and the exact version and digest of each
  places    each live part on each page, with the plain values it gets
  map       back to the developer’s files and lines, for errors only. Never served
```

A release is that build’s digest, the content’s digest and the pages, and two lists beside them:

- **Private:** pages that only some may see, and every picture and file that only they use. The page server gives none of these out without asking. A page’s code says which entries and pages are private, and an owner sees the list.
- **Public data:** fields that the site’s code hands along for search or a live price. Live code and plugins can read this of the release that is live, and nothing else of the content. **Public pages and public data are drawn without the private entries,** and the private pages in a second pass that has them. So nothing private slips into a public list.

**No stage, address, key or value is in either.** Addresses on the page are relative, such as `/-/forms/enquiry/<digest>`, so the very same release fits every stage, and an edge.

An old release keeps the build it was made with, and with it that version of Wiblet’s helpers. The compiler’s own version is in the digest: a newer Wiblet doesn’t change what an old build gives.

**Checked against each other,** at import, at the copy and before the switch:

| | |
| --- | --- |
| The build’s contract version | The Bridge has to speak it |
| Each plugin | Installed, on, and at the version the build was made with or one that says it still fits |
| Forms and operations | The Bridge holds each, under its digest |
| Secrets | There and allowed, or optional |
| What it asks for | Allowed by an owner for this stage |
| Tables | [Already changed on this stage](#changes-to-tables), or ready to be |

Anything missing is named, with what to do, and the current release stays.

## What a build asks for

A new outside address, a secret, sending mail, using accounts: the copy’s screen lists what is **new here**, in plain words, and an owner allows it for that stage. That is another right than publishing, and another record. Someone who may publish but not allow sees who can. A build that asks for less needs nothing.

## Tables

The site’s code says what its tables look like: columns with a type, what has to be there, what has to be unique, what may not overlap, and what leads to what. The compiler compares that with the build before and writes the difference as **numbered steps.** A build carries all of them from the first on, each with its digest.

### Changes to tables

| Change | |
| --- | --- |
| A new table, a new column that may be empty or has a default, a new index, a looser rule | Made by itself |
| A new column that has to be filled and has no default | Refused, with how to do it in two releases: first one that may be empty, then the rule |
| A new name | Only with `was: 'old_name'`. Both exist for a while, and are kept the same |
| A stricter rule, such as unique | **After the switch, as a step of its own by name.** Not while a release or form is open that could break it. The stage’s rows are tried first, and it says how many don’t fit |
| Another type | Refused. Make a new column, fill it, and drop the old one later |
| Dropping something | Never as part of a release. A step of its own, by name, after a full copy, and after an owner has said **nothing before release N comes back.** That is kept, and going back checks it |

**When.** On each stage by itself, just before the switch: the additions, then the switch. The release that is still live goes on working with them there. If one fails, nothing is switched. One that is done already isn’t done twice, so killed halfway it goes on from there.

- **Visitors don’t wait for it.** An index is built while others go on writing. Getting a lock may take two seconds, and holding one five.
- **[A full copy](07a-bridge-runtime.md#backup) comes first,** with **Preparing the site’s data** on the screen, because it can take a while.

**Test first.** Production may run a step only if Test has run that one. It may run several at once that Test ran one after the other. Without Test, Development counts. It is compared with what the stage’s tables really are and not with a build. Production tells how many rows it has, so that one can fill Test with as many invented ones.

**Going back** brings back pages and code, never data. New columns stay and the old code doesn’t look at them. A row that was written with the new code can be one that the old code finds odd, so going back past a change to tables says that and names the tables.

## Publishing it

1. The copy is made and approved as [today](08-publishing.md). Its digest covers the build, the content and what it asks for.
2. `release.check`, over [the private link](07a-bridge-runtime.md#the-link-with-the-admin): the stage’s Bridge says what is missing. Apart from that, the admin asks the address that visitors use for a number that is good once, and gets it back with the Bridge’s name. So an old program that still sits there is noticed, and no call is open to the public.
3. The Bridge gets the build’s live code, forms and operations. Without the switch they do nothing.
4. The tables, as above.
5. The switch, as today: the pointer in the folder. **It stays the one place that says what is live.** Live reads the same pointer. A form or operation is open if the live release has it.
6. **Every form and operation that was live in the last seven days stays open,** for pages that someone still has open. After that the answer is “This page has changed”, with what they wrote.

A release with nothing live skips all of it but the number in 2. So a stopped back end never holds up a correction of a word.

## While developing

| Command | Does |
| --- | --- |
| `wiblet check` | Everything the compiler can say, with file and line |
| `wiblet preview` | The site with its fixtures and, for live parts, their examples. No Docker, no database |
| `wiblet update` | Brings the code in. Development has it at once, and [the draft preview runs it](07a-bridge-runtime.md#the-draft-preview-runs) |

Later, `wiblet preview` can start a small Bridge behind the scenes, so that live parts run before anything is imported. It isn’t needed first, because Development does that.

## The edge

The same build. Files go to the edge, `/-/` goes to the Bridge, and a live part is put in by the edge or by a small script. The build notes for each page whether anything on it is live, and the target is chosen when publishing. Running server functions at the edge itself is something else, and isn’t planned.

## Limits

- **One copy draws every page,** which is what holds a site to about 800. Today’s limit is seven seconds for a copy, and 800 pages take 5.8. **The wall may not bring that number down.** Drawing only what changed needs to know what each page read, which means recording it inside the drawing room, and a page that lists everything depends on everything. It is a step of its own.
- `'use client'` brings the first scripts to published pages. Their policy, weight and what happens without them need [a budget](08a-stages.md#budgets) and a test each.
- Streaming, partial navigation and server components inside client ones aren’t planned.
