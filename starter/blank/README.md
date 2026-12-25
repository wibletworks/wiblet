# My site

A website made with [Wiblet](https://github.com/wibletworks/wiblet). You write the pages, and people edit their words in Wiblet.

You need [Node](https://nodejs.org) 22.15 or newer.

```sh
npm install
npm run dev     # see the site. Open the address that it prints, as it is
npm run check   # what is wrong, with its line and how to mend it
```

Begin with `template/pages/home.tsx`, and save.

**[How to build a site](docs/README.md)** goes on from here: pages, fields, collections, what the messages mean, and how to bring the site into Wiblet. A coding agent begins with [AGENTS.md](AGENTS.md).

The first command gives the site a name and an ID, from this folder’s name. Commit `wiblet.json`, which has them. **The ID is for good** once the site is in a Wiblet.

This starting point is under the [MIT licence](LICENSE), and so are its guides. The site you make from it is yours.
