# Media: SVG, documents, YouTube and Vimeo

Written 25/12/2026. "Tested" means a test or check ran and passed. "Believed" means nobody proved it.

## Goal and decisions
- the owner approved all of this with "Yeah let’s do this too", in answer to: SVG for logos and icons, checked for hidden code. Documents, with deleting and proper storage for big files. A YouTube or Vimeo field. Sound and hosted video come later, on the same storage.
- "As a general rule of thumb I always want to avoid shifting in the admin UI". Problems show as an icon beside the field with a tooltip.
- Agreed while planning: no new packages. Agents can't delete. An existing installation updates in place with everything kept. Links to documents inside long text stay out, because long text holds no links at all.

## State
| Piece | Where | State |
| --- | --- | --- |
| Storage package, `internal/files` | #86 | **Merged** |
| SVG | #80, `build/svg-in-media`, `0fec536`, on `main` `2d74ae72` | Finished. Read eight times by fresh readers. The four slow kinds of file below are refused now, each with a test. All 8 checks passed. Ready to merge |
| Documents in Media, large files in releases | #97, `build/documents`, `1eb5508`, on top of #80 | Draft. Finished. The corrections need a fresh reader. [Its checks](status.md) |
| A document or a film on a page | #98, `build/page-documents`, `727101f`, on top of #97 | Draft, **WIP**, nobody has reviewed it. Tests fail, see step 3 |

`walk/media-files` is a throwaway branch that ran browser checks. Delete it when nothing needs it.

## Next steps
1. **SVG (#80).** Merge it. What a browser does with a file that is refused was believed to be slow, not measured. It can't tell whether one step of a filter is slow to draw, or how many dashes a line gets.
2. **Documents (#97).** Rebase after #91 (it holds `compose.yaml` and `Dockerfile`) and #80. Run all suites and `apps/server/browser/documents.check.ts`. One fresh reader for the corrections. Merge.
3. **Fields (#98).** Mend what fails:
   - `apps/server/browser/media-fields.check.ts`: after **Choose or add a document** the dialog's list never appears and the admin goes blank. Something in `apps/admin/connected/document-dialog.tsx` or its caller throws. Print the page's errors (the check collects them in `problems`) before anything else.
   - the last test in `apps/server/test/content.test.ts`: a film from `content.json` arrives as `null`. `content.ts` puts it in `body`, so look at what stores or filters it.
   - `site.test.ts`-type failures in a full run: "one answer has everything a person may read, and nothing else" probably needs the new `files` in what it expects (believed). "a new page whose address someone has already goes in without one", "a newer version says what it does to the pages…" and "one that would change what people chose is refused…" failed in a run that began before a mistake in `update-parts.ts` (`OWN` swapped for `OWN_KINDS`) was put right. Run them again.
   - Give the commit "wip films" its message and trailers. Then a fresh review.
4. Put both fields in the React kit of #83 once it is in.
5. Later, each a piece of its own: sound, hosted video, links inside long text, picture fields that an owner adds.

## What waits on what
#88 → #98. #91 → #97. #80 → #97 → #98. #83 needs the two fields after it lands. `contracts.ts`, `shapes.ts`, `project.ts` and `update.ts` are also changed by #88 and #83.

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
- The browser checks need Playwright's Chromium, so they were run on GitHub from a throwaway branch.
- React's types aren't installed: nothing checks the types of `apps/admin`.
- `editable-pages.test.ts` runs the code in `docs/editable-pages.md` and counts its blocks. Change both together.
- `python3 tools/check_docs.py <base>` needs a base that is an ancestor of the branch.

## Known faults and questions
- For the next agent: the failing checks above.
- For the owner, not urgent: text with links and bold in it, if documents should be linked in the middle of a sentence.

## Not tried
Safari, Firefox, a real phone, a screen reader, files from real Office or LibreOffice, the real YouTube and Vimeo, a built Docker image with the new volume, a power cut during an upload.
