# G1 · Collections made in the admin: what has been shown, and what hasn’t

[Item 7 of G1](../../roadmap.md#collections-made-in-the-admin), row by row as [its design](../../architecture/01a-collections.md#what-shows-that-it-works) asks, with the check that shows it. **It is built. G1 isn’t accepted:** people new to Wiblet still have to try [G1A](../g1a/README.md) and [G1B](../g1b/README.md), and nobody has tried this part. Everything ran on Linux with synthetic data.

| Mark | Means |
| --- | --- |
| ✓ | A repeatable check shows it |
| ◐ | Partly. The gap is named |

The server’s checks are in `apps/server/test`, on a real PostgreSQL. The journey is [`collections.check.ts`](../../../apps/server/browser/collections.check.ts), in Chromium on GitHub’s runners, on an imported site that starts without artists.

| Asked for | | Shown by |
| --- | --- | --- |
| Make Artist, link it, add one, pick it in two exhibitions and see it on both pages, with no restart | ✓ | Journey, first test, through the preview. The second publishes both |
| MCP gives the same fields as the owner’s admin | ✓ | `mcp/server.test.ts`: `an agent reads the same structure as the owner’s admin has…`, through the real program |
| Renaming the field and the collection changes no edit, link or page | ◐ | `collections.test.ts`: `a rename changes no entry, link or ID`, row for row. `release-structure.test.ts` has the name in a copy. No check compares a published page before and after, which a rename doesn’t draw again |
| A number as Credit, then a hidden artist, three ways | ✓ | `authority.test.ts`: `fields and artists that the owner made in the admin are decided the same three ways` |
| Credit from equal starts: the same edit, answer and record of who | ✓ | The same test |
| Whoever only reads an artist can link it and not change it, three ways | ✓ | The same test |
| After that access ends, open pages stop showing it | ◐ | `an artist someone can’t see leaves no trace…` for what the server gives. The Workbench’s reading again is checked in `choice-lists.test.ts` and `draft-session.test.ts`, not with an artist in a browser |
| A reviewer who can’t read the artist can’t open, approve or publish the copy, nor bring back a release where only the name differs. Nobody approves a name they wrote | ✓ | `release-linked-access.test.ts` |
| Lose the answer to an edit and to a structure change, then repeat | ✓ | `the same request gets the same answer…` for the structure and a new entry. `authority.test.ts` for an edit, three ways. The journey loses the answer to making Artist |
| Add a field, or take away the artist or the right to change the structure, while a save or a change waits | ✓ | `two changes at once, and a save or an end of access beside one…`, `choosing an artist and taking it away wait for each other` |
| What was typed then is still there | ◐ | `draft-session.test.ts` for a save that comes back `stale`, and `draft-merge.test.ts` for a field added to an open draft. In the journey a second person types in an open entry after a rename and a new field. No one check has unsaved words, then a change to the structure, then the save |
| An optional field added later: older entries read as empty, older edits are the same, and lost saves can be repeated | ✓ | `structure.test.ts`: `a field added later is empty in older entries…` |
| It opens no exhibition to anyone, and access that ends on Friday still does | ✓ | `a new field starts closed, with the same ends, and nobody gains an entry` |
| Someone who can’t see the Artist field learns nothing from the artist’s page | ✓ | End of `an artist someone can’t see leaves no trace…` |
| Access taken away while a field, or an entry, is being made: nothing is left, in either order | ✓ | `two changes at once…` |
| Two people make a collection and a field at once, and one request comes twice | ✓ | The same test |
| Correct the name after approval, publish it, and bring the first release back | ✓ | `release-linked.test.ts`: `a corrected name stays in the draft…`, `an earlier release brings its own names…`. Journey, second test |
| Stop management and load both pages | ✓ | Journey, last test |
| An earlier installation keeps everything | ✓ | `structure.test.ts`, first test, and `release-upgrade.test.ts`. By hand too, [below](#an-earlier-docker-installation) |

## An earlier Docker installation

24/12/2026, once each, with images built from the repository as [the setup guide](../../setup.md) says. An installation was made with an earlier version: claimed, the gallery imported, an exhibition written and, where that version could, published. Then the copy was changed to this branch, followed by `docker compose build` and `docker compose up -d`.

| Made with | After it |
| --- | --- |
| `1625418`, the first G1A on `main` | The draft is the same byte for byte. A collection was made, linked and chosen. The exhibition was published |
| `bb450c0`, with publishing | The same, and the public page and list were the same byte for byte until the next release |

**No other step is needed.** The new tables are made when Wiblet starts. A site imported before has no **Where the page shows it**, because its project didn’t list places. New fields work there and stay off its pages.

## Review

Reviewers who hadn’t written it read it: two read `c4ba54b`, one the storage, permissions and server, the other the screens, releases and guides, and a third read what came after. They found no way to lose or leak content through a release. What they found, and what the pictures of the journey showed, was fixed before merging: access that could stay behind when it ended beside a new entry, a date that named a field out of sight, three mistakes in the browser checks, an artist’s **Used in** line that stayed when someone went to another entry, and lay under **Menu** on a phone, a stop to someone’s access that could deadlock with a new field, and in **Structure** two buttons with one name, a lost keyboard position, a page’s only place offered to the wrong field and a form too wide for a phone.

## Not covered

- **Removing** a collection or a field, changing who sees one, several links in one field, and an artist’s own page. [The design](../../architecture/01a-collections.md#what-someone-can-do) leaves them out of G1.
- **Timing** wasn’t measured again. [G1B’s](../g1b/README.md#timing) is from before. One reviewer’s list of 1,000 exhibitions took 2.4 to 3.1 seconds, against 2.1 before. Both are slow, and neither is a budget.
- **Whoever can open an exhibition but not the artist in it** can tell that its Artist field is hidden from them, by comparing two answers of the server. They learn no name, ID or number.
- Firefox, Safari, a real phone, a screen reader and Docker on a Mac.
