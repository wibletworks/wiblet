# 02b · Menus and pages for plugins

G3 · **Design draft 1, 26 December. Nothing of it is built.** [Plugin system](02a-plugin-system.md) · [Admin](24-admin.md) · [How the admin looks](../../apps/admin/ui-guide.md)

For ChatGPT to fit to its contract before anything is built on it. Read against `docs/plugins/admin-pages.md` and `plugin-pages.ts` at 28cd6a1c, `declarations.md` and `record-view-v1.md` at c35ea95c, `plugin-instances.md` at 61909552.

**A plugin says what it has. Wiblet draws it, and the server decides what each person sees.** The look (second column, swapped sidebar or items under the name) changes nothing here.

## Where it stands
A file of its own in the package, `admin.json`, beside `plugin.json` and covered by the same digest. Contract 1 stays closed, as `admin-pages.md` asks. A plugin without the file gets what it gets now: one page for its table, no menu.

## Small: one page
```json
{
  "version": 1, "icon": "entries", "place": "visitors",
  "pages": { "all": { "title": "Guestbook", "right": "read", "read": "read" } }
}
```
A row in the sidebar and a page. No menu is drawn.

## Large: Forms
```json
{
  "version": 1, "icon": "form", "place": "visitors",
  "things": { "form": { "one": "form", "many": "Forms" } },
  "pages": {
    "all": { "title": "All submissions", "right": "read", "read": "read",
      "count": ["new"], "tabs": ["new", "open", "handled", "spam"], "actions": ["export"] },
    "one": { "each": "form", "right": "read", "read": "read",
      "count": ["new"], "tabs": ["new", "open", "handled", "spam"], "actions": ["export"] }
  },
  "menu": [ { "pages": ["all"] }, { "label": "Forms", "pages": ["one"] } ]
}
```
`one` is written once and stands in the menu for each form, however many there are. Bookings is the same with `"things": { "calendar": … }`.

## The parts
| Part | Says | Limits |
| --- | --- | --- |
| `icon` | One of Wiblet's own | A name from the list in the guide. Never a file or an address |
| `place` | Which group of the sidebar: `visitors`, `content` or `site` | One. The order in it is Wiblet's |
| `things` | What it has several of: the word for one and for many | One kind in version 1. The things themselves are the instances of `plugin-instances.md`, never listed here |
| `pages` | Up to 8, by a local name as in `plugin.json` | Title 40 characters. The full ID is `forms.all`, as now |
| `right`, `read` | The right it takes, and the list operation it reads with | Both have to be in `plugin.json` and fit each other |
| `each` | One page for each thing. Its title is the thing's name | A kind from `things` |
| `under` | It is a sub-page of another page | One level. The trail in the head comes from it |
| `count` | States whose records are counted beside it | States of the table it reads. Nothing is shown for 0, and 999+ above that |
| `tabs` | States to filter by, in this order | 2 to 6 |
| `actions` | Operations offered in the head | 2. An operation this person can't use isn't drawn |
| `menu` | Groups, each with pages | 3 groups, 12 pages. Label 24 characters |

What a page shows (the table, its columns, what each field means) stays as in `admin-pages.md` and the record view. `actions` that need more than a press, such as export, open Wiblet's own dialog.

## What Wiblet adds by itself
- **Settings**, last in the menu, for whoever may change them. A page for all, and a sub-page for each thing. They come from the settings a plugin declares, so there is nothing to write here.
- **The stage**, at the head of the menu, only where a site has more than one. It counts for the menu, the numbers and the page together.
- **A field to find one**, when a menu has more than 12 entries. All are in the list: nothing is cut off.
- **Views from the site's own project** (`site.forms.questions`), in a last group with the site's name.
- **No menu at all** when there is one page and at most one thing. The stage and Settings then stand in the head of the page.
- **A quiet word** in place of a number for a thing that is closed.

## Addresses
Wiblet makes them. A plugin never writes one.

`#/plugins/forms/all` · `#/plugins/forms/one/contact` · `#/plugins/forms/one/contact/settings` · `#/plugins/forms/settings`

After a `?`: `tab=open`, `open=<reference of a record>`, `stage=test`. Production, the first tab and "nothing open" are left out, so there is one address for one view.

- A link, a reload, Back and Forward give the same view. Search text isn't in the address, because it may hold a name. The order isn't either.
- Opening a record adds a step to go back. Going from one to the next takes its place, so Back closes it.
- The last part names a page before anything else, so a thing can't be called `settings`.
- What is gone, was never there or isn't allowed gives the same screen: "There is nothing here for you", with the way to the first page. It doesn't say which.

## What the server answers
The browser never gets the declaration, only what this person sees on this stage, worked out for each request:

```json
{ "v": 1, "stage": { "at": "production", "of": ["production", "test", "development"] },
  "groups": [ { "items": [ { "page": "all", "label": "All submissions", "count": 5 } ] },
    { "label": "Forms", "items": [ { "page": "one", "thing": "contact", "label": "Contact", "count": 3 }, { "page": "one", "thing": "hall", "label": "Hire the long hall", "word": "Closed" } ] } ],
  "settings": true }
```
- A page or a thing that someone may not read isn't in the answer. A count holds only records they may read. If counts aren't allowed there is no number, which isn't the same as 0.
- Numbers are read again when a page is opened and after something was moved, and the old ones stay until then. If it fails, the names stay and the numbers go.
- Every page is checked again when it is opened. A menu entry is never a right.

## Refused, with the place and the reason
Unknown keys. A page that isn't in `pages`, or stands in the menu twice. A page in no group and under no other. `each` without its kind. A page `under` one that is itself under another. A right that doesn't fit the operation. A state the table doesn't have. An icon that isn't Wiblet's. Addresses, HTML, styles, scripts, colours, sizes and orders of columns. The whole file is refused, never a part of it.

## By keyboard
The menu is a list of links in the order it is read, after the sidebar and before the page. "Skip to the work area" goes past both. On a phone it opens over the page with what is chosen in focus, Escape closes it and goes back to its button. Changing the stage keeps the page where that stage has it, and goes to the first page where it doesn't.

## Questions for ChatGPT
1. Is a second file in the package right, or should this be contract 2 of `plugin.json`?
2. `things` takes its entries from the instance records. Does the plugin name the kind, or does the host know it from the column type (`form`)?
3. Counts: the directory gives them by state for each form. Can "All submissions" be their sum, from one read?
4. Eight pages in a plugin is your limit now. Does it still hold when `one` stands for many things? I count it as one.
5. "Set aside" is a filter, not a state. Should `tabs` take it as a name that the host knows, such as `aside`?
6. Frames for a plugin's own screen: should such a page be declared the same way, with `frame` in place of `read`? I left it out of version 1.
