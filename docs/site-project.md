# A site project in a repository of its own

For whoever starts a site, and for whoever changes how Wiblet takes one. The developer clones an empty project, works on it with nothing of Wiblet beside it, and pushes it. Wiblet brings it in from there.

**Not public yet.** The empty project is [`starter/blank`](../starter/blank) in this repository. Neither its own repository nor the `wiblet` package that it installs is published, so `npm install` stops with `404`. [How to try both](../tools/site-package/README.md) needs a copy of this repository. Until then, [make a site with `wiblet new`](agents.md#from-a-new-site-to-a-test-site), in a copy of Wiblet.

## For a developer

Node 22.15 or newer and Git 2.28 or newer, and nothing else: no Docker, no database and no copy of Wiblet.

```sh
git clone <the empty project> lighthouse
cd lighthouse
rm -rf .git && git init -b main   # a history of your own
npm install
npm run dev     # the preview. It follows each save
npm run check   # what is wrong, with its line and how to mend it
```

**The project has its own guides,** in [`docs/`](../starter/blank/docs/README.md): from the first page to the import. They are the only place where writing pages is explained, and Wiblet’s own guides lead there. So nobody has to keep two in step, and whoever has only the clone has them all. `apps/server/test/site-guides.test.ts` runs every example in them, holds their tables against the code, and brings about each message that stops an import or is worth a look. A coding agent begins with [`AGENTS.md`](../starter/blank/AGENTS.md). For a site with more in it, look at [`starter/site`](../starter/site) and [its guide](react-pages.md).

### Its name and ID

The empty project has the name `My site` and no ID. **The first `npm run dev` or `npm run check` writes both into `wiblet.json`,** from the folder’s name: `lighthouse-studio` becomes “Lighthouse studio”. The ID also becomes the `name` in `package.json`, so commit both files. To choose the name, run `npm run name -- "Lighthouse & Sons"` before.

- **A site that Wiblet made has both already,** from **Start a new site** or `wiblet new`: the folder is a copy of the same project, with its name, its ID and a Git repository with one commit. So nobody names it or runs `git init` again. [What its developer types](../starter/blank/docs/1-start.md#if-wiblet-made-the-folder).
- Both can still be changed by hand until the site is in a Wiblet. From then on **the ID is for good.** It is how an update knows that this is the same site.
- If the name has no letters from a to z, or says nothing of the site, such as “My site”, the folder’s name counts. If that says nothing either, such as `my-site`, the ID is `site-` and six characters by chance, so that two sites hardly ever share one.
- **An import never makes one up.** It stops, and gives the line to add: `"id": "lighthouse"`. Otherwise the next commit would be another site. For a site from Git, that line comes from the site’s name, or by chance if the name gives none, and never from a folder’s name.

## What a repository has to look like

Both sides keep to this: the developer package when it checks, and Wiblet when it takes the site.

| | |
| --- | --- |
| Where | `wiblet.json` at the top of the repository, or in one folder of it. The site is that folder and nothing outside it |
| `wiblet.json` | `format`, `id`, `name` and `template`, and [the other keys](reference/project-files.md#wibletjson) if the site has use for them. Any key that isn’t there is refused |
| The files | Whatever the template imports, pictures and fonts. Real files: a link to another file, a submodule and Git LFS aren’t followed |
| Nothing built | Wiblet compiles the pages itself. It installs nothing and runs no script, so `node_modules`, `dist` and lock files count for nothing |
| Not part of the site | `README.md`, `AGENTS.md`, `tsconfig.json` and anything else that no page uses. Of `package.json` Wiblet reads [one version](#which-wiblet-it-was-made-with) and nothing more |
| Only `react` and `wiblet` | from outside the folder. Both come with Wiblet. A template can use no other package |

## After the import

What people write in Wiblet stays there, and never goes back into the repository. When the developer pushes more, an owner chooses **Settings → Source → Look for changes**, or someone runs [`wiblet pull`](reference/commands.md#wiblet-pull-code) or [`wiblet update`](setup.md#update-a-site). It says what would change, and does it on their yes. What a field starts with in the code no longer counts by then, because those words belong to its editors.

## Which Wiblet it was made with

**The project says it once,** as the version of `wiblet` in its `package.json`. That is what its preview and check run with. Wiblet reads the same line. If the first two numbers differ, `check`, `import` and `update` say so in one sentence:

> This project was made with Wiblet 0.3, and this is 0.2, which is older. If something in it isn’t known here, bring Wiblet up to date first.

It never stops anything by itself. What an older Wiblet doesn’t know is refused with its line, as ever, and the sentence comes with it. An exact version, a range or the address of a release’s file all work. Without a `package.json`, or with `latest`, nothing is said.

Wiblet’s own version is in the [`package.json`](../package.json) at the top of this repository. Raise the second number when a project can use something that the version before doesn’t know, and the one in `starter/blank/package.json` with it.

## Licence

`starter/blank` is under [the MIT licence](../starter/blank/LICENSE), its guides too. The `wiblet` package is Wiblet’s own code, under the AGPL-3.0-only. It is in `node_modules`, which nobody commits. What it builds into your site is under the MIT licence too, so [your site’s code is yours](architecture/33-licensing.md#what-a-sites-developer-gets).
