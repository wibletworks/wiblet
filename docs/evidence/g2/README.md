# G2 · What has been shown, and what hasn’t

Each case that [the design](../../architecture/08a-stages.md#what-g2-has-to-show) and [the roadmap](../../roadmap.md#g2g5--earn-the-next-capability) ask for, with the check that shows it. **G2 is built and not accepted.** Nobody new to Wiblet has tried it, and no automated check here stands in for a person. It can’t be accepted before [G1](../g1b/README.md), which still waits for people too. Everything ran on one Linux computer with synthetic data. “Production” is a stage that behaves like one.

| Mark | Means |
| --- | --- |
| ✓ | A repeatable check shows it |
| ◐ | Partly. The gap is named |
| ○ | Not shown |

The checks are in `apps/server/test`, unless a row says otherwise. They use a real PostgreSQL, real folders and the real site program. The stages run inside the test’s own process, except where a row says that a process of its own was used. Checks in a `browser` folder use a real Chromium and ran on GitHub, for the pull requests that brought them.

## Three stages

| Asked for | | What was tried | It doesn’t show |
| --- | --- | --- | --- |
| Three different builds at once. Every page and picture compared across all three | ✓ | `release-late.test.ts`: `three really different sites at once…`. Each has another design, title, date and cover, and an exhibition no other stage has. All 10 addresses that any of them has are asked for on all three, by themselves and through a shared cache, first with two stages private and then with all three open: 360 answers, each the bytes approved for that stage or its own **Page not found**. `release-stages.test.ts`: `three stages serve three builds at once…` has their names, rights and history | A site of any size: two exhibitions that all three have, and one more each, with small drawn pictures |
| Two activations race. One wins each time and the other is told | ✓ | `release-races.test.ts`, with processes of their own that start at the same moment. `two servers publish two approved copies…`: 8 rounds, won 2 and 6 in the run below. `a correction races what is brought from Test, and an approval from before the same bytes came back…`: 3 rounds, each followed by going back to the same bytes. `six servers publish on three stages at once…` | 14 races in all, on one computer. The processes only publish: they aren’t whole Wiblet servers |
| The target is corrected in the middle of a review | ✓ | `release-bring.test.ts`: `a redesign that was tested goes, and a date corrected live in the meantime stays` is the worked example. The copy from before the correction can’t be approved. `two different values need a choice…` is the one with two dates | Whether someone understands the choice. [Needs a person](session.md) |
| Publishing is interrupted on one stage, while another publishes | ✓ | `release-races.test.ts`: `one stage’s server is killed at each step…`. A process is really killed at 4 steps, for 3 pairs of stages. The other one is held in the middle of its publishing, at that same step, until the first is dead. Each stage comes back with its own release, and a late request changes nothing | No power loss, and PostgreSQL itself wasn’t killed |
| A preview expires: with the clock, by hand, and with management stopped | ✓ | `release-previews.test.ts`, all nine. `it ends with its time…`, `ending it by hand, publishing on that stage and taking a right away…`, and `with management and the database stopped…`, where every copy that had ended is asked for again with its old cookie, a used and an unused link, a page and a picture | The clock was moved, not waited for. No browser was used |
| Cold reads: every stage started afresh | ✓ | `release-late.test.ts`: `with the database stopped, every stage started afresh…`. [The timing](#timing) does it with the programs themselves: `wiblet start` and its database stopped, and Production and Test site started 50 times each | Development only in the first. The computer itself wasn’t restarted |
| Nothing private leaks: every address without a key, with a wrong one and with an old one, and a cache in front of all three | ✓ | `release-late.test.ts`: `every address of a private stage gives the same answer…`, with no cookie, one from before a right was taken away, one for an earlier release and one signed with another stage’s key. `one shared cache in front of all three stages…`. `release-stages.test.ts`: `someone who can’t see one value on a private stage gets nothing of it, by any way in`. `release-bring.test.ts`: `someone who can’t see all of Test hears nothing of it…` | The cache is a small one written for the test, which does what the headers let it. No real product was tried, and nobody measured whether a refusal takes longer for an address that exists |
| Late visitors are reported | ✓ | `release-late.test.ts`: `a front that catches up in time is no news, and one that doesn’t is named with the release it still gives`, and `an old name on other words isn’t an earlier release…` | The fronts are stand-ins on the same computer |
| Receipts survive an outage, cases A to F | ✓ | `intake.test.ts` has A to D by letter, and `apps/intake/test/serve.test.ts` A, C to F and `killed at each step before the answer…`. The program and the server that fetches are really killed. [Each case](../../../apps/intake/README.md#what-was-tried) | The times were made shorter: 1 and 7 seconds instead of 30 and 120. In case A the server is stopped, not killed. No power loss, no form and nothing is sent on. In D nobody is told beforehand how long it can take |
| Two approvals in one act | ✓ | `release-pairs.test.ts`, all nine. `both or neither…` and `different pages are reviewed one by one…` have the reasons to refuse. `Test going out, or its rules changing, leaves Production’s approval. Losing the right to publish there stops it` takes the right away after Test has gone out, and `a right taken away while the switch is on its way there…` does so during it. `browser/stages.check.ts` does it on [the screen](#the-screens) | Two people at once on that screen. Two approvers there were stand-ins |
| An older structure: a site’s update while Production serves the design from before it, a correction there, then a bring | ✓ | `release-stages-installed.test.ts`: `a site’s update drops a field, Production still serves the design from before it and is corrected, and Test’s work still comes across`. In an installation, over HTTP. The corrected date stays, and the field that goes has to be agreed to. `release-bring.test.ts`: `an entry that Test made under a design without a field gets it…` has the reverse, without an update | An update that drops one field. One that adds a field or changes a list wasn’t tried with a correction in between |
| The site’s own pages, menus and design move between stages | ✓ | `release-stages-parts.test.ts`, all ten, in an installation and over HTTP. Three stages that each have a page, a menu, a colour or a phone number of their own: every address on all three, and the same refusal at every address of the two private ones. A correction of one page on Production, with what waits on Test left there. A page and its menu brought to a Production that had corrected another page and the other menu. A menu changed on both, chosen whole. A page with the newer page design it needs, and a detail that design has no place for. A page taken off. The whole copy before it goes out, page by page what visitors then get. One approval for two stages, and an earlier release back on one of them. `release-site.test.ts`: `pages, menus and settings go on to another stage value by value…` has a phone number changed on both. A corrected page that gets another template, and one whose address another page takes: each asks before [words go](#found-while-trying-pages-and-menus) | One invented site with two templates and at most six pages. A menu changed on both isn’t merged item by item |
| A phone: choosing on the page, turning or resizing, and coming back | ✓ | `browser/stages.check.ts`, the last one, at 390 px. A date is chosen by pressing it in the page of the draft, the window grows to 1,280 px and shrinks again. The same field is still chosen, with the same value, and the same page is still shown | The window of a computer was made narrow. **No real phone was held, turned or touched,** and that needs [a person](#needs-a-person) |
| Findings: an accidental `noindex`, an old broken link, a cut-off control and a missing runner, each with its own consequence | ✓ | `release-findings.test.ts` for the first two: `an accidental noindex stops a copy for Production…` and `an old broken link stays said and never holds up an unrelated correction…`. `release-reports.test.ts`: `a report that hasn’t come holds the copy, and the words don’t blame the site…`. `phone-controls.test.ts`: `what it finds holds the copy…` `browser/phone-controls.check.ts` has the runner’s own Chromium: `a control that is cut off is named, with the side` | The two halves of the last one were tried apart: the browser on made-up pages, and the talking with a stand-in for the browser |

Run on the commit of this page, 25/12/2026, none skipped:

| Command | Passed |
| --- | --- |
| `node --test --test-concurrency=1` with every file in `apps/server/test`, shared between four copies of the repository | 578 |
| `node --test internal/publishing/*.test.ts apps/site/test/*.test.ts apps/intake/test/*.test.ts` | 34 |
| `node --test internal/persistence/*.test.ts` | 60 |
| `pnpm --filter @wiblet-internal/admin test` | 445 |
| `pnpm typecheck` | Yes |
| On GitHub, for the change that brought the screens: every check in `apps/admin/browser` and `apps/server/browser`, and the Docker path on two kinds of processor | Yes |

### Found while trying pages and menus

Each was about [bringing work](../../../internal/publishing/README.md#from-one-stage-to-another) from Test site to Production. They are fixed, and `release-stages-parts.test.ts` has a test for each.

- **A correction could stop showing, and nothing asked.** Someone corrects a page’s words on Production. On Test that page gets a template that has no place for words. Bringing Test listed the words as **kept**, and the page went out without them. The same happened if the page was taken off on Test and another one got its address. Now each field that visitors would stop seeing is named, and nothing goes until someone agrees.
- **A refusal gave the wrong advice.** If Test’s newer page design had lost a template that a page on Production uses, it said to include the newer page design, which was the one being brought.
- **A page could be called “Page”** in a refusal about a menu that goes to it.

## The screens

[How each works](../../../apps/admin/releases.md#stages). `apps/server/browser/stages.check.ts` goes through this in one Chromium, with the real server, a new database, the three stages and the program for whole copies. Nothing is a double.

1. An owner publishes the first exhibition on Test site and brings it to an empty Production, which then has exactly what Test site had.
2. They correct its closing date on Production only, then change the date and the room on Test site only. **Releases** says that Test site has two changes and that one needs a choice.
3. A colleague compares the two on a phone’s width. Their right to Production ends meanwhile. The screen empties by itself, and they can’t make a copy.
4. The owner keeps Production’s date and takes the room. They open the whole copy in a window of its own, approve it and publish it. Production has the corrected date and the new room. The copy’s window is over. Test site opens from Wiblet, and not for a stranger.
5. One new sentence goes to both by one approval, and each is published by its own button. Production doesn’t have it until then.
6. On a phone’s width, a field chosen in the page stays chosen while the window grows and shrinks again.

`apps/admin/browser/stages.check.ts` has the states that are hard to reach that way, with a stand-in for the server and at 1,280, 390 and 320 px: slow, lost and refused answers, a stage that moves meanwhile, hundreds of lines, and that nothing moves on the page when an answer comes. `apps/admin/browser/pages.check.ts` has the lists that name the stage they compare with.

What these don’t show: another browser, a real phone, a screen reader, or that anyone understands the words. A long report can still move what is under it on a phone.

## Timing

[The budgets](../../architecture/08a-stages.md#budgets) were set before any G2 code, and every wait is within its own. One was missed at first, [with 300 exhibitions](#found-while-measuring). [`stages-timing.ts`](../../../apps/server/test/stages-timing.ts) starts a new installation with the commands of [the setup guide](../../setup.md), sends the same requests as the admin and asks the stages as a visitor does. It removes what it made. If you stop it half-way, the next run removes the installation it left.

```sh
node apps/server/test/stages-timing.ts publish   # two exhibitions on all three stages, 1½ minutes
node apps/server/test/stages-timing.ts cold      # each stage just started, 1 minute
node apps/server/test/stages-timing.ts many      # 300 exhibitions, 5 minutes
node apps/server/test/stages-timing.ts weight    # what the pages of the two example projects weigh
```

A number after the word changes the 50 rounds. It needs the PostgreSQL image, as [the tests do](../../../apps/server/README.md#test-it), and shares a folder with `browser/setup.check.ts`, so don’t run both at once.

25/12/2026 · 4 × Intel Xeon at 2.30 GHz, 16 GB, cloud virtual machine · Linux 6.18, Node 24.24.0 · servers, PostgreSQL 17 and visitor on that one machine, so no network · plain HTTP, no browser. Each was run twice, and both runs are given. **Typing needs a browser,** so `apps/server/browser/timing.ts` measured it on one of GitHub’s computers: 4 × AMD EPYC 7763, 16 GB, Linux 7.0, Node 24.22.3, Chromium 153.

| Wait | Times | Middle | 95th | Longest | Budget, 95th | |
| --- | --- | --- | --- | --- | --- | --- |
| Typing to preview, on GitHub, with one place to publish | 2 × 30 | 16 and 16 ms | 20 and 20 ms | 61 ms | 50 ms | Kept |
| Typing to **Saved to draft**, the same | 2 × 30 | 795 and 795 ms | 800 and 800 ms | 834 ms | 1,000 ms | Kept |
| Pressing **Publish** to a visitor getting it, Production | 2 × 100 | 45 and 45 ms | 56 and 58 ms | 63 ms | 250 ms | Kept |
| The same, Test site | 2 × 100 | 86 and 83 ms | 101 and 102 ms | 119 ms | 250 ms | Kept |
| The same, Development | 2 × 50 | 88 and 87 ms | 106 and 108 ms | 154 ms | 250 ms | Kept |
| The same, Production with 300 exhibitions | 2 × 100 | 142 and 139 ms | 171 and 170 ms | 180 ms | 250 ms | Kept |
| Pressing **Publish** to published and checked, Production | 2 × 50 | 163 and 162 ms | 182 and 181 ms | 212 ms | 1,000 ms | Kept |
| The same, Test site | 2 × 50 | 201 and 198 ms | 221 and 232 ms | 262 ms | 1,000 ms | Kept |
| The same, Development | 2 × 50 | 197 and 199 ms | 219 and 222 ms | 281 ms | 1,000 ms | Kept |
| The same, Production with 300 exhibitions | 2 × 50 | 559 and 553 ms | 619 and 591 ms | 633 ms | 1,000 ms | Kept |
| Every page of a stage giving the new release, 4 pages, Production | 2 × 50 | 48 and 47 ms | 59 and 53 ms | 67 ms | 1,000 ms | Kept |
| The same, Test site | 2 × 50 | 87 and 82 ms | 107 and 93 ms | 108 ms | 1,000 ms | Kept |
| The same, 302 pages, Production | 2 × 50 | 349 and 350 ms | 388 and 387 ms | 403 ms | 1,000 ms | Kept |
| First page from a stage just started, management stopped, Production | 2 × 50 | 9.1 and 7.9 ms | 11 and 9.7 ms | 13 ms | 50 ms | Kept |
| The same, Test site | 2 × 50 | 9.7 and 9.1 ms | 12 and 11 ms | 16 ms | 50 ms | Kept |
| The same page again, Production | 2 × 200 | 2.5 and 2.2 ms | 3.5 and 3.2 ms | 5.4 ms | 5 ms | Kept |
| The same, Test site | 2 × 200 | 2.6 and 2.4 ms | 3.8 and 3.3 ms | 6.8 ms | 5 ms | Kept |
| Showing what would go from Test site to Production, two exhibitions | 2 × 50 | 35 and 29 ms | 41 and 40 ms | 48 ms | 500 ms | Kept |
| The same with a new page design, so that each field is tried | 2 × 50 | 49 and 42 ms | 58 and 60 ms | 146 ms | 500 ms | Kept |
| Showing it with 300 exhibitions | 2 × 50 | 743 and 777 ms | 916 and 912 ms | 1,044 ms | 2,000 ms | Kept |
| The same with a new page design | 2 × 50 | 875 and 897 ms | 1,041 and 1,052 ms | 1,087 ms | 2,000 ms | Kept |

- **The time begins with the request to publish,** as G1’s did, on a copy that is made and approved. “Every page” counts from the same moment, which is before the switch.
- **On a private stage a visitor has to be let in again,** because a visit is for one release. That is in the time.
- **Someone who may do it alone presses once,** and Wiblet makes the copy, approves it and publishes it. To a visitor that took 160 ms at the 95th on Production with two exhibitions, 231 ms on the slowest stage, and 1.5 s with 300. It has no budget.
- **Nothing else ran on that computer.** With other checks running, “the same page again” went to 6.0 ms once, over its 5. In G1 it was 1.5 ms. A request has also had to read who may look since then.
- **With 1,000 exhibitions,** listing what was never published takes about 3 seconds, measured apart. What would go from one stage to another wasn’t measured there. **One copy with all of them is refused after 7 seconds,** and [a site can’t grow far past 800 pages yet](#not-covered).
- **Not measured:** Test site and Development with 300 exhibitions, where people are let in again after each release, and Development just started. Typing was measured in the local example with one place to publish, not in an installation with three stages.
- **A phone, a network and a large picture are unknown.** So is a large site with pages and menus of its own: both example projects are measured as they are.

| Weight | `projects/gallery` | `projects/quarry-steps` | Budget | |
| --- | --- | --- | --- | --- |
| HTML with its styles, each page | 2.2 to 2.9 KB | 2.2 to 2.5 KB | 50 KB | Kept |
| Scripts | none | none | none | Kept |
| Pictures on one page | up to 1.3 KB, drawn | up to 0.4 KB, drawn | 500 KB | Kept |

These are the projects’ own fixtures, with pictures counted as the files visitors get. **They say nothing about a site with photographs.** The design also asks for a finding on a copy that goes over 500 KB. None is built.

### Found while measuring

Nothing wrong went out in any of these. All were about sites of a few hundred exhibitions, with the seven fields of the gallery. They are fixed, and `many` measures without help.

- **With 300 exhibitions, Wiblet could become ten times slower a minute after they were brought in, and stay so.** Comparing the drafts with a stage went from 0.7 to over 6 seconds, and often past the limit of 7, where the answer is `503`. PostgreSQL had gathered statistics on the drafts, but not on the site’s few fields, and then read each draft by way of all of them. The function was older than G2, so this was about G1 as well.
- **400 exhibitions that were never published couldn’t be compared at all,** 6 tries of 6. It asked the database at least twice about each field. So whoever [brought in](../../import.md) that many couldn’t publish them.
- **Publishing to a visitor took 327 ms at the 95th with 300 exhibitions,** against the budget of 250. Bringing all 300 to an empty stage took 1.9 s of the 7 there are. It takes 1.6 s now.

## The stop conditions

| Stop if | What was tried against it | Seen |
| --- | --- | --- |
| A stale promotion wins | 14 races between processes. A copy from before a live correction, approved or not. An approval from before the same bytes came back. A request that arrives after its server was killed. A right taken away just before the switch | Never |
| A private route leaks | Every address of both private stages, without a cookie and with four that don’t count. Someone who can’t see one value, by every way in. A copy that ended, with everything a browser had of it. A stage whose file about who may look is lost, damaged or another stage’s | Never on a stage that Wiblet closed. A wrong file put into a folder by hand opens it until the server starts or `wiblet stages` runs |
| Cache entries mix | A shared cache that keeps what it may, and one that also forgets which stage it asked, over three really different sites, private and open. It fails if a page may be kept without asking | Never. The careless one can give a picture that the stage doesn’t have, with the bytes its name says |
| Propagation is unreported | A front that lets go in time, one that doesn’t, one that lies about its release, one that is silent, and one that keeps a page that was taken away | Each is named with its address and, where that is certain, the release it still gives |
| A confirmed receipt disappears | The program killed at each step, the server killed before and after it commits, every mark lost, the database stopped or put back from before, a folder that can’t be written and a disk that says it is full | Never. Power loss wasn’t tried |

None was met. That isn’t acceptance.

## On a Mac

**All of this ran on Linux only.** These are the commands of [the setup guide](../../setup.md#three-stages), for a Mac with Docker, with a site already [claimed, imported](../../setup.md#start-it-with-docker) and holding an exhibition:

```sh
docker compose build && docker compose up -d
docker compose exec wiblet wiblet stages solo
printf '\nCOMPOSE_PROFILES=stages\n' >> .env
docker compose up -d
```

Open <http://127.0.0.1:4320/open/test> in the browser you signed in with, and <http://127.0.0.1:4324/> in any. To see that visitors don’t need the rest, run `docker compose stop wiblet db`, load Production again, then `docker compose start db wiblet`.

| With Docker | |
| --- | --- |
| Three stages and who may look | Yes. `browser/container.rehearsal.ts` does this on a pull request |
| `wiblet stage`, `wiblet allow`, bringing work across and the screens for stages | Meant to. Tried only without Docker |
| [Reports by a program](../../../tools/phone-controls/README.md) that runs on your computer | Meant to, and not tried |
| `front`, another address that has to give the same release | No. Wiblet runs in a container, which can’t ask your computer |
| Whole copies for a limited time | No. Each stage has a volume that no other program reads |
| Receipts | No. The containers don’t have that program |

The last three need [Wiblet with Node](../../setup.md#start-it-with-node). The server’s tests need Linux, because they use addresses that a Mac doesn’t answer on.

## Needs a person

[Someone new](session.md) says which stage visitors see, moves a change, corrects what is live and settles a conflict. 15 to 20 minutes. Someone also has to hold a real phone: choose a date in the page, turn the phone and turn it back. [The design](../../architecture/08a-stages.md#what-g2-has-to-show) says that no automated check stands in for it.

## Not covered

- **A site can’t grow far past 800 pages yet.** Every copy draws every page, and one that takes over 7 seconds is refused. [What was measured](../../../internal/publishing/README.md#what-goes-in). Mending it gives every imported site a new page design to look at, so it wasn’t done here.
- **After a site’s update has dropped a field,** a stage that still shows it can’t have that field corrected by itself. Bring newer work there, or go back a release.
- **Two stages that both changed a menu** need one of the two, whole. Items aren’t merged.
- **A field that would vanish is tried on at most 50 entries,** or until three show it. A loss only beyond those isn’t found.
- **If an older version of Wiblet is started on the same database,** a newer server that is still running has to be started again.
- **Checking a large site behind a slow address takes a while:** about 6 seconds for 1,000 pages. That was seen by hand and isn’t in a check.
- **Receipts are made up,** and nothing sends them on. No screen shows them.
- Power loss, a full disk under a stage, a Mac, two computers, a real network, a real cache, and Firefox, Safari or a real phone.
