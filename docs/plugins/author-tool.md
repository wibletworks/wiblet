# Make your own plugin with one command

`wiblet-plugin` makes a small plugin with your names in it, says whether it is right, draws its admin pages with made-up entries, and keeps the exact files of a version for review. It works on your own computer and reaches no network.

**It enables nothing.** It can’t install, sign, publish, allow or switch on a plugin, and no site reads its output by itself. The package is private, so today you build it from a checkout. Use invented names and data.

## Get the command

You need Node 24, npm 11, and a checkout with its [workspace installed](../../CONTRIBUTING.md#run-the-checks). Run this from the root of the repository, in one POSIX shell.

```sh
out=$(mktemp -d)
node tools/plugin-author/build.mjs "$out/made"
(cd "$out" && npm pack --offline ./made)
mkdir "$out/author" && cd "$out/author"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm install --offline --ignore-scripts --no-audit --no-fund ../wiblet-plugin-author-0.1.0.tgz
```

From here on nothing uses the checkout. Copy the author folder and the archive to where you want to keep them.

## Make one, look at it, keep it

```sh
npx --no-install wiblet-plugin new guest-notes --publisher sample
npx --no-install wiblet-plugin check guest-notes
npx --no-install wiblet-plugin preview guest-notes
npx --no-install wiblet-plugin keep guest-notes
```

1. **`new`** makes the folder and never replaces one. The ID is the folder’s name unless you give `--id`, and `--name` sets the name that people see.
2. **`check`** ends with status 0 when everything is right. Otherwise it names the file, what is wrong and what to do, and ends with status 1. It writes nothing. `--json` gives the same answer to a script or a coding agent.
3. **`preview`** writes `preview.html`. Open it in a browser. The pages are drawn by the Workbench’s own code, not a copy. At the foot of the sidebar, choose who is looking (**May read**, **May read and move**, **May do nothing**) and how the list is (**Full**, **Empty**, **Still reading**, **Can’t be read**). On a phone or in a narrow window they are in **Menu**. A move is forgotten when you load the page again.
4. **`keep`** copies the exact files of this version to `kept/`, with what a reviewer needs. Commit that folder, and send it whole.

## What is in the folder

| File | What it is |
| --- | --- |
| `package/` | The plugin itself: `plugin.json`, `admin.json` and two guides. Every byte in it counts towards the digest. See [Plugin declarations](declarations.md) |
| `pages.json` | The plugin’s own admin pages, and under `exports` the operations that a site’s developer may use. The command adds the version and the pin |
| `site-view.json` | An example of what a site’s developer writes to show the same entries in their own way. It belongs in the site’s project, not in the plugin |
| `kept/<version>/` | The package as it was, `review.json` with its pin, `registration.json`, the candidate lock `wiblet.plugins.json`, and the input types and validator |
| `preview.html` | Made again by each `preview`. Git ignores it |

`pages.json` and `site-view.json` are optional. A plugin that only provides email has no pages.

## Pages

A page has `version` 1, an `id`, a `title`, `right` `read`, the `read` operation that lists, and its `blocks`: at most one `heading` and one `text`, then one `table` or `list` with a `size` from 1 to 30. `move` names the operation that changes a state. There is no HTML, style or script, because [Wiblet draws the page](admin-pages.md).

- The plugin’s pages have IDs such as `guest-notes.entries`, and the site’s have `site.guest-notes.queue`.
- This kit shows one column, `form`. The state is always beside it. Names, addresses and messages from visitors stay private.
- A site can use only what `exports` names. In the example it can list entries and can’t move them.

## Change it, and raise the version

Edit the files under `package/`, then run `check`. Once a version is kept, `check` refuses other files under the same number, and `keep` refuses other pages under it. Raise `version` in `package/plugin.json` and keep the new one beside the old. A plugin never changes its publisher.

The command works out the pin of each kept version again from its files. When someone edited a kept version it says so and stops. Restore that folder from source control.

## People and agents

`check` lists the operations that an owner could allow. **It is one list for people and agents,** because an agent can be allowed whatever a person can, by the same rights. The list allows nothing. An owner decides for each stage, and Wiblet’s server checks every request. What visitors send isn’t in it. Setting a note, exporting and deleting are named too, but this kit has no public description of them yet.

A coding agent can run every command here. For it, `check --json` has `ok`, `state` (always `off`), `pin`, `kept`, `pages`, `operations` and `notDescribed`. After a no it has `ok`, `state`, `where`, `problem` and `fix`.

## When it says no

| It says | Do this |
| --- | --- |
| The declaration isn’t right at “…” | Go to that part of `plugin.json`. The next line says what it needs |
| This kit reads admin.json in one exact form | Use the line it gives you. The order and the spaces matter |
| A package can’t hold a file with this name | Move notes, `.DS_Store` and other hidden files out of `package/` |
| This command checks one package by itself | Use `planProject` from [the plugin kit](../../tools/plugin-sdk/README.md#plan-a-local-project-and-compare-discovery) with all the packages that it needs |
| This kept version isn’t what was kept | Restore it. Don’t correct it by hand |
| Another file has this name | You have a `preview.html` of your own. Move it |

## What comes next

Give the whole folder to whoever reviews the plugin. They check the files, the digest and both guides against a source they trust. A digest shows that files are the same. It doesn’t show who wrote them or that they are safe. [Build a plugin](build-a-plugin.md#7-hand-off-an-immutable-version) has the steps after that and what isn’t built yet.

## For maintainers

[`tools/plugin-author`](../../tools/plugin-author/README.md) puts the unchanged [plugin kit](author-kit.md) under `kit/` and adds the command. **The kit alone decides what is right.** [`hints.mjs`](../../tools/plugin-author/hints.mjs) is asked only after a refusal, so a mistake there can make a message vaguer and never lets anything through. When the kit’s rules change, change the hints and the table above.

- The preview bundles [`PluginPage.tsx`](../../apps/admin/src/ui/PluginPage.tsx) and [`plugin-pages.ts`](../../apps/admin/src/plugin-pages.ts). It leaves out the brand’s drawings, because [they can’t be handed on](../../NOTICE.md). The page’s policy lets only that one script run and lets it fetch nothing.
- No file of a package is imported or run. Links are refused, because what they lead to can change. Every write goes to a new name inside the workspace first, so a link in someone else’s folder can’t lead it to another file.
- The kit keeps its number, 0.4.0, and its files. This package has its own, 0.1.0. Raise it when its files change.

```sh
node --test tools/plugin-author/author.test.mjs
WIBLET_PLAYWRIGHT=/path/to/tools node --test tools/plugin-author/preview.check.mjs
```

The first packs the command, installs it in an empty project and tries what is right and what is refused. The second opens a preview in Chromium, in Day and Ink, at 1280, 640, 390 and 320 pixels. Nobody has tried a screen reader, Safari, Firefox or Windows.

GitHub runs both, and the kit’s own tests, in [Plugin author tools](../../.github/workflows/plugin-author.yml) when a pull request changes the command, the kit, the declarations or the admin. It isn’t a required check, so look at it before a merge.
