# Search in a site

How the text of one release is searched. [`search.ts`](search.ts) makes an index from the pages that release serves and from nothing else, so it can’t hold a draft, a private field or an older version.

```sh
node --test internal/publishing/search.test.ts   # Node 24, no database, no network
```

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

## If a page can’t be read

There is no index at all, and `answer` says that search isn’t available. A gap would look like a page that doesn’t match. `searcher` tries again after five seconds. Put the damaged file right as [the delivery folder](README.md#the-delivery-folder) says.

## The mark in a release

A page with a place for results has `finds: true` in the manifest. Without one it is left out, so every other release keeps the digest it had and needs no migration. The place is an element with `data-wiblet-results` that is closed again.
