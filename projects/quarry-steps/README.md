# Quarry Steps · an example site that is ready for more

A second small invented gallery. It came without artists, and its page design can show one as soon as the site’s owner adds the field. Everything and everyone in it is made up. Start with [Ninefold Yard](../gallery/README.md), whose guide has the commands, the messages and what a template does. This page has only what is different here.

```sh
pnpm wiblet check projects/quarry-steps
```

[`content/`](content/content.json) holds three invented exhibitions as a file that [brings content into a site](../../docs/import.md). It isn’t part of the project: `import` and `update` never read it.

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
