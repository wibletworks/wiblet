# G1A · What has been shown, and what hasn’t

Each part of [G1A](../../roadmap.md#g1a--editing-and-recovery), with the check that shows it. **G1A isn’t accepted yet:** nobody new to Wiblet has tried it, and nobody has used it with a screen reader. It passes [together with G1B](../g1b/README.md#together-with-g1a). Everything here ran on Linux with invented content, except [the owner’s run on a Mac](#the-owners-run-on-a-mac).

| Mark | Means |
| --- | --- |
| ✓ | A repeatable check shows it |
| ◐ | Partly. The gap is named |
| ○ | Not shown |

`journey`, `text`, `crop`, `agents`, `sessions`, `setup` and `container` are files in [`apps/server/browser`](../../../apps/server/README.md#test-it): the real Workbench, server and PostgreSQL. The [admin’s own browser checks](../../../apps/admin/README.md#check-it-in-a-browser) use a stand-in server.

## Setting up

| Asked for | | Shown by |
| --- | --- | --- |
| Start with one Compose command on a prepared offline host | ◐ | `container` starts from built images with every pull refused, on x86-64 and ARM. The containers can’t reach the internet. The computer itself wasn’t unplugged. On a Mac it was [run once, with OrbStack](#the-owners-run-on-a-mac), and Docker Desktop wasn’t tried |
| Claim ownership locally | ✓ | `container`, with two claims straight after the start. `claim.test.ts`: a code, one use, five tries, 15 minutes, and two at once make one owner |
| Empty site and plugin lists | ✓ | `setup` and `container` on screen, `inventory.test.ts` against the database |
| Import the separate example | ✓ | `setup`, `container`, `import.test.ts`: all or nothing, once |
| Fixture → preview → check → build, with no registry or Git | ✓ | `project.test.ts`, and `container` with no network at all |
| Break an import and see why | ✓ | `project.test.ts`: the file, line, column, cause and what to do. `setup` and `container` do it through an import |
| A **new developer** diagnoses it | ○ | Needs a person. [Script](session-developer.md) |

## Dates and the field sheet

| Asked for | | Shown by |
| --- | --- | --- |
| A printed range keeps its Opens and Closes IDs when reordered | ✓ | Admin `mapping.check.ts`, by keyboard too. Nothing public carries the mapping |
| Fall back to the field sheet | ✓ | `mapping.check.ts`: a page with nothing marked says **Use the fields instead**, and one that leaves out a field says so. Every field is there without the page |
| A durable receipt across a retry and a later rollback | ✓ | Storage: `a receipt outlives putting the old value back`, with PostgreSQL restarted between. In G1A a rollback is an undo. Restoring a release is G1B |

## 1 · Creating and previewing

| Asked for | | Shown by |
| --- | --- | --- |
| Create an exhibition and preview it at phone width | ✓ | `setup` and `container` at 390 pixels |
| The same template with a second entry | ✓ | `journey`, first test |
| Renaming a field’s label changes no other entry’s values | ✓ | Admin `labels.check.ts`, two entries at two widths |
| Framing a picture in one entry leaves the other alone | ✓ | `crop`: the other’s stored edits, answer and page are the same byte for byte |
| An **unfamiliar editor** does it | ○ | Needs a person. [Script](session-editor.md) |

## 2 · Two people, and a server that goes away

| Asked for | | Shown by |
| --- | --- | --- |
| Write one description together | ✓ | `text`: different places join, the same word asks, nobody loses a word. Others see words once saved, within a few seconds, not letter by letter |
| Settle two competing covers by keyboard | ✓ | `journey`, third test |
| Disconnect before and after the server has stored a save, restart, reconnect | ✓ | `journey` and `text`: killed before the commit, and after it but before the answer |
| Everyone ends with the same, nothing twice, nothing lost | ✓ | The same tests read every stored edit. Also 3,000 random merges in each run |
| A late undo keeps the newer value | ✓ | `text`, third test |
| Losing access hides the draft, its words and its recovery copy | ✓ | `journey`, second test. `text`, second test |
| Signing out of a shared computer leaves nothing | ✓ | `journey`, fourth test. `sessions`, when the operator ends it |
| Shared undo is off, and says so | ✓ | `text` and the admin’s own |
| A **screen-reader user** settles a conflict | ○ | Needs a person. Names, roles, focus and live text are checked in Chromium. [Script](session-screen-reader.md) |

## 3 · People, programs and their limits

| Asked for | | Shown by |
| --- | --- | --- |
| Change a field through MCP | ✓ | `agents`: the real program saves with a token from the screen, and an open page shows it |
| The same allowed and refused edits through the admin’s gateway, HTTP and MCP | ✓ | `authority.test.ts`, one table for all three |
| Refuse a stale, restricted, expired or cross-target request | ✓ | `authority.test.ts`. Nothing is stored and the answer says no more than it should |
| End a live session | ✓ | `sessions.test.ts` and `sessions`: a save under way finishes first, and the next is refused |
| The record of who did what | ✓ | `activity.test.ts`, `sessions.test.ts`: changes, refusals, agents, sign-ins. Owners only, never a value. Nobody can rewrite it through the server |

## The stop conditions

| Stop on | Seen |
| --- | --- |
| Data loss, or a conflict nobody is told about | None in these checks. Review found one number merged from two others, now fixed and tested |
| A right that doesn’t hold, or a draft leaking | None in these checks |
| Repairing by hand | Review found a first start that could fail when claimed at once, and one that never recovered from a stop. Both fixed and tested |

## Results

On `15efb31`, 24/12/2026, on Linux x86-64 with Node 24.24.0 and Chromium 158. The suites it didn’t touch ran two commits earlier. What changed since is one line of the Agents screen, one check, a comment and guides, and GitHub ran everything again.

| Command | Passed |
| --- | --- |
| `pnpm typecheck` | Yes. The admin’s screens have no typecheck yet |
| `pnpm test` · storage | 60 |
| `pnpm --filter @wiblet-internal/admin test` | 265 |
| `pnpm test:server` · with MCP | 162 |
| The admin’s eight `browser/*.check.ts` | 194 |
| `pnpm test:journey` | 18 |
| `docker compose build`, `pnpm test:container` | 5 |

None was skipped. Three checks failed once each on the way:

- The keyboard was lost when an ended agent’s button went late. That was a fault in the screen, now fixed with a test of its own.
- The sign-out journey couldn’t read an answer the browser had dropped. The check now reads each one itself.
- The Agents screen took over five seconds to open while three browser suites shared the machine. It then passed 12 runs of 12. No limit was changed.

[GitHub repeats them](../../../.github/workflows/checks.yml) on main, on request and for changes requiring the full matrix, with the Docker path on ARM too. Earlier commits quote the counts of the moment they were made, some from before the parts were joined. This table is the joined result.

## The owner’s run on a Mac

24/12/2026, on `7abb5c9`: macOS (Darwin 27.3) on Apple silicon, Docker 29.8.2 through OrbStack, Node 26.11.1. The owner used the browser, and a coding agent typed the commands and wrote the report. **It isn’t one of the sessions below:** the owner knows Wiblet, and had help. Nothing here was measured or repeated by a check.

| They did | It went |
| --- | --- |
| Build, start and claim, by [the setup guide](../../setup.md) | Yes, but not at first: the local example had the same port, and [the browser reached that one](../../setup.md#if-another-page-answers). It has its own port now |
| Import Quarry Steps, then a site project of their own in a new installation | Yes |
| Create entries and publish them to the test site | Yes, as the owner reports it |
| Show [the guides as a site](../../../tools/docs-site/README.md), with Node 26 | Yes. pnpm warns that it wants Node 24 |
| Connect an AI agent to the Docker installation | No, and nobody saw which step failed. The guide then only had a way with Node. [There is one for Docker now](../../../apps/server/src/mcp/README.md#with-docker), not yet tried on a Mac |

They called it rough, but working. Bringing in existing content, changing a site after its import, and how many steps editing and publishing take were the hardest parts.

**Not covered by it:** Docker Desktop, an unplugged Mac, Node 24 on a Mac, Safari, a screen reader, and the fixes made since.

## Needs people

The steps of the three G1A scripts were tried by a program: the editor’s and the screen-reader user’s on a new Docker installation, and the developer’s with Node. That shows the steps work, not that anyone understands them.

- [New editor](session-editor.md)
- [New developer](session-developer.md)
- [Screen-reader user](session-screen-reader.md)
- [First-site interviews](first-site-interviews.md), which are open from G0

## Not covered

- **Collections made in the admin** came after both slices. [What has been shown](../g1/README.md) is on its own page.
- **An agent can change a field it was lent, but can’t read a draft’s words,** over HTTP or MCP. It can read [what the draft holds and may be given](../../../apps/server/src/mcp/README.md). The checks only speak the protocol. [Two published clients](../../../apps/server/src/mcp/README.md#not-done) were tried by hand.
- **An exhibition a colleague creates is theirs alone.** The site’s owner can’t open it or read its record.
- [Timing](../g1b/README.md#timing) for G1 is on G1B’s page.
- Firefox, Safari, a real phone, power loss, a full disk, more than two writers.
