# A stage’s site

What visitors get. A small server for one [stage](../../docs/architecture/08a-stages.md) on this computer: the test site of [G1B](../../docs/roadmap.md), or one of the three in G2. It reads the [delivery folder](../../internal/publishing/README.md#the-delivery-folder) and nothing else for a page, so it keeps answering when the Workbench and its database have stopped.

```sh
node apps/site/src/serve.ts                      # http://127.0.0.1:4321/, from .wiblet-local/delivery/test
SITE_PORT=4400 node apps/site/src/serve.ts /path/to/delivery
pnpm wiblet site                                 # http://127.0.0.1:4322/, for an installation. `site all` serves its three stages and whole copies
pnpm wiblet site copies                          # http://127.0.0.1:4328/, whole copies alone
node --test apps/site/test/*.test.ts   # `pnpm test` runs it too
```

Run it in its own terminal. It needs no login, password or database, and stops with Ctrl+C.

- **Every request asks again what is live,** and gets all of its answer from that one release. `x-wiblet-release` on a page says which.
- **Only what the live release lists has an address.** Anything else gets that release’s own **Page not found**. Copies waiting for approval are never in the folder.
- **The bytes are checked on each request.** If a file was changed, the answer is `500`, not an older page. A document can be large, so it is read whole once, and again only after it changed on disk.
- **A document is sent in the parts a browser asks for,** so a PDF shows its first page early and a broken download goes on. A PDF opens in the browser and the others are downloaded, each under the name it has in Media. Someone who takes nothing for two minutes is let go.
- **What someone sends with a form** goes to the stage’s [live side](../bridge/README.md#taking-something-once), at the socket in `WIBLET_SITE_LIVE`. Without one, or if it doesn’t answer in five seconds, the visitor reads that it can’t be confirmed. Only a page that the release marks with `sends` may send anywhere, and only here.
- **It listens on this computer only** and refuses any other name. In [the root `compose.yaml`](../../compose.yaml) it has a container of its own, where `WIBLET_SITE_LISTEN` opens it to the published port.

## A copy, for a limited time

`serveCopies` shows [whole copies](../../internal/publishing/README.md#a-copy-for-a-limited-time) from the folders of all stages, at one address used for nothing else. Every answer is `private, no-store` and asks search engines to stay away. Its log says that a page couldn’t be shown, never which one or of what.

| You see | It means |
| --- | --- |
| **This copy isn’t open, or not any more. Open it from Wiblet.** (`401`) | It ended, your 15 minutes are over, the link was used, or there never was one. It doesn’t say which. Open it from Wiblet again |
| **Show another copy?** | This browser has another copy open. Choose within a minute, or open the copy from Wiblet again |

## Who may look

The folder says so, in [`stage.json`](../../internal/publishing/README.md#who-may-look), and each request reads it again. Without that file it is a test site from before stages: open, never cached and never listed.

| | Private | Open |
| --- | --- | --- |
| Without a visit | `401` and the same words for every address, picture and wrong address | – |
| Pages | `private, no-store` | A browser may keep one but asks each time, and gets `304` if it still counts. The mark names the stage, so two stages with the same bytes don’t mix |
| Pictures | `private, no-store` | Named by their contents, so kept for good. An SVG opened by itself runs nothing, fetches nothing and shows the pictures written into it |
| Search engines | Always asked to stay away | The same, unless the stage says they may list it |

- **A link from Wiblet lets someone in once, within a minute.** `/-/enter` swaps it for a cookie that lasts 15 minutes at most and only for that release. No database or management is asked, so it works while they are down.
- **If the file is damaged or lost, every address gives `500`,** also on an open stage. `has-stage` beside it says that there was one. [The server puts it right](../../internal/publishing/README.md#several-stages) when it starts, or at the next `wiblet stage` for that stage.
- **What follows a `?` is left out of its log,** because it can be such a link.

| You see | It means |
| --- | --- |
| **This site is private. Open it from Wiblet.** (`401`) | You haven’t been let in, or something newer went live, 15 minutes passed or someone’s rights changed. [Open it again](../../docs/setup.md#three-stages) |
| **Nothing has been published here yet** (`503`) | There is no release in that folder. Check that both programs use the same one |
| **This page can’t be shown just now** (`500`) | The folder can’t be read or a file is damaged. The terminal names it |

`showPages` holds what any program here does with a request: one address, only reading, no older page after an error. `serveSite` adds what one stage answers, and [`copies.ts`](src/copies.ts) what someone gets of a copy that isn’t published.

One test follows every import from both and fails if it reaches a package, a database or the rest of Wiblet. Keep it that way. This is not production hosting: there is no HTTPS, caching, compression or load test.

## Search

A page with [a place for results](../../internal/publishing/search.md) answers `?q=` from the release that is live at that moment. A switch, or going back to an earlier release, changes what is found with it. There is nothing to rebuild.

- **It asks nobody.** Management and the database can be stopped.
- **On a private stage** the visit is checked first, as for any page. A copy for a limited time searches its own pages.
- **An answer is never kept** by a browser and always asks search engines to stay away.
- **What someone looked for is in no log.** It is in the address, so it is in the visitor’s own history, and a server you put in front of this one may write it down.
- **Only a page that has the search form may send one,** and only to this site. It is read from the published page itself. Every other page of the same release keeps `form-action 'none'`, also the one with the results if it has no form.

| You see | It means |
| --- | --- |
| **Search isn’t available just now. The rest of the site is.** (`503`) | A page of this release can’t be read, or there are [too many words](../../internal/publishing/search.md#limits). The terminal says which. It never says “nothing found” instead |
| The page as if nobody had asked | The box isn’t called `q`, or it was empty |

## A film on a page

A published page can name YouTube or Vimeo in its manifest. Its frame policy permits only those players, while the form policy still depends on whether the page sends a form. A kept preview cannot send a form. The link in the frame is local HTML until a visitor follows it. The provider then learns of the visit. The film stays with that provider and can disappear independently of the release.

The reader reconstructs the whole frame from the link and text and checks it byte for byte. An extra frame prevents granting a player origin. Use the generated frame unchanged. Run `node --test internal/publishing/players.test.ts apps/site/test/serve.test.ts apps/server/browser/film.check.ts` with the browser setup in CONTRIBUTING.md. The browser test intercepts both providers locally.
