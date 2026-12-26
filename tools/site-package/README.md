# The developer package and the empty project

Makes the `wiblet` package that [a site project](../../docs/site-project.md) installs, and copies the empty project out. **Neither command publishes anything.**

```sh
pnpm site-package [folder]                      # makes wiblet-<version>.tgz, in .wiblet-local/package unless you name a folder
pnpm site-project <new folder> [where npm finds wiblet]   # copies starter/blank there
pnpm test:site-project                          # the whole way, from a clone to an update. Needs Docker and the npm registry
```

To try it before anything is published, name the file that the first command printed:

```sh
pnpm site-package /tmp/wiblet
pnpm site-project ~/lighthouse file:/tmp/wiblet/wiblet-0.1.0.tgz
cd ~/lighthouse && npm install && npm run dev
```

## What is in the package

| | |
| --- | --- |
| `lib/start.js` | `wiblet preview`, `check` and `name`. It looks at the version of Node first |
| `lib/cli.js`, `lib/bundle-inside.js`, `lib/inside.js` | The same code as `pnpm wiblet preview` and `check`. The second puts a site’s code together and the third runs it, each in a program of its own that [can reach nothing else](../../apps/server/README.md). `packages.ts` says which folders the second may read |
| `lib/react/` | What `wiblet` and JSX are in a page. Pages are compiled with it, and an editor reads its types |
| `tsconfig.json` | What a project’s own one extends: [`apps/server/site.json`](../../apps/server/site.json), with its paths moved |

It is about 330 kB. With what it needs, a project’s `node_modules` is about 60 MB, nearly all of it TypeScript. `build.mts` stops if anything else gets in, such as the database, or if a file that it changes no longer reads as it did.

## Why a package

A developer has to get a preview, a check and types without Wiblet’s repository. Tried or weighed on 25 December 2026:

| Way | For | Against |
| --- | --- | --- |
| **An npm package,** chosen | What every React project does. One download. The version is pinned in `package.json`, and an editor finds the types by itself | Someone has to put it on a release for each version |
| The Docker image | It is there already | 1 GB, no types for an editor, no TypeScript, and Docker is one thing more to install. It stays for people who run Wiblet |
| A script that fetches this repository at a commit | Nothing to publish | Git, pnpm and Wiblet’s whole install for a preview, and a script of our own in each site to look after |
| The package as a file in the project | Nothing to publish, works offline | AGPL code in everyone’s repository, and a binary file in its history |

**It checks types without being asked,** other than `pnpm wiblet check`. TypeScript can read files outside a project and quote them, so Wiblet runs it only where a developer lets it. Whoever ran `npm install` in a folder has let it run what it likes already. So don’t do that with a project you don’t trust. A folder that this very copy isn’t installed in gets no type check from it, even if there is a link there that says so. That is also so where a workspace or a store keeps the package outside the project: `npx tsc -p .` finds the same.

The types of React come inside the package. pnpm keeps a package’s own dependencies out of a project’s sight, and an editor wouldn’t find them there.

## To publish it

**Not done yet.** The owner said yes on 26 December 2026, once this is in `main`. It takes these steps, in this order. **The package goes first:** the project asks for it, so without it `npm install` stops for everyone who has the project.

1. **What is in it.** Hold [the list of its parts and their licences](../../docs/architecture/33-licensing.md#the-package-for-a-sites-developer) against the new file.
2. **The package.** Build it from a clean copy of the commit that the tag is on, so that it names that commit. A release on GitHub in this repository, with the tag `v0.1.0` and the file `wiblet-0.1.0.tgz` attached. That is the address in [`starter/blank/package.json`](../../starter/blank/package.json), so nothing else has to change, and no account elsewhere is needed.
3. **The project.** `pnpm site-project <folder>`, pushed to a new public repository. Mark it as a template on GitHub, so that **Use this template** works beside `git clone`.
4. Take “not public yet” out of [the guide](../../docs/site-project.md), [the list of guides](../../docs/README.md) and [the setup guide](../../docs/setup.md#choose-your-site), and put the repository’s address there. In `starter/blank` it is one paragraph each in [`README.md`](../../starter/blank/README.md) and [`docs/1-start.md`](../../starter/blank/docs/1-start.md), which begins with **Not yet**: take out the whole line. Take **Not done yet** out of this page, and the item about it out of [the notes on the guides](../../docs/handover/docs.md). Then copy the project out again.

For each later version: raise the version in the root `package.json` and in the address in `starter/blank/package.json`, make the release, then copy the project out again.

**Only files on a list go out,** in `copy-out.mts` for the project and in `build.mts` for the package, for the two packages inside it too. A new file needs its place there. The test says so for `starter/blank`. Whatever else lies in those folders, such as a key of yours, stays, and a link stops it. So does an ID in `starter/blank/wiblet.json`.

**The project names an address and not just `wiblet`, on purpose.** Nobody had the name `wiblet` on npm on 25 December 2026. Until the owner has it, someone else could take it, and whoever installs a project that asks npm for it would run their code. Only this repository’s owner can put a file on its releases. If the package goes to npm one day, take the name first, then change the project.

## What was tried

- Linux, with Node 22.15, 24 and 26, npm 10 and pnpm 10. `alone.test.mts` runs in CI with Node 24.
- An agent that had never seen Wiblet, with only the project to read, on 25 December 2026. It built a site of seven pages with a collection. Its check failed three times before the first clean one, and what it stumbled over is mended in the project’s guide and in two messages. The site went into an empty Docker installation as it was.
- Not tried: a Mac, Windows, Yarn and Bun. Nothing in it is made for one system, and TypeScript brings a program for each. What compiles a site is WebAssembly, the same everywhere.
