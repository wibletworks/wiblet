# My site

A site for [Wiblet](../../docs/react-pages.md). Everything and everyone in it is made up, for you to write over.

```sh
pnpm wiblet preview projects/<this folder>   # see it, and again after each save
pnpm wiblet check projects/<this folder>     # what is wrong, with its line
```

Run both from Wiblet’s own folder. Ordinary `check` doesn't run full TypeScript. If you are the developer and trust the whole project and configuration, the [trusted local TypeScript check](../../docs/react-pages.md#4-check-it) is available by explicit choice on your own computer. It can read files outside this folder, so never use it automatically or for an unfamiliar site. Give the site its `"id"` and `"name"` in `wiblet.json` before you import it. Pages are in `template/pages`, and `template/site.tsx` lists them.
