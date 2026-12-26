# My site

A website made with [Wiblet](https://github.com/wibletworks/wiblet). You write the pages, and people edit their words in Wiblet.

**Did Wiblet make this folder, in its `projects/`?** Then the site has its name and its Git repository, and there is nothing to install. [See it and check it with that Wiblet](docs/1-start.md#if-wiblet-made-the-folder).

**Did you get it with Git?** You need [Node](https://nodejs.org) 22.15 or newer, and [Git](https://git-scm.com). From a new copy of the empty project, [begin with a history of your own](docs/1-start.md#if-you-clone-the-empty-project).

```sh
npm install
npm run name -- "The name of your site"   # once, while "id" in wiblet.json is empty
npm run dev     # see the site. Open the address that it prints, as it is
npm run check   # what is wrong, with its line and how to mend it
```

**Not yet, on 26 December 2026:** `npm install` needs a release of Wiblet’s developer tools that isn’t published. Until it is, work in a Wiblet on your computer. [Set one up](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md#start-it-with-docker) if there is none. Then [start a new site there](https://github.com/wibletworks/wiblet/blob/main/docs/setup.md#choose-your-site), or clone the one you have into its `projects/`.

Begin with `template/pages/home.tsx`, and save.

**[How to build a site](docs/README.md)** goes on from here: pages, fields, collections, what the messages mean, and how to bring the site into Wiblet. A coding agent begins with [AGENTS.md](AGENTS.md).

The name and an ID that comes from it are in `wiblet.json`, which you commit. **The ID is for good** once the site is in a Wiblet.

This starting point is under the [MIT licence](LICENSE), and so are its guides. **The site you make from it is yours.** Keep the file, because its notice stays with what you took from here. For a licence of your own, call this one `LICENSE.starter`, write yours in `LICENSE`, and lead the link here to the first.
