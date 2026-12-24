# Let people edit a site’s own pages

For whoever looks after a site’s project. A page such as Visit or About is often written in the template. People see it under **Pages** and can change nothing on it. Here its words move into Wiblet. Then people who may create exhibitions can change them, make more pages and change the menu, and owners can change the phone number, all without you.

**Your pages look the same afterwards.** Before you begin, write them out with `pnpm wiblet build <your project> before`. Do it again into another folder at the end, and compare the two. The steps are done on [Ninefold Yard](../projects/gallery/README.md), the invented site in this repository, whose front page is written in its template. Lines with `-` go, and lines with `+` come. Your own project has the same parts under other names. [Quarry Steps](../projects/quarry-steps/README.md#pages-a-menu-and-settings) has all of this and more.

## 1. Say what a page has

Name the fields your pages have, the page templates people can choose from, and the pages there are now with the words they have now. In `wiblet.json`:

```diff
     ]
   },
+  "parts": {
+    "pages": {
+      "fields": [
+        { "id": "lead", "label": "Opening words", "type": "text" },
+        { "id": "body", "label": "Text", "type": "long-text" }
+      ],
+      "templates": [
+        { "id": "front", "label": "Front page", "help": "Large opening words, text and the next exhibition.", "fields": ["lead", "body"] },
+        { "id": "words", "label": "Words", "help": "A title, opening words and text.", "fields": ["lead", "body"] }
+      ],
+      "start": [
+        { "id": "home", "path": "/", "title": "Ninefold Yard", "template": "front", "values": {
+          "lead": "Three rooms round a yard.",
+          "body": "Open Thursday to Sunday, ten until five. No booking, no shop, one kettle."
+        } }
+      ]
+    }
+  },
   "records": {
```

- **A template is a list of fields here,** and how it looks is in your code. People choose one when they make a page.
- **`start` is written once,** when this comes to your site. From then on the page belongs to the people who edit it, and a later version of your project never writes over it.
- **IDs are for good.** Words are kept under them. A label can change at any time. No page, exhibition or artist may have the ID of another.
- **Text is plain.** Types are `text` for a line, `long-text`, `date`, `image` and [a few more](architecture/01b-site-parts.md). For opening hours, take `long-text` with a line for each day, and split it in your template. Bold words and links inside a text are lost unless your template makes them.

## 2. Take what Wiblet gives

A template gets two more things: `site`, with what is kept in Wiblet for every page, and `page`, the kept page at this address, if there is one. In `template/contract.ts`:

```diff
-export interface Request { path: string; records: Records; purpose: 'preview' | 'public'; look: Look }
+/** A page that someone edits in Wiblet. `values` has only the fields that its template shows. */
+export interface KeptPage { id: string; path: string; title: string; template: string; values: Body }
+export interface MenuLink { label: string; href: string; here: boolean }
+export interface Site { pages: { [id: string]: KeptPage }; menus: { [id: string]: MenuLink[] }; details: Body; design: Body }
+export interface Request { path: string; records: Records; purpose: 'preview' | 'public'; look: Look; site: Site; page: KeptPage | null }
 export interface Page { path: string; label: string }
```

## 3. Draw the page from it

Take the page out of the list, because Wiblet lists the pages it keeps, and print its fields where its words were. In `template/site.ts`:

```diff
-  { path: '/exhibitions', label: 'Exhibitions' }, { path: '/', label: 'Visit' },
+  { path: '/exhibitions', label: 'Exhibitions' },
 ];
```

```diff
-  const { path, records } = request, m = marks(request);
+  const { path, records, page: kept } = request, m = marks(request);
```

```diff
-  } else if (path === '/') {
-    const next = shown[0];
-    title = 'Ninefold Yard';
-    main = `<h1>Three rooms round a yard.</h1><p>Open Thursday to Sunday, ten until five. No booking, no shop, one kettle.</p>`
-      + (next ? `<p>First through the door:</p><a href="${pathOf(next[0])}">${heading(m, 'next-title', ...next)}</a>${run(m, 'next-dates', ...next)}` : '');
+  } else if (kept) {
+    const next = shown[0], { id, values } = kept;
+    const lead = m.value(values, 'lead', 'No opening words yet'), body = m.value(values, 'body', 'No text yet');
+    title = kept.title || 'Page';
+    main = kept.template === 'front'
+      ? `<h1${m.at('lead', id, 'lead')}>${lead}</h1><p${m.at('body', id, 'body')}>${body}</p>`
+        + (next ? `<p>First through the door:</p><a href="${pathOf(next[0])}">${heading(m, 'next-title', ...next)}</a>${run(m, 'next-dates', ...next)}` : '')
+      : `<h1${m.at('title', id, 'page_title')}>${m.value({ page_title: kept.title }, 'page_title', 'No title yet')}</h1>`
+        + `<p${m.at('lead', id, 'lead')}>${lead}</p><p class="text"${m.at('body', id, 'body')}>${body}</p>`;
   }
```

The mark on each part, `lead:home` here, is what lets people press the words on the page to change them. Call `m.at` only where you print what it gives. `check` can’t tell that a mark is missing, so press each part once in the editor.

**A picture on a page** is a field of the type `image`. It starts as `{ "asset": "<its ID under pictures>", "alt": "<what it shows>" }`. `look(fieldId, value.asset)` gives its address in `src`, or a few words when there is none to show, and the field itself can be empty. [`cover.ts`](../projects/gallery/template/components/cover.ts) does all of that for `cover`, so copy it and put your field’s ID in its place.

Now try it. This is your project’s own check, and it needs nothing but the files:

```sh
pnpm wiblet check projects/gallery
```

It draws every page as it is, with every field filled in and empty, and one page for each template. If a template lists a field and never shows it, it says so.

## 4. The menu and the phone number

What is on every page is kept once. The example had no phone number, so this adds one. Yours is probably in your template already: take it out there. This part can wait, or be left out. In `wiblet.json`:

```diff
         } }
       ]
-    }
+    },
+    "menus": [
+      { "id": "main", "label": "Main menu", "start": [{ "label": "Visit", "entry": "home" }, { "label": "Exhibitions", "href": "/exhibitions" }] }
+    ],
+    "details": {
+      "fields": [{ "id": "phone", "label": "Phone", "type": "text" }],
+      "start": { "phone": "01632 960 077" }
+    }
   },
```

A menu item leads to a kept page by its ID, so it follows when someone moves that page. In `template/components/page.ts`:

```diff
-import { text } from './marks.ts';
+import { text, type Marks } from './marks.ts';
+import type { Site } from '../contract.ts';
```

```diff
-export function page(path: string, title: string, main: string): string {
-  const way = [['/', 'Visit'], ['/exhibitions', 'Exhibitions']].map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a>`).join('');
+export function page(m: Marks, site: Site, title: string, main: string): string {
+  const way = (site.menus.main ?? []).map(({ href, label, here }) => `<a href="${text(href)}"${here ? ' aria-current="page"' : ''}>${text(label)}</a>`).join('');
+  const phone = Object.hasOwn(site.details, 'phone') ? `<span${m.at('phone', 'site_details', 'phone')}>${m.value(site.details, 'phone', 'No phone number yet')}</span>` : '';
```

```diff
-    + `<body><header><a class="name" href="/">Ninefold Yard</a><nav aria-label="Site">${way}</nav></header><main>${main}</main><footer>Ninefold Yard is invented. So is everyone in it.</footer></body></html>`;
+    + `<body><header><a class="name" href="/">Ninefold Yard</a><nav aria-label="Site"${site.menus.main ? m.at('menu', 'menu_main', 'menu_items') : ''}>${way}</nav></header><main>${main}</main><footer>${phone} Ninefold Yard is invented. So is everyone in it.</footer></body></html>`;
```

And in `template/site.ts`:

```diff
-  return { html: page(path, title, main), occurrences: m.occurrences };
+  return { html: page(m, request.site, title, main), occurrences: m.occurrences };
```

**The menu and the details can be missing,** for someone who may not see them, and on a site that hasn’t published them yet. That is what `?? []` and `hasOwn` are for, and `check` tries it.

Colours and other settings go the same way, under `"design"`. [Quarry Steps](../projects/quarry-steps/template/site.ts) checks that a colour is one before it writes it into its styles. Do the same.

## 5. Bring it into your site

Keep the project’s earlier files, in version control or as a copy. Then see what it would do. Nothing changes yet:

```sh
wiblet update projects/gallery
```

It draws every page with what is really on your site, and lists what is new. Run the line it ends with to do it. [Update a site](setup.md#update-a-site) has the rest: what stays, what each message means, and how to go back.

- **Open pages of the admin** have **Pages**, **Menus** and **Site details** within a few seconds.
- **Visitors see no change** until someone publishes. The first time, tick **Use the new page design** under **Changes**, and then **Tick all of them** when it names the pages, the menu and the site details. The design draws them from Wiblet now, so without them the menu would be empty. If you are asked to agree that a page goes, one of them isn’t ticked: go back and tick it.
- **Who can edit:** people who may create exhibitions can change pages and menus. Site details and the design are for owners.

[`editable-pages.test.ts`](../apps/server/test/editable-pages.test.ts) does these steps to a copy of the example as they are written here, compares every page before and after, and then does step 5 to an imported site, where it publishes an edit and tries the design without the pages.
