# G1B · What has been shown, and what hasn’t

Each part of [G1B](../../roadmap.md#g1b--review-publication-and-recovery), with the check that shows it. **G1B isn’t accepted yet:** nobody new to Wiblet has tried it. It passes [together with G1A](#together-with-g1a) on the joined work. Everything here ran on one Linux computer with synthetic data. The owner has also [published from an installation on a Mac](../g1a/README.md#the-owners-run-on-a-mac), once.

| Mark | Means |
| --- | --- |
| ✓ | A repeatable check shows it |
| ◐ | Partly. The gap is named |
| ○ | Not shown |

## Correcting what is live

| Asked for | | Shown by |
| --- | --- | --- |
| Correct the date on the page and in the list, leaving out another editor’s unfinished cover and text | ✓ | [Journey](../../../apps/server/browser/publish.check.ts), first test. `correcting a date sends out only the date…` compares the page byte for byte, and every card in the list |
| Exact output, page title, pictures, and no private marks | ✓ | `public pages have the right title, picture and headers, and no trace of the editor`. The template has no other metadata |
| Lose the answer after the switch | ✓ | Journey: the server is killed after switching, before answering |
| Interrupt the check that follows | ✓ | `a server killed after the switch…` stays **not checked**. `a check that a newer release overtakes says nothing about either` |
| Publish a newer correction, reopen the old error, settle it by operation ID, repeat nothing | ✓ | `an old error screen, opened after a newer correction…` |
| Template and field changes that don’t fit | ✓ | `fields that no longer fit the page design…`, `a page design that needs more stops at every page without it…`, `a page design that leaves editing marks in…` |

## Item 4 · Exactly what was approved

| Asked for | | Shown by |
| --- | --- | --- |
| Conflicts stop a copy | ✓ | A newer correction: `a value the draft doesn’t have can go out…`. Two unsettled values in the browser: `unsent or conflicting work stops only the field it is on` |
| What is only in the draft stops a copy, until resolved | ✓ | `what is only in the draft stops a copy until it is included or finished` |
| Freeze a named copy, approve it, then change a field, an artist and an image | ✓ | `correcting a date…` changes all three after approval |
| Public pages and pictures match the copy, and newer work is shown apart | ✓ | The same test. The editor shows both **Draft** and **Test site** |
| An independent reviewer | ✓ | `nobody approves work they had a part in…`. Kit approves in the journey with their own sign-in. For words that two people’s edits were joined into, `a text two people wrote together…` |
| Image crops | ✓ | `a picture goes out framed as it was approved…`, on the page and in the list, with another framing left in the draft |

## Item 5 · Without the Workbench, and back again

| Asked for | | Shown by |
| --- | --- | --- |
| Stop management and load a page nobody has asked for | ✓ | Journey: server and PostgreSQL stopped, test site started again by itself |
| Restore an earlier release and keep the newer draft | ✓ | Journey: byte for byte what it was, with the draft still newer. `bringing back an earlier release…` |
| Going back only on the design keeps the content ID | ✓ | `a new page design goes out only when chosen, and going back to the old one keeps the content` |

## An imported site

The checks above use the local example. These use an installation, claimed and imported as [the setup guide](../../setup.md) says.

| Asked for | | Shown by |
| --- | --- | --- |
| Publish what was imported, with no code for it | ✓ | `its owner publishes an exhibition, and visitors get the site’s own page as it was approved`, against the template’s own output |
| Alone, or with someone who didn’t work on it | ✓ | `with a second person nobody approves their own work…` |
| By screen, and still there with Wiblet stopped | ✓ | [`setup.check.ts`](../../../apps/server/browser/setup.check.ts), last test |
| The same with Docker, where the test site can read only what is published | ✓ | `container.rehearsal.ts`, on the pull request |

## Item 6 · Someone new

| Asked for | | Shown by |
| --- | --- | --- |
| A fresh participant repeats the journey with the guides | ○ | Needs a person. [The session script](session.md) is ready |
| Timing measurements | ✓ | Below |

## Timing

Run `WIBLET_PLAYWRIGHT=… node apps/server/browser/timing.ts`. It takes about a minute and makes and removes a copy of its own.

24/12/2026 · 4 × Intel Xeon at 2.30 GHz, 16 GB, cloud virtual machine · Linux 6.18, Node 24.24.0, Chromium 158 without a window · browser, servers and PostgreSQL 17 on that one machine, so no network · two exhibitions, plain HTTP · the test site keeps no pages in memory and sends pages as `no-store`.

| Wait | Times | Middle | 95th | Longest |
| --- | --- | --- | --- | --- |
| Typing to preview | 30 | 14 ms | 25 ms | 36 ms |
| Typing to **Saved** | 30 | 792 ms | 799 ms | 802 ms |
| Pressing **Publish** to a visitor getting it | 10 | 84 ms | 103 ms | 103 ms |
| Pressing **Publish** to **Published and checked** | 10 | 178 ms | 184 ms | 184 ms |
| First page from a site just started | 10 | 6.5 ms | 19 ms | 19 ms |
| The same page again | 100 | 1.0 ms | 1.5 ms | 1.9 ms |

Saving waits for a pause in typing, which is most of its time. With so few tries, the 95th is only a hint. An earlier run, before the two slices were joined, had the same waits up to twice as long, and **Published and checked** at 803 ms, on the same kind of machine. These are observations, not budgets. A phone, a network and a larger site are unknown.

## Together with G1A

24/12/2026, on the machine above. G1B was moved onto a `main` that has all of G1A, and every suite was run there.

| Suite | Passed |
| --- | --- |
| `pnpm typecheck` | Yes. The admin’s screens have no typecheck yet |
| `pnpm test` · storage, delivery folder, test site | 76 |
| `pnpm --filter @wiblet-internal/admin test` | 270 |
| `pnpm test:server` · with MCP and releases | 205 |
| `pnpm --filter @wiblet-internal/admin test:browser` | 205 |
| `pnpm test:journey` | 21 |

None was skipped. One check failed once: a cover’s description was read 800 ms after typing, before it was saved, while seven browser suites shared the machine. It passed three times of three by itself and in the run counted here. The Docker path runs on the pull request.

The commits before `Use one invented Kit…` quote the results of the moment they were first made, before the slices were joined. This table is the joined result.

## The stop conditions

| Stop on | Seen |
| --- | --- |
| Data loss, or a conflict nobody is told about | None in these checks |
| A right that doesn’t hold | Review found some, now fixed and tested: approving one’s own words after more typing or after a colleague’s edit, and an approval that came back with a right |
| Draft leaking | Review found a title and a link ID shown to people without access, now fixed and tested |
| Different preview and release rendering | One, found after the owner’s run on a Mac by reading the code: a picture or a font written into a template as a `data:` address showed in the editor and in a copy’s preview, and not on the test site. Such a page was refused from then on, by `check` and by a release. Since 25/12/2026 a release makes a file of the site of each, and refuses only what can’t be one, and [a browser check](../../../apps/server/README.md#reading-a-site-project) tries it under the real policies. Otherwise one function draws both, and a copy’s preview is the stored public page |
| Repairing by hand | Review found one way to need it, now fixed and tested. A damaged pointer still needs a person, by design |

## Not covered

- **Found in review and not fixed yet.** Nothing wrong goes out in any of them:
  - **Start again** drops a deliberately different date if the draft’s own date has gone out meanwhile. It is still on the old copy.
  - One failed read of the test site switches the editor’s preview from it to the draft, labelled as the draft.
  - On a phone, opening **Menu** straight after a reload of a release screen can close it once.
  - Someone who published, lost the answer and every right, and then reloaded the page isn’t told there whether it worked. The server does know.
  - Many people waiting on one slow publish can delay ordinary saves for a few seconds.
- A second destination, two computers, power loss, a full disk or a real network.
- Screen readers, Firefox, Safari and a real phone. Phone widths were a resized window.
- An open question on a field. Nothing can raise one yet, so nothing stops a copy for it.
- Redirects from a page that is taken away.
- The home page is written around **Tides** and is missing until Tides is published.
