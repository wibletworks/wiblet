# Building a site: React pages, the starter, and what `check` finds

Written 25/12/2026. "Tested" means a check ran. "Believed" means it did not.

## Goal and the owner's decisions

Make it easy for a developer, or their coding agent, to build a Wiblet site. The order, which the owner approved ("Yes, go in that order"): this round, then the Bridge, then the plugin kit. **Plugins are not part of this work.**

- React with TypeScript for sites, **and the plain way stays and is documented** (the owner: "Yes to all four").
- "I want to be able to write that in the pages code and have wiblet detect it etc, not have to declare it multiple times."
- "The developer builds the site as normal, without any knowledge of the bridge." So the starter, the guide and every message say nothing of it. Checked by searching: they don't.
- Nothing is published to a package registry or the web, and no licence is chosen, without the owner.
- Also binding: one outcome for each commit, documentation with every change, no regression coverage lost, no new folder in `projects/` (the starter is in `starter/site`), only invented content in the repository, no new package without a good reason in the pull request.

## State

| Piece | Pull request | Branch and head | State |
| --- | --- | --- | --- |
| Keep a private site's folder out of Git | #71 | | Merged |
| The silent mistake finder, **Worth a look** | #82 | | Merged |
| React pages, starter, typed fields, preview views, clearer messages, collections in React | #83, draft, base `main` | `build/react-pages`, `d54b2be8`, 6 commits on #88's head `096d4ea4` | Reviewed five times, findings mended. Tested: all 834 server tests on the same commits, joined with #88 just before its last join with main. All of GitHub's checks passed on this head |
| Eight faults in the project check | #94, draft, base `main` | `build/check-gaps`, `417abc0`, 5 commits on #83 | **Not reviewed.** [Its checks](status.md) |

`build/starter` is the same as `build/react-pages` and can be deleted after #83. Nothing is only on a disk.

## Next steps

1. #88 is in, as #83 has it.
2. #83: move it onto `main` (`git rebase --onto origin/main 096d4ea4`). It clashes with #95 in `docs/README.md` and `tools/docs-site/guides.ts`: keep the lines of both. When every check is green, mark it ready and merge with a **merge commit**.
3. If #93 (make what the code asks for) is in first: joining is clean (tested, no conflicts). Then take out "Nobody can add a picture field in the admin yet, so its place stays empty for now" in `docs/react-pages.md`, because #93 lets them. Try its button with `collection('work')` in React. Believed to work, as `parts.collections` has the same shape as the plain way; not run.
4. #94: have it reviewed by someone who didn't write it, run `pnpm test:server`, merge after #83.
5. After #87 (the wall in the browser): run one React site through `apps/server/browser/site-code.check.ts`. Believed to work, because the module needs no document, network or `eval` to draw. #87 and #83 share only two documents, `apps/server/README.md` and `docs/architecture/07c-compiler.md`; keep both sentences.
6. Then the round is done. What is left out on purpose is under **Not in this round**.

## Design in short

Full versions: `docs/react-pages.md` (the one guide, "Build a site"), `docs/architecture/01e-pages-in-react.md`, `docs/architecture/21b-building-a-site.md` (what got in the way, and the order).

- **The contract didn't change.** A template is one module with `parts`, `pages` and `render`, and `render` gives `{ html, occurrences }` in one go. React is inside that, so releases, the editor and the walls can't tell. A plain project gets the same code byte for byte.
- **`apps/server/src/react/`**: `bundle.ts` is an esbuild plugin that gives a `.tsx`/`.jsx` template `wiblet` and React. `wiblet.ts` has `site()`, `page`, `template`, `entryPages`; `fields.ts` the fields; `entries.ts` entries and `collection()`; `now.ts` the drawing that is going on.
- **How fields are found:** when the template loads, each page is drawn with its layout: empty, with stand-in entries, and once for each option. Every field that is *asked for* is noted. So the rule for developers is that of hooks: ask at the top of a component.
- **What no drawing came to** is found in the bundled code by `neverAsked`. A page's own field stops the check. A field asked of an entry is only **Worth a look**, because another object can have a method with that name.
- **On a live page nothing stops** for a field that Wiblet didn't find: it draws the first words, unmarked, and notes it in `leftOut`, which only the check reads.
- **Collections made in the admin:** `useEntries(works)`, `entryPages('/work', Work, { of: works, address? })`. What is asked of stand-ins becomes `parts.collections`, and that is all a release holds of an entry. Never hand `render` more than that: a page that loops over all fields would then let out an owner's private one.
- **`apps/server/src/types.ts`** writes `wiblet-env.d.ts` from `wiblet.json` (only over a regular, single-link file it wrote itself) and runs full TypeScript only on the explicit trusted-local developer path in `wiblet check`. The default returns before resolving a TypeScript compiler or inspecting a configuration for it. TypeScript's own configuration and module resolution are outside the compiler file guard; never opt in from an import, update, preview, agent or server.
- **`apps/server/src/worth.ts`** draws pages with and without each thing that people write. A site that is right has to stay out of the list.
- **Behind the wall:** `checking.ts`, `worth.ts` and the template run in a separate process that can read no project file. They use `p.trace.sources` for lines.

**Dropped, and why:** `react-dom/server.browser` (wants `MessageChannel`) and `react-dom/server` (wants Node); two renderers in the module (twice the size); refusing a field that no page uses (correct code was refused); `wiblet init` (a container can only read `projects/`, and `cp` works everywhere); types kept by hand.

## Traps

- **Every commit needs `Docs:` and `Checks:` trailers** in its last paragraph. Try `python3 tools/check_docs.py <base>`.
- **Database tests in one checkout run one at a time** (`--test-concurrency=1`). Don't change the checkout while they run. `pnpm test:server` takes about 22 minutes. Use `git worktree` for more.
- Test files get a template with `templateOf` from `apps/server/test/template-kit.ts`, because the server never loads one.
- A trace names the whole module on each line. Never write `error.stack` out for each field: it ran a small computer out of memory. Use the lazy getter `place()`.
- An update of React or of `src/react/` is a new page design for every site in React. Installed releases keep theirs.
- `git config rerere.enabled true` helps, because the same conflicts come back at each join.

## Known faults and open questions

- **For the owner:** ordinary `check` and all container checks say "Not checked: types". A developer may run the [trusted local check](../react-pages.md#4-check-it) on a known project, but it can read files beyond that project, so full sandboxed TypeScript remains open.
- For the next agent: an update that changes only the starter reaches nobody. A site is a copy, and gets nothing from later starters.
- For the next agent: "No who mended it yet" reads badly when a field's label is a phrase.
- For the next agent: `choice.value === 'Label'` is never true and says nothing. The guide warns of it.
- For the next agent: the check of what the published site refuses is `refused` in `apps/server/src/embedded.ts` (#94). When forms or films can be on a page, change it with the policy in `apps/site/src/serve.ts`.
- What trial sites asked of a compiler, still open: the clock is caught only by accident, so "the next open day" would stay as it was on the day of a release; `render` can't wait for anything, so live parts need one obvious way to write them; a live part needs something to show in the editor before anything is published.

## Not in this round

`useState`, `onClick`, `async` components, `'use client'` and packages from npm: each is refused with its line and wait for the Bridge. `wiblet pack`, `init`, `inspect`, machine-readable output, a published package, and plugins.

## Not tried or not proven

- How the starter looks in a browser, on a phone or with a screen reader.
- A Mac or Windows. Import of a React site in Docker: `check` was tested in the image with no network, import only with Node.
- A person who is new to it. An agent that had never seen Wiblet built a site from the guide: it read 5,700 words before its first check (16,100 with the old guides), one check failed before one passed, and five of its six deliberate mistakes were named with a line (none before). About 50 of its 149 lines weren't about the site (100 of 148 before).
- An editor's completion of field names in a real program. TypeScript itself was tested.
