# wiblet

What a developer needs to build a website for [Wiblet](https://github.com/wibletworks/wiblet): a live preview, a check that names the line, and the types for an editor. It isn’t Wiblet itself, which has the admin and the publishing.

You don’t install it by hand. Start from the empty site project, which has it in its `package.json`:

```sh
npm install
npm run dev     # wiblet preview: see the site, and again after each save
npm run check   # wiblet check: what is wrong, and how to mend it
```

It needs Node 22.15 or newer. It uses no network, no database and no Docker, and only listens on this computer.

Licence: AGPL-3.0-only, but for what ends up in your site. That is under the MIT licence, so your site’s code stays yours: the files in `lib/react` that say so, and their `LICENSE`. The source of this version is at the commit in `gitHead` in `package.json`. If there is none, it was built from files that weren’t committed.
