# My website

A website built with Wiblet, with an example of each thing you’re likely to need. Keep what helps, and take out the rest.

You need Node 24 or newer.

```sh
npm install
npm run dev
```

- **The website** is at `http://localhost:4800`, and shows each change as you make it.
- **Its admin** is at `http://localhost:4700`. That’s where people change words, write posts and read what visitors send.

Both are only on this computer. Code goes up when you push it, and content only comes down.

## Make it yours

1. Change the name in `src/site.tsx` and in `package.json`. Once the website is live, people change it in the admin, under **Settings**, **Website**, with the icon, the menu and the footer.
2. Change the colours at the top of `src/site.css`.
3. Open the admin and type on the pages. Nobody sees a page until it’s published.

## What’s in it

| Example | Where it is |
| --- | --- |
| A page with a list, a button and a picture | `src/pages/home.tsx` |
| A page of rich text | `src/pages/about.tsx` |
| A blog: a collection, and the page that lists it | `src/blog.tsx`, with two posts in `posts.json` |
| A form, with its answers in the admin | `src/contact.tsx` |
| A plugin, with a table, a setting, a screen in the admin and tools for agents | `src/plugins/subscribers` |

`src/site.tsx` puts them together, and `src/layout.tsx` has the header, the menu and the footer, with what they start as.

**To take one out,** delete its file or folder. Then run `npm run check` and delete what it names, until it names nothing. Its styles are under a comment in `src/site.css`. For the blog, also delete `posts.json` and the `wiblet` part of `package.json`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the website and its admin on this computer |
| `npm run check` | Finds mistakes in the code, and what people or agents can’t use well |
| `npm run build` | Checks it, then makes the live website in `dist` |
| `npm start` | Builds it and runs that build, the way a server would |

Once your Wiblet runs on a server, `npx wiblet connect https://admin.example.com` says that this website belongs to it, and copies what’s live to this computer.

To start again with new content on this computer, stop it and delete the `.wiblet` folder.

## Write a plugin

Copy `src/plugins/subscribers` before you take it out. Change the `name` in both of its files, and what it does, and add it to `plugins` in `src/site.tsx`. To use a plugin in other websites, its folder is a package already:

```sh
npm pack ./src/plugins/subscribers
```

In the other website, `npm install` the file that makes. `node_modules/wiblet/docs/writing-a-plugin.md` has the rest.

## Wiblet’s own files

The guides are in `node_modules/wiblet/docs`, as they are for your version, and the newest are at [wibletworks.com](https://wibletworks.com). Start with `building-a-website.md`. `build-it-for-wiblet.md` has the rules that keep a website easy to run, and `deploying.md` says how to put this on a server.

`wiblet.tgz` and `wiblet-admin.tgz` are this website’s own copy of Wiblet and its admin, because it was made from Wiblet’s own folder and not with `npm create wiblet`. Commit them with the code. For a newer Wiblet, replace both files and run:

```sh
npm install ./wiblet.tgz ./wiblet-admin.tgz
npx wiblet update
```

The second command brings Wiblet’s part of `AGENTS.md` up to date.

What you write is yours. `LICENSES.md` says which licence each part that came with it has.
