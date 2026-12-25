# 24b · Full screen preview of the draft

Design, 25/12/2026. Asked for by the owner that day. Extends [24 · Admin and preview editing](24-admin.md), and stands beside [24a · Editing on the page](24a-editing-on-the-page.md). [What is built](#order-of-work) is at the end.

**The whole window is the site, as a visitor would have it, and it is the draft.** Links lead from page to page. When something in the draft changes, the page changes with it, without a reload. [**Edit**](#editing-in-it) lets someone change the page right there. Nothing is published by it.

It is for going through the site and putting right what you see, and for keeping open while someone works: on a second screen, or in a narrow window beside the editor.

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

**One small bubble.** At the bottom right it says **Draft**, and beside that **Edit**, for someone who may change anything on that page. It is the only control on screen and lies over the page. Escape hides it and brings it back, for a clean look at the site. Tab from the end of the page comes to it too. A touch screen has no such key, so there it stays. The tab’s own name begins with **Draft**, so it can always be told from the site. The editor is still in the tab it was in. So that it hides nothing, a page that is longer than the window can be scrolled a little past its end, and so can any page on a phone.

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

## Editing in it

Asked for by the owner the same day: “a little edit bubble on the bottom right; then we can live edit”.

**Edit** turns the page that is there into one that can be changed, and brings up its fields beside it. **Done** turns it back. It is the editor without the rows around it: the same fields, the same draft, the same rights, the same way of saving, and the same handling of what someone else changes. The owner asked for the fields after trying it without them: “i want the edit button to also pop up the field editor thing we have in the usual editor, not just the in page editor”.

**That someone is editing shows at a glance.** The window has a thin blue frame, everything they can change on the page has [a dashed outline](24a-editing-on-the-page.md), and the bubble has the word of state in place of **Draft**, then **Hide fields** or **Show fields**, and **Done**. Where the fields are hidden, a line says what to do, until they have chosen something.

### The fields beside the page

- **They lie over the right side of the page, and the page stays as it is.** It keeps its width, its place and its layout, because a page that is squeezed or shrunk moves everything on it. What they cover is reached by scrolling the page sideways, and comes into view by itself when its field is entered. **Hide fields**, or the key P as in the editor, uncovers all of it at once. The bubble keeps its corner, and is the foot of the fields while they are there.
- **As they were left.** They come up the first time. If someone hides them, they stay hidden, on the next page and the next day, until they are shown again. The browser remembers it for each person.
- **On a phone they wait.** They would cover the page someone has just chosen to edit, so **Show fields** brings them up from below. The page can be scrolled clear of them. Typing on the page takes them away again.
- **Each follows the other,** as in the editor. A field that someone enters is marked on the page and scrolled to. What someone chooses or types on the page is marked among the fields.
- **They are the fields of one thing at a time:** the page’s own at first, with its template and address. **Also on this page** lists what else someone can change there: menus, the site’s details and its design first, then the exhibitions and the like that it shows. Choosing one, there or on the page, brings up its fields, with a line that a change shows wherever it is shown, and **Back to** the page’s own.
- **What can’t be changed here says so.** For a page in the site’s code, a line in place of its fields says that a developer changes its words, and then comes what can be changed on it. Words that no field holds say the same when they are clicked.

| A click on | Does |
| --- | --- |
| A text that is printed as it is stored | Puts the caret there, as in the editor |
| A date, a choice or a picture | Opens its field in a small panel beside it. On a phone too, unless all fields are up |
| A text that the template changes or shortens | Goes to its field at the side, or opens it in that panel while the fields are hidden |
| Something of another entry, such as the site’s phone number, or an exhibition’s title on the front page | The same, with that entry’s fields, which say whose they are: **Phone in Site details**. From then on that entry’s texts on this page can be typed in too |
| A menu | Brings up its items among the fields, also where those were hidden. Nothing smaller has room for them |
| Something of an entry they may change, in a field that is locked for them | Opens that field, with the sign that says so, as in the editor |
| Something of an entry they may not change at all, or that isn’t marked | Changes nothing, and a line says why. It has no outline |

In the editor, something of another entry [only offers to open that](24a-editing-on-the-page.md#the-rule-underneath). There the entry is what someone came for. Here it is the page, so a click opens the field at once. The first click still never types into it, because the change shows wherever that is printed, and the fields say whose it is first. Coming back to the page’s own text, a click types there at once.

- **The page doesn’t move** when editing is turned on or off, and the place and an opened part stay. There is one exception: something that is still missing, such as a date, has nowhere to click on a visitor’s page. While editing it has its words, “No date yet”, and the room for them.
- **Links lead nowhere while editing,** because a click chooses. **Done** first, and they work again. Back still goes back, and editing stays on if that page has something they may change.
- **Who gets it.** The server says which entries someone may change, together with what they may read. On a page where that is nothing, the bubble has only the word **Draft**. The server still decides at each save.
- **Several entries can be changed in one visit.** Each has its own draft, which goes on saving after someone has gone on to the next. The word of state is about all of them, and something that has to be decided, such as two values for one field, is asked wherever they are. So is something typed that can’t be used, such as half a date, once its field isn’t on screen. They stay open until the preview is left. **Open it in the editor**, behind the three dots at the top of the fields, leads to a screen in the same tab and waits until everything is saved, and asks if that takes longer. What isn’t saved then stays in the tab, as when someone leaves the editor. Where the browser can’t keep a copy, the question says that it would be lost. The browser’s own Back to such a screen doesn’t ask, and keeps it too. The browser asks before the tab is closed.
- **What stays in the editor:** making and removing things, the history, and sending for approval.

## What differs from the published site, and why

The page is drawn by the template that a release uses, and asked for in the same way, as for visitors. So it has no “No title yet” and no marks for an editor. What is left:

| Here | On the site | Why |
| --- | --- | --- |
| Everything in the draft is there, as if all of it were published now | Only what was approved and sent out | That is what it is for |
| A page that couldn’t be published is there, such as one with a picture without a description | It is refused until that is put right | It is a draft |
| What someone may not read is left out | It is there | [Access is per person and field](23-security.md) |
| A form can’t be sent | Nor there, [until forms are built](../roadmap.md) | Nothing real may come from a preview |
| A page can be scrolled a little past its end | It ends where it ends | The bubble would cover its last lines |
| A link to another site opens in a new tab | In the same one | The preview would be gone |
| A link to a picture’s own file leads nowhere, and says so | It opens the picture | A draft’s picture has no address. It is only in the page |
| The address bar has the admin’s address | The page’s own | It is the admin, behind its sign-in |
| After a reload, or on the way back from the editor in the same tab, a page begins at its top or at the part in its address | At the place someone left | The place is kept only as long as the preview is open |
| A style for the part of a page that a link leads to (`:target`) doesn’t show | It does | The address belongs to the admin, not to the page |
| Scripts, frames and files from elsewhere are left out | [Refused](../../projects/gallery/README.md) when a project is checked or a release is made | [The preview’s limits](../../apps/admin/README.md#previewing-the-site) |

A template that stops when it is asked for a visitor’s page of an unfinished draft is asked for the editor’s drawing of it. That has a few words such as “No date yet”, and is better than nothing.

## Safety

- **The frame is the one the editor has:** its own origin, no site scripts, no network, no forms. It may say which link was chosen and that Escape or P was pressed. While someone edits it also says which of the listed areas was chosen and where that is, what was typed there, and that a click led to no area, as in [the editor](24a-editing-on-the-page.md). It is told how much of its foot is covered. It can’t say anything else that is stored.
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
| Editing in it | Built, 25/12/2026. [How it works](../../apps/admin/README.md#full-screen-preview) |
| The fields beside the page | Built, 25/12/2026. [How it works](../../apps/admin/README.md#full-screen-preview) |

**Shown when,** in a real browser at 1440 and 390 pixels: nothing of the admin is on screen; its pages are what the test site serves once all is published; a letter typed in one tab shows in the other and neither its scroll position nor an opened part changes; a colleague’s saved change comes by itself; Back returns to the place; a page follows its address; someone who may not read a field doesn’t see it; and a template that stops leaves the last page there. That a tab can’t bring in a field that was withheld here is shown without a browser, in `test/elsewhere.test.ts`. A newer version of the project arriving while the preview is open hasn’t been tried.

**Editing is shown when,** in a real browser at 1440 and 390 pixels: nothing moves when it is turned on, or off again on the computer, on a finished page; Back, **Done** and a right that ends leave the page there, also from the middle of a word; a title, a date, a picture and the site’s phone number are changed on one page and are in the draft; a colleague’s change to the same title is asked about; someone who may change nothing isn’t offered it, and someone who may change one entry can’t choose the others; and links lead nowhere while it is on and work again after.

**The fields are shown when,** in a real browser at 1440 and 390 pixels: they come up with **Edit** and no part of the page moves; a field and the page follow each other, both ways; what they cover is brought into view and goes back; a menu and the site’s details are changed there and are in the draft; a page in the site’s code says so; they stay hidden after a reload once hidden; and on a phone the last line of a page can be scrolled clear of the bubble and of the fields.

**Needs a person:** Safari, Firefox, a real phone and its keyboard, and a screen reader.
