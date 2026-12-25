# 08a · Stages

Design for [G2](../roadmap.md#g2g5--earn-the-next-capability), 25/12/2026. **Built and not accepted. [Below](#order-of-work) says what is there, and [the evidence](../evidence/g2/README.md) what was shown.** Extends [08 · Publishing](08-publishing.md) and [09 · Workspaces](09-workspaces.md), and changes no accepted decision. Read against `main` at `3c1bc76`, and corrected after [two independent reviews](#what-the-review-changed).

**One set of drafts, and up to three sites that each serve their own release.** A redesign can sit on Test for a week while Production gets a corrected date the same afternoon. Moving Test’s work on afterwards keeps that date.

Everything runs on one computer with synthetic data. “Production” here is a stage that behaves like one. It isn’t a real deployment, and nothing here hosts or publishes anything.

## Words

| Word | Means |
| --- | --- |
| Stage | One of **Development**, **Test site** and **Production**. In the code it is a destination: `dev`, `test`, `production` |
| Release | What one stage served from one switch. Its name says where: `d-3`, `t-4`, `p-11` |
| Terms | What a stage is set to: its address, who may look, and what has to happen before something goes live there |
| Bring | Make a copy for one stage out of what another stage serves |

## What stays as it is

- Drafts are shared. A stage has no drafts of its own.
- [The delivery folder](../../internal/publishing/README.md#the-delivery-folder) alone decides what a stage serves. Each stage has its own, with its own pointer, generations and lock.
- A copy is fixed, belongs to one stage and starts from one release there. Approval covers that copy, that start and those terms.
- Nothing is published again to find out whether it worked.

G1’s tables are keyed by destination already, so rights, rules, approvals and history are separate for each stage without a change.

## An installation from before stages

| It has | After the update | After `wiblet stages` |
| --- | --- | --- |
| A test site with releases | Exactly that. Same address, same `t-` releases, same approvals, open to anyone on the computer | The same stage, now one of three. Its releases and history stay. It becomes private, which ends approvals that haven’t gone out |
| No publishing yet | The same | Three stages that serve an empty site |
| A copy waiting for approval | Still waiting | Needs approval again |

Production starts empty, as `p-0`. Its first release is usually everything Test has, brought over as one reviewed copy. Nothing goes there by itself.

No table is altered. **Only a test site may lack `terms`,** whether from before the update or made with `wiblet publishing` after it, and then it has G1’s: open, not listed by search engines, nothing asked first. A stage, its rules and its terms are written in one transaction, so none can be half made and open. Once there are terms, an older program can’t make or approve a copy: a trigger refuses one that doesn’t say it knows about them.

## Records

All in the `releases` schema, added beside what is there. Each is append-only like its neighbours, unless it says otherwise.

| Table | Holds |
| --- | --- |
| `terms` | The terms of a stage from one version of its rules on: `access`, `search`, `after`, `together`, `needs`, `fronts` |
| `previews` | A copy shown for a limited time: which, who opened it, when it ends. Only the end can be moved, and only earlier |
| `runners` | A program that may report on copies: its name, which is the one check it answers for, and the hash of its token. Only its end can be set |
| `evidence` | One report on one copy, by one version of one check |
| `pairs` | Two copies that were approved in one act |

**Terms and rules share one version number.** Changing either adds a row to `policies`, so it ends approvals and waits for a switch under way through what G1 already has. The newest `terms` row up to that version counts.

| Term | Values | Development | Test site | Production |
| --- | --- | --- | --- | --- |
| `access` | `private`, `open` | private | private | open |
| `search` | Whether pages may be listed by a search engine | no | no | yes |
| `after` | A stage where the same pages must have been served and checked first | – | – | off, or `test` |
| `together` | Whether it may be approved in one act with the stage before it. Kept only when it says no | – | – | yes |
| `needs` | Reports that must have passed, each with the version of the check that counts now | – | – | none |
| `fronts` | Other addresses that must give the same release | – | – | none |

A stage’s address is on its `destinations` row. Repeating `wiblet stages` with another port changes it, and takes a new version too. A copy says which address it was made for, so one made for the old address can’t go out.

`fixed`, the part of a copy that its digest covers, gets an optional `brings`: the stage and release it came from, the releases both sides had in common, what was kept and what the pages will stop showing. Left out for every other copy, so old copies keep their digest.

## Bringing work from one stage to another

`between({ from, to })` shows it. `bring({ operationId, from, releaseId, to, expectedGeneration, choices, removes, drops, note })` makes the copy. The source release is the one that stage serves, by name, so a newer one can’t slip in and a withdrawn one can’t be brought. `drops` is kept in the copy, so whoever approves it sees it too. Nothing is read from the drafts.

It takes `prepare` on the target, a part in the source, and seeing everything on both, as [below](#who-may-look).

### What both sides had in common

Each release has the one before it on its stage as a parent. One made by bringing has the release it came from as a second. The common base is the nearest release that both sides descend from. Generation 0 is empty on every stage, so it counts as one shared start. The design it was drawn with counts as none, because stages begin at different times: on a first bring the source’s design goes. Two releases [approved in one act](#two-approvals-in-one-act) count as one once both are live, if that was the last such act for each. Otherwise a value that went to both, and was then put back on Test, would look as if only Production had changed.

If there are several nearest ones, they must agree on a value for it to count as the base. Where they don’t, that value needs a choice.

### Value by value

| Source | Target | The copy gets |
| --- | --- | --- |
| Same as target | | That value |
| Changed since the base | As the base | The source’s. Listed under **Goes** |
| As the base | Changed since the base | The target’s. Listed under **Kept**, with the release that changed it |
| Changed | Changed differently | Nothing until someone chooses. Listed under **Needs a choice**, both values shown |

- **A value is one field of one entry.** Rich text counts as one value: two versions are shown whole and never joined.
- **An entry that is there on one side only** follows the same table, as does the page design. Taking away an entry the other side has edited needs a choice.
- **Any line can be turned round,** also one under **Kept**. That is how a design comes back after Production went back a release.
- **A missing value and an empty one are the same here,** because a site’s update can add a field to one side only.
- **Names of linked entries come second.** A release holds a name only while something in it links there. So the entries are settled first, and then each name that they need. A side without the name has no say in it.
- **A field that would vanish needs a yes.** If the target’s pages show a field, the copy’s would not, and it isn’t empty, the request has to name it in `drops`. Otherwise a kept date could be right in the data and gone from the page. A design’s list of fields can’t tell, because an imported one lists them all. So when the design changes, each field is tried: entries that have it are drawn by both designs with the value and without, a page of the site’s own by itself first, and a field that only the old one reacts to would vanish. It stops at three entries that show it now, or at fifty tried, so a loss only in some other entry isn’t found. A page of the site’s own can lose a field without another design, by getting a template that has no place for it. There what each stage’s design says of its templates decides, for every page.
- **Pictures:** what one was when it was published goes with the value that uses it. If both sides use one picture ID for different bytes, the copy is refused and names it.
- **Then it is an ordinary copy:** checked for gaps, for a design that doesn’t fit the fields, and for pages that would go. If every value and the design are the source’s, the copy is the source’s own bundle with the same digest, not a new build. If nothing would change, no copy is made.

**Who worked on it.** Every copy among the source’s ancestors, on any stage, that put a value in one of the fields that go out counts, with everyone who worked on it. The present rule looks at one destination only, for an ordinary copy too, and is widened to the site.

**Newer drafts stay newer.** A copy records, for each field it brings, how far the draft had got in the source’s latest copy, up to the named release, that changed that field. It is kept for each field, beside today’s number for each entry. Someone who edits a title after Test has it isn’t told later that Production “corrected” it.

### The worked example

| | Test | Production |
| --- | --- | --- |
| Start | `t-3` brought from `p-10`: 14 May, old design | `p-10`: 14 May, old design |
| Redesign on Test | `t-4`: 14 May, new design | |
| Live correction | | `p-11`: 16 May, old design |
| Bring `t-4` | | Common base `p-10`. **Goes:** the design. **Kept:** 16 May, changed in `p-11` |
| Publish | `t-4` exactly as tested | `p-12`: 16 May, new design |

If `t-4` said 18 May, the date would need a choice. If the correction lands after the copy was made, that copy can’t be published, because Production has moved on. The next one starts from `p-11`.

## Before something goes live

`approve` and `activate` ask all of this again, inside the stage’s turn, and `activate` once more just before the switch:

1. The stage serves the release the copy starts from, by generation. The same bytes under a newer generation don’t count.
2. The rules and terms are the version the person saw, and the address is the one in the copy.
3. The approver and the publisher still may, and can still see everything in it.
4. The site’s fields still fit the page design.
5. With `after: test`, Test serves this same bundle now, and it was checked as matching. A combined result is a new bundle, so it goes through Test first. This holds for urgent corrections too, which is why it is off unless an owner’s operator turns it on.
6. Every report in `needs` has passed for this copy, under the current version of that check.

**Asking about a lost answer looks at every stage.** `operation(id)` names none, so the server first makes sure that no stage is mid-switch and that each folder’s records are in the database. Only then may it say `not-applied`.

### Two approvals in one act

`approve` takes either one intent or two. Both are recorded, or neither.

- Both copies must have the same bundle, so the person has seen exactly what goes to each. If Test and Production would end up with different pages, they are reviewed separately. What the first copy’s screen says of the second is only what could differ: its start and note, how many values change, another page design, whether it goes back a release, and what would go.
- Production’s terms must not say `apart`, and must not say `after` for that stage, because then Test has to be seen first.
- The person must be allowed to approve both, by each stage’s own rules.
- Both stages’ turns are taken, always in the order of their IDs.
- The one act is `approve` with a second intent in `also`. Each names its own target, start, terms and operation ID. Publishing is still one act for each stage, and each asks everything again.
- Publishing on Test doesn’t touch Production’s approval. Production moving, a change of its terms or address, or the approver losing that right ends it.

## Who may look

G1’s test site is open, so its code could say “every visitor has it”. That stops being true.

**A private stage asks on every request,** for pages and pictures alike. Without a valid visit it gives the same `401` for every address, so it doesn’t tell what exists or which release it has. Its answers are `private, no-store`.

1. **Open Test site** in the admin is an ordinary link to `/open/test` on the server. It checks that this person takes part in that stage and can see every value the release holds. A value that an open stage serves too counts as seen, if both are drawn with the same page design. Otherwise the open one may hold it without showing it.
2. The server gives an address with a ticket. It works once and for one minute. The stage remembers the ones it has seen, and refuses any made before it started. Tickets stay out of its log.
3. The stage swaps it for a cookie of its own: `HttpOnly`, `SameSite=Strict`. The cookie is a different thing from the ticket, so a copied address is worthless afterwards.

**A visit is for one generation and lasts 15 minutes at most.** A newer release can hold something this person may not see, so it has to be opened again. A right that ends by itself ends the visit no later than that right.

Both are signed with a key that belongs to that one stage and lies beside what it serves. The stage needs no database for this, so it keeps working, and keeps refusing, with management stopped. Whoever can read the key can read the pages anyway.

- **Whatever takes a right away in the terminal makes a new key,** on an open stage too, in the stage’s turn and before its change is committed: `wiblet allow`, and `stages` or `publishing` with the other word. Tickets are made in that turn too, so none can carry an old right under the new key. That ends every open visit there and every open copy. A session ended with `wiblet end-sessions` ends in Wiblet at once, and a visit it had opened within its 15 minutes. A crash in between closes visits and changes no right. Access taken away in any other way, such as to one field of a draft, ends a visit within its 15 minutes. That is the longest delay, and the guide says so.
- **The folder says whether a stage is private,** and the program reads that on every request. Closing a stage writes the folder first and commits after. Opening one commits first. The server puts a folder that disagrees right when it starts, always from the database, and so does a command that finds nothing to change. A second, empty file says that the folder is a stage’s, so a lost first one shuts it instead of opening it.
- **The server looks from outside.** `wiblet stages` calls a stage private only when a request without a visit gets `401`, or nothing answers there. Every switch on a private stage asks the same first. A test site still running from before the update is found that way, and the person is told to restart it.
- **One question guards everything about a private stage:** takes part, and sees all of it. It covers opening, approving and publishing a copy, bringing from or to the stage, its history, its served pages and which release it has. Someone it turns away gets the answer for a stage that isn’t there. A refusal never quotes a title or an address they can’t see.
- **Each cookie is named for its installation and stage,** because a browser sends cookies to every port of an address. Development and Test can be open side by side.
- **What `brings` and `after` tell about a private stage** is only for people who pass the same question there. Others read that it came from another stage, or that something has to happen elsewhere first. What stops showing here isn’t part of that: everyone who may approve the copy reads it. A copy also remembers what the other stage served when it was made, so each value left behind then has to be theirs to see too. Which release a third stage had is told only to who passes the question there.
- **`/-/` is Wiblet’s own on every stage.** A page design that uses such an address is refused.

### A copy, for a limited time

**Open this copy** shows a fixed copy as whole pages in a window of its own, on an address used for nothing else: port 4328, or `COPIES_PORT`. (`PREVIEW_PORT` was taken by a developer’s preview of a project folder.) `/open/copy/<its ID>` on the server is an ordinary link to it, like `/open/test`. Docker has no service for it yet, because each stage there has a volume that no other program reads. It takes the same right as opening the copy in the admin.

- One browser shows one copy at a time. Opening a second while the first is still open says so, and asks before it takes its place, so no window changes to another copy unseen. That holds after the 15 minutes of a visit too, because a window may still show it.
- Each person opens their own, and ends their own. Opening it again doesn’t move its end.
- It ends after an hour, or up to a day if asked for. Each visit to it lasts 15 minutes, like any other, and is opened again from the admin, which asks about the person’s rights each time. The end is written beside the pages, so it holds with management stopped and for a browser that still has its cookie.
- Ending it early, publishing on that stage, or taking away a right there ends it at once. The program reads all three from the stage’s own folder: the file that says it is open, the pointer and the key. So whatever publishes or takes a right away can’t forget it.
- A change of who may look at that stage makes a new key as well, so it ends copies too.
- Ended, unknown and never made give one answer. The files are removed the next time the server looks.
- The database keeps who opened which copy and until when.

## What visitors get, and when

| | Private stage | Open stage |
| --- | --- | --- |
| Pages | `private, no-store` | `no-cache` with an `ETag` made from the stage and the bytes. A browser asks each time and gets `304` if nothing changed |
| Pictures, named by their bytes | `private, no-store` | Kept for a year, as now |
| Search | `noindex` | Nothing said, unless `search` is off |
| `x-wiblet-release` | On pages: the release it came from. Not on a `401` or a picture | The same |

**A switch is one thing, and visitors having it is another.** `check` asks for every page and picture. It says for each: as published, still an earlier release, different, or no answer. It looks again for up to two seconds before it calls a page late. `check` makes itself a visit to a private stage. An open stage can have several front addresses, in `fronts`, and each is asked. A private one has none, because nothing may keep its pages. A picture is judged by its bytes alone, because a kept one is still right. If one is late the screen says which release it still gives. It never says that all visitors have it.

## Enquiries while the CMS is down

G3 builds forms. G2 only proves the part under them: [the receipt](07-bridge.md#the-bridge-is-a-receipt-boundary-not-a-proxy).

**[A small program of its own](../../apps/intake/README.md), not started unless asked for.** It takes named, synthetic submissions, and writes each to its own storage before it answers. It has no database, no management login and no way to publish. `apps/site` stays read-only.

- **The port decides the stage.** Whatever a request says about a stage is refused.
- **One file for one attempt,** named by the hash of form and attempt key, holding the receipt, what was sent and what is still to be done with it. It is flushed, linked into place, and the folder flushed too, before anyone gets an answer. Two at once make one, and the one that came second flushes the folder as well. The same again gives the first receipt, also once new ones are refused. The same key with other words is refused.
- **Test and Production never share a receipt,** also for the same form and key.
- **Management fetches,** commits to `intake.receipts` and then marks it as taken, in a file beside it. The receipt itself is never written again. A lost mark means fetching it again, which adds nothing. When it starts it looks at all of them once, marked or not, because a database put back from an earlier copy may lack some.
- **Cut off from management** it follows [23](23-security.md#confirmed-product-decisions--23122026): refuse, except for forms named as low-risk, and those only for their own short time. The server renews the policy file while it runs and its database answers, because without that it can’t take what comes. The program never renews it.
- **It refuses clearly** when storage fails, when too much waits, or when the time is over. What it confirmed stays.

Files and one shared volume are a mechanism for one computer. Pairing two hosts, a real form, sending anything on and [recovering a lost Bridge](31-recovery.md) are not in this.

## Findings and reports

Follows [32](32-quality.md#a-correction-not-a-suite-to-manage). A copy lists what is wrong with its pages, compared with what the stage serves now: **new**, **there already**, or **put right**.

| Finding | Consequence |
| --- | --- |
| A page that search engines may list now would ask them to stay away, on a stage where `search` is on | Stops the copy. Nobody can wave it through |
| A page asks for a picture or file the copy doesn’t have | Stops the copy, unless the stage serves pages with that gap already. An old one doesn’t hold up an unrelated correction, and the first release of an empty stage is only told |
| A link leads to no page | Said, not stopped. An old one doesn’t hold up an unrelated correction |
| A required report hasn’t come | Holds the copy. The words are that it is missing, not that the site is wrong |
| A required report failed | Holds the copy, and says what and where |
| It failed and later passed on the same copy | **Unstable**. Holds the copy, and both stay on record |

“Now” is the release the copy starts from, which is the same thing for every copy that can still go out. Search counts only on an open stage: nobody can list a private one. [What counts exactly](../../internal/publishing/README.md#what-is-wrong-with-its-pages).

**[One optional runner](../../tools/phone-controls/README.md):** a program that opens each changed page at 390 px and reports a control that is cut off. It brings its own browser, so a bare installation needs none. The operator adds it with a token of its own, which lets it read the copies that wait for its report and answer for them, and nothing else. A report names the copy’s digest, the terms and the version of the check, so a copy made after a live correction starts without one. A copy it has failed still waits for it, so it can be looked at again. Once it has passed, the pages are closed to it. If its runner is removed, a report stops counting. [What it may ask](../../internal/publishing/README.md#reports-by-a-program-of-your-own).

## In the terminal

| Command | Does |
| --- | --- |
| `wiblet stages [solo\|team]` | Adds the stages that are missing. Repeating it changes nothing that is there, unless the word differs or a port does |
| `wiblet stage <stage> <setting>` | One term at a time: `open` or `private`, `after-test` or `any-time`, `together` or `apart`, `search` or `no-search`, `needs <check> <version>` or `needs-nothing`, `front <address>` or `no-fronts` |
| `wiblet allow <email> <stage> <rights>` | `prepare`, `approve`, `publish` or `nothing`. Replaces what they had there |
| `wiblet site copies` | Shows whole copies for a limited time. `wiblet site all` does so beside the stages |
| `wiblet runner <name> [remove]` | Makes a runner’s token, or ends it |

`wiblet publishing` is for a site without stages, and says so on one that has them. With Docker the extra sites are in a Compose profile, `stages`, each with a volume of its own, so no stage can read another’s.

## In the admin

**There.** [How each works](../../apps/admin/releases.md). [The rules](../../apps/admin/ui-guide.md) hold.

- **Stages**, at **Releases**: a card each, with what it serves, since when and by whom, whether it was checked, what waits there, and how it stands to the next, as in “Test site has 2 changes that Production doesn’t. Production has corrections of its own.”
- **Changes** and a review ask where to. The last choice stays for that tab, and without one it is the test site. Someone who takes part in one stage isn’t asked.
- **Bring to Production:** Needs a choice, Goes, Kept, and last what Production loses, because every choice can change that. Then the ordinary copy screen.
- **One approval for both** appears only where the server says it may, and is never ticked for anyone.
- **A copy** lists what is wrong with its pages and what reports say, and opens whole in a window of its own.
- The destination is named in every button that does something there.

A solo owner with one stage sees what they see today.

## Budgets

From [what G1 measured](../evidence/g1b/README.md#timing), on that kind of machine, set before any G2 code. A miss is reported as one. They cover this computer, not a network or a phone. [What was measured](../evidence/g2/README.md#timing). Every wait is within its budget. Nothing yet says when a page’s pictures are over theirs.

| Wait | G1, 95th | Budget, 95th |
| --- | --- | --- |
| Typing to preview | 25 ms | 50 ms |
| Typing to **Saved to draft** | 799 ms | 1,000 ms |
| Pressing **Publish** to a visitor getting it, on any stage | 103 ms | 250 ms |
| Pressing **Publish** to **Published and checked** | 184 ms, once 803 ms | 1,000 ms |
| Every page of a stage giving the new release | not measured | 1,000 ms after the switch. Later than 2,000 ms is shown as late |
| First page from a stage just started, management stopped | 19 ms | 50 ms |
| The same page again | 1.5 ms | 5 ms |
| Showing what would go from one stage to another, two exhibitions | new | 500 ms |
| The same with 300 | new | 2,000 ms |

| Weight, for each template | Seen in the two examples | Budget |
| --- | --- | --- |
| HTML with its styles | 1.4 to 4.6 KB | 50 KB |
| Script | none | none, unless a template declares one, which none can yet |
| Pictures on one page | under 5 KB, drawn | 500 KB, said as a finding and not stopped |

## What G2 has to show

| Case | How |
| --- | --- |
| Three different builds at once | Each stage serves another design and other content. Every page and picture is compared across all three |
| Two activations race | Two server processes, two approved copies from one release, many rounds. One wins each time and the other is told. Also a correction against a bring, and after going back to the same bytes |
| The target is corrected mid-review | The worked example, with and without two dates |
| Publishing is interrupted | A real process killed at each step on one stage, while another publishes. Each stage comes back with its own truth |
| A preview expires | With the clock, by hand, and with management stopped. Old cookie, old ticket, pictures and pages |
| Cold reads | Every stage started afresh with management and database stopped |
| Nothing private leaks | Every address of a private stage without, with a wrong and with an old key. A cache in front of all three stages |
| Late visitors are reported | A front that holds on to pages |
| Receipts survive an outage | [The cases A to F](../../apps/intake/README.md#what-was-tried), from a draft of the Bridge guide, with the program killed between writing and answering |
| Two approvals in one act | All or nothing, each reason to refuse, and one person’s Production right taken away after Test |
| An older structure | A site update while Production still serves the design from before it, then a correction there, then a bring |
| A phone | Choosing on the page, turning or resizing, and coming back to the same place |
| Findings | An accidental `noindex`, an old broken link, a cut-off control and a missing runner, each with its own consequence |

The gate’s stop conditions are in [the roadmap](../roadmap.md#g2g5--earn-the-next-capability). An automated check doesn’t stand in for the people G1 still waits for, or for someone new telling which stage visitors see.

## Order of work

Each is merged by itself after an independent review, and leaves `main` usable.

1. Three stages, their terms, private access and the commands. **There:** [what each does](../../internal/publishing/README.md#several-stages)
2. Bringing work across, and `after`. **There:** [how to ask for it](../../internal/publishing/README.md#from-one-stage-to-another), and [its screen](../../apps/admin/releases.md#bringing-work-to-another-stage)
3. Two approvals in one act, and rights by stage. **There:** [how to ask for it](../../internal/publishing/README.md#two-stages-one-approval)
4. Late pages, cold reads, races and interruptions. **There:** [what a check says](../../internal/publishing/README.md#when-an-answer-is-lost)
5. Copies for a limited time. **There:** [how to open one and what ends it](../../internal/publishing/README.md#a-copy-for-a-limited-time), and [its button](../../apps/admin/releases.md#on-a-stage)
6. Receipts. **There:** [what is kept, and how to try it](../../apps/intake/README.md)
7. Findings and reports. **There:** [what a copy says of its own pages](../../internal/publishing/README.md#what-is-wrong-with-its-pages), and [what a runner may ask and say](../../internal/publishing/README.md#reports-by-a-program-of-your-own). [The runner for phones](../../tools/phone-controls/README.md) comes with it. [The copy’s screen](../../apps/admin/releases.md#on-a-stage) lists both
8. The screens. **There:** [how each works](../../apps/admin/releases.md#stages)
9. Evidence and timings against the budgets. **There:** [what was shown, and what wasn’t](../evidence/g2/README.md)

## What the review changed

The first independent review found ten things to settle before building, and a second one of the corrections found three more with some gaps. All are above: visits bound to one release, a stage that is private in name only, half-made stages, a lost answer that asked one stage, calls that said too much about a private stage, names of linked entries, drafts that looked newer than they were, a date the new design has no place for, a shared starting point after two approvals in one act, flushing a receipt’s folder, the design of an empty stage, how to tell that a design stopped showing a field, and visits to a copy that outlived a lost right.

**Known limits.** After a site’s update has dropped a field, a stage that still shows it can’t have that field corrected by itself: bring newer work there, or go back a release. If someone keeps the target’s value every time and nothing else goes, the same choice comes up next time.

**Not in this:** a stage with its own drafts, scheduled releases, more than three stages, secrets for services, redirects, agents that approve or publish, two computers sharing a folder, and real hosting.
