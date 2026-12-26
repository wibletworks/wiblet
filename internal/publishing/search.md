# Search in a site

How the text of one release is searched. [`search.ts`](search.ts) makes an index from the pages that release serves and from nothing else, so it can’t hold a draft, a private field or an older version.

```sh
node --test internal/publishing/search.test.ts internal/publishing/search-files.test.ts   # Node 24, no database, no network
```

## Give your site a search

A site has a search once one of its pages has a place for results. Any page can have the box that asks.

```html
<!-- On every page, such as at the top -->
<form action="/search" role="search">
  <label>Search <input type="search" name="q"></label>
  <button>Search</button>
</form>

<!-- On the page /search -->
<main>
  <h1>Search</h1>
  <div data-wiblet-results><p>Type a word above.</p></div>
</main>
```

In React it is the same: `<section data-wiblet-results>…</section>`. The page can have any address of your own. List it among your pages, and give the form that address.

1. **The form sends with GET,** which is what a form does by itself, and the box is called `q`. `post` goes nowhere.
2. **What you write in the place** shows until someone asks. Then the results take its place, and a box called `q` without a `value` shows the question again.
3. **Publish it.** The preview and the editor show the page as you wrote it and don’t search.

**It works without a script,** with the keyboard and with the browser’s Back. The address of a question can be shared or bookmarked.

**Your own words** go on the same element. `{q}` is the question and `{n}` how many pages were found. Without them the words are English.

| Attribute | Without it |
| --- | --- |
| `data-found` | `{n} pages for “{q}”` |
| `data-none` | `Nothing found for “{q}”.` |
| `data-unavailable` | `Search isn’t available just now. The rest of the site is.` |
| `data-previous`, `data-next` | `Previous`, `Next` |
| `data-pages` | `All pages`. Only in an exported site, over [the list for whoever has no script](#in-an-exported-site) |

**Your own look:** `results-count`, `results-list`, `results-more`, `results-none`, `results-unavailable` and `results-pages` are classes, and `<mark>` is round each word that matched. The list is an `<ol>` of links, each with a few words of the page in a `<p>`. Nothing is styled for you.

**On another server, as files alone, it works too,** with a script on the page with the results. You write nothing else for it. [How to export a site](../../apps/site/README.md#export-a-site-to-another-server).

## What is found

**Each page brings its title and its own words.** The title is the first `<h1>`, or `<title>` if there is none. The words are those in `<main>`, or without a `<main>` those of the whole page but its top and bottom.

| Left out | How |
| --- | --- |
| Menus, forms, footers, `<aside>`, buttons, drawings, scripts and styles | Always |
| Something that isn’t shown | `hidden`, `aria-hidden="true"`, or `display:none` or `visibility:hidden` in its own `style` |
| A part you choose | Put `data-wiblet-search="off"` on it |
| A whole page | It asks search engines to stay away, with `noindex` or `none` for robots |
| **Page not found**, and the page with the results | Always |

**Leaving something out is not a way to keep it private.** Every visitor can still read it in the page. A rule in a style sheet that hides something isn’t seen here, so its words are found.

## How it is matched

- **Capitals and accents don’t matter,** and a word of two letters or more finds longer ones that begin with it: `ex` finds “Exhibitions”.
- **Pages with every word come alone.** If no page has them all, those with some do. A word in the title counts for more than one in the text. Pages that count the same come by address, so the order is always the same.
- **One language at a time.** Results have the language in `<html lang>` of the page that shows them. Pages that name none are always there.
- **Languages without spaces between words,** such as Japanese, Chinese and Thai, are matched letter by letter.
- **Not there:** spelling mistakes, other forms of a word such as “mice” for “mouse”, words that mean the same, and filters.

## Limits

| | |
| --- | --- |
| One question | 200 characters, and the first 8 different words |
| One page | The first 200,000 characters |
| One release | 50 million characters. With more, search isn’t available |
| One answer | 10 results, with links to more |

An invented site of 1,000 pages with 800 words each took 480 to 590 ms to index in a cloud container, and 60 to 70 MB of memory. A question then took 0.4 to 39 ms. The index is made at the first question about a release, in the same process that serves pages, and stops for them after every 50. No real site was measured.

## In an exported site

[`search-files.ts`](search-files.ts) writes the same index as files, and [`find.js`](find.js) reads them in the visitor’s browser. The site program matches and answers with that same `find.js`, so both find the same pages in the same order and say it in the same words. A test compares the two. Keep it plain JavaScript that imports nothing, because it goes into the page as it is.

| File in `/-/search/<release>/` | Holds |
| --- | --- |
| The first | The address, title and language of each page, and the SHA-256 of every other file |
| One for each part of the words | Which pages have each word, how often, and whether it is in the title |
| One for each page | Its text, for the words shown under a result |

- **It belongs to one release.** Each file is named by its SHA-256, and the page with the results holds that of the first. The browser checks every file. One that is lost, changed or of another release makes search unavailable. It is never “nothing found”.
- **Only what a question needs is fetched:** the first file, the parts with its words, and the text of the ten pages shown.
- **Only the page with the results runs a script,** this one, allowed by its exact hash. It may ask only its own site, and its links to more results stay there, also if the address was written with extra slashes in front.
- **Without a script** the place for results ends with **All pages**, a list that opens. The script takes it out, and puts it back open if search isn’t available. It has the pages that search would find in that language, so a page that is left out of search isn’t in it either.
- **Everything in these files is public,** as it is in the pages. They hold no draft, label or setting.

An invented site of 1,000 pages with 800 words each took 0.6 seconds to write in a cloud container, and gave 1,139 files of 11 MB in all. A question took 12 to 14 of them, 200 to 275 kB, or about 100 to 120 kB if the server compresses. The script is 9 kB in the page. No real site was measured.

## If a page can’t be read

There is no index at all, and `answer` says that search isn’t available. A gap would look like a page that doesn’t match. `searcher` tries again after five seconds. The visitor reads your words for that with a `503`, and the terminal of the site names the file. Put it right as [the delivery folder](README.md#the-delivery-folder) says.

## The mark in a release

A page with a place for results has `finds: true` in the manifest. Without one it is left out, so every other release keeps the digest it had and needs no migration. The place is an element with `data-wiblet-results` that is closed again.
