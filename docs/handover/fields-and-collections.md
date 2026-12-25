# Fields in page code, and pages for any collection

Written 25/12/2026. "Tested" means a check ran. "Believed" means it did not.

## Goal and the owner's decisions

1. Write an editable field once, in the page's code, and Wiblet finds it. The owner: "I want to be able to write that in the pages code and have wiblet detect it etc, not have to declare it multiple times".
2. Any collection can have its own pages, also one made in the admin. The owner: "Yes, any collection".
3. The admin offers to make the collection and fields that the code asks for. This is an engineering call that follows from 1.

Also binding: commits with one outcome each, documentation with every change, no regression coverage lost, no new folder in `projects/`, nothing in the admin moves when a problem shows (an icon beside the field with a tooltip), an existing installation updates in place and keeps everything. "Media" is the section's word; one picture is a "picture".

## State

| Piece | Pull request | Branch and head | State |
| --- | --- | --- | --- |
| Fields in page code | #73 | `build/fields-in-page-code` | Merged |
| Pages for any collection | #88, base `main` | `build/pages-for-any-collection`, `096d4ea4`, 3 commits | Reviewed four times, findings mended. Joined with main at `37134090` (#84 and #85 are in). 6 of 8 checks green, "Admin in Chromium" and "Admin and server" still running |
| Make what the code asks for | #93, draft, base is #88's branch | `build/make-what-code-asks-for`, `3f74e922`, 1 commit | Reviewed once, findings mended. 5 of 8 checks green. "Admin in Chromium", "Admin and server" and "Journeys on the real server" still running; its new browser checks have never run before |

Nothing is only on a disk. `build/pages-with-site-code-wall` was a stand-in for others to build on: nothing in it is missing from #88, so it can be deleted once no branch is built on it.

## Next steps

1. #88: when the two checks are green, mark it ready and merge it with a **merge commit**.
2. #93: change its base to `main`, wait for its checks, mark it ready, merge with a merge commit.
3. If "Admin in Chromium" fails on #93, look at `apps/admin/browser/structure.check.ts` and `structure-world.ts` first.
4. Tell whoever holds these files that they are free: after #88 `contracts.ts`, `project.ts`, `update.ts` (document and video fields in `build/page-documents`, and #83); after #93 `internal/persistence/structure.sql`.
5. #83 (React pages, starter) has to join with #88. Collections in React then need the same two things that the HTML way has: naming a collection by ID, and noting which fields a page reads.

## Design in short

The design documents are `docs/architecture/01c-fields-in-code.md` and `01d-pages-for-any-collection.md`; the guide is `docs/editable-pages.md` (step 7 for collections). Quarry Steps is the example.

- **Finding fields.** `projects/quarry-steps/template/wiblet.ts` is the helper that a site copies. It exports `schema.parts`, which `apps/server/src/parts.ts` checks. `apps/server/src/checking.ts` draws every page with invented content, inside the separate process for site code (`apps/server/src/room/`), and refuses a page that reads something it never asks for.
- **Collections.** `collection('work')` becomes `parts.collections`. A site that asks for none has no such key, so its project digest, page design and releases stay as they were. Code names a collection and its fields by permanent ID.
- **What goes out.** A release holds an entry's name and only the fields that the code asks for (`content.entries`). Owner-only fields and collections never go out. `releases/drawing.ts`, `gateway.ts`, `structure.ts`, `merge.ts`, `entry-design.ts`.
- **One place makes entry pages** for preview and release: `apps/admin/src/entry-pages.ts`.
- **Making what is asked for.** `internal/persistence/structure.sql` takes a collection with all its fields in one go, with the code's IDs. `installation.asks()` in `apps/server/src/installation.sql` reads what the current design asks for, so a name that somebody types never gets an ID that the code means for something else. Screens: `apps/admin/connected/structure-forms.tsx` and `structure.tsx`.

**Dropped, and why:** naming a collection by its shown name (renaming would take pages off the site); a collection that the project owns (its maker couldn't change it any more); switching pages on in the admin (Wiblet has no page design of its own); adding `-2` to a second equal address (the next rename would move it); collections that make themselves on import (who can use one is for its owner to choose).

## Traps

- Every commit needs a `Docs:` trailer that names a guide it changes, and a `Checks:` trailer. The branch must be linear. Test with `python3 tools/check_docs.py origin/main`.
- Server tests share one database for each checkout: don't run two test files at once in one checkout. Copies of the checkout can run side by side, but too many run out of ports ("address already in use") or time.
- `own-sites.test.ts` needs a real git checkout, not a copy without `.git`.
- PostgreSQL ends a transaction that idles for 8 seconds, so a test that holds a lock while something slow runs fails on a busy machine. `update.test.ts` was mended for that in #93, and one test in `entry-pages-change.test.ts` got more time there.
- "Documentation per commit" compares with the pull request's base. After a change of base it can fail once against the old one.
- Backticks inside inline code, and `<b>` outside code, break the docs site. Bold words in the user guide must be on a screen, or the "Journeys" check fails.
- Admin tests: `pnpm test` in `apps/admin` (about a minute). Types: `apps/server/node_modules/.bin/tsc -p apps/server`. Nothing checks the types of `apps/admin`.

**Tested on #93's code:** 760 server tests and 531 admin tests. In the full run on a busy machine one test ran out of time and two files got no port; each passed by itself.

## Known faults and open questions

- For the next agent: with some thousands of entries, adding many fields at once takes seconds.
- For the next agent: if the code changes a collection's `path` in one release, its pages read as going and coming, not as moved.
- For the next agent: a menu item can't choose such an entry, one entry can't be taken off the site by itself, and long lists have no second page. These limits are in 01d.
- For the owner: long text is plain, with no links or bold. Rich text would be a piece of its own.
- For the owner: nothing else waits on a decision here.

## Not tried or not proven

- Safari, Firefox, a phone, a screen reader, and anything but Linux.
- Moving a real site's pages with the guide. It was only followed on the examples and invented sites.
- #88 and #93 together with #83, #80, #87 and #91.
