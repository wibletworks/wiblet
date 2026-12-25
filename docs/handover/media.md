# Media: SVG, documents, YouTube and Vimeo

Written 25/12/2026. "Tested" means a test or check ran and passed. "Believed" means nobody proved it.

## Goal and decisions
- The owner approved all of this with "Yeah let’s do this too", in answer to: SVG for logos and icons, checked for hidden code. Documents, with deleting and proper storage for big files. A YouTube or Vimeo field. Sound and hosted video come later, on the same storage.
- "As a general rule of thumb I always want to avoid shifting in the admin UI". Problems show as an icon beside the field with a tooltip.
- Agreed while planning: no new packages. Agents can't delete. An existing installation updates in place with everything kept. Links to documents inside long text stay out, because long text holds no links at all.

## State
| Piece | Where | State |
| --- | --- | --- |
| Storage package, `internal/files` | #86 | **Merged** |
| SVG | #80, `build/svg-in-media`, head `0fec536e`, on main `2d74ae72` | Draft. All checks green. **Don't merge:** the last fresh reading failed it, see below |
| Documents in Media, large files in releases | #97, `build/documents`, head `1eb55085`, on top of #80 | Draft. Finished, corrections not read by a fresh reader. The container checks failed before the last commit, which corrects that: look at them again |
| A document or a film on a page | #98, `build/page-documents`, head `727101f5`, on top of #97 | Draft, **WIP**, nobody has reviewed it |

#88 is in main, and all three are joined with it. The remote branch `walk/media-files` was only for browser checks and can be deleted; doing so was refused here.

## Next steps
1. **SVG (#80).** Eleven readings: no code and no outside address got through any. Long lists, rules that match everything and `inherit` are counted now. What is left is filters whose steps double each time, about 2^40 steps from 2 kB, if a browser keeps no step's result. That was counted, not timed in a browser. Still taken:
   - a built-in name with spaces round it, or `BackgroundImage`, `BackgroundAlpha`, `FillPaint`, `StrokePaint`: a browser reads those as the step before
   - a `result` with a space at the end that takes the place of the exact one, or a `result` called `SourceGraphic`
   - `feFuncR`, `feMergeNode` or a light straight inside the filter: a browser skips it, and `steps()` in `apps/server/src/svg.ts` counts it
   - up to three `url(#f)` in one `filter` list: their steps are added and should be multiplied
   - suspected: many drop shadows in a row, which each use their input twice

   Mend them in `steps()` and `named()`, or, more simply, refuse a filter with more than about 15 steps and more than one `url()` in a list. Write each as a refused case in `svg.test.ts` first, keep the ordinary charts and logos in it accepted, get one fresh reading, merge.
2. **Documents (#97).** Two Chromium checks failed on GitHub at `72a91ac8` and aren't mended: `apps/server/browser/pictures.check.ts` waits for old words ("7 of 7 shown", "Reading the pictures…"), and `guide.check.ts` finds bold words in the user guide that no screen in it shows. Probably the checks are out of date with the new Media screen (believed). Then rebase after #91 (it holds `compose.yaml` and `Dockerfile`) and #80. Run all suites and `apps/server/browser/documents.check.ts`. One fresh reader for the corrections. Merge.
3. **Fields (#98).** Mend what fails:
   - `apps/server/browser/media-fields.check.ts`: the document half passes. The film half waits for **Give this film a title** right after Enter; cautions show only once someone has left the field, so the check probably has to press Tab (believed). Its last step fails because of that.
   - `apps/server/test/site.test.ts`: the answer has a new part, `files`, that the test doesn't expect.
   - `apps/intake/test/serve.test.ts`, "nothing it loads can reach a database, management or a release": something this branch loads now does. Look at what `internal/publishing` files import.
   - Failed in a run from before a mistake in `update-parts.ts` was put right, and not run since: "a new page whose address someone has already goes in without one", "a newer version says what it does to the pages, the menus and the settings, and does it once", "one that would change what people chose is refused, with the reason".
   - `apps/admin/browser/structure.check.ts`, "adding a field says what each kind is for…": it doesn't expect the two new kinds.
   - Give the commit "wip films" its message and trailers. Then a fresh review.
4. Put both fields in the React kit of #83 once it is in.
5. Later, each a piece of its own: sound, hosted video, links inside long text, picture fields that an owner adds.

## What waits on what
#91 → #97. #80 → #97 → #98. #83 needs the two fields after it lands. `contracts.ts`, `shapes.ts`, `project.ts` and `update.ts` are also changed by #83.

## Design in short
- **Store:** `internal/files/files.ts`. Files are named by SHA-256, written to a temporary name, hashed while they arrive, flushed and renamed. Only Node's modules. The Bridge is meant to use the same code for its own files, in a store of its own.
- **Where:** Docker volume `media` at `/var/lib/wiblet-media`, in the `wiblet` container alone. On Node, a `media` folder beside the installation's other private files. A file in it names its installation: a lost folder or another's stops documents and nothing else. Pictures stay in PostgreSQL, so nothing is moved.
- **Limits:** 20 MB each, 2 GB in all, 1 GB of the disk stays free. `DOCUMENT_MB` and `DOCUMENTS_MB` change the first two.
- **What is taken:** `apps/server/src/documents.ts` goes by the bytes: PDF, docx, xlsx, pptx, odt, ods, odp, without macros. It can't see a PDF's password, or whether a real document does harm.
- **Records:** `internal/persistence/documents.sql`. A document is a `link_targets` row of kind `_file`. Removal is a row in `document_ends`, by an owner or whoever added it, never while a draft uses it. The bytes go a week after neither a library nor a release has them.
- **On #98 the removal rule changed:** `may_link` answers for removed documents too, because old releases have to stay readable. `link_ended` and `hold_choice` stop anyone choosing one again, and `may_document` hides them in Media. The end is asked in a statement of its own after the lock, or it would see old data.
- **Releases:** the manifest names a large file with `size`; its bytes never pass through memory or the database. `releases.large_files` says which releases need which. The file is copied to the delivery folder before the switch, outside the transaction, which must stay short. Address: `/files/<sha256>/<name>.pdf`. The site sends ranges, opens PDFs and downloads the rest.
- **Films:** `internal/publishing/players.ts`. Stored as `{ from, id, key?, title }`, never as an address. The page has a frame with one link in it, and following that loads the player, so no script and nothing asked before. `Page.players` opens `frame-src` for that page and company alone. The title is required to publish.
- **Templates** get both through `look` (`about`, `film`), which isn't built into a site's design. **Never edit `site-design.ts` or `template.ts` for this:** they are bundled into every design, so every site would get a new page design to approve.
- **Dropped:** files in the database (memory), loading a still from YouTube (tells them of the visit), a script for the player (the pages run none), hard links between volumes (not possible).

## Traps
- Two server test files in one checkout at the same time clash over one database container. To go faster, copy the checkout and run a quarter of the files in each copy.
- `document-library.test.ts` and the like need the folder's `installation` file: see `entry-pages-kit.ts` on #98.
- The browser checks need Playwright's Chromium, so they were run on GitHub from a throwaway branch with a workflow of its own.
- A new folder under `internal/` needs a line in `.dockerignore` as well as in the `Dockerfile`.
- React's types aren't installed: nothing checks the types of `apps/admin`.
- `editable-pages.test.ts` runs the code in `docs/editable-pages.md` and counts its blocks. Change both together.
- `python3 tools/check_docs.py <base>` needs a base that is an ancestor of the branch.

## Known faults and questions
- For the next agent: the SVG filters and the failing checks above.
- For the owner, not urgent: text with links and bold in it, if documents should be linked in the middle of a sentence.

## Not tried
Safari, Firefox, a real phone, a screen reader, files from real Office or LibreOffice, the real YouTube and Vimeo, a built Docker image with the new volume, a power cut during an upload.
