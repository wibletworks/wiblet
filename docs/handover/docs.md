# Handover · The guides, for people and their agents

## Goal

The owner's words, 25 December 2026: “make sure the user/agent documentation is all up to date with everything built and being built”, and “i want a user or their agent to have all the tools they need to build on this platform in the documentation”. And on the Bridge: “The user shouldn’t really need to config the bridge, it should be more of a background thing that’s put together when the site is compiled”.

So: every guide is true of what is on `main`, each fact has one home, a coding agent can build and change a site from a copy of the repository without a network and without reading Wiblet's source, and tests hold the references to the code. Nothing is described as working before it is merged. The guides are not on the public web: that is the owner's decision and hasn't been given.

## State

**Merged:** see the pull requests named in [the first page](README.md). These were made for this:

| Pull request | Branch | Holds | Reviewed |
| --- | --- | --- | --- |
| 92, merged (replaces 90) | `docs/reference-and-agents` | `docs/agents.md`, the one start for coding agents. `docs/reference/` with every command, project file key, field type and limit. Clearer refusals for connected agents. Two messages in Docker. `apps/server/test/guides.test.ts` | Twice, independently. All findings mended |
| 95, merged | `docs/handover` | `docs/setup.md` corrected throughout. `docs/change-a-site.md`, a new guide. The message of `wiblet publishing`. This handover | Once, independently, apart from the handover. All findings mended |
| 144, merged (replaces 137) | `build/agent-find-reach-2` | An agent that names a collection out of its reach is refused, and hears no empty list | Three separate readings |

The branches `docs/setup-guide`, `fix/agent-words`, `docs/site-reference` and `docs/references` are older copies of the same commits. Don't merge them.

## Checked by running it

Every reader-facing guide was run at `b7f0052`, and about 30 mistakes were found. **All are corrected,** most of them in 128. On 26 December the guides were read again after the empty project (119): `docs/change-a-site.md` has a way for a site in React, and the gallery's guide has seven more messages of `check`. A few rare ones still have no row, such as an occurrence ID that is used twice.

**In no guide yet:** running a site day to day with Node, where it stops with the terminal.

## What new agents showed

Three agents who had never seen Wiblet, with only the guides, before the React starter existed. None opened Wiblet's source.

1. **A new site from nothing:** built, imported and published. It read about 23,000 words before its first success. That is too much, and the starter and a short first guide should cut it.
2. **A site in use:** it added a field, changed a label, and made a new page with its menu line and a notice. All published, nothing lost. It read 10,500 to 16,000 words and pieced the way together from five places, so `docs/change-a-site.md` was written after it.
3. **Through the agent connection:** it did every draft it was asked for. It had to guess that a menu is sent whole, that a search doesn't look at field names, and why a mistyped field was `denied`. All mended in 92.

**Again on 26 December, with the empty project:** a new agent with only the guides made a site in React with a collection and its pages, brought it in and published it to a test site. Then it changed a label and added a field while people were writing in it, and nothing they wrote was lost. `check` passed the first time. It still read about 22,000 words, of which some 8,000 would have done, because no guide said how to start from the empty project inside this repository, and the way to a test site was in four guides. `docs/agents.md` has the whole way in one table now.

**And once more, with that table and `wiblet new`:** another new agent built a pottery studio's site with classes that colleagues add, published it, and changed it in use. Its first check passed, and what people had written stayed. It couldn't finish one thing: a level on each class. No guide said that a new field of a collection doesn't come with an update, and that an owner adds it. `starter/blank/docs/4-collections.md` has those steps now, and they were tried on the same site.

In both trials the sites and people were invented, and a command stood in for the person at the browser, who claimed, made the collections and published.

**What they met in Wiblet itself, mended since:** `wiblet publishing` said “such as site entries” on a site that has none. `update` said that a new field is empty “in the other pages” when no other page has it, and under **Not touched** it didn’t say that the words on pages stay. On a site with entries that line still names only those.


## Next steps

1. Repeat the trial with Docker, and over MCP. Give new agents only the `.md` files and the site's folder. Write down each place where they searched or guessed, and mend it.
2. Read the guides once more when everything open has merged. Bringing a site in from Git and the first launch came with their own changes to them. Take what is no longer true from “What it can’t do yet” in `docs/agents.md`.
3. A tool that lists the pages which a site's own code makes is built and not offered (139). It waits for keys that an owner approves tool by tool. Then its row goes into `apps/server/src/mcp/README.md`.
4. When the empty project and its tools are published, `docs/site-project.md` no longer says “Not public yet”.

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
