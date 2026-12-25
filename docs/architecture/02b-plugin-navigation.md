# 02b · Menus and pages for plugins

G3 · **Design, 26 December. The parts that draw menus, lists and settings are built and drawn with made-up answers. Nothing in an installation uses them yet.** [Plugin system](02a-plugin-system.md) · [Admin](24-admin.md) · [Screens for plugins](../../apps/admin/plugin-parts.md) · [How the admin looks](../../apps/admin/ui-guide.md)

What checks the file and answers the browser is built beside this. Read against `docs/plugins/admin-pages.md` and `plugin-pages.ts` at 28cd6a1c, `declarations.md` and `record-view-v1.md` at c35ea95c, `plugin-instances.md` at 61909552.

**A plugin says what it has. Wiblet draws it, and the server decides what each person sees.** The owner chose the look on 26 December: a second column on the sheet, beside the plugin’s screens.

## Where it stands
An optional file of its own in the package, `admin.json`, version 1, beside `plugin.json` and covered by the same digest. Contract 1 of `plugin.json` stays closed, as `admin-pages.md` asks. A plugin without the file gets what it gets now: one page for its table, no menu.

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
| `things` | What it has several of: the word for one and for many | One kind in version 1. The plugin names it, and the host holds it against its list of instances and what the operations take, never guessing it from a column’s type. The things themselves are the instances of `plugin-instances.md`, at most 128 on a stage, never listed here |
| `pages` | Up to 8, by a local name as in `plugin.json`. One with `each` counts once, however many things there are | Title 40 characters. The full ID is `forms.all`, as now |
| `right`, `read` | The right it takes, and the list operation it reads with | Both have to be in `plugin.json` and fit each other |
| `each` | One page for each thing. Its title is the thing's name | A kind from `things` |
| `under` | It is a sub-page of another page | One level. The trail in the head comes from it |
| `count` | States whose records are counted beside it | States of the table it reads. Nothing is shown for 0, and 999+ above that |
| `tabs` | States to filter by, in this order. Each is an ID, or has a `label` and one of the five tones too | 2 to 6. Label 24 characters. `aside` is a name that Wiblet keeps: a filter for what was set aside, never a state. Only where the operation says it can |
| `actions` | Operations offered in the head. Each is an ID, or has a `label` too | 2. Label 40 characters. One this person can’t use isn’t drawn. One that isn’t built yet, such as export, is left out or drawn as not available yet |
| `menu` | Groups, each with pages | 3 groups, 12 pages. Label 24 characters |

What a page shows (the table, its columns, what each field means) stays as in `admin-pages.md` and the record view. `actions` that need more than a press, such as export, open Wiblet's own dialog.

## What Wiblet adds by itself
- **Settings**, last in the menu, for whoever may change them. A page for all, and a sub-page for each thing. They come from the settings a plugin declares, so there is nothing to write here.
- **The stage**, at the head of the menu, only where a site has more than one. It counts for the menu, the numbers and the page together.
- **A field to find one**, when a menu has more than 12 entries. All are in the list: nothing is cut off.
- **Views from the site's own project** (`site.forms.questions`), in a last group with the site’s name, at most 8.
- **No menu at all** when there is one page and at most one thing. The stage and Settings then stand in the head of the page.
- **A quiet word** in place of a number for a thing that is closed.

## Addresses
Wiblet makes them. A plugin never writes one.

`#/plugins/forms/all` · `#/plugins/forms/one/contact` · `#/plugins/forms/one/contact/settings` · `#/plugins/forms/settings`

After a `?`: `tab=open`, `open=<reference of a record>`, `stage=test`. Production, the first tab and "nothing open" are left out, so there is one address for one view.

- A link, a reload, Back and Forward give the same view. Search text isn't in the address, because it may hold a name. The order isn't either.
- Opening a record adds a step to go back. Going from one to the next takes its place, so Back closes it.
- The last part names a page before anything else, so a thing can't be called `settings`.
- Every request to the server names its stage, also when the address leaves it out because it is the first. A stage that is missing or wrong in a request is refused, and never becomes Production.
- What is gone, was never there or isn't allowed gives the same screen: "There is nothing here for you", with the way to the first page on the same stage. It doesn't say which.

## What the server answers
The browser never gets the declaration, only what this person sees on this stage, worked out for each request:

```json
{ "v": 1, "status": "ok", "stage": { "at": "production", "of": ["dev", "test", "production"] },
  "plugin": "forms", "title": "Forms", "things": { "one": "form", "many": "Forms" }, "icon": "form", "place": "visitors", "settings": true,
  "groups": [ { "items": [ { "page": "all", "label": "All submissions", "count": 5,
      "read": { "id": "forms.read", "right": "read", "version": 1, "available": true }, "tabs": ["new"],
      "tabDetails": [ { "id": "new", "label": "New", "tone": "busy", "count": 5 } ],
      "actions": [ { "id": "forms.export", "label": "Export", "right": "export", "version": 1, "available": false, "reason": "not_registered" } ] } ] } ] }
```
- `stage.of` has the stages where this person has a menu of this plugin. The admin puts Production first. An action that can’t be used now has one of two reasons, `not_registered` or `not_ready`, and Wiblet has the words for both. A name that is missing, or is only the ID again, is made readable.
- A page or a thing that someone may not read isn't in the answer. A count holds only records they may read, and the one beside “All” is a count of its own from the same moment, not a sum the browser makes. If counts aren't allowed or can’t be had there is no number, which isn't the same as 0. Nothing in the answer says that something was left out.
- Numbers are read again when a page is opened and after something was moved, and the old ones stay until then. If there is no answer, the names stay and the numbers go. **If the right has ended or can’t be told, the names, numbers and links go too.**
- Each action comes with whether it can be used now, its operation, the right it takes and its version, so the browser never works that out.
- **All names come in one answer,** at most 128 on a stage, so the menu can be searched where it is and no name is missing or there twice because the list changed between two reads. If there are more, or a check fails, the whole menu is refused and never cut short. Submissions have no such limit and come 25 at a time with a cursor.
- The request is `{"v":1,"action":"menu","stage":"test"}`. **An agent with the right key asks the same way** and gets what its rights allow. What a screen offers is always an operation, so nothing can be done in the admin that an agent couldn’t be allowed to do.
- Every page is checked again when it is opened. A menu entry is never a right.
- **The browser holds the answer to all of this too,** and shows nothing where one part of it isn’t as agreed: a field more or less, another plugin’s operation, a version below 1, tabs without their words, a label that is too long, has nothing to see in it, or has a control sign or one that changes the direction of writing, or more than 128 KiB. A label can be any words otherwise, also a colon, an address or `<b>`, because it is only ever drawn as text.

## Refused, with the place and the reason
Unknown keys. A page that isn't in `pages`, or stands in the menu twice. A page in no group and under no other. `each` without its kind. A page `under` one that is itself under another. A right that doesn't fit the operation. A state the table doesn't have. `aside` where the operation can’t. An operation nobody declared. Two pages or groups that would have one address. Pages that are under each other in a ring. A name that Wiblet keeps: `settings`, `aside`. An icon that isn't Wiblet's. Addresses, HTML, styles, scripts, colours, sizes and orders of columns. The whole file is refused, never a part of it.

## By keyboard
The menu is a list of links in the order it is read, after the sidebar and before the page. "Skip to the work area" goes past the sidebar, and a second link of that kind past the menu. On a phone it opens over the page with what is chosen in focus, Escape closes it and goes back to its button. Changing the stage keeps the page where that stage has it, and goes to the first page where it doesn't. Only a choice of stage does that: an address that leads nowhere stays, and says so.

## Settled with whoever builds the server’s side, 26 December
1. A second, optional file, not a contract 2.
2. The plugin names the kind of thing, and the host checks it.
3. The number beside “All” is one count by the host, for what this person may read.
4. Eight pages. A page for each thing counts once.
5. `aside` is a filter with a name that is kept.
6. No frame for a plugin’s own screen in version 1.
7. All permitted names in one answer, without a cursor.
