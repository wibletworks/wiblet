# Documentation site

Shows the guides in this repository as one searchable site, on your own computer. It is for reading, and nothing in it publishes to the web. The guides themselves stay where they are, beside the code: this folder only says which is for whom and how they look.

## Read the guides

You need Node 24 and nothing else: no Docker, database or running Wiblet. The first run installs about 280 MB of packages into `tools/docs-site/`, so it needs a network and takes a few minutes. In a terminal, in a copy of this repository:

```sh
node tools/docs-site/start.mts   # then open http://127.0.0.1:4330/
```

After the first time it needs no network. It builds the site from the guides as they are in this copy, which takes under a minute, and opens it in your browser. Stop it with Ctrl+C. It uses pnpm if you have it, and otherwise gets it through `npx`. If you have installed Wiblet’s own packages too, `pnpm local:docs` is the same command.

- **Search:** press `/`, or Ctrl+K or ⌘K. Try a task, a word on your screen or an error message. It shows the best 30 and says how many there are. Results from the part you are in come first, and otherwise those for using Wiblet. Plans and records for maintainers are left out unless you tick the box, because many describe what doesn’t exist yet. In Maintain Wiblet it is ticked already. A result marked **Offline preview** explains a public example, contract or local check, not a feature you can use on a running site. Use and Build previews remain searchable without the box. A preview for maintainers stays with their records and requires the same search choice. Up and down move through the results, and Escape closes it.
- **After you change a guide:** stop it and run it again. It has no live reload.
- **Another port:** `DOCS_PORT=4400 node tools/docs-site/start.mts`. 4330 is this site’s own: Wiblet uses 4320 for an installation’s Workbench, 4340 for the local example’s, 4310 and 4311 for the admin’s own example, 4321 and 4322 for its previews and test sites, 4323 and 4324 for two more stages, and 4328 for whole copies.
- **Only build it,** into `tools/docs-site/dist/`: add `--build-only`. **Without opening a browser:** add `--no-open`.

| It says | Do this |
| --- | --- |
| `Another program has port 4330` | These guides may be open already: look there first. Otherwise use another port |
| `The packages for this site couldn’t be installed` | Read the reason above it. The first time needs a network |
| `… links to …, which isn't there` | A guide names a file that was moved or removed. Correct the link in that guide |
| `Docusaurus found broken links` or `broken anchors` | A guide links to a page or heading that isn’t there. The list says which. Changing a heading changes its address |
| `Docusaurus found duplicate routes` | Two guides have one address in `guides.ts` |
| `… is HTML, which isn't shown`, or `… is a picture from another server` | Put a `<placeholder>` in backticks, write the rest as Markdown, and keep pictures in this repository. Comments are left out |
| `ERR_PNPM_OUTDATED_LOCKFILE` | Someone changed `package.json` here without its lockfile. In this folder, run `pnpm install --ignore-scripts` and commit both |

## Who sees what

| Part | For | From |
| --- | --- | --- |
| Start | Everyone | [`docs/README.md`](../../docs/README.md) |
| Use Wiblet | People who look after content, and whoever sets it up | The user guide, its list of messages, and the setup guide |
| Build a site | Developers | The example project, the server, the admin, publishing and storage |
| Connect an agent | People connecting a program, and the program | The MCP guide, with links to the parts of other guides it needs |
| Maintain Wiblet | People working on Wiblet | The rules, plan, specification, drafts, decisions and evidence |

Everyone can open every part. This isn’t access control, and there is nothing private in the repository to control. Plans say so at the top of the page. Offline previews have a different note, and are named as previews in the menu and search results.

**A new guide appears by itself** under Maintain Wiblet, as soon as it is a `.md` file in `docs/`, `apps/`, `internal/`, `packages/`, `tools/` or one of the two examples in `projects/`. A site of someone’s own there is left out. The two built-in Forms guides, `plugins/forms/guides/use.md` and `plugins/forms/guides/build.md`, are an explicit exception when present. They must be regular files in real directories, not symbolic links to another package. No other installed plugin’s guides are included. To put a guide somewhere better, add a line to [`guides.ts`](guides.ts). Lines there are in reading order. A guide’s address is set there too, so moving the file doesn’t change it. The catalogue places the built-in Forms walkthrough, Resend notices and the off-only plugin store under Use. The Forms developer guide, project enquiry dashboard, form declaration, plugin declarations and admin-page registration, build contract, provider registry and Resend API are under Build. The host’s notification admission exercise belongs in Offline previews under Maintain, apart from the plans. Each is an offline preview only when its file is present. Keep the preview marking until the running feature has been integrated and verified; unimplemented architecture remains a plan for maintainers. `CLAUDE.md` is left out because it only points at two others.

## How it works

| File | What it does |
| --- | --- |
| [`guides.ts`](guides.ts) | Finds the guides and gives each a reader, an address and a name in the menu |
| [`sidebars.ts`](sidebars.ts) | The menus |
| [`links.ts`](links.ts) | Sends a link to a source file to GitHub’s `main`, and stops the build at one to nothing, at raw HTML and at pictures from other servers |
| [`search-index.ts`](search-index.ts) | Writes `search.json` from the finished pages, one entry for each heading, with what is bold under it and whether it is an offline preview |
| [`src/search.ts`](src/search.ts) | Finds and orders results, in the browser |
| [`src/theme/`](src/theme) | The search box, the notes above plans and offline previews, and the page for an address without one |
| [`src/Worker.tsx`](src/Worker.tsx) | The worker at the start of each part and on that page. One to a page, and only there |
| [`docusaurus.config.ts`](docusaurus.config.ts) | Puts it together. The logo, the tab’s icon and the workers are [The Wiblet Works’ own](../../apps/admin/src/brand/NOTICE.md), which the software licence doesn’t cover |
| [`start.mts`](start.mts) | Installs, builds, then serves the files to this computer only |

A `.md` file is read as plain Markdown, never as MDX, so nothing in a guide runs. The server sends a policy that makes the browser refuse scripts, styles, fonts, pictures and requests from anywhere else, and Docusaurus’s check for a newer version is off. A link you follow to another site is the only thing that leaves.

**Search is our own, about 100 lines,** because Docusaurus’s is an online service and the offline ones are other people’s plugins with their own index formats. Exact screen messages matter most here, and plans must stay apart from what works. It reads every section on each key press, which takes a few milliseconds for these guides. Look at a library again if that becomes noticeable.

### Why it has its own install

Docusaurus brings about 1,100 packages, ten times what Wiblet’s own lockfile lists. Wiblet never imports or ships them, so they have their own [lockfile](pnpm-lock.yaml) here. `pnpm install` at the root, the container image and the other checks don’t download them. The command starts with Node because pnpm installs the root’s packages before it runs a script there. As everywhere in this repository, no package’s install script runs.

`pnpm audit` lists known faults in some of them: 24 on 24 December 2026, three marked critical. They are in Docusaurus’s development server, which nothing here starts, and in tools that read only these guides while building. Docusaurus 3.10.2 is the newest and asks for those versions. None is in `dist/`’s pages. Don’t run `docusaurus start`, and look again when Docusaurus is updated.

There is no `"type": "module"` in `package.json`, because the files Docusaurus generates here aren’t modules and the build then fails with `require.resolveWeak is not a function`.

## Test it

```sh
node tools/docs-site/start.mts --build-only
pnpm --dir tools/docs-site typecheck
pnpm --dir tools/docs-site test           # places, links, search on the built guides, and the server
pnpm --dir tools/docs-site test:browser   # the built site, with WIBLET_PLAYWRIGHT set as for the admin
```

`test:browser` opens every guide at computer and phone width, and checks that none is wider than the screen and that nothing is requested from anywhere else. On five pages it checks that text has a contrast of at least 4.5 in both colour schemes. It also checks that search, the menu and the way past it work by keyboard. The keyboard check uses two invented words for the empty result. A real word can start matching a new guide through its stem, which correctly gives a partial result instead. Set `WIBLET_PICTURES` to a folder to keep pictures. After following a link, a check waits for the new page’s heading: Docusaurus changes the address first, and shows the old page until the next one has loaded.

## Not done

- **It isn’t the manual inside Wiblet.** That needs a place in the admin, Help links from each screen, guides from installed plugins and the site itself, and access checks. [What this shows about the choice of reader](../../docs/architecture/20a-installation-docs.md#what-the-first-documentation-site-shows).
- One version, the one in this copy, and one language.
- No reference is generated from schemas. The HTTP and MCP contracts are written by hand in their guides.
- A result opens its section, not the row of a table in it.
- Nobody unfamiliar has used it. On a Mac it was started once, with Node 26. It hasn’t been tried with a screen reader or in Safari or Firefox.
- A web address, hosting and a public build are the owner’s decision, and there is nothing here for them.
