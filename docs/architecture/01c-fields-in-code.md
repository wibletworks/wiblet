# 01c · Fields in the page’s code

Design, 25/12/2026. **Built.** The owner asked for it that day: a field should be written in the page’s code and found there, not declared a second time in `wiblet.json`. Extends [01b](01b-site-parts.md), which stays in force: what is kept, who may change it, drafts, reviews and releases are the same. Only where a project says it is new. [Let people edit a site’s own pages](../editable-pages.md) is the guide. [01d](01d-pages-for-any-collection.md) adds pages for collections made in the admin.

**A developer writes a field once, where the page has it, with the words that are there now.** One line names it, says what it starts with, prints it and marks the place for [editing on the page](24a-editing-on-the-page.md).

```ts
export const home = page('home', '/', 'Visit', html`<h1>${text('lead', 'Mind the last step.')}</h1>`);
export const { parts, show } = declare(home);
```

## The contract

**A template may export `parts`.** It has the form of [`parts` in `wiblet.json`](01b-site-parts.md#in-the-project), and Wiblet reads it when it loads the template for `check`, `preview`, an import or an update. It becomes the same stored schema, so nothing after that knows where it was written: not the database, the admin, a release or an agent.

Two things can come with it. Neither is stored:

| | |
| --- | --- |
| `sometimes`, in a template of the pages | Those of its fields that it draws only under some condition. `check` doesn’t ask to see them on a page |
| `parts.where`, a list of `{ id, stack }` that isn’t enumerable | A trace for each ID, from when it was written. Messages turn it into the file and line |

That is all that the platform knows. `text`, `html` and the rest are in [`wiblet.ts`](../../projects/quarry-steps/template/wiblet.ts), **a file that the project keeps its own copy of,** like `contract.ts`. So a project has everything it needs in its folder, its digest changes only when its files do, and someone can write another helper with the same result.

## How the fields are found

A page is **a value made when the template loads,** not a function that prints. `` html`…` `` keeps its pieces and what stands between them, and `declare` walks through all of it.

| Instead of | Because |
| --- | --- |
| Collecting fields while a page is drawn | One inside a condition that doesn’t hold now would be missing. An update would then take it out of the form, and which fields a site has would depend on its content |
| Reading the source as text or as a syntax tree | Every way of writing a page would need its own rule, and a name made by code would be guessed at. The repository has no parser of its own to do it with either |
| A list of fields beside the page | That is the second place again |
| Marks in the HTML that Wiblet reads out of what was drawn | The same trouble as the first, and Wiblet would have to change the pages it is given |

- **A condition keeps both sides.** `when(test, then, otherwise)` holds both, so the fields in each are known, whichever is drawn.
- **A field written inside a function can’t be found, so it is refused,** with its line, the first time it is drawn. `check` draws every page with entries, without any, filled in and empty. A condition of the project’s own that never held there can still hide one until it does.
- **The same project always gives the same fields.** Wiblet loads the template twice and compares. Words that come from the time or from chance are refused.
- **No page is drawn to find them.** Loading a template always ran its code, in the operator’s terminal, [with that account’s rights](../../apps/server/README.md#reading-a-site-project). It is loaded now before the rest of the manifest is judged, because the parts can be in it.

## Clear answers

| | |
| --- | --- |
| Two fields with one ID and different kinds, labels or help | Refused, naming both lines. A label can be given in one place and left out in the others |
| One field on two pages | The same field. Each page has its own words in it, so each can start it with others |
| One field twice on a page | The same words twice. Two different beginnings are refused |
| A detail or a setting that starts as two things | Refused. The whole site has it once |
| One ID in a page and in the details | Refused, as every ID is used once on a site |
| What it starts with changes later | Nothing changes on the site, and the update says that it stays |
| A field that a page on the site shows for the first time | It starts with its words there, as one more edit, whether the field is new or another page had it. Those words were on that page until now, in its code. It doesn’t if anything was ever in it there. Pages that the project doesn’t start have it empty |
| A field leaves the code, or gets another ID | It leaves the form. What is in it stays, and comes back with the ID |
| A field changes its kind | Refused, with its line |
| A page isn’t given to `declare` | It isn’t on the site. If it is there already, the update refuses, because its template would be gone |

## Moving over

**A project that keeps `parts` in `wiblet.json` is the same project as before,** with the same digest. It can move each of the four parts by itself. A part that is in both places is refused, because nobody could say which one counts. With the same IDs an update has nothing to say of the fields, and changes no draft. The page design is another, so a copy lists it as a change. An earlier release keeps the design it was made with.

## What stays in the manifest

| In `wiblet.json` | Why |
| --- | --- |
| `id`, `name`, `format`, the template’s file | They are read before there is any code |
| `schema`, the fields of the main collection’s entries | An entry has fields that no page shows, their order in the form matters, one can depend on another, and an owner can add more. A page of the site has only what it shows. `declare` could give the schema too: it needs a page body for one entry, with fields that are read from that entry, and somewhere to put those that aren’t shown |
| `pictures` and `records` | Files and lists that people choose from anywhere, not words of one page |
| `fixtures` | Invented content for trying the pages. It is never imported |

## What someone types stays words

The helper reads the HTML round each field when the template loads, so it knows whether a field stands between tags, in an attribute, in a title or in a style.

- Letters that mean something to HTML are written so that they don’t.
- **An address is looked at whole,** however many pieces it is made of, and left out if it would run something.
- **A style takes a colour, a number or plain words,** and never a bracket, a quote or a semicolon. What has one is left out, and the page goes on with what it started with. **What someone typed never stops a page.** The project’s own words in a style need `raw`: loading says so, and `wiblet check` does of what is only made while drawing. That holds for everything else that can’t stand where it is, such as HTML in an attribute: refused when the template loads, and left out of a page that is being drawn. For that the helper keeps a list beside the parts, `leftOut`, like `where`.
- **A field can’t be the name of a tag or an attribute, or stand without quotes.** That is refused, and so is one in a script or a comment. So is HTML that ends in the middle of a tag, and a `<` right before a hole.

This guards against a mistake in a template. What the project’s own code writes with `raw` is its own affair, as it always was.

## Limits

- **No lists of rows, and no bold words or links in a text.** Both need a new kind of value, in the database, the editor and the review.

- **The helper isn’t updated by itself.** A project has the copy it was given. A newer one is taken by copying it again.
- **An editor’s types** come from the project’s own copies. `check` tests what they do, not the types.

[`page-code.test.ts`](../../apps/server/test/page-code.test.ts) has every rule and message here. [`page-code-site.test.ts`](../../apps/server/test/page-code-site.test.ts) moves a site that is in use, with a release and drafts, and compares every draft and what visitors get.
