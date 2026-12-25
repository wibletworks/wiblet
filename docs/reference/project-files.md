# What a site’s files take

Everything Wiblet reads in a site’s folder, with every key, every kind of field and what each can hold. For the steps, see [the guides for building a site](../README.md#build-a-site). `wiblet check` refuses a key, a type or a value that isn’t here, and says where.

## The folder

| Path | What it is |
| --- | --- |
| `wiblet.json` | [The manifest](#wibletjson). It has to have this name |
| The template, such as `template/site.ts` | [The code that draws the pages](#the-template), and the files it imports |
| The fixtures, such as `fixtures.json` | [Invented entries](#the-fixtures) to try the pages with. They never reach a site |
| `package.json`, `tsconfig.json` | Only for the developer’s tools. The first can say [which Wiblet the project is for](../site-project.md#which-wiblet-it-was-made-with) |
| Pictures and fonts | Files that the others name, [wherever you like](#pictures-fonts-and-other-files) |

**Importing style sheets.** A plain template can still import the class names from a `.module.css` file. React templates use ordinary `.css` files as text. Import a file with `with { type: 'text' }` to request its words explicitly. The 5 MB file limit applies before these loaders read the file.

**Where a message gets its lines.** The isolated bundler receives the project’s own files. It can’t open an outside source map named in a comment. It ignores inline maps supplied by project code so they can’t rename the file or change the line shown for an error. Messages use lines from project files that the worker read, including for React pages and imported styles. Quoted text that looks like a map directive stays as written. A file name with accents or brackets appears as written in the project. A syntax error at the end of an ordinary file points to its actual end.

Wiblet suggests spellings only inside the project. A missing picture folder inside the content folder gets a hint. To keep checks responsive, Wiblet can skip suggestions for long names or large folders.

**The folder has to be complete.** Use a regular file for `wiblet.json` and ordinary folders for every part of each file path. Wiblet rejects linked folders before looking up a file or suggesting a spelling. Nothing outside it can be used, no link to a file elsewhere is followed, and nothing is installed or downloaded for it. A `README.md`, `.git` or other file beside these is left alone. A `tsconfig.json` changes nothing about how the template is bundled. The separate [trusted local TypeScript check](../react-pages.md) can read outside the project. Use it only for files and settings you trust. `wiblet.json` can’t be a link, and an import has to name one whole file.

## `wiblet.json`

| Key | Needed | What to write |
| --- | --- | --- |
| `format` | yes | `1` |
| `id` | yes | The site’s ID: small letters, digits and `-`, a letter first. **It is for good** once the site is imported |
| `name` | yes | What the site is called |
| `template` | yes | The template’s file, from this folder |
| `schema` | with `fixtures` | [The site’s own collection](#schema), such as exhibitions, and its fields. **Leave out both for a site with no entries,** or one whose [collections are written in the code](../../starter/blank/docs/4-collections.md) |
| `fixtures` | with `schema` | The fixtures’ file, from this folder |
| `records` | no | [Lists to choose from](#records), such as artists |
| `pictures` | no | [Pictures that people can choose](#pictures) |
| `parts` | no | Pages, menus and settings, as projects had them before those were [written in the code](../editable-pages.md#if-your-fields-are-in-wibletjson-now). It goes on working |

### `schema`

A site has one collection of its own, whose fields are written here. Without `schema` there is only an empty place for it, called Site entries. No page would show what is in it, so nobody can make the first entry, and neither the admin, an agent nor the command `fields` tells of it. Only two places still name it: **Agents**, for one that was let into it before, and **Collections and fields**, at a field that links to it. If there were entries before a new version took `schema` out, they stay and are still listed. **A site can only lose its `schema` if its `titleField` was `entry_title`.** Otherwise keep `schema` and `fixtures`. If a later version of the project has a `schema` after all, the site’s collection takes that name and those fields. Its `titleField` then has to be `entry_title`, with whatever label you like. An owner can add others in the admin, and [the page code can give those pages too](../editable-pages.md#7-pages-for-a-collection-made-in-the-admin).

| Key | Needed | What to write |
| --- | --- | --- |
| `label` | yes | What one entry is called, such as `Exhibition` |
| `plural` | no | What several are called. Without it, the label and an s |
| `titleField` | yes | The ID of the `text` field that an entry goes by |
| `fields` | yes | A list of [fields](#fields), in the order of the form |
| `ready` | no | Fields that an owner may add later and that your pages can already show. Each takes `id`, `label`, `type` and `sample`, and [works like this](../../projects/quarry-steps/README.md#ready-for-a-field-the-site-may-not-have) |

### Fields

| Key | For | What to write |
| --- | --- | --- |
| `id` | all | Letters, digits, `_` and `-`, a small letter first. **It is for good:** what people write is kept under it |
| `label` | all | What the form calls it. Change it when you like |
| `type` | all | One of the [types](#types-and-values) |
| `help` | all | Optional. One line under the box |
| `display` | `text` | Optional. `"title"` gives the title its large box |
| `notBefore` | `date` | Optional. The ID of another date. One that comes before it is marked, and can’t be published |
| `records` | `choice` | The name of a list under `records`. Needed |

**Use each ID once on a site:** for all fields, those of your pages too, for the lists, and for the collection itself. `asset`, `site_pages`, `site_menus`, `site_details`, `site_design`, `page_title`, `page_path`, `page_template`, `menu_name` and `menu_items` are Wiblet’s own.

### `records`

```json
"records": { "artists": [{ "id": "iris-calloway", "label": "Iris Calloway" }] }
```

A `choice` field picks one. Entries keep the ID, so change a label freely. To let people add to such a list themselves, leave it out and have an owner make [a collection](../user-guide.md#add-a-collection-or-a-field).

### `pictures`

```json
"pictures": [{ "id": "kite-field", "label": "Kite over a field", "file": "pictures/kite-field.svg" }]
```

SVG, PNG, JPEG or WebP. These can be chosen in every `image` field, beside what people add under **Media**. **The file under an ID never changes:** a better one gets an ID of its own.

## Types and values

What a field holds, in the fixtures, in [a file of content](../import.md) and [for an agent](../../apps/server/src/mcp/README.md#what-each-field-takes). `null` is an empty one, whatever the type.

| Type | In | Value |
| --- | --- | --- |
| `text` | all | `"One line of plain words"` |
| `long-text` | all | `"Plain words.\n\nAnother paragraph."` No HTML and no Markdown: visitors would see the signs |
| `date` | all | `"2027-03-06"`, a real day, with no time |
| `choice` | all | `"iris-calloway"`, an ID from its list |
| `image` | all | `{ "asset": "kite-field", "alt": "A kite.", "crop": { "x": 50, "y": 20, "zoom": 150 } }`. `x` and `y` are 0 to 100 and `zoom` is 100 to 400, whole. `alt` and `crop` can be left out, but a picture without `alt` can’t be published |
| `document` | all | `{ "file": "sample-document" }` stands for a document in fixtures only. Leave it out of a content import. Add the file in Media and choose it in the entry |
| `video` | all | `{ "from": "vimeo", "id": "76979871", "title": "Round the yard" }` in fixtures. In a content import give `address` and `title` for a YouTube or Vimeo film |
| `option` | pages, details and design | `"round"`, one of the values that the code lists |
| `colour` | pages, details and design | `"#7a3b1d"`, always six digits |

A menu has a list of `{ "label": "Visit", "entry": "visit" }`, for a page or an entry, and `{ "label": "Write", "href": "mailto:hello@example.test" }`. An `href` starts with `https://`, `http://`, `mailto:`, `tel:` or `/`.

There is no type yet for a number, yes or no, a time, several choices, a list with pictures, bold or linked words, or an uploaded film. Use a `text`, an `option` with two values, or a collection.

## The fixtures

One object, with an entry for each ID:

```json
{ "paper-weather": { "title": "Paper weather", "artist": "iris-calloway", "opens": "2027-03-06", "closes": null, "room": null, "cover": null, "summary": null } }
```

- **Every entry has every field** of `schema`. Write `null` for an empty one. A field that you add or remove there has to follow in each.
- **There has to be one at least,** if there is a `schema`. Keep one with a long title and nothing else, so that you see that page too.
- **Leave out the fields of your pages.** They start with what your code says.

## The template

One module that exports:

| Export | Needed | What it is |
| --- | --- | --- |
| `pages(records, site)` | yes | Gives the addresses that your code draws: a list of `{ path, label }`, an entry’s own page before the others |
| `render(request)` | yes | Draws one: `{ html, occurrences }`, with a whole HTML page |
| `parts` | no | What people edit of the site itself. [`declare`](../editable-pages.md#3-draw-it-and-let-wiblet-find-it) makes it |

[`contract.ts`](../../projects/quarry-steps/template/contract.ts) has the exact types of what goes in and out. [What a template does](../../projects/gallery/README.md#what-a-template-does) has the reasons, and how a page says which of its parts can be pressed.

| Write a field of a page with | For |
| --- | --- |
| `text`, `longText`, `date`, `picture`, `document`, `video`, `colour`, `option`, `choice` | One page. `text('lead', 'What it says first')` |
| `details.text` and the others | What the whole site has once, such as a phone number |
| `design.colour` and the others | A setting of the styles |
| `title`, `menu('main', 'Main menu', [home])` | The page’s own title, and a menu |

They come from [a file in your project](../editable-pages.md#1-copy-the-two-files-that-do-it), and [that guide](../editable-pages.md#4-the-rest-of-your-pages) shows each. Use small letters, digits and `-`, a small letter first, for new page IDs: the `page` helper normally uses that ID for the template too. Template and menu IDs must follow that rule, and can be up to 63 characters. A page ID with a template named separately can contain upper-case letters too and has 1 to 100 characters. Project field IDs can have upper-case letters and `_` after their first small letter, up to 63 characters. A field of a page can’t reuse an ID from the project’s `schema.fields`, `schema.ready` or the list names in `records`.

### What the code can and can’t do

- **It runs when a page is drawn for an editor, and when a release is made,** never when a visitor comes. So a page can’t follow the clock: “now showing” is what was true when someone published.
- **The same content always has to give the same page.** Nothing may depend on the time, on chance or on anything outside the folder.
- **No packages to install for a site,** nothing of Node’s and no network. A plain template uses its own files, by a relative path starting with `./` or `../` and their ending, such as `./components/page.ts`. Use `.ts`, `.js`, `.json` or `.txt` for code and data. Fonts and pictures have their own [supported imports](#pictures-fonts-and-other-files).
- **React comes with Wiblet.** A template entry ending in `.tsx` or `.jsx` uses the [React guide](../react-pages.md). It can import the built-in `wiblet` and `react`, not arbitrary npm packages, Next.js or a browser renderer. Local JavaScript and TypeScript imports in React may omit the ending (`.tsx`, `.ts`, `.jsx` or `.js`, including an `index` file). The `site(…)` helper supplies the same `parts`, `pages` and `render` contract described above.
- **A local `.css` file comes in as text,** such as `import style from './site.css';`. Print that text inside `<style>`: [in React](../../starter/blank/docs/2-pages.md#styles) or [in a plain template](../../projects/gallery/README.md#pictures-and-fonts). Importing it for its side effects does nothing and fails the check. There are no CSS modules or `@import` chains. Import local fonts and pictures in the code instead of referring to another file in a style sheet. Visitors’ pages don’t load remote styles or other outside files.
- **Only import a project you trust.** Its template code runs on the server in a separate process and in the admin’s browser in a worker created by a sandboxed frame with an opaque origin. That is a different frame from the one that shows the drawn preview. The code receives the host’s content projection for the current view and has no access to the admin’s session, storage, document or own network calls. The host checks the answers. It still decides what goes on your site, and the walls do not make arbitrary projects safe. The browser boundary was exercised in Chromium only; a browser that can’t create the worker cannot show the preview, with no fallback to running the site’s code in the admin itself. [Where it runs](../../apps/admin/README.md#where-the-sites-code-runs) explains what was shown and what remains unverified.
- **Visitors get HTML, styles in the page, and pictures and fonts of the site.** The [film field](../editable-pages.md#a-document-or-a-film) loads a YouTube or Vimeo player only when a visitor chooses to play it. Other frames, scripts and forms don’t work on the published site.

### Addresses

`/`, or `/about` and `/about/team`: letters, digits, `-`, `_` and `/`. No dot, no space and no `/` at the end. What begins with `/-/` is Wiblet’s. An address is exact, so `/about/` is not found when the page is `/about`. Wiblet makes no `/robots.txt` and no `/sitemap.xml`. For one that isn’t there, `render` is asked for `/not-found`, your own “Page not found”.

## Pictures, fonts and other files

| A file that | Name it | Kinds |
| --- | --- | --- |
| People choose in a field | Under [`pictures`](#pictures) | SVG, PNG, JPEG, WebP |
| Belongs to the design, such as a logo or a font | With an `import` in the code, [which gives its address](../../projects/gallery/README.md#pictures-and-fonts) | The same, GIF, WOFF2, WOFF, TTF and OTF |

Each can be 1 MB. [All limits](limits.md).
