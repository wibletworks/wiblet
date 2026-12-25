# Handover · The guides, for people and their agents

## Goal

The owner's words, 25 December 2026: “make sure the user/agent documentation is all up to date with everything built and being built”, and “i want a user or their agent to have all the tools they need to build on this platform in the documentation”. And on the Bridge: “The user shouldn’t really need to config the bridge, it should be more of a background thing that’s put together when the site is compiled”.

So: every guide is true of what is on `main`, each fact has one home, a coding agent can build and change a site from a copy of the repository without a network and without reading Wiblet's source, and tests hold the references to the code. Nothing is described as working before it is merged. The guides are not on the public web: that is the owner's decision and hasn't been given.

## State

**Merged:** see the pull requests named in [the first page](README.md). Two were made for this:

| Pull request | Branch | Holds | Reviewed |
| --- | --- | --- | --- |
| 92, merged (replaces 90) | `docs/reference-and-agents` | `docs/agents.md`, the one start for coding agents. `docs/reference/` with every command, project file key, field type and limit. Clearer refusals for connected agents. Two messages in Docker. `apps/server/test/guides.test.ts` | Twice, independently. All findings mended |
| 95, merged | `docs/handover` | `docs/setup.md` corrected throughout. `docs/change-a-site.md`, a new guide. The message of `wiblet publishing`. This handover | Once, independently, apart from the handover. All findings mended |

The branches `docs/setup-guide`, `fix/agent-words`, `docs/site-reference` and `docs/references` are older copies of the same commits. Don't merge them.

## Checked by running it

Every reader-facing guide was run at `b7f0052`, and about 30 mistakes were found. **Corrected:** all of those in `docs/setup.md` and `apps/server/src/mcp/README.md`. **Not corrected yet,** because open branches change the same pages:

- **`docs/import.md`** (waits for 80). One copy takes at most 1,000 changed fields and about 200 kB, so publish a large import in parts: 240 entries of 4 fields went out at once, 260 didn't. A text over 100,000 characters is stored and never published. A picture without `alt`, or a date before its `notBefore`, is taken in and stops publishing. `crop` is accepted and unmentioned.
- **`docs/editable-pages.md`** (waits for 88). IDs of pages, templates and menus take small letters, digits and `-` only. A field's ID also takes capitals and `_`. A field of a page can't reuse an ID from `fields`, `ready` or `records`. `diff -r` of two builds also reports `wiblet-build.json`. `choice()` isn't in the list of helpers. In the table of later changes: long text to one line is refused if any value has several lines, and so is taking out an option that is chosen.
- **`projects/gallery/README.md`** (waits for 83). A text file named `.png` passes, though the guide says it doesn't. “Page not found” isn't shown by `preview` (mended in the starter's branch). When someone copies the folder: change `id` and `name`, and Git ignores it. These messages of `check` have no row: “isn't a whole page”, “has a script, a frame or a `<base>`”, “links to …, which isn't a page”, “`pages()` must give …”, “leads to no field”, “marks other parts than it lists”, “Two pages have the same address”.
- **`docs/user-guide.md`** (waits for 80 and 88). Desktop, Phone, “More for Opens” and “More for this exhibition” are names of buttons that show only an icon, and the guide writes them as if they were words on the screen.
- **`docs/user-messages.md`** (waits for 80 and 88). About 30 messages have no row. They are in `apps/admin/connected/` (`claim.tsx`, the sign-in form, `agents.tsx`), `apps/admin/src/compose.ts` and `apps/server/src/releases/gateway.ts`.

**In no guide yet:** addresses are exact, so `/about/` is 404. `/robots.txt` and `/sitemap.xml` are 404. The page for “not found” can be drawn by the site's own code. An entry's address ends in a long ID and can't be chosen. Running a site day to day with Node, where it stops with the terminal.

## What new agents showed

Three agents who had never seen Wiblet, with only the guides, before the React starter existed. None opened Wiblet's source.

1. **A new site from nothing:** built, imported and published. It read about 23,000 words before its first success. That is too much, and the starter and a short first guide should cut it.
2. **A site in use:** it added a field, changed a label, and made a new page with its menu line and a notice. All published, nothing lost. It read 10,500 to 16,000 words and pieced the way together from five places, so `docs/change-a-site.md` was written after it.
3. **Through the agent connection:** it did every draft it was asked for. It had to guess that a menu is sent whole, that a search doesn't look at field names, and why a mistyped field was `denied`. All mended in 92.

**The trial has not been repeated** since those changes. That is the proof this work still owes.

## Next steps

1. 88 is in: correct `docs/editable-pages.md` from the list above now, and bring `docs/agents.md` and the references up to it. “Pages of their own for a collection that an owner made” under “What it can't do yet” is no longer true.
2. As 80, 88 and 83 land, correct the five guides above from the list, in one pull request for each guide.
3. When 83 and the starter are in, build the guides round `docs/react-pages.md`: a short first guide (start, edit, check, preview, import, publish), with the plain-template way in the gallery as the second choice. Link the starter's own `AGENTS.md` to `docs/agents.md`. Add `.tsx`, pages for any collection, and SVG in Media to `docs/reference/project-files.md` and `limits.md`. Take what is no longer true from “What it can't do yet” in `docs/agents.md`.
4. After 87, read again every sentence that says a site's code runs with the rights of whoever is signed in: `docs/setup.md`, `docs/reference/project-files.md`.
5. Repeat the trial with new agents: a new site with the starter, a change to a site in use, drafts over MCP. Give them only the `.md` files and the site's folder. Write down each place where they searched or guessed. Mend, and repeat until they manage without the source.
6. When forms, secrets, documents or video land, each needs its rows in the references and its place in `docs/agents.md`.

## How it fits together

- **`docs/README.md`** sends each reader to one guide. **`docs/agents.md`** does that for a coding agent, with what it must ask first and what isn't there yet. `AGENTS.md` and `CLAUDE.md` send an agent that works on someone's own site there. Everyone else stays under the repository's rules.
- **`docs/reference/`** is written by hand and compared with the code by `guides.test.ts`: the list `wiblet` prints, the ports, the keys and types the reader accepts, the numbers in the code, the MCP tools and their arguments, and the steps of `change-a-site.md`, which it runs. Generating them was dropped, because each row needs a sentence that the code doesn't hold.
- **`tools/docs-site/guides.ts`** has the place and address of each guide. One that isn't there still appears, under Maintain.

## Traps

- `python3 tools/check_docs.py origin/main` wants, in each commit, a `Docs:` line for a changed `.md` file and a `Checks:` line.
- Database tests share one container for each checkout. Run them one at a time, with `--test-concurrency=1`.
- `docker compose down --volumes` leaves the sites and volumes of Development and Production behind if `COMPOSE_PROFILES=stages` was taken out of `.env` first. The guide says so. A command that takes everything out safely would be better. It waits for 91, which changes `compose.yaml`.
- A new sentence that a test quotes, such as in `words.test.ts`, has to change with it.

## Known faults, for the next agent

- `check` says “No page shows…” for words that only the page for “not found” shows.
- `update` says “Every page looks the same” when only that page changed.
- “Nobody can press…” from `check` can't be marked as meant, so such a site never gets a clean check.
- A copy with a text over 100,000 characters looks refused as a whole, with no field named (read in `releases/http.ts`, not tried).

## Not tried

macOS, zsh, Safari, Firefox, a phone or a screen reader by this work. The docs site was built only by GitHub's check. No person has followed the new guides, only agents.
