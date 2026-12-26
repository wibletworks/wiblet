# Release screens

The screens for sending changes out, approving them and going back. They work through [`ReleaseGateway` and `ReleaseHistory`](src/release-contracts.ts). The [publishing guide](../../internal/publishing/README.md#reviewed-copies) owns the rules, and [the list of messages](../../docs/user-messages.md#sending-and-publishing) has each one on these screens.

| Screen | Component | For |
| --- | --- | --- |
| Review changes | [`ReviewChanges`](src/ui/ReviewChanges.tsx) | Choosing what goes in |
| Bring | [`BringScreen`](src/ui/BringScreen.tsx) | What one stage would get from another, and choosing where both changed |
| A fixed copy | [`ReleaseScreen`](src/ui/ReleaseScreen.tsx) | Comparing, approving, publishing and checking |
| Stages | [`StageList`](src/ui/StageList.tsx) | Seeing what each of several serves, and how it stands to the next |
| What a destination has served | [`ReleaseList`](src/ui/ReleaseList.tsx) | Finding copies to approve, and going back |

**[Use Wiblet](../../docs/user-guide.md) has the steps** for [sending](../../docs/user-guide.md#send-a-change-for-approval), [approving and publishing](../../docs/user-guide.md#approve-and-publish) and [going back](../../docs/user-guide.md#go-back-to-an-earlier-release), and the rights each needs. This page has what they rely on.

**Ticks and the note wait** when someone leaves **Review changes** to look at something else. They are kept in the page’s memory for each entry, end with the session, a reload or sending, and are never written to the browser’s store, because they hold values from the draft. Coming back, `recall` puts a tick back if the draft still has the value they saw, or if only they have changed it since. A colleague’s newer value has to be ticked again, and the screen says so. A tick they took off stays off. If access to the comparison ends, only the note is kept. **Review just this change** always starts with just that field.

## Where changes go

Someone who may prepare on [several stages](../../docs/architecture/08a-stages.md) chooses where to, under the title: **To: Development, Test site, Production**. Someone with one isn’t asked, and sees what they always saw. [`connected/places.ts`](connected/places.ts) holds the rules. Choosing another place begins the screen again, so on a phone the room for its button is there before the list is.

- **Each place has an address of its own:** `#/changes/to/production`, or `#/review/to/production/tides/opens`. Without a place it is the usual one: the last they chose in this tab, else the test site, else the first where they may prepare. The number beside **Changes** is about that one.
- **Choosing another compares afresh.** What was ticked and written for one waits there. A copy started again goes to the place it was for.
- **A copy goes by its own place.** If this page doesn’t know that place yet, it asks once more where this person takes part, and offers nothing for another place meanwhile.
- **The lists go by the same place as that number.** Pages, menus and entries say **Not on Test site yet** in place of **Not published yet**, and **On Test site** in place of **Published**. `stage` turns that on, and without it they are as they always were. The name comes with the comparison itself, so while another place is being compared, no list says one place’s states under another’s name. An entry counts as not there if what it goes by is empty there (`onStage` in [`connected/release-area.tsx`](connected/release-area.tsx)). One that doesn’t differ is left without a word in a list of entries, because the server doesn’t say whether anything on that stage links to it.
- **Each state has room for the longest,** “Not on Development yet”, also on a phone, where it takes two lines and the column at the end makes way. Pages and Menus wait with their rows until it is known whether there are several stages.
- **A page that moves or goes** has a warning for each stage that has it at another address ([`connected/served-at.ts`](connected/served-at.ts)). For an entry that [the site’s code draws](../../docs/architecture/01d-pages-for-any-collection.md), it is beside the field that makes its address.
- **The keyboard stays on the choice,** because nothing else about the screen is new. `screenOf` says what counts as another screen.
- **The button names the place,** as in **Send 3 changes for approval on Production**, for whoever can’t see the choice above it.

`test/places.test.ts` has the rules, and `browser/stages.check.ts` draws the screens. The lists are in `test/pages-screen.test.tsx` and `browser/pages.check.ts`.

## Stages

**Releases** begins with all stages for someone who takes part in several, in the order work moves through them. The releases of one are at `#/releases/at/test`, with a way back. Someone with one stage gets that list at `#/releases`, as before, and nothing there names a stage more than it did.

| Row | Says | Asked |
| --- | --- | --- |
| What it serves | The release, who published it and when, and what its last check found | Every four seconds, and on coming back |
| Waiting to go out | How many copies wait that this person may open | With it |
| Beside the next one | How many changes the next one doesn’t have, how many of them need a choice, and whether it has corrections of its own | On opening, when either serves something else, and on coming back |

- **Comparing two stages takes up to two seconds on a large site,** so they are compared one after the other. What was said goes as soon as either serves something else. After no answer it is asked again in 15 seconds, each pair by itself. A stage whose last answer is still on its way isn’t read again. [`src/in-turn.ts`](src/in-turn.ts) holds both rules.
- **A private stage is opened by `/open/<stage>`,** which lets this person in and leads to its address. The server’s `private` says which those are. Without it, as for a test site from before stages, its own address is used.
- **Only what the server said is there.** A stage this person can’t see now has no release, and what stands beside it says nothing either.
- Every row has room for the longest it can say. `browser/stages.check.ts` holds back each answer and looks for anything that moves.

## Bringing work to another stage

`#/bring/test/production` shows [what `between` says](../../internal/publishing/README.md#from-one-stage-to-another). Its button makes an ordinary fixed copy, which is approved and published like any other. [`src/bring.ts`](src/bring.ts) decides, without a screen, and `test/bring.test.ts` holds that.

| Part | Holds |
| --- | --- |
| **Needs a choice** | What both changed: both values, and a choice for each. Nothing is chosen for anyone |
| **Page design** | Only if they differ: whose it is and who changed it |
| **Goes**, **Kept** | What only one side changed. Three dots turn a line round. It stays in its list, with **In the copy** under the other value |
| **What Production loses** | Pages that go, addresses that stop working because their page moves, and fields that stop showing, with one tick for all of it. It comes last, because every choice above can change it |

- **Each choice asks the server again,** with all choices so far, because it can change what is lost and what a page lacks. One question is out at a time, and nothing can be made until the answer is about what is on screen.
- **A choice stands while both values are what the person saw.** If a stage moves meanwhile, it is said, compared again, and only what isn’t so any more has to be chosen again. A whole entry has no values here, so a choice about one ends when either stage serves something else. A choice whose line another choice of theirs took away goes with it, without a word.
- **The tick is for exactly those pages and fields.** One more is another question, and so is a page that goes instead of moving. With `draws`, what the site’s code draws, `movesAway` in [`src/moves.ts`](src/moves.ts) works out the new address of an entry whose address is made from its name or another field. Without it, such a page is said to go.
- **The site’s own pages, menus and settings** are lines like any other, named by the server. A menu is said by its words. An item that says the same on both sides and goes elsewhere also says where (`sideBySide` in [`src/values.ts`](src/values.ts)).
- **What each stage serves is read every few seconds,** and the two are compared again only when that has moved or on coming back. Without an answer, or while this person can’t see all of both, that is asked every 15 seconds. A right that ends takes all of it from the screen, with the server’s reason for refusing a copy, which can name an entry.
- **A lost reply is looked up and never sent again,** also after a reload, as for [any other copy](#a-copy-and-what-has-been-served).

A copy made this way says **This was brought from Test site**, what was kept, and what stops showing. Whoever may not see where it came from gets only the last. When it is out of date it can’t be started again from the draft, because its values may never have been there. A link leads back to comparing the two stages.

## One row for each entry

An entry is one `TickRow`. Its arrow, **Show changes**, opens a `Both` table: each field with its own tick, what visitors have and what the draft has. The row says how many go out and names what is left out, and whose work that is, so nobody has to open it to know. With more than one entry, **Everything listed** ticks all of them.

[`src/selection.ts`](src/selection.ts) decides what one tick may include. **It leaves out whatever needs a look of its own:** a blocked change, one that isn’t saved or has two values, and one older than a correction visitors have. Those can still be ticked one by one, and then say what they need. An entry opens by itself when a tick in it needs an answer, or sends something other than the draft’s value, and stays open afterwards, so the keyboard never loses its place.

**What is ticked on arrival** is the person’s own work: in the entry they came from, with the names it needs that are theirs too, or in every entry if they came to **Changes** from the sidebar. From there, an entry with unsent work in this tab is left out, because the draft may be older than what they wrote, and a new name goes only with something of theirs that links to it. A change a colleague or an agent had a part in is never ticked for anyone, nor is one in another entry than they came for: it may not be finished, and this person may not have looked. `ownWork` holds that rule. Someone who came from **Review just this change** finds only that field ticked, and **Start again** brings the values of the old copy. After access has been lost and restored, nothing is ticked for anyone until they open the review afresh.

**Work someone else had a part in is always named** in a notice over the foot of the sheet, with the people, because one tick can include it. The server says whose it is, in [`mine` and `others`](../../internal/publishing/README.md#what-goes-in). A change with no known author counts as someone else’s.

## When a page would go

If visitors have a page that the ticked changes take away, the server refuses with `changed` and names it in `removes`. The screen then asks **Take this page off Test site?** in a dialog, because it is a question and not a mistake. A page that only gets another address is said to move, with where to: `ReviewChanges` takes `draws` for that too. Nobody has made a copy yet. **Publish without it**, or **Send without it**, sends the same choice again with exactly those paths, and **Cancel** leaves everything as it was. [What stops a copy](../../internal/publishing/README.md#pages-menus-and-settings) has the rule. It is the same for one entry, for all of someone’s changes, and for the one press that publishes. `browser/releases.check.ts` shows both answers, and `test/release-connection.test.ts` what is sent.

## One person, one press

When the comparison says `alone`, this person may do every part here, so the main button says **Publish 3 changes to Test site** and the note is optional. The press makes the fixed copy and passes `publish: true` to `onFrozen`. The host opens the copy and calls `publishNow()` on its `ReleaseSession`, once. That sends an ordinary approval and then an ordinary publish, each for the digest of the copy just made. Neither ever reads the draft.

- **Anything unexpected stops it where it got to.** A refusal, or an answer nobody can find, leaves the copy on screen with its usual state and buttons.
- **Only the press itself carries on.** A copy found after a reload, or with **Find out**, waits for the person. A reload of the copy never publishes it.
- **Leaving early stops whatever hasn’t been sent yet.** A copy that didn’t get further waits under **Waiting to go out**.
- **Look at the copy before publishing** makes the same copy and stops there.

Without `alone`, or for anyone else on the same site, the screen sends for approval as before. The server doesn’t take the screen’s word for any of it.

## A new page design

When the site’s code has a newer design than the one served, **Review changes** shows **Page design**. It is never ticked for anyone, because it can change every page. **Everything listed** doesn’t tick it either. It counts as one change, and can go out by itself. The copy says **This also uses the new page design**, and lists every page that changes.

If an even newer design arrives before you send, the tick comes off. **Start again** on an outdated copy ticks it for you, unless the design has changed since. Left out, the copy keeps the design visitors have now.

`Comparison.design` offers it, and `FreezeRequest.design` names the one that was ticked, so the server can refuse a different one. A choice about a corrected value goes with its change as `replaces`.

## Fields added since the screen opened

An owner can add a field while someone has these screens open. `fields` in a comparison or a copy describes every field in its lists, and comes before the schema the screen was given. A copy goes by its fields’ names as they are now, also when it was made before.

## Something exhibitions link to

An artist an owner’s own collection has goes out as a name, and has a line of its own in every list. `kind` on that line is what the site calls such an entry, so the screen says **Artist: Iris Calloway** without knowing what an artist is. A line without `kind` is an entry with pages, and goes by its title. Where the page design draws an owner’s collection by itself, `drawn` is there too, with the ID of the field that has the name. Such an entry goes out field by field, like one with pages, and only that field is asked for where something links to it.

A link to one that isn’t out yet asks for its name before anything is sent, and a button in a notice includes it. The server refuses it as well. **Back to the draft** and **Start again** go to the first entry in a copy that has pages. If there is none, **Back** goes to the releases. A Workbench whose artists have an address of their own gives it to `ReleaseArea` as `address`.

## A copy, and what has been served

`ReleaseScreen` is one column: how far the copy is, what goes out, the pages that change, what is left out, and the pages themselves to compare. **Each step has its button in its own row**, at the right. **Approve** and **Publish** never share a place, because a second press meant for the first would publish. A destination is one row, so that there is room for more of them. What only sometimes has to be decided lies over the foot of the sheet: **Find out**, **Look again** and **Start again**.

What reading a page back found is in that page’s own row, which is there from the start, so no answer moves anything. The heading and the words under it have room for a result about one page, which can take two lines and four on a phone. While something is being sent, its button can’t be pressed and keeps its words. The heading says what is going on.

In `ReleaseList` each release is a row, and choosing one opens a window over the list. If something else goes live meanwhile, the window closes and a notice says why. A lost reply is asked about over the foot of the sheet, and nothing else can be started until it is answered. If no copy was made, the window is back with the note in it. After a reload only the question is left, because the note is never stored.

### On a stage

A copy for a stage has three more cards. `stage` on `ReleaseScreen` turns them on, and the Workbench gives it where the server says whether the place is private. A test site from before stages has none of them, and its copy screen is as it was.

| Card | Has |
| --- | --- |
| **The whole copy** | **Open this copy**, in a window of its own, and **End it** |
| **What is wrong with its pages** | [`findings`](../../internal/publishing/README.md#what-is-wrong-with-its-pages) in the server’s words, what stops the copy first, then new, there already and put right. The first ten, and the rest when asked |
| **Reports** | Each check the stage waits for, whether it passed, and what it found. Only there if the stage asks for one |

- **The window is opened in the press itself,** empty, because a browser opens none for an answer that comes later. It gets no way back to the Workbench. The address works once, so each press asks for a new one. If there is none, the window closes and the card says why. **It is there until 14:05** goes when the stage serves something else, because that ends every open copy.
- **What stops a copy is in `blockers` too.** The heading counts what these lists have, in one short sentence, and says anything else in full, so nobody reads one fault twice. A blocker that is in no list is always said. There is room for six lines of it on a phone, so a report that comes moves nothing.
- **A report can come at any time.** Its words have their room, and a long list of what it found opens in a window over the page.
- **A page that still gives an earlier release** is said in its own row and at the top, with the release and, for another front, its address.

### One approval for two stages

If a copy for Test site and one for Production have the very same pages, [one act can approve both](../../internal/publishing/README.md#two-stages-one-approval). The row under **Approval** offers it while the server gives [`together`](src/release-contracts.ts), and says what is different there: the release it replaces, how many changes, another page design, what goes or stops showing, and its note.

- **Never ticked for anyone.** With the tick, the button says **Approve for Test site and Production**.
- **The tick is for the other copy exactly as it was shown.** If anything about it changes, the tick comes off.
- `ReleaseSession.approve(also)` sends both intents in one request. A lost reply is one question, and its answer is about both.
- **Each copy is still published by itself.** Afterwards the row links to the other one. The server doesn’t say later that two were approved together, so after a reload that link is gone. The other copy is under **Waiting to go out**, approved.
- The row is there from the start for someone who takes part in both, and keeps its name, so that a copy someone makes meanwhile moves nothing.

## Copies that wait

**Waiting to go out** is there also when nothing waits. It lists the copies someone can open that were made from what is served now, newest first, with who made them and their note. A copy made from an older release isn’t listed, because it can’t go out any more.

## An earlier release

Bringing one back only makes a fixed copy. Approved and published, it becomes a new release, and the drafts stay as they are. If pages would go, they are named, and **Take these pages off Test site** has to be ticked. An outdated copy of an earlier release can’t be started again from its own screen. Make it again from this list.

By keyboard, opening a screen puts you at its start, **Bring back** moves you into its window, and **Cancel** back to the button that opened it. From a window that came back after a lost reply, it moves you to the heading.

## Run the checks

```sh
pnpm --filter @wiblet-internal/admin test
WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright pnpm --filter @wiblet-internal/admin exec node --import tsx --test browser/releases.check.ts browser/stages.check.ts
```

`releases.check.ts` draws the real screens with answers kept in the page. It covers a new page design, the keyboard, a phone width, a lost answer, lost access and a release that changes underneath. It does not cover a screen reader or whether someone new understands the words. The [publishing journey](../../internal/publishing/README.md#the-journey-in-a-browser) uses the same screens on the real server.

`stages.check.ts` does the same for a site with several stages: choosing where changes go, the stages beside each other, bringing, one approval for two, what is wrong with a copy and all of it in a window. The [journey with three stages](../server/README.md) uses them on the real server.

Where a check there depends on which of two answers comes first, leave seconds between them. The machines on GitHub can be some hundred milliseconds late.

## Find a Test release task

This is for setting up a program or agent that works on Test. It needs an installation with a paired Test folder and an approved release that is live there.

1. Open the releases of Test and go to the end of the screen. Open **Find a Test release task**.
2. Type words such as “approve copy”, or leave the box empty for every task you may use. Select **Find tasks**.
3. Select **Check access** beside a task. It is looked up once more, and its name for the program appears.

Checking changes nothing. To approve or publish, use the release screens as usual.

- **No matching tasks** means none of the tasks you may use has all your words.
- **Tasks unavailable** means the server couldn't confirm the list, for example during a publish or after your access changed. Search again.

Closing the panel or leaving the tab clears the results. [What it asks for and forgets](../server/src/mcp/release-commands.md#the-panel-for-people).
