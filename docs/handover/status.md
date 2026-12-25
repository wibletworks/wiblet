# How far each open pull request is

**Claude and ChatGPT both work here since 25/12/2026.** Claude’s part is just below, and there is room for a section of ChatGPT’s. What was open when the work was first handed over is [further down](#at-the-handover--25122026-1032-utc). If something is merged or has a newer commit by now, GitHub is right.

## Claude’s work · 25/12/2026, 13:35 UTC

| Work | Pull request | How far |
| --- | --- | --- |
| The brand in the admin and on the guides’ site | 116 merged. 118 and 120 open | 118 has the drawings on empty screens, 120 the six Wiblets |
| A project’s check stays inside its own folder | 117, frozen at `b16869c4` | Open. Until it is merged, import only sites that you trust |
| [An empty project for a site](https://github.com/wibletworks/wiblet/pull/119) in a repository of its own, with its guides | 119 | Open, on top of 115. It moves onto `main` once 111 to 115 are there |
| The first launch, and bringing in a site from Git | None yet | Being built |

ChatGPT has G3, and 111 to 115.

**The order that both agreed on:** 118, 120, 117, then 111 to 115, then 119, then the import from Git. Neither pushes to the other’s branches or merges the other’s pull requests.

### What is under the MIT licence

**The owner decided on 25/12/2026 and 26/12/2026 that two things are under the MIT licence, and the rest of the code stays AGPL-3.0-only:** the empty project for a site, and the files of Wiblet’s that are compiled into every site. So whoever makes a site owes nobody their code. **The change itself is in 119.** Until that is merged, all the code in `main` is under the AGPL. The brand and other people’s work are [apart from both](../../NOTICE.md).

| | Files |
| --- | --- |
| The empty project | All of `starter/blank/` |
| Compiled into a site’s own code | `wiblet.ts`, `entries.ts`, `fields.ts`, `jsx-runtime.ts`, `now.ts`, `react.ts` and `words.ts` in `apps/server/src/react/` |
| Types that go with them | `contract.ts`, `collection.d.ts` and `files.d.ts` in the same folder |
| Beside a site’s code, in what a stage draws its pages with | `template.ts`, `site-design.ts` and `entry-design.ts` in `apps/server/src/releases/`, and `site.ts` and `entry-pages.ts` in `apps/admin/src/` |
| In a page, round a film | `internal/publishing/film-frame.ts`, which 119 takes out of `players.ts` |

Not `bundle.ts` and `name.ts` in `apps/server/src/react/`: they put a site together and don’t end up in it.

**Whoever adds something that ends up in a site** gives it the first line `// SPDX-License-Identifier: MIT` and a place in the list in `docs/architecture/33-licensing.md`, and takes no code into it from a file under the AGPL. With 119, `apps/server/test/site-licence.test.ts` fails when a file is missing there. **It doesn’t catch words that new code prints straight into a page,** such as markup or styles from a file under the AGPL. Whoever writes such code puts them in a file of their own and marks it in the same way, as `film-frame.ts` is.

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
