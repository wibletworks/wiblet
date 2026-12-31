# Wiblet

A website builder on management rails. You build the website in React. People and agents run its content from Wiblet, and the website stays up on its own.

This is a fresh start, built one usable piece at a time. So far:

- **Content:** pages, collections and media, edited by people or agents, together and at the same time
- **Developers:** the whole website on your own computer, in React, with typed content and media
- **Going live:** bring in a commit of the website’s git repository, see it on a draft website, and publish when you say so. The website runs apart from the admin
- **SEO:** built in, with redirects by themselves and a check of the whole website
- **Plugins:** Forms, Email, PostHog and Google Search Console

## Run it

You need Node 24 or newer.

```sh
npm install
npm run dev
```

Then open the admin at <http://localhost:4700> and the website at <http://localhost:4800>. Home shows the words that its code starts with. Visitors to a live website would only see it once you publish it in the admin.

To build a website of your own, in its own folder:

```sh
npx wiblet init ~/Developer/my-website
```

It starts with a page, a blog, a form and a plugin that work, to build yours from. It comes with an admin of its own for your computer, so from then on you don’t need this folder to work on it. [Building a website](docs/building-a-website.md) says what to do next, and how to put one on a server.

### The starter’s own repository

`wibletworks/wiblet-starter` has the same files, for someone who’d rather clone it. They’re made from `packages/wiblet/template` here, so never change them there. After Wiblet changes, fill a clone of it again, look at what changed, and commit and push that:

```sh
npm run starter -- ../wiblet-starter
```

### On npm

Wiblet isn’t on npm yet. These three packages have to be, before `npm create wiblet` works for someone else:

| Package | What’s in it | Licence |
| --- | --- | --- |
| `@wibletworks/wiblet` | The framework, the template and the guides | MIT |
| `@wibletworks/admin` | The admin for a developer’s own computer, with its source | AGPL-3.0-only |
| `create-wiblet` | The questions, and the same template | MIT |

This makes them as files in `release`, all with the version you give, and says how to publish them. It publishes nothing itself:

```sh
npm run release -- 0.1.0
```

A website’s `package.json` then has `"wiblet": "npm:@wibletworks/wiblet@^0.1.0"`, so its code still says `import { definePage } from 'wiblet'`, and `npx wiblet` still works. Nothing in a website or a guide changes with the longer name.

Once they’re published, step 2 of [Getting started](docs/getting-started.md) can begin with this, in place of the template on GitHub:

```sh
npm create wiblet our-website
cd our-website
npm install
```

## Guides

- [Getting started](docs/getting-started.md)
- [Using the admin](docs/using-the-admin.md)
- [Signing in](docs/signing-in.md)
- [Building a website](docs/building-a-website.md)
- [Build it so Wiblet can use it](docs/build-it-for-wiblet.md)
- [Moving a website](docs/moving-a-website.md)
- [Plugins](docs/plugins.md)
- [Writing a plugin](docs/writing-a-plugin.md)
- [Connecting an agent](docs/connecting-an-agent.md)
- [Using the API](docs/using-the-api.md)
- [The admin on a server](docs/on-a-server.md)
- [Deploying a website](docs/deploying.md)
- [On Coolify](docs/coolify.md)
- [The website and the admin on two servers](docs/two-servers.md)
- [Backups](docs/backups.md)

The website in `sites/docs` shows the same guides, with a search. It’s deployed like any other website: connect this repository, with `sites/docs` as the folder. Its guides are entries in Wiblet, in a [nested collection](docs/building-a-website.md#put-entries-under-each-other), so people and agents edit and arrange them there.

- **To bring in the guides from `docs`,** run `npm run guides` in `sites/docs`, then `npx wiblet import guides.json` there. They come in as drafts. Guides that someone has changed in Wiblet stay as they are, and you hear which ones. Add `--replace` to change those too. **To take newer versions without losing what someone wrote,** run `npm run guides -- --for https://admin.example.com` instead. It looks at what’s there, leaves out each guide that someone has changed in Wiblet, and says how to bring in the rest.
- **To write what’s published back to `docs`,** run `npm run guides -- --from` with the docs website’s address, and look at what `git diff` shows.

## What’s where

| Folder | What it holds |
| --- | --- |
| `packages/wiblet` | The framework: what a website imports, the `wiblet` command, and the template for a new website |
| `packages/create-wiblet` | What `npm create wiblet` runs |
| `apps/admin` | The admin: its operations, web server, MCP server and screens. A website’s folder gets a copy to run locally |
| `sites/docs` | Wiblet’s own docs website, the first one built on Wiblet |
| `docs` | The guides |
| `test` | The tests. Run them with `npm test` and `npm run typecheck` |

[SPEC.md](SPEC.md) is the plan, on one page. [AGENTS.md](AGENTS.md) is how to work on the code.

## Licence

Copyright © 2026 Jayden Nawotka. Wiblet has two parts, and **a website that you make with it is yours**.

- **The framework** is under the [MIT licence](packages/wiblet/LICENSE). That’s what ends up inside a website: `packages/wiblet`, `packages/create-wiblet`, the website in `sites/docs` that you can copy from, and the guides in `docs`.
- **The platform** is everything else, the admin included. It’s under the [GNU Affero General Public License, version 3 only](LICENSE). If you change it and let people use it over a network, you have to offer them your changes.

The Wiblet name, marks and drawings (`mark.svg` and `apps/admin/ui/public/brand`) aren’t covered by either. The admin’s fonts are under the [SIL Open Font License](apps/admin/ui/public/fonts-licence.txt).
