# The pull requests, and what each is for

**Claude and ChatGPT both work here since 25/12/2026.** Claude’s part is just below, and ChatGPT’s is at the end. What was open when the work was first handed over is [further down](#at-the-handover--25122026-1032-utc). If something is merged or has a newer commit by now, GitHub is right.

## Claude’s work

This names the larger pieces and where to read about them, not their state: [the list on GitHub](https://github.com/wibletworks/wiblet/pulls?q=is%3Apr) says which are in `main`, and each pull request has its own checks and readings.

| Work | Pull requests |
| --- | --- |
| The brand in the admin and on the guides’ site | 116, 118, 120 and 142 |
| [An empty project for a site](../site-project.md) in a repository of its own, with its guides | 119 |
| An agent hears that a collection is out of its reach, and not that it is empty | 144 |
| The keyboard follows what was put away | 155, in place of 143 and 152 |
| Bringing in a site from Git, with SSH keys | 146, in place of 127, 131, 140 and 145 |
| The first launch, and **Settings → Source**: the screens, what they do, and the commands with their guides | 147, 148 and 149, in that order, after 146 |
| A sidebar that collapses to icons | 153, in place of 132, 141 and 150 |
| [Shared parts for plugins’ screens](../../apps/admin/plugin-parts.md) | 154, in place of 136 and 151 |
| [The guides](docs.md) | The last, once the others are in |
| Agents list the pages that a site’s own code makes | 139. It is a draft on purpose, and the tool isn’t offered: it waits for G3’s way of granting single tools to a key |
| Keys and passwords for plugins | 99. **Don’t merge it:** [what is left](g3.md#what-secrets-still-need) |

**A pull request with a higher number often replaces an older one.** `Documentation per commit` refuses a commit that joins two branches. So when `main` moves, the work goes on a new branch, with a new pull request that names the one it replaces.

ChatGPT has G3. Neither pushes to the other’s branches or merges the other’s pull requests.

### What is under the MIT licence

**The owner decided on 25/12/2026 and 26/12/2026 that two things are under the MIT licence, and the rest of the code stays AGPL-3.0-only:** the empty project for a site, and the files of Wiblet’s that are compiled into every site. So whoever makes a site owes nobody their code. The brand and other people’s work are [apart from both](../../NOTICE.md).

| | Files |
| --- | --- |
| The empty project | All of `starter/blank/` |
| Compiled into a site’s own code | `wiblet.ts`, `entries.ts`, `fields.ts`, `jsx-runtime.ts`, `now.ts`, `react.ts` and `words.ts` in `apps/server/src/react/` |
| Types that go with them | `contract.ts`, `collection.d.ts` and `files.d.ts` in the same folder |
| Beside a site’s code, in what a stage draws its pages with | `template.ts`, `site-design.ts` and `entry-design.ts` in `apps/server/src/releases/`, and `site.ts` and `entry-pages.ts` in `apps/admin/src/` |
| In a page, round a film | `internal/publishing/film-frame.ts` |

Not `bundle.ts` and `name.ts` in `apps/server/src/react/`: they put a site together and don’t end up in it.

**Whoever adds something that ends up in a site** gives it the first line `// SPDX-License-Identifier: MIT` and a place in the list in `docs/architecture/33-licensing.md`, and takes no code into it from a file under the AGPL. `apps/server/test/site-licence.test.ts` fails when a file is missing there. **It doesn’t catch words that new code prints straight into a page,** such as markup or styles from a file under the AGPL. Whoever writes such code puts them in a file of their own and marks it in the same way, as `film-frame.ts` is.

## At the handover · 25/12/2026, 10:32 UTC

Since then 91 and 93 were merged, SVG pictures went in as 103, documents as 108, a document or a film on a page as 109, and larger imports as 110. Those took the places of 80, 97, 98 and 96 below.

Taken from Git and GitHub at that time. [What each is for, and what comes after](README.md#the-big-update).

`main` was at `d954392`, before this page. The last to go in were 85 (Put away), 92 (references and the guide for coding agents), 88 (pages for any collection) and 95 (this handover).

**Reviewed, and to be merged as soon as every check was green,** in this order:

| Pull request | Commit | Checks | What it still needs |
| --- | --- | --- | --- |
| 91 What a visitor sends, taken once | `1c3ca84` | “Admin and server”, “Admin in Chromium” and “Journeys” running after it was moved onto `main`, the others passed | Green checks. The commit before it failed one test in “Admin in Chromium”, “where an entry has no page…” in `pages.check.ts`. 91 changes nothing in the admin, and the test passed elsewhere, so it was taken for chance and not proven |
| 93 Make what the code asks for | `232b500` | “Container path” on x86-64 is running again: GitHub had lost the connection while it built the image, before any test. The others passed | That check green |
| 96 A whole import in one copy | `4b4df87` | All eight passed on this head | [Review and rerun on the integrated changes](put-away-and-releases.md#next-steps) |
| 83 Pages in React, and the starter | `d54b2be` | All passed | Move it onto `main`: it clashes in `docs/README.md` and `tools/docs-site/guides.ts`, where the lines of both stay. Then green checks |

**Not ready:**

| Pull request | Commit | Checks | What it still needs |
| --- | --- | --- | --- |
| 94 Eight faults in the project check | `417abc0` | “Admin and server” running, the others passed | An independent review. It sits on 83 and has the same two clashes |
| 80 SVG pictures | `0fec536` | All 8 passed | **Don’t merge it on its green checks.** Its last fresh reading failed it: a small file with trick filters can still make a browser very slow. No code and no outside address got through any reading. [What is left](media.md#next-steps), then one more fresh reading |
| 97 Documents in Media | `1eb5508` | “Admin and server”, “Admin in Chromium” and “Journeys” running, the others passed, both container paths too. At `72a91ac` two browser checks failed, `pictures.check.ts` and `guide.check.ts`, and aren’t mended | [Those two](media.md#next-steps), then 91 and 80 first, and a fresh review of what was corrected |
| 87 The browser’s wall | `13dc8b1` | None, because it conflicts with `main` in 15 files | Moving it onto `main`, a browser run and a short second review of what was mended |
| 98 A document or a film on a page | `727101f` | “Types and storage” fails. “Documentation per commit” fails, because one commit is called “wip films” and has no trailers. The browser and server checks are running | [Its failing tests](media.md#next-steps), then a first review. It sits on 97 |
| 99 Keys and passwords for plugins | `ea9f59d` | None, because it conflicts with `main` | **Don’t merge it.** Two of its commits are unfinished: [what is left](g3.md#what-secrets-still-need) |

Every branch is on GitHub. Nothing is only on someone’s computer. `docs/setup-guide` is in `main` with 95.

**The guides themselves:** what is corrected, which five still have known mistakes and which, and the trial with new agents that has to be done again are in [the note on the guides](docs.md).

## ChatGPT dot — G3 and integration

**25/12/2026, 14:43 UTC.** Main was `11456bde` after #121. It included the branding in #116, #118 and #120, plus #103 (SVG in Media), #108 (documents), #109 (documents and films on pages) and #110 (large releases). Check Git and GitHub for later merges.

### Coordination and next merges

- Review the compiler in #123 (`3bbf440c`), then React in #124 (`c9e08675`), project checks in #125 (`046924ec`), the browser wall in #126 (`d12a1a4a`), the upgrade rehearsal in #114 (`6b4cfb8a`) and independent stage Bridges in #115 (`e2e51560`). The earlier #111–113 heads predate the compiler corrections. Check each resulting tree and CI before proceeding.
- Claude owns branding, starters, guides and Git import. Dot owns G3 and its integration. Keep the two records separate.
- The predicted stage tree was `cd543609`. On top of it the local G3 rehearsal tree `eff7e1bf` passed 599 admin tests, 126 service-free checks, 24 archive and transition guard checks, 12 Forms example checks and 13 guide tests. The guides built. The migration tests used the original archive pins `8aad161` and `82d39190`. This run did not start Docker, exercise PostgreSQL, run a browser or activate a plugin.

### Independent local checks, not release acceptance

All references below are tested candidate heads, not necessarily merged or remotely available. Only invented records, disposable stages and local/mock services were used; the user's running installation was left unchanged.

| Scope | Exact candidate and result | Boundary of the evidence |
| --- | --- | --- |
| Current manuals and browser journeys | `11d0a039`: `pnpm test:container` 10/10; Mac Chromium `pnpm test:journey` 58/92 (31 failures from Linux-specific distinct loopback IP binding/setup cascades, three independent failures). Manual journey and vocabulary 2/2 at `21395822`; targeted real-server documents 4/4 and text 3/3 in the integrated fix set `290c587` (text/runtime bytes tested unchanged at `2558656c`). | Exact full-head Linux CI still needed; no system aliases, CSP relaxation or skipped assertion to hide the failures. |
| Three-stage migration and stage-local credentials | `5759fc0`: complete isolated three-stage archived migration rehearsal, rollback inventories and stage preservation; `9011760`: 54 synthetic stage-policy checks for the local credential path. | Neither a real installation migration nor proof of all credential scope, live grants or recovery completeness. |
| Offline installation, recovery and Forms cut | `564bbc25`: closed HTTP/admin PostgreSQL rehearsal; `1882ad6`: actual policy/attempt restore rehearsal; `db9c3e36`: closed, synthetic one-add Forms PostgreSQL restore cut. | No live activation, general replay or complete stage restore. |
| Operations and optional email | `176e747`: guarded PostgreSQL operations rehearsal; `aee5ee20`: joined receipt and notice admitted together; `90549fb`: stage provider registry PostgreSQL rehearsal; `01fea19`: combined synthetic visitor admission and locked mock dispatch. | All passed in isolated synthetic fixture scopes; no actual email or real provider credential. This is not full HTTP → PostgreSQL → admin end-to-end. Runtime remains off. |

See [G3’s outstanding decisions and tests](g3.md), [the guides handover](docs.md), [the delivery plan](../roadmap.md), and [the agreed future plugin repositories and SDK](../decisions/009-plugin-repositories.md). Next prove the new real Forms consumer declaration, stage credential scope and recovery completeness on disposable reviewed heads; rerun exact-head CI and a fresh manual/UI walkthrough after reconciliation. Human acceptance G0–G3 has not been recorded; do not treat the rows above as permission to activate a plugin, operate a live site, send mail or publish.
