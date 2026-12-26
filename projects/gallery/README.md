# Ninefold Yard · an example site project

A small invented gallery, kept apart from Wiblet. It has its own fields, page template, pictures and fixtures. Everything and everyone in it is made up.

**To start a site of your own, [build it from the starter](../../docs/react-pages.md).** This one is in the plain way, without React, which goes on working. Copy this folder if you would rather have that.

**This is a local prototype for [G1A](../../docs/roadmap.md).** The commands come from this repository. There is no published Wiblet command line or package yet, and the shape of a project may still change.

| Path | What it is |
| --- | --- |
| [`wiblet.json`](wiblet.json) | The manifest: the site’s ID and name, its fields, and the artists and pictures they can name |
| [`template/site.ts`](template/site.ts) | The template: which pages there are, and how each is drawn |
| [`template/components/`](template/components) | The parts it uses |
| [`template/contract.ts`](template/contract.ts) | What Wiblet gives a template and expects back |
| [`fixtures.json`](fixtures.json) | Invented records for trying the pages. They are never imported |
| `pictures/` | SVG, PNG, JPEG or WebP, at most 1 MB each |

## Fixture → preview → check → build

With Node 24, you need this repository after `pnpm install --frozen-lockfile --ignore-scripts`. After that nothing here needs a network, Docker, Git, an account or a database. From the repository root:

```sh
pnpm wiblet preview projects/gallery
```

1. **Preview.** Open the address it prints. Pages are drawn from `fixtures.json` by the real template, as visitors would get them. The bar at the foot also shows them **as an editor** has them, with a line round each part they can press, and **before anything is written**. An address that isn’t there shows your own “Page not found”, as the published site does.
2. **Fixture.** Change the `title` of `paper-weather` in `fixtures.json` and save. The page follows within a second. Keep one record with long and empty values, as `a-very-long-title-about-bowls` is.
3. **Component.** Change `Three rooms round a yard.` in `template/site.ts`, or a colour in `template/components/page.ts`.
4. **Check.** In another terminal, run `pnpm wiblet check projects/gallery`. It ends with status `1` if anything is wrong.
5. **Build.** `pnpm wiblet build projects/gallery` writes the pages to `projects/gallery/dist/`, which Git ignores. Name another folder after it to write there. Open `index.html` in a browser, or read the digest: the same project gives the same one on any computer. Links between the pages need a web server.
6. **Update.** Once a site was imported from here, `pnpm wiblet update projects/gallery` says what your changes would do to it, and does it when you agree. [Its content stays](../../docs/setup.md#update-a-site).

Every page of a build says **Fixture build**, and its `wiblet-build.json` says `"publishable": false`. It is for looking at. A release comes from reviewed drafts, after [an import](../../docs/setup.md#publish-to-a-test-site).

The preview answers on port 4321 of this computer only. If another program has it, `listen EADDRINUSE` appears: set `PREVIEW_PORT`.

### With Docker instead of Node

After `docker compose build`, from the repository root:

```sh
docker compose up preview   # then the same address; Ctrl+C stops it
docker compose run --rm --no-deps preview wiblet check projects/gallery
```

It sees your files as you save them, and can’t change them, so a build has to go somewhere else first: `docker compose exec wiblet wiblet build projects/gallery /tmp/build`, then `docker compose cp wiblet:/tmp/build gallery-build`. That one needs [Wiblet running](../../docs/setup.md). For another folder in `projects/`, put `PROJECT=projects/name` before `docker compose up preview`.

## Break an import, then find it

Try this once, so that you know the message when you didn’t mean it. With the preview open, change the first line of `template/site.ts` to import `./components/covr.ts`, and save.

- **The page stays,** in its last working version. A red bar says **Out of date** and gives the reason. A build that fails is never shown as if it had worked.
- **The terminal, the bar and `check`** all say the same:

```text
projects/gallery/template/site.ts:1:23: There is no ./components/covr.ts beside template/site.ts.
    import { cover } from './components/covr.ts';
  To fix it: correct the import, or create projects/gallery/template/components/covr.ts. The closest file there is cover.ts.
```

Correct the line and save. The terminal says `Mended`, and the page is current again. You don’t restart anything.

| It says | Why |
| --- | --- |
| `… isn’t the kind of file its name says`, or `is larger than 1 MB` | A template can import [fonts and pictures](#pictures-and-fonts), and this one can’t go out |
| `… is imported, and nothing prints it` | [A style sheet](#pictures-and-fonts) comes in as words. By itself the import does nothing |
| `The picture … isn’t a picture, or it is damaged or cut off` | Match the file ending to the picture’s format. An SVG needs a complete XML document with an SVG root in the SVG namespace. Export it in UTF-8 or UTF-16 with a byte order mark, without custom entities |
| `… has more than one line, and its field has one` | A `text` field is one line. Give it another type, or write the words on one |
| `… isn’t a file of this project` | Templates use their own files only, by a path starting with `./` or `../`. Packages, addresses and Node’s modules aren’t available |
| `… is larger than 5 MB` | It is a file of code, words or data, and a page design is made from it each time. Leave out what the pages don’t need |
| `… is outside this project` | An import would leave that file behind. Copy it in |
| `An import takes in a file that isn’t of this project` | Its path is put together from several strings. Write out one import for each file |
| `Nothing here can read .xyz` | Import code, JSON, text, a style sheet, a picture or a font, under its usual ending |
| `The project’s code couldn’t be put together` | One of its files is very large, or isn’t code at all |
| `… is a link` | The same. Put the file itself there |
| `… could not be drawn for an editor while it is empty` | A new record has `null` in every field. `when its fields are hidden` means the key is missing, because that person may not see it |
| `… isn’t the same page for an editor and for visitors` | `purpose` may add marks and say what is missing. It may not change the page |
| `… isn’t a whole page` | `render` gives `{ html, occurrences }`, with `html` from `<!doctype html>` to `</html>`, a `<head>` and a `<body>` |
| `… has a script, a frame or a <base>` | Nothing of the kind runs on the site. A film goes in [a `video` field](#what-a-template-does) |
| `… links to …, which isn’t a page` | Correct the link, or add the page to `pages()` |
| `Two pages have the same address` | Give each its own. A page that people edit isn’t in your own `pages()` too, because Wiblet lists it |
| `pages() must give …` | A list of `{ path, label }`, with [an address](../../docs/reference/project-files.md#addresses) and words in each |
| `… has a part that leads to no field in the schema` | A `fieldIds` names something that `wiblet.json` doesn’t have |
| `… marks other parts than it lists` | Each `data-wb-occurrence` in the page needs its entry in `occurrences`, and the other way round |
| `… has editing marks in what visitors get` | Write `data-wb-` attributes for `"preview"` only |
| `… has a picture written into it that can’t be published`, or a font | The editor and the preview would show it, and the published site couldn’t. [What to do instead](#pictures-and-fonts) |

`check` reads the manifest and the fields, finds everything the fixtures name, and draws every page for an editor and for visitors: with the fixtures, empty, with fields hidden, and for visitors without each field in turn. It compares the two, and follows links between pages. **It doesn’t check** types, looks, accessibility, performance or browsers.

Import errors use the project path you gave to `check`, even when a parent folder has another name on disk, as `/var` does on a Mac. Links inside the project still can’t bring in files from outside it.

### Worth a look

Some mistakes stop nothing, and words go missing without a sign. `check` lists them after what is sound, each with its line. They never stop an import or an update.

```text
Worth a look. This stops no import or update, and is probably a mistake:
projects/gallery/template/site.ts:17:73: The template asks for opnes, which is no field of an exhibition, so it gets nothing.
    const shown = Object.entries(records).sort(([, a], [, b]) => String(a.opnes ?? '').localeCompare(String(b.opens ?? '')));
  To fix it: write opens, or add opnes to wiblet.json.
```

**The project is sound either way.** When one is as it should be, begin a comment on the line above it with `on purpose`: `// on purpose`, and in the middle of a template string `${/* on purpose */ ''}`. Then `check` leaves that line out. Mind that `//` inside a template string is words that visitors see.

| It says | Why |
| --- | --- |
| `The template asks for …, which is no field of …` | The name is misspelt, or the field was never declared. The same for a menu, a detail and a design setting |
| `No page shows …` | People can write something there that visitors never see. The same for a menu, a detail and a design setting |
| `Nobody can press … on … to change it` | It shows without a mark, on its own page or everywhere. People find it only in the form |
| `… goes into … as it is` | Someone’s `<`, `"` or `'` can break the page. Make it safe first, as `text` does in the examples, and write quotes round every attribute |
| `… has a picture from another site`, a font, a style sheet, a form, or `onclick` | The published site blocks these resources and actions, so visitors would see a gap or press something that does nothing. This includes external SVG references in `<use>` and event handlers such as `onpointerdown`. An attribute like `onload-note` isn’t a handler. The one form that works is [a search](../../internal/publishing/search.md): it sends with GET to a page of yours with `data-wiblet-results` |
| `… has <video>` or `… has <audio>` | These tags won’t play on the published site. For a film on YouTube or Vimeo, use a [`video` field](#what-a-template-does). For other films and for sound, link to where visitors can play them |
| `The page for an address that isn’t there could not be drawn` | Visitors get a plain page if the template stops or its HTML doesn’t start with `<!doctype html>`. An update compares the pages visitors would get |

## What a template does

`pages(records)` gives every page these records make, each record’s own page before the site’s. It always gives a list, which may be empty only when there are no records. `render({ path, records, purpose, look })` gives `{ html, occurrences }`, with one whole HTML page.

- **`look(fieldId, value)`** gives what a field names: `{ label, src }`, or words to show an editor when they may not see it.
- **When a release is made,** the same `render` draws every page for visitors, in Wiblet’s server, with only the content that was approved. For an address you don’t list, `/not-found`, give your own “Page not found”. Without one, visitors get a plain page.
- **An occurrence** is a part of the page that leads to fields. Its `data-wb-occurrence` is unique on the page and comes from its place and record, never its position. `data-wb-part` inside it names one field, so in `6 March 2027 until 16 May 2027` each date opens its own box, whichever comes first.
- **A short text can be typed on the page** where an area or a part prints one text field and nothing else, exactly as it is stored: `<h1 data-wb-occurrence="title:x">Paper weather</h1>`. In `<h1 …>Show: Paper weather</h1>` a click opens the field at the side instead, until `data-wb-part="title"` goes round the title alone. Don’t trim, shorten or change its letters in the template. CSS may, but not cut it off. A long text also needs all its lines to be seen: with `white-space: pre-wrap`, a `<br>` for each, or a `<p>` for each part between empty lines. [What decides it](../../docs/architecture/24a-editing-on-the-page.md#the-rule-underneath).
- **A cover** is `{ asset, alt, crop: { x, y, zoom } }`. `x` and `y` are whole percentages and `zoom` is 100 to 400. [`cover.ts`](template/components/cover.ts) keeps that point of the picture in place and enlarges around it. Without `crop` the picture is centred and not enlarged. `alt` and `crop` can be left out.
- **Styles go in the page.** Scripts, frames and anything from another address don’t run in the preview, and `check` refuses the first two.

### Pictures and fonts

The published site gives visitors only files of its own. So everything a page shows has to be one of these:

| What | Where it is | How the template gets it |
| --- | --- | --- |
| A picture of a record | Listed under `pictures`, or added in the admin, and chosen in an `image` field | `look` gives its `src` |
| A document | Added in the admin, and chosen in a `document` field | `look` gives its name, its `src` and, as `about`, its kind and size |
| A film on YouTube or Vimeo | In a `video` field, as `{ from, id, title }` | `look.film(value)` gives the whole frame. Nothing is asked of either until a visitor presses it |
| A font, a logo, a photograph that belongs to no record, or the icon in the browser’s tab | A file in this project, wherever you like | Import it: `import letters from '../brand/letters.woff';` |
| A small drawing | An `<svg>` in the page itself | |
| A style sheet | A `.css` file in this project | Import it as words, `import style from './site.css';`, and print those: `<style>${style}</style>`. It can’t bring other files itself |

**An import gives an address, and the template puts it where one goes:** `<img src="${mark}">`, `url("${letters}")`, or `<link rel="icon" href="${mark}">`. [Quarry Steps](../quarry-steps/README.md#a-font-and-a-mark-of-its-own) does all three.

- **WOFF2, WOFF, TTF and OTF** for fonts, and **SVG, PNG, JPEG, WebP and GIF** for pictures, at most 1 MB each. A PNG, JPEG or WebP imported directly in a template can have at most 50 million pixels, even when the file is small. `check` refuses a file that isn’t what its name says.
- **Keep them small.** While someone edits, the address is the whole file, and each page is drawn with it. A font as WOFF2 with only the letters you need is often under 30 KB.
- **On the published site** each is one file with an address that comes from its contents. Browsers keep it, however many pages use it. A new version gets a new address.
- **Use a font you may put on a website.** Wiblet doesn’t look at its licence.
- **A picture or font written into the template by hand,** as a `data:` address, goes out as such a file too. A site that was imported with some needs no correction any more. One that can’t be read, is of another kind, or has a backslash in it is refused, on the `/not-found` page as well.
- **`<link rel="icon" href="data:,">`** only stops the browser asking for an icon.

## Pages that only a developer changes

`/` and `/exhibitions` are written in [`site.ts`](template/site.ts), so an editor can see them under **Pages** and not change their words. [Let people edit them](../../docs/editable-pages.md) has the steps, done on `/`.

## Fields

`type` is `text`, `long-text`, `date`, `choice`, `image`, `document` or `video`. A `choice` names one of the lists in `records`. A `date` can have `notBefore`, another date’s ID. `help` is shown under the box. **IDs are for good:** content is stored under them, so change a label freely and an ID never.
