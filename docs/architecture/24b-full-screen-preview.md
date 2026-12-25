# 24b · Full screen preview of the draft

Design, 25/12/2026. Asked for by the owner that day. Extends [24 · Admin and preview editing](24-admin.md), and stands beside [24a · Editing on the page](24a-editing-on-the-page.md). [What is built](#order-of-work) is at the end.

**The whole window is the site, as a visitor would have it, and it is the draft.** Links lead from page to page. When something in the draft changes, the page changes with it, without a reload. Nothing can be edited in it, and nothing is published by it.

It is for keeping open while someone works: on a second screen, or in a narrow window beside the editor.

## Three ways to see a site

They must not be mistaken for each other, so each keeps its own words, on screen and in code.

| | Shows | Changes while it is open | Who |
| --- | --- | --- | --- |
| **Full screen preview** | The draft of the whole site | Yes, at once | Whoever is signed in, with what they may read |
| [**Open this copy**](08a-stages.md#a-copy-for-a-limited-time) | One fixed copy, from the files that would go out | Never | Whoever may open that copy, for an hour |
| **Open Test site**, and the like | What a stage serves | When something is published there | That stage’s visitors |

The first answers “how does it look now?”. Only the second is what an approval is about.

## Decisions

**Where it opens from.** **Full screen preview** is above the page in the editor of an entry, a page, a menu, the site details and the design, on the **Pages** screen, and on a page that is in the site’s code. It is an ordinary link. It opens in a tab of its own, at the page that was on screen, so what someone was doing stays where it was.

**How to get back.** The editor is still in the tab it was in. A small bar over the foot of the page says that this is the draft, and has **Edit this page**. It goes away by itself after a few seconds. Escape brings it back. Tab from the end of the page comes to a small **Draft** button that does the same. On a touch screen, which has neither, a small **Draft** stays in the corner. The tab’s own name begins with **Draft**, so it can always be told from the site.

**Whose changes show, and when.**

| Change | It shows |
| --- | --- |
| Your own typing, in another tab of this browser | At each letter, before it is saved |
| Anything saved to the draft, by a colleague, an agent, or you elsewhere | Within about two seconds |
| What a colleague has typed and not saved yet | Not until it is saved, as in the editor |
| A newer version of the site’s project | Within a few seconds |

Your unsaved words go from tab to tab inside the browser, and nowhere else. They are taken only for fields that the server has given this tab too, and only while the tab they come from is still there. If that tab goes away without saving them, they go from the preview as well.

**The page and its place stay.** A change is worked into the page that is there: what is the same isn’t touched. So the scroll position, an opened part, a word someone selected and a moving picture stay as they are. Someone who reads further down isn’t moved. If the page’s own address changes, the preview goes along with it. If the page is taken off the site, the preview shows what a visitor would get there.

**Going around works as on the site.** Back and Forward work, and Back returns to the place on the page. A link to a part of a page goes to that part. Each page has an address, `#/draft/` and its path, so a page can be reloaded, kept or sent to a colleague, who has to sign in. An address without a page shows the site’s own “not found” page. A link to another site opens in a new tab, so that the preview isn’t lost.

**A page that can’t be drawn.** The last drawing stays, and a line at the foot says that the newest change isn’t in it. A page that isn’t on screen when that happens says so in its place. When the server doesn’t answer, what is there stays, and the line says that it may be out of date. There is one line at a time, and both go by themselves.

**Who can open it.** Whoever may use the admin. It asks the server the same questions as the editor, as the same person, and gets the same answers: a field someone may not read is left out here too. There is no new right, no new address on the server and no link for people without an account. When a session ends, the page goes and the sign-in is there. When a right to read something ends, the page is begun anew, so that the old drawing can’t stay.

## What differs from the published site, and why

The page is drawn by the template that a release uses, and asked for in the same way, as for visitors. So it has no “No title yet” and no marks for an editor. What is left:

| Here | On the site | Why |
| --- | --- | --- |
| Everything in the draft is there, as if all of it were published now | Only what was approved and sent out | That is what it is for |
| A page that couldn’t be published is there, such as one with a picture without a description | It is refused until that is put right | It is a draft |
| What someone may not read is left out | It is there | [Access is per person and field](23-security.md) |
| A form can’t be sent | Nor there, [until forms are built](../roadmap.md) | Nothing real may come from a preview |
| A link to another site opens in a new tab | In the same one | The preview would be gone |
| A link to a picture’s own file leads nowhere, and says so | It opens the picture | A draft’s picture has no address. It is only in the page |
| The address bar has the admin’s address | The page’s own | It is the admin, behind its sign-in |
| After a reload, or on the way back from the editor in the same tab, a page begins at its top or at the part in its address | At the place someone left | The place is kept only as long as the preview is open |
| A style for the part of a page that a link leads to (`:target`) doesn’t show | It does | The address belongs to the admin, not to the page |
| Scripts, frames and files from elsewhere are left out | [Refused](../../projects/gallery/README.md) when a project is checked or a release is made | [The preview’s limits](../../apps/admin/README.md#previewing-the-site) |

A template that stops when it is asked for a visitor’s page of an unfinished draft is asked for the editor’s drawing of it. That has a few words such as “No date yet”, and is better than nothing.

## Safety

- **The frame is the one the editor has:** its own origin, no site scripts, no network, no forms. It may say which link was chosen and that Escape was pressed. It can’t say anything that is stored.
- **A link leads only where a link may:** to a page of this site, which is drawn here, or to an `http`, `https`, `mailto` or `tel` address, which gets a new tab that knows nothing of this one. Anything else isn’t followed.
- **Between tabs** a message carries one entry’s ID and the values on that screen, under a name with the person’s ID in it. A site at another address, and the preview’s frame, can’t hear it. A field that this tab’s own answer from the server doesn’t have is ignored, so a tab that still has something it may no longer read can’t show it here.

## Not in this

A link for people without an account, comments on the page, a choice between several drafts, and following another person around. The first would be a new way to see drafts, and is the owner’s to decide.

## Order of work

| Part | State |
| --- | --- |
| Changes worked into the page, places kept, and the page as visitors get it | Built, 25/12/2026. [How it works](../../apps/admin/README.md#previewing-the-site) |
| What another tab is typing | Built, 25/12/2026. [How it works](../../apps/admin/README.md#what-is-typed-in-another-tab) |
| The preview, and the ways into it | Built, 25/12/2026. [How it works](../../apps/admin/README.md#full-screen-preview) |

**Shown when,** in a real browser at 1440 and 390 pixels: nothing of the admin is on screen; its pages are what the test site serves once all is published; a letter typed in one tab shows in the other and neither its scroll position nor an opened part changes; a colleague’s saved change comes by itself; Back returns to the place; a page follows its address; someone who may not read a field doesn’t see it; and a template that stops leaves the last page there. That a tab can’t bring in a field that was withheld here is shown without a browser, in `test/elsewhere.test.ts`. A newer version of the project arriving while the preview is open hasn’t been tried.

**Needs a person:** Safari, Firefox, a real phone and a screen reader.
