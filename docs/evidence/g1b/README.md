# G1B · What has been shown, and what hasn’t

Each part of [G1B](../../roadmap.md#g1b--review-publication-and-recovery), with the check that shows it. **G1B isn’t accepted yet:** nobody new to Wiblet has tried it, and it must pass together with a finished G1A. Everything here ran on one Linux computer with synthetic data.

| Mark | Means |
| --- | --- |
| ✓ | A repeatable check shows it |
| ◐ | Partly. The gap is named |
| ○ | Not shown |

## Correcting what is live

| Asked for | | Shown by |
| --- | --- | --- |
| Correct the date on the page and in the list, leaving out another editor’s unfinished cover and text | ✓ | [Journey](../../../apps/server/browser/publish.check.ts), first test. `correcting a date sends out only the date…` compares both pages byte for byte |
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
| Typing to preview | 30 | 29 ms | 47 ms | 80 ms |
| Typing to **Saved to draft** | 30 | 813 ms | 839 ms | 841 ms |
| Pressing **Publish** to a visitor getting it | 10 | 120 ms | 148 ms | 148 ms |
| Pressing **Publish** to **Published and checked** | 10 | 803 ms | 836 ms | 836 ms |
| First page from a site just started | 10 | 13 ms | 35 ms | 35 ms |
| The same page again | 100 | 1.9 ms | 4.8 ms | 26 ms |

Saving waits for a pause in typing, which is most of its time. With so few tries, the 95th is only a hint. These are observations, not budgets. A phone, a network and a larger site are unknown.

## The stop conditions

| Stop on | Seen |
| --- | --- |
| Data loss, or a conflict nobody is told about | None in these checks |
| A right that doesn’t hold | Review found some, now fixed and tested: approving one’s own words after more typing, and an approval that came back with a right |
| Draft leaking | Review found a title and a link ID shown to people without access, now fixed and tested |
| Different preview and release rendering | None. One function draws both, and a copy’s preview is the stored public page |
| Repairing by hand | Review found one way to need it, now fixed and tested. A damaged pointer still needs a person, by design |

## Not covered

- A second destination, two computers, power loss, a full disk or a real network.
- Screen readers, Firefox, Safari and a real phone. Phone widths were a resized window.
- An open question on a field. Nothing can raise one yet, so nothing stops a copy for it.
- Redirects from a page that is taken away.
- The home page is written around **Tides** and is missing until Tides is published.
