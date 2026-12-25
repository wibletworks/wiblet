# How far each open pull request is

**As of 25/12/2026, 10:32 UTC,** taken from Git and GitHub. If one is merged or has a newer commit by now, GitHub is right. [What each is for, and what comes after](README.md#the-big-update).

`main` is at `d954392`, before this page. The last to go in were 85 (Put away), 92 (references and the guide for coding agents), 88 (pages for any collection) and 95 (this handover).

**Reviewed, and to be merged as soon as every check is green,** in this order:

| Pull request | Commit | Checks | What it still needs |
| --- | --- | --- | --- |
| 91 What a visitor sends, taken once | `1c3ca84` | “Admin and server”, “Admin in Chromium” and “Journeys” running after it was moved onto `main`, the others passed | Green checks. The commit before it failed one test in “Admin in Chromium”, “where an entry has no page…” in `pages.check.ts`. 91 changes nothing in the admin, and the test passed elsewhere, so it was taken for chance and not proven |
| 93 Make what the code asks for | `232b500` | “Container path” on x86-64 is running again: GitHub had lost the connection while it built the image, before any test. The others passed | That check green |
| 96 A whole import in one copy | `4b4df87` | “Admin and server”, “Admin in Chromium”, “Journeys” and one container path running, the others passed | Green checks. It was reviewed twice |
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
