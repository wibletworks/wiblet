# 01b · Pages, menus and site settings

Design, 24/12/2026. **All of it is built.** The owner asked for it before G2. Extends [01a](01a-collections.md), [04 · Site design](04-site-design.md) and [06 · Frontends](06-rendering.md), which stay in force.

**An owner opens Pages and sees the whole site.** They correct About, add a page from a design the site offers, put it in the menu, change the phone number once, and send it all for approval like any other change.

## What stays as it is

- Templates are code in the site’s project. There is no page builder, and no code editor in the admin.
- Every change is a draft, reviewed as a fixed copy, and published as a release.
- The database decides who may read and change what, for people and agents alike.
- One entry owns each address.

## Four parts, kept as entries

A project can bring four more kinds of thing. **Each is an ordinary entry**, as [an artist is](01a-collections.md#1-an-artist-is-a-draft-like-any-other): the same drafts, history, undo, conflicts, access, review and release. No second way of saving is built.

| Part | Entries | Named |
| --- | --- | --- |
| `pages` | One for each page that someone can edit | By the ID in the project, such as `about`. One made in the admin gets a random ID |
| `menus` | One for each menu | `menu_main` |
| `details` | One: name, logo, contact details, footer | `site_details` |
| `design` | One: the settings the site’s styles expose | `site_design` |

Each part is a collection that the project owns: `site_pages`, `site_menus`, `site_details` and `site_design`. A table, `site_parts`, says which collection is which part. Nobody can add a field to one in **Structure**, because the page design would have no place for it.

**An imported project without these is the same project as before.** Its fixed pages can be seen under **Pages**, drawn with everything that person may read. Their words are in the site’s code, and the screen says so.

## In the project

**[In the page’s own code](01c-fields-in-code.md) is the shorter way,** and the one to begin with. A field is written once there, where the page has it, and Wiblet makes the same `parts` of it. What follows is that form, and where it can be written by hand. The same code can give [a collection made in the admin](01d-pages-for-any-collection.md) its own pages.

`parts` in `wiblet.json` is optional, and so is each part in it. Left out, the project keeps the digest it was imported under.

```json
"parts": {
  "pages": {
    "fields": [
      { "id": "lead", "label": "Opening words", "type": "text" },
      { "id": "body", "label": "Text", "type": "long-text" }
    ],
    "templates": [
      { "id": "words", "label": "Words", "help": "A heading and text.", "fields": ["lead", "body"] },
      { "id": "front", "label": "Front page", "fields": ["lead"] }
    ],
    "start": [
      { "id": "home", "path": "/", "title": "Visit", "template": "front", "values": { "lead": "Mind the last step." } }
    ]
  },
  "menus": [{ "id": "main", "label": "Main menu", "start": [{ "label": "Visit", "entry": "home" }] }],
  "details": { "fields": [{ "id": "phone", "label": "Phone", "type": "text" }], "start": { "phone": "" } },
  "design": { "fields": [{ "id": "accent", "label": "Accent colour", "type": "colour" }], "start": { "accent": "#1d2526" } }
}
```

- **Fields belong to all pages, and a template names the ones it uses.** Two templates that use `lead` mean the same words, so switching keeps them. That is [one owner for each value](../specification.md#3-content-and-template-contracts).
- **`start` is content, not a default.** An import writes it as the owner’s own first edit. From then on it belongs to the site. A later version of the project never writes over it. A field that is new to a page the project started begins with its words there too, because the page had them in its code until then.
- **Field IDs are used once on the whole site,** as everywhere. `page_title`, `page_path`, `page_template`, `menu_name` and `menu_items` are Wiblet’s own.

Four new types of field, each with one rule in the database like the others:

| Type | Holds |
| --- | --- |
| `address` | Null, or a path such as `/about`, in letters, digits, `-`, `_` and `/`. Not one that begins with `/-/`, which is the server’s own. Only for a page’s own address |
| `option` | Null, or one of the values the project lists for that field. A page’s template is one |
| `colour` | Null, or `#` and six hexadecimal digits |
| `menu` | At most 50 items, each with a label and either an entry of this site or an address: `https:`, `http:`, `mailto:`, `tel:`, or a path that starts with `/` |

## What a template gets

`pages(records, site)` and `render({ path, records, purpose, look, site, page })`. A template that ignores the last two is as right as it was.

| | |
| --- | --- |
| `site.pages` | By ID: `{ path, title, template, values }`. `values` has only the fields its template uses |
| `site.menus` | By the project’s ID: a list of `{ label, href, here }`. An entry’s address is filled in, and `here` marks the page being drawn. Empty while `pages` runs |
| `site.details`, `site.design` | Their fields by ID |
| `page` | The page kept at this path, if one is |

**Wiblet lists the kept pages itself,** from their addresses. `pages()` gives only the others, such as each exhibition’s own. Two pages with one address stop a copy, and the screen names both. An update tries the new version with what people keep here, so there an address in `start` counts as a page even after someone moved it.

**A missing key still means that this person may not see it.** Null and empty still mean empty.

**A template has to manage without any of it.** Someone may see no menu and no details, and the first release of a site can go out before either. So `site.menus.main` may be missing, and `check` tries that.

A mark on the page can say whose field it is: `{ id, fieldIds, entry }`. Without `entry` it is worked out from the end of the mark’s ID, as in `cover:paper-weather`, which is how the examples have always written them. It is the entry’s stored name: `about`, `menu_main`, `site_details` or `site_design`.

**The same function builds `site` for the admin and for a release:** `wholeSite` in [`site.ts`](../../apps/admin/src/site.ts). It is compiled into the page design a release keeps, so an old release is drawn as it was. A menu item whose page isn’t there is left out of what is drawn, and named to whoever can mend it.

## Drawing the whole site

`GET /api/site` gives everything this person may read, as one answer: each entry’s body and collection, and the names of what they link to. The admin draws every page from that, with the entry being edited taken from its open draft. A picture is asked for by ID when a page first needs it.

The answer is `{mark, entries: {<id>: {collection, revision, body}}, names: {<field>: {<id>: <label>}}}`. `mark` changes when anything in it does, and asking with `?mark=` gives only that when nothing did. `names` are for pictures and for lists that came with the project; the name of an entry is in its own body.

- **A list page shows the whole list.** Before, it showed only the entry that was open.
- **Choosing part of another entry never edits it by accident.** The screen says whose it is and offers to open it.
- **“Shown on” is worked out by drawing.** A page uses a setting if it differs without it. That covers colours and menus, which have no mark on the page.

## Home

Where someone begins: what can go out beside the front page as visitors have it, then what needs this person, then what they had open last.

- **What needs them** is worked out from what they can already read: copies whose next step is theirs, two pages with one address, a page without a template, a menu item that goes nowhere, a picture without a description, and a main list that is still empty. Someone who can’t add anything here is shown only the copies, and only owners are told about details and design.
- **What they had open** is a list of up to five IDs in this browser, under their own ID. It goes when they sign out.
- **It asks for nothing of its own,** but for the copies that wait and the front page. A server without the site’s template begins with its list, as before.

## Pages

- **Make one:** a template, a title and an address suggested from the title. All three are its first edit.
- **Switch its template:** the screen shows the page both ways, and lists what is kept, what the new template doesn’t show and what it still needs. A value it doesn’t show stays in the draft, and comes back with the old template.
- **Take it off the site:** clear its address. Its content stays.
- **Change its address:** the old one stops answering. There are no redirects yet, and the screen says so.
- The database refuses an address that another page’s draft has, and the answer is about the address, as for any value that isn’t accepted. An address that an exhibition uses is found when the site is drawn, and again before a copy is made.

A copy that takes a page away has to say so. Choosing what goes in asks, as bringing back an earlier release does.

**In the schema an entry’s screen gets,** the collection has `part`, and the one for pages has `templates`. An `option` field has the values it can take as `of`. To make a page, `POST /api/collections/<id>/entries` takes `values` beside the title.

## Menus, details and design

**Menus** lists each menu with what is in it, and says so when an item leads to a page that is off the site, or when the project no longer has that menu. The collection has the ones it has as `menus`, which is empty once it has none. **Site details** and **Design** are one entry each, so their name on the left opens it. All of them are changed in the editor, beside a page that shows them. A field’s three dots lead to the pages that change with it: the site’s own by name, and one exhibition’s for all of them.

## In a release

Content gets an optional `parts`, with the body of each such entry. Left out when there are none, so old content keeps its digest. Each field is a change like any other: listed, compared, ticked and counted for who wrote it.

| Situation | What a copy does |
| --- | --- |
| A new page goes without its title or template | Stops, and names what is missing |
| A menu links to a page that isn’t on the site and isn’t in the copy | Stops, and names it |
| Two pages would have one address | Stops, and names both |
| A page goes away or moves | Asks first, and names each address that stops answering, with the new one if it moves |
| A page’s draft has a value that its template doesn’t show | Doesn’t list it |
| The colour changes | Lists every page whose output differs |
| An earlier release comes back | Brings its own pages, menus and settings |
| They go from one stage to another | Each value by itself. What was changed on both sides has to be chosen, and what another template would hide has to be agreed to |

[Publishing](../../internal/publishing/README.md#pages-menus-and-settings) has the rest.

## Who may

| | Owners | People who may create | Everyone who can see an entry |
| --- | --- | --- | --- |
| Pages, menus | Read and change | Read and change | Read |
| Details, design | Read and change | Read | Read |

Worked out when the entry is made, then kept as its own grants, as [01a](01a-collections.md#records) says. A menu that links to an entry someone can’t see is out of sight for them, like any field that does.

## What this changes for other work

- **Import and updating a site:** the parts are in the project’s `schema` as `parts`, so storage and digests carry them already. `put_parts(site, owner, parts)` makes what is missing and can be repeated with a newer project. It never changes a value that is there or takes a field away.
- **Checking a project:** the rules for `parts` are in a file of their own, and `check` draws every page with them.
- **Agents:** an agent can be let in to any of the parts, as to a collection. The new types are refused and accepted by the same rules.

## Order of work

| | Can be used by itself |
| --- | --- |
| 1 | Pages: see every page, edit the kept ones, make one, switch its template. The contract and storage for all four parts |
| 2 | Menus, site details, design settings, and the project’s own fonts and fixed pictures |
| 3 | Media, first called Pictures: browse, add, see where each is used, and replace |
| 4 | Home, people and their access, your own account, and the installation’s settings |

**Not in this:** menus inside menus, redirects, pages inside pages, a page’s own overrides of the design, search descriptions, removing a page for good, and more than one collection with pages.
