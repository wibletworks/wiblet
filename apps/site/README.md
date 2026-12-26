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

## Export a site to another server

`export.ts` writes the live release as plain files, for a web server that knows nothing of Wiblet. [Search](../../internal/publishing/search.md#in-an-exported-site) goes with it. This makes a folder on this computer. It sends nothing anywhere and isn’t permission to publish.

```sh
node apps/site/src/export.ts /path/to/delivery/production ./my-site   # my-site has to be new
node apps/site/src/export.ts --check ./my-site <digest>               # is it still what was written?
python3 -m http.server 8080 --directory ./my-site/site                # look at it: http://127.0.0.1:8080/
```

1. **Put what is in `my-site/site` at the top of an address,** such as `https://example.test/`. In a folder of a site the links wouldn’t fit. Opened from the disk without a server, neither links nor search work.
2. **`export.json` stays with you.** It names the release and each file with its SHA-256, and for each page what was approved. Keep the digest that the export prints somewhere else: with it `--check` proves the record too.
3. **For a newer release, take the old files away and put the new ones there.** If you only copy over them, a page that was taken down stays online. The older folders in `-/search` may stay for a while, for whoever still has an older page open, but not if something had to be taken down: they hold its words. To go back, put the files of that release there again. Every page brings the search that belongs to it.

**What the server has to do:** answer `/exhibitions` with `exhibitions/index.html`, as most do by sending the visitor to `/exhibitions/`, and keep what follows the `?`. Let it give `404.html` for a wrong address. The site works without anything else, but [there are headers it should send](#set-up-the-other-server).

### Set up the other server

**A server has to send what `export.json` lists under `headers`,** each set for the files that name it: pages, pictures, PDFs, other documents and search files. Most of a page’s policy is in the page itself. The rest only a server can say:

| Without it | What happens |
| --- | --- |
| `content-security-policy` with `frame-ancestors 'none'` | Another site can show yours in a frame |
| `referrer-policy: no-referrer` | Sites that yours links to learn where the visitor came from |
| The policy on pictures | An SVG opened by itself could run a script |
| `content-disposition: attachment` | A document may open in the browser and not be saved |

```sh
node apps/site/src/host.ts nginx ./my-site > my-site.conf              # settings for nginx
node apps/site/src/host.ts check ./my-site https://example.test/       # does a running server do it all?
```

- **For nginx,** `include` that file inside `server { }`, beside `root /path/to/my-site/site;` and `absolute_redirect off;`. Make it again for each export. Settings of your own for `/` would clash with it.
- **For any other server,** set the headers by hand and let `check` say what is missing. It asks for every file once, only reads, and compares the bytes, the kind, the headers, a wrong address and whether what follows the `?` is kept. It ends with `1` if something isn’t right. It doesn’t look at the certificate’s quality or anything else on that server.

### Send it to someone who has to trust it

[`shipment.ts`](src/shipment.ts) is an offline preview with no command, for whoever builds the delivery. It signs an exported folder for one site and one address.

```ts
const its = { site: 'tide-yard', destination: 'https://example.test' };
const { digest } = await planShipment(folder, its);        // someone approves this digest
await signShipment(folder, its, digest, privateKey);       // Ed25519. Writes shipment.json beside export.json
await checkShipment(folder, its, digest, publicKey);       // where it arrives: the record, or Refused
```

- **The signature covers** the site, its address, the release and `export.json`, and so every file and the headers. If any of it changed, something is missing or was added, or it is for another place, the answer is `Shipment refused` and nothing more.
- **The digest and the public key have to arrive another way than the files.** A shipment that brought its own would prove nothing.
- **It is no permission.** It doesn’t say who may approve, keep keys, send, put anything online or remember which shipment came last. The digest that was approved says which one is meant.
- **A stage that moves with its Bridge** has a shipment of its own, which is separate work. It can’t carry these files, and neither of the two passes for the other.

### What to know

**What is different from the release:** every page gets its letters (`utf-8`) and its content policy written in, the one this program sends, so a server that was told nothing gives it too. They go straight after the doctype, ahead of `<html>`, where nothing the page shows or loads can come before them. A browser makes the head for them and still takes what is on `<html>`, such as the language, but ignores attributes on `<head>`. The page with the results also gets its script and the list of pages. Nothing else changes, and the same release always gives the same files.

| It says | Do this |
| --- | --- |
| `This stage is private…` | Export an open stage. Whoever gets the files can read them |
| `… has a form that sends to this site…` | Plain files can’t take what someone sends. Take the form out, or [host the site program](../../docs/architecture/07-bridge.md) with its live side |
| `… is not what was published` | A file in the delivery folder is damaged. [Put it right](../../internal/publishing/README.md#the-delivery-folder) first |
| `… would be the same file` | Two addresses differ only in capitals, an accent or a last `/`. Change one |
| `… can’t be the name of a file` | The address has something a folder can’t have, such as `..`. Change it |
| `… is there already` | Give a folder that doesn’t exist. Nothing is ever written over |
| `… was changed`, `… is lost`, `… isn’t part of the export` | `--check` found that. Export again and compare. Don’t put those files online |

If it stops, nothing is there under the name you gave. After a crash a folder that ends in `.new` can be left, which you can delete.

**Not there:** redirects, a sitemap, `robots.txt`, an export from the Workbench, and sending it to a server. [Moving a site with its live side](../../docs/architecture/31-recovery.md) is separate work. A document is downloaded under its file’s name, and whether it can be read in parts depends on the server.

**Checked** in Chromium with Python’s own web server, which was told nothing: the same answers as this program for eleven questions, the keyboard, no scripts, lost and changed files, and a page kept from an older release. nginx 1.30.9 with the settings above did all that `check` asks. Not checked: other browsers, Apache, a CDN or a real host.

```sh
node --test apps/site/test/export.test.ts apps/site/test/host.test.ts
WIBLET_NGINX=nginx:stable-alpine node --test apps/site/test/host.test.ts   # the same with a real nginx, in Docker
WIBLET_PLAYWRIGHT=/path node --test apps/server/browser/static-search.check.ts   # needs Python 3, no database
```

## A film on a page

A published page can name YouTube or Vimeo in its manifest. Its frame policy permits only those players, while the form policy still depends on whether the page sends a form. A kept preview cannot send a form. The link in the frame is local HTML until a visitor follows it. The provider then learns of the visit. The film stays with that provider and can disappear independently of the release.

The reader reconstructs the whole frame from the link and text and checks it byte for byte. An extra frame prevents granting a player origin. Use the generated frame unchanged. Run `node --test internal/publishing/players.test.ts apps/site/test/serve.test.ts apps/server/browser/film.check.ts` with the browser setup in CONTRIBUTING.md. The browser test intercepts both providers locally.
