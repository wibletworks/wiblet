# Bring in content you already have

Move many entries with their pictures into a site at once, for example from WordPress. You or a coding agent write one file, `wiblet add-content` says what it would make, and then makes it. **Everything arrives as a draft. Nothing is published.** To publish them, open **Changes** in the admin. Several hundred can go out in one copy. If it is too much, [a message there](user-messages.md) says so and what to do.

This is for whoever runs the installation, in its terminal. The site has to be [imported](setup.md#import-a-site) and claimed first. As everywhere in this version, that is on one computer and without backup, so keep the content where it is now too.

Use regular files for `content.json` and its pictures, with ordinary folders all the way down. Keep the folder unchanged during import. Wiblet refuses paths outside the folder and symbolic links before looking for similar names.

## Try it with the example

[`projects/quarry-steps/content`](../projects/quarry-steps/content/content.json) has three invented exhibitions for that site:

```sh
wiblet import projects/quarry-steps
wiblet add-content projects/quarry-steps/content
```

With Docker, write `docker compose exec wiblet wiblet …`. **The second command changes nothing yet.** It reads the whole folder and answers:

```text
What this would bring into Quarry Steps. Nothing has changed yet.

New drafts
  3 exhibitions: Drying racks, The pool at night and Workshop week.
New pictures
  2, 1 kB in all.
Who and where
  Each is a draft by Ada Example, who owns this installation. Nothing is published.

To do it, run:
  docker compose exec wiblet wiblet add-content projects/quarry-steps/content 5f0c1a7e
```

Run the last line to do exactly that. The Workbench lists the new drafts, and people [send them for approval](user-guide.md) like any other.

## Make your own folder

Put it under `projects/`, where the container can read it. It holds `content.json`, and the pictures wherever you like beside it:

```json
{
  "format": 1,
  "site": "quarry-steps",
  "entries": [
    {
      "from": "post/118",
      "fields": {
        "title": "Drying racks",
        "opens": "2026-09-05",
        "cover": { "file": "pictures/drying-racks.svg", "alt": "Clay slabs on three wooden shelves." },
        "summary": "Bricks from the old kiln, laid out as they were left to dry.\n\nVisitors may move one a day."
      }
    }
  ]
}
```

**`wiblet fields` prints the site’s ID, its collections and every field you can use here.** It includes what an owner added in the admin.

| Part | What to write |
| --- | --- |
| `site` | The site’s ID, so that a file never lands in the wrong installation |
| `from` | What this entry is called where it comes from, such as `post/118`. Each has its own, and it never changes: a repeat knows the entry by it |
| `collection` | The collection’s ID. Leave it out for the one that the site’s project brought. If [the project says nothing of entries](reference/project-files.md#schema), name one: its own is only there if it had entries before |
| `fields` | The values by field ID. Leave out what is empty. Every entry needs the field it goes by, such as its title, in 200 characters at most |

| Field | Its value |
| --- | --- |
| One line of text | `"Text"` with no line break |
| Long text | Plain words. `\n\n` starts a new paragraph. **It isn’t HTML:** visitors would see the tags |
| Date | `"2026-09-05"`, with no time |
| Choice | From a list of the project, the ID in that list. From a collection, the `from` or the exact name of an entry that is here or in the same file, in any order |
| Film | `{ "address": "https://vimeo.com/76979871", "title": "Round the yard" }`, with an ordinary address on YouTube or Vimeo. `title` says what it is, for people who can’t see it |
| Document | Can’t come from a file yet. Leave it out, add the document in **Media** and choose it in the entry |
| Picture | `{ "file": "pictures/steps.jpg", "alt": "…" }`, with the path from `content.json`. `alt` says what it shows, for people who can’t see it. `label` is its name in **Media**; otherwise that is the file’s name. For one that is here already, `{ "asset": "<its ID>", "alt": "…" }` |

A picture can include `"crop": { "x": 50, "y": 20, "zoom": 150 }` alongside either `file` or `asset`. The two positions are whole percentages from 0 to 100; the zoom is a whole number from 100 to 400. This is the picture’s crop for that field, not a different picture file.

**A picture is a JPEG, PNG, WebP or SVG file of at most 1 MB.** Wiblet doesn’t make it smaller, because that needs another program inside it that reads files from anywhere. A copy 1600 pixels wide is nearly always small enough, and loads faster for visitors. **These replace the files, so work on a copy of your folder.** They take only the ones that are too large, in folders inside it too:

```sh
# On a Mac, with nothing to install
find pictures -type f -size +976k \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' \) -exec sips -Z 1600 {} \;
# Elsewhere, with ImageMagick
find pictures -type f -size +976k \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' \) -exec magick mogrify -resize '1600x1600>' {} \;
```

A photograph saved as PNG can still be too large, and so can one that was never wider than 1600 pixels. Save it as JPEG and correct its name in `content.json`. Do the same with a WebP file that is too large. ImageMagick 6 has no `magick`: start with `mogrify` there.

The same file used in several entries is stored once.

## From WordPress

Export under **Tools → Export**, and copy `wp-content/uploads`. Then have a script or a coding agent turn the two into a folder like the one above. Give it this page, the output of `wiblet fields` and these rules:

| In WordPress | In `content.json` |
| --- | --- |
| Post ID | `"from": "post/<ID>"` |
| Title | The title field, with `&#8217;` and the like turned into the characters they stand for |
| Content | A long text field in plain words. Drop tags, block comments and shortcodes such as `[gallery]`. Keep an empty line between paragraphs |
| Featured image | A picture field. WordPress keeps smaller copies beside the original, such as `steps-1536x1024.jpg`. Take the largest under 1 MB |
| Alternative text | `alt` |
| Date | A date field, only the first ten characters |
| Author, category or tag | An entry in a collection that an owner made first, with its own `from`, such as `"author/7"`. The post’s choice field then names that. A choice holds one, so of several categories take the main one |
| Pages, menus, comments, links between posts | Nothing yet. A file can’t bring [a site’s own pages and menus](architecture/01b-site-parts.md) |

Start with five entries. Look at them in the Workbench before you bring in the rest.

## What it checks, and what a repeat does

**Any problem stops all of it, and every one is listed at once,** with its entry, its line and how to fix it:

```text
projects/my-site/content/content.json:88: entry 12 (post/142): Cover image (cover) names pictures/hall.jpg, which is 3.4 MB. A picture can be 1 MB.
  To fix it: use a smaller copy. …
```

Under **Worth a look first** it names what is allowed but probably wrong: HTML in a text, a picture with no `alt`, dates in the wrong order, and a name that is here already under another `from`. A picture without its description, or a date earlier than another date it must follow, can come into a draft but has to be put right before it goes out. The warnings aren’t permission to publish those values.

- **It is all or nothing.** If it stops half-way, or the computer does, nothing of it is there. Run it again.
- **Run it as often as you like.** An entry that came from the same `from` before is left alone, with everything people changed in it since. Its fields and pictures aren’t checked again, so its picture may be gone from the folder. So add to the file and run it again to bring in only what is new. If the file says something else for one that is here, it says so and changes nothing: change that one in the admin.
- **The code stands for what it showed.** If the files or the site have changed since, it does nothing and shows you again.
- **The owner of the installation is the author** of each first version. The history of the entry says so.
- **The owner can open the new entries.** Everyone who was given [a job](user-guide.md#people) has them too, with their pictures, as their job says. For anyone else it is the same as for one the owner made by hand.
- **Each imported entry can hold 150 kB.** A text can go out as long as it can be saved, within the copy limits. When you publish many entries together, the [publishing limits](reference/limits.md#publishing) count the changed fields and the size of the whole request. If a copy is too large, select fewer entries for each copy.
- **Thousands take a while.** Here 1,000 entries with 200 pictures took 12 seconds, and 3,000 with 1,500 pictures took a minute. It says nothing until it is done.
- **People can go on working.** While it runs, a change to the structure or an update of the site is refused or waits. Try that again when it is done.

| It says | Do this |
| --- | --- |
| `This content is for …, and the site here is …` | Correct `"site"`, or use the other installation |
| `… have no field “…”` | It lists the fields there are. An owner can add one in **Settings**, under **Collections and fields** |
| `It has the same "from" as entry …` | Give each entry its own |
| `names …, and 2 artists are called that` | Write the `from` of the one you mean |
| `… may not make … now`, or `may not use` | The owner’s access to that was taken away. Every entry is made in the owner’s name, so give it back first |
| `is really a PNG`, or `isn’t a picture, or is damaged`, or `is damaged or cut off` | Give the file its true ending, or save it again. For SVG use UTF-8, an SVG root in the SVG namespace and no custom entities |
| `This SVG …` | The drawing holds code, or asks for something elsewhere. Only the drawing itself is kept, [as in Media](user-messages.md#media). Export it again as it says |
| `Someone’s work held this up for too long` | Nothing was changed. Run it again |

**Not possible yet:** changing or removing entries from a file, publishing them, and pictures from an address on the web.
