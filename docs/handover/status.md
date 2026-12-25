# How far each open pull request is

**As of 25/12/2026, 10:25 UTC,** taken from Git and GitHub. If one is merged or has a newer commit by now, GitHub is right. [What each is for, and what comes after](README.md#the-big-update).

`main` is at `f83df1e`. The last to go in were 85 (Put away), 92 (references and the guide for coding agents), 88 (pages for any collection) and 95 (this handover).

**Reviewed, and to be merged as soon as every check is green,** in this order:

| Pull request | Commit | Checks | What it still needs |
| --- | --- | --- | --- |
| 80 SVG pictures | `0fec536` | All 8 passed | The merge. It joins with `main` without a conflict |
| 91 What a visitor sends, taken once | `1c3ca84` | Running, after it was moved onto `main` | Green checks. The commit before it failed one test in “Admin in Chromium”, “where an entry has no page…” in `pages.check.ts`. 91 changes nothing in the admin, and the test passed elsewhere, so it was taken for chance and not proven |
| 93 Make what the code asks for | `232b500` | “Container path” on x86-64 failed. “Admin and server” and “Admin in Chromium” running, the others passed | Run the failed job again: GitHub lost the connection while it built the image, before any test. Then the others green |
| 96 A whole import in one copy | `4b4df87` | Waiting to start, after its last commit | Green checks. It was reviewed twice |
| 83 Pages in React, and the starter | `d54b2be` | All passed | Move it onto `main`: it clashes in `docs/README.md` and `tools/docs-site/guides.ts`, where the lines of both stay. Then green checks |

**Not ready:**

| Pull request | Commit | Checks | What it still needs |
| --- | --- | --- | --- |
| 94 Eight faults in the project check | `417abc0` | “Admin and server”, “Admin in Chromium” and “Journeys” running, the others passed | An independent review. It sits on 83 and has the same two clashes |
| 97 Documents in Media | `1eb5508` | Running. The commit before it failed the server tests, both container paths and the journeys, because the image didn’t have the document store. This commit adds it | Green checks, then a fresh review of what was corrected. It sits on 80 |
| 87 The browser’s wall | `13dc8b1` | None, because it conflicts with `main` in 15 files | Moving it onto `main`, a browser run and a short second review of what was mended |
| 98 A document or a film on a page | `727101f` | “Documentation per commit” fails, because one commit is called “wip films” and has no trailers. The commit before it also failed types, the container paths and “Admin in Chromium” | [Its failing tests](media.md#next-steps), then a first review. It sits on 97 |
| 99 Keys and passwords for plugins | `ea9f59d` | None, because it conflicts with `main` | **Don’t merge it.** Two of its commits are unfinished: [what is left](g3.md#what-secrets-still-need) |

Every branch is on GitHub. Nothing is only on someone’s computer. `docs/setup-guide` is in `main` with 95.

**The guides themselves:** what is corrected, which five still have known mistakes and which, and the trial with new agents that has to be done again are in [the note on the guides](docs.md).
