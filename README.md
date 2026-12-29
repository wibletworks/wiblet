# Wiblet

A website builder on management rails. You build the website in React. People and agents run its content from Wiblet, and the website stays up on its own.

This is a fresh start, built one usable piece at a time. So far: pages, collections and media, edited in the admin or by an agent, and published to a separate website.

## Run it

You need Node 24 or newer.

```sh
npm install
npm run dev
```

Then open the admin at <http://localhost:4700> and the website at <http://localhost:4800>. Home isn’t there until you publish it in the admin.

`npm run build:site` makes the live website, one folder that runs on its own. [Go live](docs/building-a-website.md#go-live) says how to run it on a server.

## Guides

- [Using the admin](docs/using-the-admin.md)
- [Building a website](docs/building-a-website.md)
- [Connecting an agent](docs/connecting-an-agent.md)

The website in `sites/docs` shows the same guides.

## What’s where

| Folder | What it holds |
| --- | --- |
| `packages/wiblet` | What a website imports: fields, pages, collections, and the server and build that run it |
| `apps/admin` | The admin: its operations, web server, MCP server and screens |
| `sites/docs` | Wiblet’s own docs website, the first one built on Wiblet |
| `docs` | The guides |
| `test` | The tests. Run them with `npm test` and `npm run typecheck` |

[SPEC.md](SPEC.md) is the plan, on one page. [AGENTS.md](AGENTS.md) is how to work on the code.

## Licence

Copyright © 2026 Jayden Nawotka. Wiblet has two parts, and **a website that you make with it is yours**.

- **The framework** is under the [MIT licence](packages/wiblet/LICENSE). That’s what ends up inside a website: `packages/wiblet`, the website in `sites/docs` that you can copy from, and the guides in `docs`.
- **The platform** is everything else, the admin included. It’s under the [GNU Affero General Public License, version 3 only](LICENSE). If you change it and let people use it over a network, you have to offer them your changes.

The Wiblet name and marks (`mark.svg`) aren’t covered by either.
