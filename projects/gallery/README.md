# Ninefold Yard · an example site project

A small invented gallery, kept apart from Wiblet. It has its own fields, page template, pictures and fixtures. Copy this folder to start another site. Everything and everyone in it is made up.

**This is a local prototype for [G1A](../../docs/roadmap.md).** The commands come from this repository. There is no published Wiblet command line, package or starter yet, and the shape of a project may still change.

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

1. **Preview.** Open the address it prints. Pages are drawn from `fixtures.json` by the real template, as visitors would get them.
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
| `… isn’t a file of this project` | Templates use their own files only, by a path starting with `./` or `../`. Packages, addresses and Node’s modules aren’t available |
| `… is outside this project` | An import would leave that file behind. Copy it in |
| `… is a link` | The same. Put the file itself there |
| `… could not be drawn for an editor while it is empty` | A new record has `null` in every field. `when its fields are hidden` means the key is missing, because that person may not see it |
| `… isn’t the same page for an editor and for visitors` | `purpose` may add marks and say what is missing. It may not change the page |
| `… has editing marks in what visitors get` | Write `data-wb-` attributes for `"preview"` only |
| `… has a picture written into it as a data: address`, or a font | The editor and the preview would show it, and the published site loads only files of its own. [What to do instead](#pictures-and-fonts) |

`check` reads the manifest and the fields, finds everything the fixtures name, and draws every page for an editor and for visitors: with the fixtures, empty, with fields hidden, and for visitors without each field in turn. It compares the two, and follows links between pages. **It doesn’t check** types, looks, accessibility, performance or browsers.

## What a template does

`pages(records)` gives every page these records make, each record’s own page before the site’s. It always gives a list, which may be empty only when there are no records. `render({ path, records, purpose, look })` gives `{ html, occurrences }`, with one whole HTML page.

- **`look(fieldId, value)`** gives what a field names: `{ label, src }`, or words to show an editor when they may not see it.
- **When a release is made,** the same `render` draws every page for visitors, in Wiblet’s server, with only the content that was approved. For an address you don’t list, `/not-found`, give your own “Page not found”. Without one, visitors get a plain page.
- **An occurrence** is a part of the page that leads to fields. Its `data-wb-occurrence` is unique on the page and comes from its place and record, never its position. `data-wb-part` inside it names one field, so in `6 March 2027 until 16 May 2027` each date opens its own box, whichever comes first.
- **A short text can be typed on the page** where an area or a part prints one text field and nothing else, exactly as it is stored: `<h1 data-wb-occurrence="title:x">Paper weather</h1>`. In `<h1 …>Show: Paper weather</h1>` a click opens the field at the side instead, until `data-wb-part="title"` goes round the title alone. Don’t trim, shorten or change its letters in the template. CSS may, but not cut it off. A long text also needs all its lines to be seen: with `white-space: pre-wrap`, a `<br>` for each, or a `<p>` for each part between empty lines. [What decides it](../../docs/architecture/24a-editing-on-the-page.md#the-rule-underneath).
- **A cover** is `{ asset, alt, crop: { x, y, zoom } }`. `x` and `y` are whole percentages and `zoom` is 100 to 400. [`cover.ts`](template/components/cover.ts) keeps that point of the picture in place and enlarges around it. Without `crop` the picture is centred and not enlarged. `alt` and `crop` can be left out.
- **Styles go in the page.** Scripts, frames and anything from another address don’t run in the preview, and `check` refuses the first two.

### Pictures and fonts

**`check` refuses a page with a picture or a font that the editor and the preview would show and the published site would lose.** The published site loads only files that it was given, so a page can’t bring anything else along:

- **A picture of a record** is listed under `pictures`, chosen in an `image` field and drawn with the `src` from `look`. That is a `data:` address in the editor and a file on the published site. Use it as it comes.
- **A drawing of the site’s own,** such as a logo, can be an `<svg>` in the page. A `data:` picture in the template is refused, also in a style, and so is one on your `/not-found` page.
- **A photograph that belongs to no record,** and a font file, have no place yet. Name fonts that people have, such as `system-ui` or `Georgia`.
- **`<link rel="icon" href="data:,">`** is allowed. It only stops the browser asking for an icon. A site can’t have one of its own yet.

A site that was imported before this was checked keeps what it has published. Making a new copy is refused, with the page named, and so is the first `wiblet publishing`. Correct the template, and [bring it in with `wiblet update`](../../docs/setup.md#update-a-site). Everything people made stays, and new copies work again.

## Pages that only a developer changes

`/` and `/exhibitions` are written in [`site.ts`](template/site.ts), so an editor can see them under **Pages** and not change their words. To let them, [keep the pages in Wiblet](../quarry-steps/README.md#pages-a-menu-and-settings) as the other example does.

## Fields

`type` is `text`, `long-text`, `date`, `choice` or `image`. A `choice` names one of the lists in `records`. A `date` can have `notBefore`, another date’s ID. `help` is shown under the box. **IDs are for good:** content is stored under them, so change a label freely and an ID never.
