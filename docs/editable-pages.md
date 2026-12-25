# Let people edit a site’s own pages

For whoever looks after a site’s project, by hand or with a coding agent. A page such as Home or About is often written in the template. People see it under **Pages** and can change nothing on it. Here you put each piece of its words in a field, right where it stands in the page’s code. Wiblet finds the fields there, and from then on people change the words in the admin, at the side or on the page itself.

```diff
-<h1>Three rooms round a yard.</h1>
+<h1>${text('lead', 'Three rooms round a yard.')}</h1>
```

That one line names the field, says what it starts with, prints it and lets people press it. There is no second place to list it in.

**Your pages look the same afterwards.** Before you begin, write them out with `pnpm wiblet build <your project> before`. Do it again into another folder at the end, and compare the two. The steps are done on [Ninefold Yard](../projects/gallery/README.md), the invented site in this repository, whose front page is written in its template. Lines with `-` go, and lines with `+` come. Your own project has the same parts under other names. [Quarry Steps](../projects/quarry-steps/template/pages.ts) has all of this and more.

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
- **IDs are for good.** Words are kept under them. Start one with a small letter, then use letters, digits, `-` and `_`. Two pages can both have `lead`: each has its own words in it. No page, exhibition or artist may have the ID of another.
- **The label comes from the ID:** `openingHours` is **Opening hours**. For another one, or a line of help, write `text('lead', 'Three rooms…', { label: 'Opening words', help: 'One short sentence.' })`. You can change both at any time.
- **Text is plain.** Words that are bold or a link stay in your code, with a field on each side of them.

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
| The page’s own title | `${title}` |
| A picture | `${picture('photo', { asset: 'cut-stone', alt: 'Three pale steps.' })}` in place of the `<img>`. `asset` is the ID of one under `"pictures"` in `wiblet.json`, so that people can choose it elsewhere too |
| A date, a colour, one of a few | `${date('opens', '2027-03-06')}`, `${colour('ink', '#1d2526')}`, `${option('shape', { round: 'Round', square: 'Square' }, 'round')}` |
| Something in an attribute | The same, with quotes round it: `<a href="${text('ticketLink', 'https://example.test')}">` |
| Something to print in your own way | `${longText('hours', 'Fri 11–6\nSat 10–4').as(hours => hours.split('\n').map(day => html`<li>${day}</li>`))}` |
| Something to leave out when it is empty | `${text('note').unlessEmpty(note => html`<p class="note">${note}</p>`)}` |
| Something that shows only sometimes | `${when(now => Object.keys(now.records).length > 0, html`<p>${text('open', 'We are open.')}</p>`)}`. A third value is for when it isn’t so |
| Something your code makes from the entries | `${now => raw(list(now))}`, with a function of yours that gives HTML. `now` is the request, and `now.occurrences` the list for its marks |

- **Write every field in the `html` of the page itself,** or in `when`, never in a function after `now =>`. Wiblet reads the page once, when it loads your project, so it knows the field in the part that isn’t drawn today too. One made while a page is drawn is refused, with its line.
- **Words are made safe.** `<` in a field is a `<` on the page. `raw(…)` is for HTML of your own, never for what someone typed.
- **Where a field is all that its element holds,** as in `<h1>${…}</h1>`, nothing is added to the page. Between other words it gets a `<span>`.

**Several pages with one design:** write the design once, and give each page its words by the fields’ IDs. People can choose it for a new page.

```ts
const words = template('words', 'Words', html`<h1>${title}</h1><p>${longText('body')}</p>`, { help: 'A title and text.' });
export const about = words.page('about', '/about', 'About us', { body: 'We began with two lamps.' });
```

A page with a design of its own can be chosen for a new page too, under its title. `{ template: 'front', label: 'Front page', help: '…' }` after its HTML gives that another ID and name.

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

A menu item leads to a kept page by its ID, so it follows when someone moves that page. In `template/components/page.ts`:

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

**In styles,** use `css` in place of `html`, give it to `declare`, and print it with `show` between `<style>` and `</style>`. Until someone sets a colour, and for whoever may not see it, the page has the one it starts with.

```ts
export const look = css`:root{--accent:${design.colour('accent', '#7a3b1d')}}`;
```

## 6. Bring it into your site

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
| Put more of a page in a field | The new field starts with your words on that page. Someone publishes it like any other change |
| Change what a field starts with | Nothing. The words there are someone’s |
| Take a field out | It leaves the form. What was in it is kept, and is there again when you write the same ID |
| Give a field another ID | That is a new field, and the old one leaves the form. To call it something else, change its label |
| Make a line of text a picture, or a date | Refused, with the line in your code. Give the new one its own ID |

## If your fields are in `wiblet.json` now

Projects from before had `"parts"` in `wiblet.json`, and printed each field with `m.at` and `m.value`. **That goes on working as it is.** To move over, do steps 1 to 5 with **the same IDs** for pages, templates, fields and menus, and take what you moved out of `"parts"`. Pages, menus, details and design can each move by themselves, but one of them is in one place only. `wiblet update` then says **Every page looks the same as before**, or names what differs. No draft changes, so nobody’s words are touched.

**What stays in `wiblet.json`:** the site’s ID and name, the fields of its entries, such as an exhibition’s, the pictures and the lists that people choose from. [Why](architecture/01c-fields-in-code.md#what-stays-in-the-manifest).

[`editable-pages.test.ts`](../apps/server/test/editable-pages.test.ts) does these steps to a copy of the example as they are written here, compares every page before and after, and then does step 6 to an imported site, where it publishes an edit and tries the design without the pages.
