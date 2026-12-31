# Wiblet

Build a website in React, and let people and agents run it. You write the pages. Each one says which parts can be edited, and Wiblet makes the admin’s forms, an API and tools for agents from that.

To start a website:

```sh
npm create wiblet
```

You need Node 24 or newer. What you get has a page, a blog, a form and a plugin to build from, and an admin of its own that runs on your computer. In its folder:

```sh
npm install
npm run dev
```

## In this package

- **The framework,** which websites import as `wiblet`. `npm create wiblet` gives it that name in the website’s `package.json`.
- **The commands,** such as `npx wiblet check`. `npx wiblet` lists them.
- **The guides,** in `docs`, as they are for this version. [wibletworks.com](https://wibletworks.com) has the newest. Start with `getting-started.md` or `building-a-website.md`. `build-it-for-wiblet.md` has the rules that keep a website easy to run, and `writing-a-plugin.md` is for plugins.

This is an alpha, so a new version can change how something works. The licence is MIT. The admin is a package of its own, under AGPL-3.0-only.
