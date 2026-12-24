# Quarry Steps · an example site that is ready for more

A second small invented gallery. Its front page, its other pages, its menu, its contact details and its colours are changed in the admin, without a developer. It came without artists, and its page design can show one as soon as the site’s owner adds the field. Everything and everyone in it is made up. Start with [Ninefold Yard](../gallery/README.md), whose guide has the commands, the messages and what a template does. This page has only what is different here.

```sh
pnpm wiblet check projects/quarry-steps
```

[`content/`](content/content.json) holds three invented exhibitions as a file that [brings content into a site](../../docs/import.md). It isn’t part of the project: `import` and `update` never read it.

## A font and a mark of its own

[`brand/`](brand) has the letters of the gallery’s name and its mark. [`site.ts`](template/site.ts) imports both, and [the other example](../gallery/README.md#pictures-and-fonts) says what can be imported and what becomes of it.

- **[`letters.woff`](brand/letters.woff)** was drawn for this example: capitals, digits and a few marks, made of blocks. [`letters.mjs`](brand/letters.mjs) has the drawing and writes the file again. A letter it doesn’t have comes from the site’s other font.
- **[`mark.svg`](brand/mark.svg)** is beside the name and in the browser’s tab.
- **[`files.d.ts`](template/files.d.ts)** tells an editor what such an import is. Wiblet doesn’t read it.

## Pages, a menu and settings

`parts` in [`wiblet.json`](wiblet.json) says what of the site itself is kept in Wiblet. [Pages, menus and site settings](../../docs/architecture/01b-site-parts.md#in-the-project) has the whole shape and every type of field.

| Part | Here |
| --- | --- |
| `pages` | Three to begin with: the front page, **Visit** and **About the quarry**. Someone can add more, from three templates: **Words**, **Visit** and **Front page** |
| `menus` | **Main menu**, on every page |
| `details` | Name, address, phone and email, at the top and the foot of every page |
| `design` | Two colours, and book or plain letters |

- **`start` is what an import writes once.** From then on it belongs to the site, and a later version of this project never writes over it.
- **A template draws a kept page from `page`,** and the rest from `site`. [`contract.ts`](template/contract.ts) has both. In [`site.ts`](template/site.ts), every kept page but the front one is drawn by the same lines: a field is there if its template lists it, so a template is only a list of fields in the manifest until it needs a layout of its own.
- **`pages()` leaves the kept pages out,** because Wiblet lists them. The front page is given there only on a site that has none at `/`.
- **A setting is checked before it goes into a style.** An empty one, or one that isn’t a colour, leaves the site as it came.
- **Mark every value where the page prints it,** with whose it is at the end of the mark’s ID: `phone:site_details`, `menu:menu_main`, `lead:about`. Choosing one in the editor of a page then opens its field, or offers to open the entry it belongs to. A colour has no mark, and needs none.

### Give pages a field of their own

Say you want a line about the way in, on pages that use **Words**:

1. In `wiblet.json`, add `{ "id": "way", "label": "Way in", "type": "text" }` to the `fields` of `pages`, and `"way"` to the `fields` of the template `words`.
2. In `site.ts`, print it where the other fields of a page are, as `${words('p', 'way', 'No way in yet')}`. `words` marks it, prints nothing for a template without that field, and gives an editor the last words while it is empty.
3. Run `check`. It draws every page with the field filled in, empty and out of sight, and says so if a template lists it and no page shows it.
4. On a site that has this project already, [bring the new version in](../../docs/setup.md#update-a-site). The field starts empty, and visitors see the page as before until someone fills it in and publishes it with the new page design.

A template, a menu, a detail or a setting is added in the same way, each in its own list in `parts`.

A project without `parts`, such as [Ninefold Yard](../gallery/README.md), works as before. Its pages can be seen under **Pages**, and only a developer changes them.

## Ready for a field the site may not have

An owner can add collections and fields to a site after its design was written. A design can’t show a field it has never heard of, so the manifest names the ones it could show:

```json
"schema": {
  "label": "Exhibition", "plural": "Exhibitions", …
  "ready": [{ "id": "artist", "label": "Artist", "type": "choice", "sample": "Iris Calloway" }]
}
```

| Part | What it is |
| --- | --- |
| `id` | The field’s ID once it is added. An owner who adds it from this list gets exactly this ID, and it is kept free until then |
| `label` | What to call it. The owner can choose other words |
| `type` | `text`, `long-text`, `date` or `choice`, which are the types an owner can add |
| `sample` | What to try the pages with. For a `choice`, the name of something it could link to. A `date` is written as `2027-03-06` |

- **An import adds no field.** The site starts without it, and visitors see nothing about it.
- **The field has to be missing without harm.** A record then has no such key at all. [`site.ts`](template/site.ts) draws the artist only when the record has the key, for editors too. Once an owner has added the field, every record in the admin has it, empty or not.
- **A template asks `look` for an artist’s name** as it does for a list that came with the project. It can’t tell which of the two it got.
- **`ready` is optional, and so is `plural`,** what several entries are called. Without it that is the label and an s. A project that has neither is the same project as before they existed.

**`check` draws every page without these fields, with each of them alone, and with all of them.** Take the samples out of the fixtures: they are used by themselves. `preview` and `build` show the site as it is imported, without them.

| It says | Why |
| --- | --- |
| `… on a site with artist` | The page is right on a site as it is imported, and wrong once it has that field |
| `No page shows artist, which this design is said to be ready for` | Nothing changes for visitors when a record has it |
| `… leads to no field in the schema`, and to mark a field from `"ready"` only when the record has it | The template marks a part for a field that most of its sites won’t have |
| `artist is a field already, or is in "ready" twice` | A field the project brings isn’t one it is ready for |
| `A ready field can’t have the ID …` | A list in `records`, the collection itself (`exhibition` here) or pictures (`asset`) use that ID, and each is used once on a site |

The three records in [`fixtures.json`](fixtures.json) include one with a long title and nothing else.
