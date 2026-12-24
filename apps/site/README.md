# Test site

What visitors get. A small server for the one local destination in [G1B](../../docs/roadmap.md). It reads the [delivery folder](../../internal/publishing/README.md#the-delivery-folder) and nothing else, so it keeps answering when the Workbench and its database have stopped.

```sh
node apps/site/src/serve.ts                      # http://127.0.0.1:4321/, from .wiblet-local/delivery/test
SITE_PORT=4400 node apps/site/src/serve.ts /path/to/delivery
pnpm wiblet site                                 # http://127.0.0.1:4322/, for an installation
node --test apps/site/test/*.test.ts   # `pnpm test` runs it too
```

Run it in its own terminal. It needs no login, password or database, and stops with Ctrl+C.

- **Every request asks again what is live,** and gets all of its answer from that one release. Pages are never cached. Pictures are named by their contents, so browsers may keep them.
- **Only what the live release lists has an address.** Anything else gets that release’s own **Page not found**. Copies waiting for approval are never in the folder.
- **The bytes are checked on each request.** If a file was changed, the answer is `500`, not an older page.
- **It is a test site:** every answer asks search engines to stay away. It listens on this computer only and refuses any other name. In [the root `compose.yaml`](../../compose.yaml) it has a container of its own, where `WIBLET_SITE_LISTEN` opens it to the published port.

| You see | It means |
| --- | --- |
| **Nothing has been published here yet** (`503`) | There is no release in that folder. Check that both programs use the same one |
| **This page can’t be shown just now** (`500`) | The folder can’t be read or a file is damaged. The terminal names it |

One test follows every import from `serve.ts` and fails if it reaches a package, a database or the rest of Wiblet. Keep it that way. This is not production hosting: there is no HTTPS, caching, compression or load test.
