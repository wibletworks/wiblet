# Let people edit a site’s own pages

For whoever looks after a site’s project, by hand or with a coding agent. A page such as Home or About is often written in the template. People see it under **Pages** and can change nothing on it. Here you put each piece of its words in a field, right where it stands in the page’s code. Wiblet finds the fields there, and from then on people change the words in the admin, at the side or on the page itself.

```diff
-<h1>Three rooms round a yard.</h1>
+<h1>${text('lead', 'Three rooms round a yard.')}</h1>
```

That one line names the field, says what it starts with, prints it and lets people press it. There is no second place to list it in.

**Your pages look the same afterwards.** Before you begin, write them out with `pnpm wiblet build <your project> before`. After each page, do it again into another folder, and read what `diff -r -x wiblet-build.json before after` says between the two yourself (use the names of your two folders): `check` can’t tell that a page looks different. The excluded file names the build’s project and page digests, which can change when the code changes even if the drawn pages stay the same. Compare the pages, not just those digests, and keep the record with each build. Five differences are normal: `&amp;` written another way, a character in place of `&nbsp;` or `&mdash;`, no line breaks between the items of a list, words on one line that your code had wrapped over several, and a `<span>` [round some fields](#4-the-rest-of-your-pages). Anything else is a mistake, such as a description that is gone, or a [`<br>` for a new line](#2-write-the-page) that wasn’t there.

The steps are done on [Ninefold Yard](../projects/gallery/README.md), the invented site in this repository, whose front page is written in its template. Lines with `-` go, and lines with `+` come. Your own project has the same parts under other names. [Quarry Steps](../projects/quarry-steps/template/pages.ts) has all of this and more.

**Does your `wiblet.json` have `"parts"`?** Then people edit something already. Pages can’t be half there and half in the code, and `check` refuses that: move all the pages in one go, with the IDs they have. Where step 4 says one page at a time, that isn’t for you. The same goes for the menus, the site details and the design, each by itself. [How to move them](#if-your-fields-are-in-wibletjson-now).

## 1. Copy the two files that do it

```sh
cp projects/quarry-steps/template/wiblet.ts projects/quarry-steps/template/contract.ts projects/gallery/template/
```

Put them in your own project’s template folder, from where this repository is. `contract.ts` says what Wiblet gives a template, and is only types: it takes the place of an older copy. There is no published package for these yet, so they belong to your project, and you don’t change them.

## 2. Write the page

Move the page’s HTML into `html`, and each piece that people should change into a field. In a new file, `template/pages.ts`:

```ts
import { declare, html, longText, page, text } from './wiblet.ts';

export const home = page('home', '/', 'Ninefold Yard', html`<h1>${text('lead', 'Three rooms round a yard.')}</h1><p>${longText('body', 'Open Thursday to Sunday, ten until five. No booking, no shop, one kettle.')}</p>`);

/** Everything that people edit. */
export const site = declare(home);
```

`page` takes an ID, the address, the title and the page. `text` takes an ID and the words that are there now.

- **What it starts with is written once,** when this comes to your site. From then on the words belong to the people who edit them, and a later version of your code never writes over them.
- **IDs are for good.** Words are kept under them. For a page, template or menu, start with a small letter and use small letters, digits and `-`: the page’s ID normally becomes its template’s ID too. A project field ID starts with a small letter and may also have capitals and `_`. Two pages can both have `lead`. It is one field, with one kind and one label, and each page has its own words in it. But don’t reuse its ID for a field under `schema.fields` or `schema.ready`, or the name of a list under `records` in `wiblet.json`. No page, exhibition or artist may have the ID of another. [The exact ID forms](reference/project-files.md#the-template) also cover fields in the manifest.
- **The label comes from the ID:** `openingHours` is **Opening hours**. For another one, or a line of help, write `text('lead', 'Three rooms…', { label: 'Opening words', help: 'One short sentence.' })`. You can change both at any time.
- **In a `longText` each new line becomes a `<br>`.** If the words in your code are only wrapped over several lines, write them as one line. Otherwise the page gets line breaks that it didn’t have. If your design keeps new lines by itself, with `white-space: pre-line` or `pre-wrap`, print the field with `.as(words => words)`, which adds none.
- **Text is plain.** Write the characters and not HTML’s names for them: `&` for `&amp;`, `—` for `&mdash;`, `\u00a0` for `&nbsp;`. Words that are bold or a link stay in your code, with a field before, in and after them.

## 3. Draw it, and let Wiblet find it

Take the page out of your own list, because Wiblet lists the pages it keeps. Print it where its words were, and export `parts`, which is where Wiblet looks. In `template/site.ts`:

```diff
 import type { Page, Records, Rendered, Request } from './contract.ts';
+import { site } from './pages.ts';
 
+/** What people edit. Wiblet reads it when this project is checked, imported or updated. */
+export const { parts } = site;
 const pathOf = (id: string) => `/exhibitions/${id}`;
```

```diff
-  { path: '/exhibitions', label: 'Exhibitions' }, { path: '/', label: 'Visit' },
+  { path: '/exhibitions', label: 'Exhibitions' },
 ];
```

```diff
-  const { path, records } = request, m = marks(request);
+  const { path, records, page: kept } = request, m = marks(request), show = site.show(request, m.occurrences);
```

```diff
-  } else if (path === '/') {
+  } else if (kept) {
     const next = shown[0];
-    title = 'Ninefold Yard';
-    main = `<h1>Three rooms round a yard.</h1><p>Open Thursday to Sunday, ten until five. No booking, no shop, one kettle.</p>`
-      + (next ? `<p>First through the door:</p><a href="${pathOf(next[0])}">${heading(m, 'next-title', ...next)}</a>${run(m, 'next-dates', ...next)}` : '');
+    title = kept.title || 'Page';
+    main = show(kept)
+      + (kept.id === 'home' && next ? `<p>First through the door:</p><a href="${pathOf(next[0])}">${heading(m, 'next-title', ...next)}</a>${run(m, 'next-dates', ...next)}` : '');
   }
```

`show` prints a page that is kept in Wiblet, whichever it is, so the next page needs only step 2. The list that you return as `occurrences` is what `show` writes its marks in: give it the same one.

**What a page has in its `<head>`,** such as a description for search engines, is a field of that page too. Give it to the page beside its HTML, and print it where your code had it, for the pages that are kept: `kept ? show(kept, 'head') : …`. `check` finds one that you forgot to print, and `diff` one that you left out altogether.

```ts
export const about = page('about', '/about', 'About us', html`<h1>${title}</h1>`, {
  head: html`<meta name="description" content="${text('description', 'Three rooms round a yard, and who looks after them.')}">`,
});
```

Now try it. This is your project’s own check, and it needs nothing but the files:

```sh
pnpm wiblet check projects/gallery
```

It draws every page as it is, with every field filled in and empty. What is wrong comes with the file and the line. Then it lists what it found for people to edit:

```text
People can edit:
  Ninefold Yard, at /: Lead (lead), Body (body)
```

`pnpm wiblet preview projects/gallery` shows the pages while you work.

## 4. The rest of your pages

Do one page at a time, and check after each. A page that you haven’t done goes on as it is. Write it in `pages.ts` and add it to `declare(home, about)`. A page that isn’t given to `declare` isn’t on the site. The order there is the order in which **New page** offers the designs.

| On the page now | Write |
| --- | --- |
| One line of words | `${text('lead', 'The words.')}` |
| Several lines | `${longText('body', 'One line.\nAnother.')}`. Each new line is a `<br>` |
| The page’s own title | `${title}`. In `<title>`, words can follow each other: `${title} | ${name}` |
| A picture | `${picture('photo', { asset: 'cut-stone', alt: 'Three pale steps.' }, { attributes: 'class="wide" width="600"' })}` in place of the `<img>`, with whatever else yours had as `attributes`, except a `style`: give it a class for that. `asset` is the ID of one under `"pictures"` in `wiblet.json`. Add yours there, so that people can choose it elsewhere too |
| A date, a colour, one of a few | `${date('opens', '2027-03-06')}`, `${colour('ink', '#1d2526')}`, `${option('shape', { round: 'Round', square: 'Square' }, 'round')}` |
| A choice from a list in the project | `${choice('guide', 'artists', 'iris-calloway')}`. The second word names a list under `records` in `wiblet.json`, and the third is an entry’s ID in that list, not its label. Import `choice` from `wiblet.ts` too |
| Something in an attribute | The same, with quotes round it: `href="${text('ticketLink', 'https://example.test')}"` |

For the rest, a piece of `html` stands inside another:

```ts
html`
  ${text('note').unlessEmpty(note => html`<p class="note">${note}</p>`)}
  <ul>${longText('hours', 'Fri 11–6\nSat 10–4').as(hours => hours.split('\n').map(day => html`<li>${day}</li>`))}</ul>
  <ul>${team.map((person, n) => html`<li>${text(`person${n + 1}Name`, person.name)}</li>`)}</ul>
  ${when(now => Object.keys(now.records).length > 0, html`<h2>${text('newsHeading', 'Now showing')}</h2>`, html`<p>${text('noNews', 'We are between shows.')}</p>`)}
  ${now => raw(list(now))}
`
```

1. **`unlessEmpty`** leaves out what is round a field when there is nothing in it. Use it for whatever someone might clear, so that visitors don’t get an empty heading or button. An editor still sees the place.
2. **`as`** prints a field your own way. A line for each row is the simplest list that people can add to.
3. **A loop** in your code makes a field for each thing in it: `person1Name` is **Person 1 name**. People change those, and can’t add another or put them in another order.
4. **`when`** shows one thing or another. Both are read when your project loads, so Wiblet knows the fields in the one that isn’t drawn today too.
5. **A function** prints what your code makes from the entries. `now` is what `render` gets, and `raw` says that you wrote the HTML. If it marks anything, it writes in `now.occurrences`, the list that `show` was given. What it needs has to be in a file that `pages.ts` can import.

- **Write every field in the `html` of the page itself, or in `when`,** never in a function after `now =>`. One made while a page is drawn is refused, with its line.
- **Words are made safe.** `<` in a field is a `<` on the page. Never give `raw` what someone typed. Styles and attributes of your own need `raw` round them too: `style="${raw('width:50%')}"`. Right before a hole, write a `<` as `&lt;`.
- **Where a field is all that its element holds,** as in `<h1>${title}</h1>`, nothing is added to the page. Between other words it gets a `<span>`, for visitors too. Look for `span`, `:first-child` and flex or grid rules in your styles that would catch it, or put an element of your own round it. In an SVG drawing that has to be a `<tspan>`.
- **Links in your code keep the address you wrote,** also when someone moves the page they lead to. Those of a [menu](#5-the-menu-and-the-phone-number) follow it.

**Several pages with one design:** write the design once, and give each page its words by the fields’ IDs. People can choose it for a new page.

```ts
const words = template('words', 'Words', html`<h1>${title}</h1><p>${longText('body')}</p>`, { help: 'A title and text.' });
export const about = words.page('about', '/about', 'About us', { body: 'We began with two lamps.' });
```

A page with a design of its own can be chosen for a new page too, under its title, and such a page begins empty. `{ template: 'front', label: 'Front page', help: '…' }` after its HTML gives that another ID and name.

### A document or a film

```ts
export const loans = page('loans', '/loans', 'Loans', html`<h1>${title}</h1>
  <p>${document('loan-form', { words: 'Ask for a loan', attributes: 'class="button"' })}</p>
  <div class="film">${video('tour', { from: 'vimeo', id: '76979871', title: 'Round the yard' })}</div>`);
```

- **`document` prints a link,** such as `<a href="…">Ask for a loan (PDF, 240 kB)</a>`. `words` is what it says until someone writes other words, and without either it has the document’s name. It starts empty, because documents are added in **Media** and not with your code. ``.unlessEmpty(link => html`<p>${link}</p>`)`` leaves its paragraph out until there is one.
- **For your own link,** use `.as((d, now) => …)`. `now.look('loan-form', d.file)` gives its `label`, its `src`, and its kind and size as `about`.
- **`video` prints a frame** with the film’s title and a link to play it, 16 to 9 and as wide as what it stands in. The player comes only when a visitor presses that, so the page asks nothing of YouTube or Vimeo. What it starts with is the last part of the film’s address, and a title.
- **Wiblet makes that frame, and lets only that page show the player.** The rules that the site sends with every page still refuse any other frame, and `check` refuses one that you write.

## 5. The menu and the phone number

What is on every page goes in the same way, once for the whole site: `details.text` and its like for what owners say of themselves, `design.colour` for the look, and `menu`. This part can wait, or be left out. The example had no phone number, so this adds one. In `template/pages.ts`:

```diff
-import { declare, html, longText, page, text } from './wiblet.ts';
+import { declare, details, html, longText, menu, page, text } from './wiblet.ts';
```

```diff
+/** On every page. */
+export const way = html`<nav aria-label="Site">${menu('main', 'Main menu', [{ label: 'Visit', entry: home }, { label: 'Exhibitions', href: '/exhibitions' }])}</nav>`;
+export const phone = details.text('phone', '01632 960 077');
+
 /** Everything that people edit. */
-export const site = declare(home);
+export const site = declare(home, way, phone);
```

A menu item leads to a kept page by its ID, so it follows when someone moves that page. If the page is written further down, name it as `entry: 'home'`. Links to other places, such as a club’s social pages, can be a menu of their own. In `template/components/page.ts`:

```diff
 import { text } from './marks.ts';
+import { phone, way, type site } from '../pages.ts';
```

```diff
-export function page(path: string, title: string, main: string): string {
-  const way = [['/', 'Visit'], ['/exhibitions', 'Exhibitions']].map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a>`).join('');
+export function page(show: ReturnType<typeof site.show>, title: string, main: string): string {
```

```diff
-    + `<body><header><a class="name" href="/">Ninefold Yard</a><nav aria-label="Site">${way}</nav></header><main>${main}</main><footer>Ninefold Yard is invented. So is everyone in it.</footer></body></html>`;
+    + `<body><header><a class="name" href="/">Ninefold Yard</a>${show(way)}</header><main>${main}</main><footer>${show(phone)} Ninefold Yard is invented. So is everyone in it.</footer></body></html>`;
```

And in `template/site.ts`:

```diff
-  return { html: page(path, title, main), occurrences: m.occurrences };
+  return { html: page(show, title, main), occurrences: m.occurrences };
```

**Your own HTML for a menu** goes in `as`, which gets its links:

```ts
menu('main', 'Main menu', [home, about]).as(links => links.map(link => html`<li><a href="${link.href}"${link.here && raw(' class="active"')}>${link.label}</a></li>`))
```

**In styles,** use `css` in place of `html`, give it to `declare`, and print it with `show` between `<style>` and `</style>`. Until someone sets a colour, and for whoever may not see it, the page has the one it starts with.

```ts
export const look = css`:root{--accent:${design.colour('accent', '#7a3b1d')}}`;
```

## 6. Bring it into your site

This is for a site that was imported already. A new one [comes in through the browser](setup.md#choose-your-site) or with `wiblet import`. If yours has a repository that Wiblet knows, commit, push, and use `wiblet pull` in place of `wiblet update` below. [Which way you type these](setup.md#import-a-site) depends on how Wiblet runs: with Docker it is `docker compose exec wiblet wiblet update …`.

Keep the project’s earlier files, in version control or as a copy. Then see what it would do. Nothing changes yet:

```sh
wiblet update projects/gallery
```

It draws every page with what is really on your site, and lists what is new. Run the line it ends with to do it. [Update a site](setup.md#update-a-site) has the rest: what stays, what each message means, and how to go back.

- **Open pages of the admin** have **Pages**, **Menus** and **Site details** within a few seconds.
- **Visitors see no change** until someone publishes. The first time, tick **Use the new page design** under **Changes**, and then **Tick all of them** when it names the pages, the menu and the site details. The design draws them from Wiblet now, so without them the menu would be empty. If you are asked to agree that a page goes, one of them isn’t ticked: go back and tick it.
- **Who can edit:** people who may create exhibitions can change pages and menus. Site details and the design are for owners.

**Later,** the same command brings every change of your code:

| You | On the site |
| --- | --- |
| Put more of a page in a field | The field starts with your words on that page, also when another page had it already. Someone publishes it like any other change |
| Change what a field starts with | Nothing. The words there are someone’s |
| Take a field out | It leaves the form. What was in it is kept, and is there again when you write the same ID |
| Give a field another ID | That is a new field, and the old one leaves the form. To call it something else, change its label |
| Make a line of text a picture, or a date | Refused, with the line in your code. Give the new one its own ID |
| Make long text one line | Refused if any draft has several lines in that field. Keep `longText`, or have an editor put each value on one line first |
| Remove an option | Refused if a draft still has that option selected. Keep the option, or have an editor choose another before removing it |

## 7. Pages for a collection made in the admin

An owner can make a collection under **Collections and fields**, such as works, and its entries have no pages by themselves. Your code can give each of them one, and list them anywhere. Again there is nothing to declare: you name the collection and write its fields where the page has them.

**Write the code first, or start from what is there.** What your code asks for and the site hasn’t is offered under **Collections and fields**: an owner makes the collection there, with your IDs and its fields, or adds the fields that a collection lacks. A choice waits until the collection that it leads to is there. `wiblet import` and `wiblet update` say what your code still waits for. If the collection is there already, take its IDs from the same place. Its own is under **Names**, at **ID in code**, and each field has one too. They stay the same when someone renames it.

In `template/pages.ts`:

```diff
-import { declare, details, html, longText, menu, page, text } from './wiblet.ts';
+import { address, collection, declare, details, html, longText, menu, page, text, title } from './wiblet.ts';
```

```diff
+const works = collection('work', { plural: 'Works' });
+/** One for each, such as /work/the-long-table. */
+export const work = works.pages('/work', html`<h1>${title}</h1>
+  <p>For ${works.text('client', 'Ninefold Yard')}</p>
+  ${works.longText('story', 'Oak, and one long afternoon.').unlessEmpty(story => html`<div>${story}</div>`)}`);
+/** And a page that lists them. */
+export const all = page('all-work', '/work', 'Work', html`<h1>${title}</h1>
+  <ul>${works.each(html`<li><a href="${address}">${title}</a></li>`, { none: html`<li>Soon.</li>` })}</ul>`);
+
 /** Everything that people edit. */
-export const site = declare(home, way, phone);
+export const site = declare(home, all, work, way, phone);
```

Print it where you print a page that is kept. In `template/site.ts`:

```diff
+  } else if (request.entry) {
+    title = request.entry.title || 'Work';
+    main = show(request.entry);
   } else if (kept) {
```

- **`title` and `address`** are the entry’s own in there: its name, and where its page is. The address is made from the name, in small letters, digits and hyphens. A name mostly in other letters, such as Japanese, gets the entry’s ID instead. `{ address: works.text('code') }` after the page’s HTML makes it from a field instead, and ``{ head: html`…` }`` is for its `<head>`. Print that with `show(request.entry, 'head')`, as for a page that is kept.
- **The words after an ID are an example here,** for `check` and `preview`. A page never begins with them, because these entries belong to whoever wrote them.
- **There are** `text`, `longText`, `date`, `picture`, `document`, `video` and `choice`, and no `option` or `colour`. [A document and a film](#a-document-or-a-film) print as they do on a page of the site’s own, and take no example. A picture takes no example: `works.picture('photo', { attributes: 'class="wide"' })`.
- **A choice says which collection it leads to:** `works.choice('made-by', 'artist')` prints the artist’s name. Its value is the ID of that entry. If your code asks for artists too, that makes a link to the artist’s page:

  ```ts
  works.choice('made-by', 'artist').as((id, now) => {
    const artist = now.site.collections?.artist?.entries.find(a => a.id === id);
    return artist && html`<a href="${artist.path}">${artist.title}</a>`;
  })
  ```
- **`each`** takes `only` and `sort` too: `{ only: work => work.values.client, sort: (a, b) => a.title < b.title ? -1 : 1 }`. Without them all are there, by name. A field with nothing in it is `null` there. `only` gets the request as well, so a page can leave out its own entry: `only: (work, now) => work.id !== now.entry?.id`.
- **For a few of them** there is `first`: `{ sort: …, first: 3 }`.
- **A field that only decides** which entries come, or in what order, is printed nowhere, so ask for it by itself: `declare(home, work, works.date('finished'))`. Without that `check` tells you that the code reads it and never asks for it. It goes out with the site like the others.
- **What shows only for some words** needs them as its example, or `check` says that no page shows the field: ``works.text('state', 'Sold').as(s => s === 'Sold' && html`<b>Sold</b>`)``.
- **Don’t write the address of an entry in your code,** such as `/work/the-long-table`. It changes with the name, so `check` refuses it. In `each`, and on the entry’s own page, `${address}` is always right.
- **Only what your code asks for goes out.** A field that no page shows stays in the admin, and so does one that only owners can see, whatever the code says.

`wiblet update` says what it found: which collection gets pages and where, and which field isn’t there yet. A field of another kind is refused, with its line, and so is a choice that leads somewhere else there. If the collection doesn’t exist, the site simply has none of these pages until an owner makes it under **Collections and fields**. **Then someone publishes,** with **Use the new page design**. Each entry is ticked like any other change, and so is each new one after that. When your code stops asking for a field, the next copy takes what is in it off the site and lists that. Everything stays in the admin.

When someone changes a name, the page moves with it, and whoever publishes is asked to agree that the old address goes. Two entries that would have one address are refused, with both names. [Why it works like this](architecture/01d-pages-for-any-collection.md).

## If your fields are in `wiblet.json` now

Projects from before had `"parts"` in `wiblet.json`, and printed each field with `m.at` and `m.value`. **That goes on working as it is.** To move over, do steps 1 to 5 with **the same IDs** for pages, templates, fields and menus, and take what you moved out of `"parts"`. Pages, menus, details and design can each move by themselves, but each is in one place only: all pages move together. `wiblet update` then says **Every page looks the same as before**, or names what differs. No draft changes, so nobody’s words are touched.

**What stays in `wiblet.json`:** the site’s ID and name, the fields of its entries, such as an exhibition’s, the pictures and the lists that people choose from. [Why](architecture/01c-fields-in-code.md#what-stays-in-the-manifest).

## What this can’t do yet

- **A list that people add to, take from and put in order,** such as a team with a picture for each. A `longText` with a line for each row does for simple ones, and [a collection](#7-pages-for-a-collection-made-in-the-admin) for things with pages or several fields.
- **Bold words and links inside a text.** Splitting a paragraph into fields works, but is awkward to edit. Leave a paragraph that hardly changes in your code.
- **A background picture in a style** as a field.

[`editable-pages.test.ts`](../apps/server/test/editable-pages.test.ts) does these steps to a copy of the example as they are written here, compares every page before and after, and then does step 6 to an imported site, where it publishes an edit and tries the design without the pages. Step 7 is done to the copy, and drawn with invented entries.
