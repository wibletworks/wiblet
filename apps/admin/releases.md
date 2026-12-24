# Release screens

The screens for sending changes out, approving them and going back. They work through [`ReleaseGateway` and `ReleaseHistory`](src/release-contracts.ts). The [publishing guide](../../internal/publishing/README.md#reviewed-copies) owns the rules, and [the admin guide](README.md#edit-an-exhibition-the-local-example) explains correcting a date and every message in **Review changes** and on a fixed copy.

| Screen | Component | For |
| --- | --- | --- |
| Review changes | [`ReviewChanges`](src/ui/ReviewChanges.tsx) | Choosing what goes in |
| A fixed copy | [`ReleaseScreen`](src/ui/ReleaseScreen.tsx) | Comparing, approving, publishing and checking |
| What a destination has served | [`ReleaseList`](src/ui/ReleaseList.tsx) | Finding copies to approve, and going back |

## Send out one correction

You need the correction saved in the draft. If the site asks for a second person, someone who didn’t work on it approves.

1. Beside the field choose **Review just this change**, and it is ticked for you. Or choose **Review changes** at the top, and tick what should go out. Everything else is listed under **Staying in the draft**.
2. Add a note for the reviewer if it helps, then choose **Send 1 change for approval**. This makes a fixed copy. Nothing is published, and later edits don’t get in. Leaving this screen first drops the ticks and the note.
3. **To approve,** open the copy: under **Releases of Test site**, choose it from **Waiting to go out**. Look at each page as it is now and as **This copy**, then choose **Approve this copy for Test site**. Visitors still get the old page.
4. **To publish,** choose **Publish to Test site**. It reads the pages back and says **Published and checked** only if visitors get exactly what was approved.

What the messages mean, and what to do, is under [Release only that date](README.md#edit-an-exhibition-the-local-example).

## Include a new page design

When a developer has changed the site’s pages, **Review changes** shows **Page design**. It is never ticked for you, because it can change every page.

1. Tick **Use the new page design**. It counts as one change, and can go out by itself.
2. Choose **Send 1 change for approval**. The copy says **This also uses the new page design**, and lists every page that changes.

If an even newer design arrives before you send, the tick comes off. **Start again** on an outdated copy ticks it for you, unless the design has changed since. Left out, the copy keeps the design visitors have now.

**For developers:** `Comparison.design` offers it, and `FreezeRequest.design` names the one that was ticked, so the server can refuse a different one. A choice about a corrected value goes with its change as `replaces`.

## Find a copy to approve

**Waiting to go out** lists the copies you can open that were made from what is served now, newest first, with who made them and their note. Choose one to compare and approve it. A copy made from an older release isn’t listed, because it can’t go out any more.

## Go back to an earlier release

You need the right to prepare a release. Someone still has to approve and publish it.

1. Under **Earlier releases** choose **Bring back t-1**. If that release had another page design, **Use only the page design of t-1** keeps today’s content instead.
2. If pages would go, they are named. Tick **Take these pages off Test site** to go on. Visitors then get **Page not found** there.
3. Add a note for the reviewer, then **Make a fixed copy for approval**. Nothing is published yet.
4. Approve and publish it as usual. It becomes a new release, and the drafts stay as they are.

| You see | What to do |
| --- | --- |
| **… has changed since you chose. Look again.** | Something else went live. Choose again from the new list |
| **The reply was lost …** | **Find out**. It opens the copy if there is one, and never makes a second |
| **Can’t read what … has served** | **Try again**. The list may be out of date until it works. It also appears when answers take too long |

By keyboard, opening a screen puts you at its start, choosing a release moves you to its details, and **Cancel** takes you back to the heading. An outdated copy of an earlier release can’t be started again from its own screen. Make it again from this list.

## Run the checks

```sh
pnpm --filter @wiblet-internal/admin test
WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright pnpm --filter @wiblet-internal/admin exec node --import tsx --test browser/releases.check.ts
```

`releases.check.ts` draws the real screens with answers kept in the page. It covers a new page design, the keyboard, a phone width, a lost answer, lost access and a release that changes underneath. It does not cover a screen reader or whether someone new understands the words. The [publishing journey](../../internal/publishing/README.md#the-journey-in-a-browser) uses the same screens on the real server.
