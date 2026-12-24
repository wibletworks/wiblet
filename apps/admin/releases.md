# Release screens

The screens for sending changes out, approving them and going back. They work through [`ReleaseGateway` and `ReleaseHistory`](src/release-contracts.ts). The [publishing guide](../../internal/publishing/README.md#reviewed-copies) owns the rules, and [the list of messages](../../docs/user-messages.md#sending-and-publishing) has each one on these screens.

| Screen | Component | For |
| --- | --- | --- |
| Review changes | [`ReviewChanges`](src/ui/ReviewChanges.tsx) | Choosing what goes in |
| A fixed copy | [`ReleaseScreen`](src/ui/ReleaseScreen.tsx) | Comparing, approving, publishing and checking |
| What a destination has served | [`ReleaseList`](src/ui/ReleaseList.tsx) | Finding copies to approve, and going back |

**[Use Wiblet](../../docs/user-guide.md) has the steps** for [sending](../../docs/user-guide.md#send-a-change-for-approval), [approving and publishing](../../docs/user-guide.md#approve-and-publish) and [going back](../../docs/user-guide.md#go-back-to-an-earlier-release), and the rights each needs. This page has what they rely on.

**Ticks and the note wait** when someone leaves **Review changes** to look at something else. They are kept in the page’s memory for each entry, end with the session, a reload or sending, and are never written to the browser’s store, because they hold values from the draft. Coming back, `recall` puts a tick back if the draft still has the value they saw, or if only they have changed it since. A colleague’s newer value has to be ticked again, and the screen says so. A tick they took off stays off. If access to the comparison ends, only the note is kept. **Review just this change** always starts with just that field.

## One row for each entry

An entry is one row with one tick. Its changes are folded away under **Show changes**, each with its own. The row says how many go out and names what is left out, and whose work that is, so nobody has to open it to know. With more than one entry, **Everything listed** ticks all of them.

[`src/selection.ts`](src/selection.ts) decides what one tick may include. **It leaves out whatever needs a look of its own:** a blocked change, one that isn’t saved or has two values, and one older than a correction visitors have. Those can still be ticked one by one, and then say what they need. An entry opens by itself when a tick in it needs an answer, or sends something other than the draft’s value, and stays open afterwards, so the keyboard never loses its place.

**What is ticked on arrival** is the person’s own work: in the entry they came from, with the names it needs that are theirs too, or in every entry if they came to **Changes** from the sidebar. From there, an entry with unsent work in this tab is left out, because the draft may be older than what they wrote, and a new name goes only with something of theirs that links to it. A change a colleague or an agent had a part in is never ticked for anyone, nor is one in another entry than they came for: it may not be finished, and this person may not have looked. `ownWork` holds that rule. Someone who came from **Review just this change** finds only that field ticked, and **Start again** brings the values of the old copy. After access has been lost and restored, nothing is ticked for anyone until they open the review afresh.

**Work someone else had a part in is always named** beside **Send**, with the people, because one tick can include it. The server says whose it is, in [`mine` and `others`](../../internal/publishing/README.md#what-goes-in). A change with no known author counts as someone else’s.

## One person, one press

When the comparison says `alone`, this person may do every part here, so the main button says **Publish 3 changes to Test site** and the note is folded away. The press makes the fixed copy and passes `publish: true` to `onFrozen`. The host opens the copy and calls `publishNow()` on its `ReleaseSession`, once. That sends an ordinary approval and then an ordinary publish, each for the digest of the copy just made. Neither ever reads the draft.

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

An artist an owner’s own collection has goes out as a name, and has a line of its own in every list. `kind` on that line is what the site calls such an entry, so the screen says **Artist: Iris Calloway** without knowing what an artist is. A line without `kind` is an entry with pages, and goes by its title.

A link to one that isn’t out yet asks for its name before anything is sent, and a button beside **Send** includes it. The server refuses it as well. **Back to the draft** and **Start again** go to the first entry in a copy that has pages. If there is none, **Back** goes to the releases. A Workbench whose artists have an address of their own gives it to `ReleaseArea` as `address`.

## Copies that wait

**Waiting to go out** lists the copies someone can open that were made from what is served now, newest first, with who made them and their note. A copy made from an older release isn’t listed, because it can’t go out any more. With none it says **Nothing is waiting**, in the place of the first. So the first to arrive moves nothing, unless its note is long or the screen is a phone’s.

## An earlier release

Bringing one back only makes a fixed copy. Approved and published, it becomes a new release, and the drafts stay as they are. If pages would go, they are named, and **Take these pages off Test site** has to be ticked. An outdated copy of an earlier release can’t be started again from its own screen. Make it again from this list.

**Bring back** opens a window over the list. If the reply is lost, the window goes, and **Find out** lies over the foot of the list until there is an answer. Nothing else can be brought back until then. If no copy was made, the window comes back with the note still in it. After a reload only the question is left, because the note is never stored.

By keyboard, opening a screen puts you at its start, choosing a release moves you into its window, and **Cancel** takes you back to the button that opened it. If that has gone, you are at what is served now.

## A fixed copy on screen

The three steps are always there: the copy, its approval, publishing. **Approving and publishing each have a button at a place of its own**, kept from the start, so a second press on **Approve** never finds **Publish** under it. A step that is done has a tick, and its words say who did it and when.

Under the steps is each value that changes, with what is served and what the copy has beside each other, and then the pages. When the pages have been read back, each one in the list at the side says **Matches**, **Different** or **No answer**.

## Run the checks

```sh
pnpm --filter @wiblet-internal/admin test
WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright pnpm --filter @wiblet-internal/admin exec node --import tsx --test browser/releases.check.ts
```

`releases.check.ts` draws the real screens with answers kept in the page. It covers a new page design, the keyboard, a phone width, a lost answer, lost access and a release that changes underneath. It does not cover a screen reader or whether someone new understands the words. The [publishing journey](../../internal/publishing/README.md#the-journey-in-a-browser) uses the same screens on the real server.

Where a check there depends on which of two answers comes first, leave seconds between them. The machines on GitHub can be some hundred milliseconds late.
