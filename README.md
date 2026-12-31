# Wiblet

A website builder on management rails. You build the website in React. People and agents run its content from Wiblet, and the website stays up on its own.

> **This is an alpha.** It works, and it’s young. Try it on something that you can afford to rebuild, and keep [backups](docs/backups.md). A new version can change how something works, and there’s no promise yet that a website from this one runs on the next without changes.

```sh
npm create wiblet
```

You need Node 24 or newer. That makes a website in a folder of its own, with a page, a blog, a form and a plugin to build from, and an admin that runs on your computer. [Getting started](https://wibletworks.com/guides/getting-started) goes from there to a live website, and [wibletworks.com](https://wibletworks.com) has the other guides.

## What works

- **Content:** pages, collections and media, edited by people or agents, together and at the same time
- **Developers:** the whole website on your own computer, in React, with typed content and media
- **Going live:** bring in a commit of the website’s git repository, see it on a draft website, and publish when you say so. The website runs apart from the admin
- **SEO:** built in, with redirects by themselves and a check of the whole website
- **Plugins:** Forms, Email, PostHog and Google Search Console, and your own
- **Agents:** everything the admin can do, over MCP and an HTTP API, as far as you let them

## What to know first

- **One Wiblet runs one website.** A second website needs a second Wiblet.
- **Media is pictures only:** no video, PDF, SVG or photos straight from an iPhone yet. Forms take no files.
- **Plugins aren’t kept apart from the website.** One can reach whatever the website’s own code can, so only add those that you trust.
- **Little of it has been used for real.** It runs two small websites, Wiblet’s own docs among them. It’s been tried in Chrome on a computer, and not in Safari, Firefox, on a phone or on Windows. Email, PostHog and the captcha have run on one website each with a real account, and Google Search Console only against a stand-in.
- **Something wrong?** [Open an issue](https://github.com/wibletworks/wiblet/issues). If it’s about security, [report it in private](SECURITY.md).

## The admin on a server

The live website, the admin and a draft website run from this repository, with Docker:

```sh
git clone https://github.com/wibletworks/wiblet.git
```

[Deploying a website](docs/deploying.md) says what to put in its settings and how to start it. [On Coolify](docs/coolify.md) does the same there.

## Work on Wiblet itself

In this folder:

```sh
npm install
npm run dev
```

Then open the admin at <http://localhost:4700> and the website at <http://localhost:4800>. That’s Wiblet’s own docs website. Home shows the words that its code starts with. Visitors to a live website would only see it once you publish it in the admin.

To try a website of your own with the Wiblet that’s in this folder, make one with `npx wiblet init ~/Developer/my-website`. It gets its own copy as two files, and `npx wiblet update ~/Developer/my-website` gives it a newer one.

[CONTRIBUTING.md](CONTRIBUTING.md) says how to help.

### On npm

| Package | What’s in it | Licence |
| --- | --- | --- |
| `@wibletworks/wiblet` | The framework, the template and the guides | MIT |
| `@wibletworks/admin` | The admin for a developer’s own computer, with its source | AGPL-3.0-only |
| `create-wiblet` | The questions, and the same template | MIT |

This makes them as files in `release`, all with the version you give, and says how to publish them. It publishes nothing itself. Before that, the test makes a website with them, on this computer:

```sh
node --test test/create.test.ts
npm run release -- 0.1.1
```

A website’s `package.json` has `"wiblet": "npm:@wibletworks/wiblet@^0.1.1"`, so its code says `import { definePage } from 'wiblet'`, and `npx wiblet` works. npm doesn’t take `wiblet` itself as a name, because it’s too close to another package’s.

A version is for good. npm never takes the same number twice, so a fix is always a new one, for all three.

### The starter’s own repository

`wibletworks/wiblet-starter` has the same files, for anyone who would rather start from a repository. They’re made from `packages/wiblet/template` here, so never change them there. After publishing a version, fill a clone of it again, look at what changed, and commit and push that:

```sh
npm run starter -- ../wiblet-starter 0.1.1
```

## Guides

They’re easier to read at [wibletworks.com](https://wibletworks.com), which is made with Wiblet. These are the files:

- [Getting started](docs/getting-started.md)
- [Using the admin](docs/using-the-admin.md)
- [Signing in](docs/signing-in.md)
- [Sign-in providers](docs/sign-in-providers.md)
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
