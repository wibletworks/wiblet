# Collections and fields, Put away, and big releases

Written 25 December 2026. **Tested** means that a check ran. **Believed** means that it was read or reasoned.

## Goal, and what the owner decided

- The page **Collections and fields** had to be simpler, and the app more helpful. The reference is Linear. “As a general rule of thumb I always want to avoid shifting in the admin UI.”
- On the page of one collection: "it should have settings/info for the collection, like what template its using etc, then have a table of all then entries inside that collection" (built as pull request 77, elsewhere).
- "Yes, build Put away", to this offer: it hides a collection or a field from editors but keeps everything in it, so it can be brought back. The owner was told that it says where something still shows on the live site before they confirm, and that the site changes only when they publish.
- An installation that is there already updates in place and keeps everything.

## State

| What | Where | State |
| --- | --- | --- |
| Collections and fields page | 75 | Merged |
| Put away | 85, main at `37134090` | Merged. All 8 checks passed on `abe552a9`, joined with 84 |
| Big releases | 96 | All eight checks passed on `4b4df87`. The pull request describes two reviews of earlier work |

**Tested for 96:** `release-site`, `release-http`, `release-many`, `activity`, `guides` and `room` tests, the admin’s unit tests, and the browser checks. The full run on GitHub has the rest.

Old branches that can go once somebody has looked: `build/put-away`, `build/put-away-with-wall`, `build/structure-screens`. `walk/structure-screens` is for trials only and must never be merged.

## Next steps

Review the changes since `4b4df87` and run the full checks on the integrated head. The server now checks a list’s length before copying its contents to the validation queue. The limit applies after JSON parsing. The admin names the specific limit only when the server reports it.

To repeat the checks, run `node --test apps/server/test/release-http.test.ts` for the counting boundary, then `node --test apps/server/test/release-site.test.ts` for one copy of 301 pages and six refusals with no operation applied. The latter uses multiple loopback addresses for sign-in. On the Mac the test needed a process-only mapping from `127.0.1.*` to `127.0.0.1`. Repeat on Linux with the original addresses.

## Put away, in short

- It is kept in the collection's own definition (`away`, `putAway` in `drafts.schema_revisions.definition`). No table and no database number. Design: `docs/architecture/24c-collections-and-fields.md`, "Putting something away". Code: `internal/persistence/structure.sql` (`put_away`, `bring_back`, `is_away`).
- **A field that is away counts as empty in every draft that is compared or sent,** so taking it off a page is an ordinary change under Changes, credited to whoever put it away. The draft keeps its value. `apps/server/src/releases/gateway.ts`: `Drafts.away`, `differences`, `takenOff`, `still`.
- A head of `-1` for what was taken off means that bringing it back needs no choice at the next publish. If what was served was newer than the draft, it does ask.
- Fields that link to a collection go along with it and come back with it. What came with the site's project can't be put away.
- Screens: `apps/admin/connected/structure-forms.tsx` (`PutAway`, `BringBack`, `Still`) and `structure.tsx`.
- **Dropped:** a table of its own (a second truth beside the definition), and removing for good (nobody asked, and it can't be undone).

## Big releases, in short

- Before, one copy could have 1,000 changes, 200 kB and no text over 100,000 characters, and nobody was told which. About 260 imported entries were over it.
- Now 10,000 changes and 5 MB for `freeze` with Content-Length and permission to prepare a copy. Other release requests have [200 kB](../../internal/publishing/README.md#over-http). Over 200,000 things in one request are refused, because a small request can hold enough empty lists to use up the server's memory. The review showed that with 10 MB and no such limit (tested, the program was ended at 512 MB).
- `503` now says `slow` when PostgreSQL ended it or it waited too long for its turn. Only then does a screen say that it took too long.
- **Not changed: 7 seconds for a copy and 6.5 for drawing.** Every copy draws every page. Measured on 4 slow processors: 260 new entries 1.9 s, 700 6.5 s, 1,000 10 s and so refused. A longer time would let 1,000 through, but holds that stage's turn, one of 5 connections and one of 2 places for drawing for as long. Mending it properly means changing how a page design gets its records, and every imported site would then have to approve a new page design once.

## Traps

- Server tests need Docker. Two set-ups at the same moment can clash ("tuple concurrently updated"). Run the file again by itself. `authority`, `intake`, `release-late`, `bridge` and `server` stop the database, so nothing else may use it meanwhile.
- The page and the fields of an entry are read in two answers, in any order. A browser check has to wait for the one that it uses next. One such check failed 1 time in 11 until 85.
- A random ID can hold any short word. Look for an ID in its quotes.
- On GitHub, `docker compose stop db` followed by `up` once said that the database was running while it had just ended (“exited (0)”). `agent-access` and `authority` then fail together. It was seen in one run, and both pass by themselves.
- `docs/reference/limits.md` is held to the code by `guides.test.ts`. Whoever changes a limit changes both.
- Each commit needs a `Docs:` line that names a guide it changes. Check with `python3 tools/check_docs.py origin/main`.
- Chromium was not available where this was written, so all browser checks ran on GitHub.

## Open

- **For the owner, a decision for later:** a site can't grow far past 800 pages. See above.
- **For the next agent:** a field just brought back can read "On the site" before it is published again. It says what the template shows, as for any new field.
- **For the next agent:** whoever could read a value before still gets it in the draft that the server sends, because an open form has to be able to save. It is out of the screens, not a secret. The design says so.
- **For the next agent:** nothing checks the types of `apps/admin`.

## Not tried

Safari, Firefox, a real phone, a screen reader. Approving and publishing a copy of several MB. Putting something away on a site with hundreds of entries in real use.
