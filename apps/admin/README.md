# Admin

React and TypeScript components for Wiblet’s admin, in development for [G1](../../docs/roadmap.md). Private to this workspace. Nothing here is a published package or a deployed screen. The behaviour comes from [Admin and preview editing](../../docs/architecture/24-admin.md).

## Run the checks

From the repository root with Node 24 and pnpm 12.30.1. The install is offline; prepare the pnpm store first if it is empty (see [the storage note](../../internal/persistence/README.md)).

```sh
pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm --filter @wiblet-internal/admin test
```

`tsx` and `esbuild` remove types without checking them. TypeScript and the React type packages are not among the admin’s own packages, so **there is no typecheck yet**. `tsconfig.json` records the intended strict settings. On 26 December 2026, `connected/agents.tsx` and `connected/agent-access.ts` were checked under them by hand, with TypeScript from `apps/server` and React’s type packages from outside the admin. The only errors in these two files were `TS2882`, for the two stylesheets that `agents.tsx` imports, which have no type declarations here. Files that they import have a few more. Nothing repeats that check by itself.

## Dates

[`src/dates.ts`](src/dates.ts) handles calendar dates as `YYYY-MM-DD`, with no time or time zone. `parseDate` accepts what people type (`12 feb`, `12/2/27`, `Fri 12 Feb 2027`) and never guesses past a contradiction: `31 feb` and a weekday that doesn’t match both return a reason to show beside the field. Without a year it picks the one nearest the date being corrected, so `28 dec` typed over 3 January goes back a year. Numeric order is a site choice (`dmy` by default). Month and weekday names are English only for now.

## Saving a draft

[`src/draft-session.ts`](src/draft-session.ts) owns one draft’s unsent work and has no React or browser dependency. The host supplies a `DraftGateway` and, optionally, a `RecoveryStore`. See [`src/contracts.ts`](src/contracts.ts). The gateway follows the [storage contract](../../internal/persistence/README.md): a complete JSON value, a base revision and an operation ID.

| Server says | What the session does | Phase |
| --- | --- | --- |
| Nothing yet | Collects edits for half a second | `waiting` |
| `saved` | Takes that revision as the new base. Edits made meanwhile stay unsaved and go next | `saved` or `waiting` |
| No answer | Repeats the **same** operation, base and value, with growing pauses, until it learns the outcome. Nothing newer is sent first | `unconfirmed` |
| `stale` or `mismatch` | Reads the draft and compares field by field. If only one side changed a field, takes it. If both did, [puts a text together](#two-people-in-one-text) where it can, and otherwise keeps both values and asks | `waiting` or `conflict` |
| `invalid` | Keeps the value on screen with the server’s reason. Waits for an edit or an explicit retry | `rejected` |
| `denied`, still readable or no answer to the read that follows | Stops sending. Keeps the unsent value so it can be copied. Only `retry()` sends it, after reading access again, as a new operation. Closing and reopening doesn’t | `held` if some fields can still be changed, otherwise `read-only` |
| `denied`, not readable | Clears the draft from the screen and the device, and ignores any reply still on its way | `denied` |
| `missing` | Stops sending. Keeps the unsent value on screen and on the device so it can be copied | `missing` |
| No answer to the first read | Shows nothing, and accepts no edits. `refresh()` asks again without changing the screen until there is an answer. `retry()` asks at once and says so | `unavailable` |

**The integration must:**

- Take the actor from the signed-in session, never from the request.
- Reject the promise when the outcome is unknown, including after a timeout. A rejected promise never means “not saved”.
- Return the original revision for an exact retry, even when the draft has moved on.
- Call `refresh()` when another edit is announced, or on focus and at an interval.
- Scope the recovery store to one site and one person. Call `forget()` at sign-out, which removes the kept copy, and `close()` when leaving the screen, which keeps it.
- Call `hold(field, text)` while a control contains text it can’t store yet, and `hold(field, null)` when it doesn’t. The text counts as unsaved, is kept with the recovery copy and comes back in `typed`. It is never sent. Call `finish(field, value)` once it is a value. If someone else replaced the one it began from meanwhile, nobody has seen both, so it asks. That goes for dates, addresses, colours, also one picked in the browser’s own window, and menus.
- Never call `saved` the stored value while `unsure` names that field. `saved` is only the last value confirmed. `unsure` holds what a save with no answer may have stored, and the two outcomes can’t be told apart until the server answers or the draft is read. It stays while the save is repeated and after reopening. `unsaved` includes those fields, even one changed back to its old value.
- Show `lostCopy` and `uncleared`. The first means unsent work from an earlier visit was damaged and could not be restored. The second means access is gone but the browser refused to delete or overwrite its copy.

A field waiting for a choice is sent with the stored value, so other fields can keep saving. The other person’s value stays in the draft until someone chooses, including after closing and reopening. `kept: false` means the device holds no copy of the unsent work, so warn before leaving.
### Two people in one text

Name the plain-text fields in `merges`, as the schema’s `long-text` ones. When a save is stale, or `refresh()` brings a newer text, the session compares three: the last one the server confirmed here, what is stored now, and what is on this screen. If [they fit together](#merging-text), the result is on screen at once and goes out as a **new** operation on the new revision. The phase is `waiting` until the server accepts it. Every other field, a title included, still asks.

**Why so.** In G1 a description is plain text, stored whole, with one management writer, revision-checked saves and receipts. Merging in the session needs nothing new from storage, permissions, HTTP or MCP, and what is stored is always a whole text that one person’s save named. The price is that this isn’t typing together letter by letter: others see a change once it is saved and they next read the draft, which the workbench does every four seconds. Yjs is still the candidate for rich text. It isn’t used here.

It asks, as for any field, when:

- both changed the same words differently, or there is too much to compare
- the field is already waiting for a choice. What is on screen then lacks some of theirs, so comparing it with a later text would drop that without a word
- the person may no longer change the field. Their words stay theirs, to copy
- a save with no answer can’t be settled. While it can be, nothing is merged until the server has said. It ends unsettled if the repeat is refused, names a field now hidden, or is a `mismatch`. That save may be in the stored text already, and merging would then put the same words in twice

`arrivals` counts how often someone else changed such a text, and says whether the latest change **joined** an unsaved edit, came **alone**, or was kept **apart** from what is on screen. The host calls `compose(field)` while a character is being composed with an input method, and `compose(null)` afterwards. Their words wait that long. A field that is now hidden doesn’t. `test/draft-merge.test.ts` holds all of this.

**Known gap:** if a save lands but its reply is lost, and write access ends before the retry, the session can’t tell that the stored value is its own. It may offer that value as someone else’s. Nothing is overwritten.

The tests use [`example/memory-drafts.ts`](example/memory-drafts.ts), a synthetic in-memory version of that contract. They do not prove the PostgreSQL integration.

### Undoing a saved change

`undo` in the state names each field whose value the person changed and saved here, outside `merges`, with what undoing would put back. `undo(field)` writes that value as a **new** edit, checked twice:

- **Here.** If the draft no longer holds what the person wrote, nothing is written. The older value and the newer one are put to them as a choice, marked `undo` so that the words can say why.
- **On the server.** The save names the revision it was made on. A change this page hadn’t heard of makes it `stale`, and the same choice follows.

What was changed in one visit to a field is undone together, back to before the visit, so a title saved in stages doesn’t go back half a word. Call `leave(field)` when the keyboard leaves it. Nothing is offered while the field is unsaved, half typed, waiting for an answer or a choice, or can’t be changed. It is dropped for good if the field is locked or hidden, and when the session closes: it isn’t kept on the device. An undo isn’t offered to be undone. `test/draft-undo.test.ts` holds this.

### An edit on a value that has just been replaced

`clash(field, value)` is for a host whose edits take a moment to reach the session, as from [the page itself](#typing-on-the-page). If someone else’s value arrived in that moment, the edit was made on one nobody has any more. `edit` would put it over theirs. `clash` keeps both and asks, as when a save finds the same. If the two are equal, it is an ordinary edit. It takes the place of any edit of the person’s own that isn’t sent yet.

### Following access

`refresh()` applies the newest read even when the revision is the same. `accessOf(state, field)` gives the answer for one field:

| In the read | `accessOf` | What the session does |
| --- | --- | --- |
| In `body`, not in `readOnly` | `edit` | Takes edits. `null` and `''` are values |
| In `body` and in `readOnly` | `read` | Takes no edits and sends the stored value back. An unsent edit stays to copy, and `discard()` drops it. Other fields keep saving |
| Not in `body` | `none` | Never sends it. If it was visible before, its value and any unsent edit go from the screen and the device, and `withdrawn` names the field if there was one |
| No `readOnly` at all | `read` for every field | The server didn’t say, so nothing can be changed |

- An unsent edit in a field that opens again waits in `held` until `retry()`. It may be long out of date. Once nothing is unsent, `held` ends and the next edit saves by itself.
- **Save again** covers only what had been refused when it was pressed. If something is refused after that, the work waits for another press.
- A read overtaken by a later answer is ignored. Two reads out at once may disagree: the later may take access away, but gives it back only if a read asked for since says so too.
- If one of two such reads both hides a field and shows another, the hiding applies at once. The other field waits for the next read.
- A failed read changes nothing, except after a refused save. Then what we knew was wrong, so every field locks until a read succeeds.
- An outstanding operation that names a field now hidden isn’t repeated, because the server refuses it either way and the kept copy holds that field’s text.
- Every read is checked for hidden fields, even while a save is out. If that save names a field now hidden, the session stops waiting for it and any unsent work goes to `held`. The save may have arrived; the draft shows what was kept. Anything else in the read waits for the save’s reply.
- Show `withdrawn` and `uncleared`. `RecordEditor` shows both.
- **The release service must hide the same fields.** `compare` and a fixed copy come from there, not from this session, and the stand-in for it doesn’t hide any yet.

**What a read says about access.** `body` holds only fields this person may read, and `readOnly` names those they may not save. The server work is on `build/g1a-race`, and this follows it as of `2c3bab4`. `limits` on the stand-in hides or locks fields for one person, and it checks a save in the same order as that server: hidden names, receipt, revision, then locked changes. `test/memory-drafts.test.ts` holds those cases. Access can change while the revision stays the same.

## Merging text

[`src/text-merge.ts`](src/text-merge.ts) puts two people’s edits to one text together, from the text they both started with. It has no state and changes nothing by itself.

| The two edits | What `mergeText` gives |
| --- | --- |
| Changed different places | Both |
| Added words at the same place | Both, with `theirs` first, so the order doesn’t depend on who merges. A space goes between two words that would run together |
| Are the same, or one holds all of the other | One copy |
| Changed or removed the same words differently, or added words inside something the other removed | `null`. Ask the person |
| Texts over 50,000 characters, or over 1,000 changed words and marks between two of them | `null`. Ask the person |

- **It compares whole words.** Two different changes inside one word ask. A number is one word with the marks inside it, as in 1.5, 10 000, 10:30 and 3/10. If one person takes the space and the other the mark between two words, it asks, because the words would run together. A sign before a number, as in -5 and £5, and longer strings, as in a phone number, are still separate words. Read a merged text through. Other marks and spaces stand alone, and so does each character in writing without spaces, such as Japanese or Thai. What a reader sees as one character, such as an emoji or an accented letter, is never cut.
- **A rewritten sentence counts as one change.** It still shares spaces and small words with the old one, and someone else’s word isn’t put between them.
- **It can’t judge meaning.** Two edits in different places can still contradict each other. Both are kept, for a person to read.
- **`base` must be the text both edits began from.** With an older one, words already in both would look new twice. [Saving a draft](#saving-a-draft) says how that is known.

`follow` finds where a place in one text is in the next, so a caret can stay by its words. `test/text-merge.test.ts` holds each row, and 3,000 generated pairs of edits in which no word may be lost, doubled or cut.

## Wording draft state

[`src/status.ts`](src/status.ts) turns session state into words, so every place agrees. `stateWord` is the one word beside the title, and `describeDraft` the message for a state someone must know about. Only an acknowledged draft is “Saved”. No draft state may mention visitors or call anything live. A test holds both rules for every phase, so extend it when adding one. Asking again about a save with no answer happens every few seconds, so nothing on screen may change for it: `asking` says when that is.

[`src/field-note.ts`](src/field-note.ts) decides what the one sign beside a field says, the worst thing first. A caution that arises while someone is in the field waits until they leave it, and any goes as soon as it is right. `waits` marks what only the server can settle, which isn’t counted among the things to fix. Words that someone else put into a text are a caution until the person has been back to it. The values, the saving and the choices are all in the session, so a second place that edits a field, such as the page itself, uses the same session and the same notes.

[`src/ui/Decisions.tsx`](src/ui/Decisions.tsx) holds everything that waits for a person: no answer, lost access, work that can’t be saved, two values, and what the screen around the editor asks. It lies over the foot of the sheet and takes the keyboard from nobody. It comes before the fields for the keyboard. Two values are asked about one field at a time: the one the person chose, or else the one already there. When it goes while it has the keyboard, the field it was about gets it, or the last one they were in.

**A field the site has dropped** has no control any more, so nobody could choose between two values in it, finish a word or correct what was refused. `retire` settles all three: the person’s own value goes to the draft as if they had kept it, the other one is already in the history, and they are told once. If the server refuses it, or they may not change the field, it is dropped, so that the rest can be saved.

## Wording a value

[`src/values.ts`](src/values.ts) turns a stored value into words, for every screen that names one. `comparisonNote` says when two values can’t be told apart by those words. A cover reads **tide-lines.svg, described as “Two dark lines above a blue sea.”, framed 30% across and 0% down at 150% zoom**, without the last part when it isn’t framed. A document reads as its name, with **as “…”** where the link says something else, and a film as its title and address. If a value gains a part, word it there too, or two values that differ only in that part will look the same to someone choosing. [`src/ui/ImageValue.tsx`](src/ui/ImageValue.tsx) edits one use of a picture: which one, its description and [its framing](#framing-one-use-of-a-picture). It never changes the shared picture, and it must keep any part of the value it doesn’t know.

## An address, a menu, a colour and a choice of the design

These four types of field exist for [a site’s pages, menus and settings](../../docs/architecture/01b-site-parts.md#in-the-project). [`src/ui/SiteValue.tsx`](src/ui/SiteValue.tsx) has their controls, and [`src/pages.ts`](src/pages.ts) their rules without any screen.

- **What someone types is tidied, not refused:** `Find us` becomes `/find-us`, and `1D2526` becomes `#1d2526`. What can’t be right is a `stop` in the one sign beside the field, told through `onWrong` as for a date. It is kept with `hold`, so it counts as unsaved and is never sent.
- **A menu is saved whole.** While one item has no words or leads nowhere, all of it is held, and the draft keeps the last menu that was right. Each item has a sign of its own, in a place that is always kept. **Up**, **Down** and **Remove** keep the keyboard in the list, and each move is read out.
- **`FieldToolsContext`** gives the controls what they need to know of the rest of the site: what a menu can lead to, what the field’s sign should say about a value that is allowed, and what to do instead of clearing an address. It can also replace the control of one field. Without it, each control still works.

`test/pages.test.ts` holds the rules, and `test/field-note.test.ts` what the sign says. [`browser/pages.check.ts`](#pages) uses the controls by keyboard.

## A document or a film in a field

[`src/ui/MediaValue.tsx`](src/ui/MediaValue.tsx) has both controls. [What an editor does with them](../../docs/user-guide.md#put-a-document-or-a-film-on-a-page).

- **`DocumentValue`** is a list with each name, kind and size, the button for Media and what the link says here. Those words are about one document, so choosing another starts without them. The button comes through `PictureLibrary`, as [a picture’s does](#media), with `kind: 'document'`.
- **`FilmValue`** keeps an address as it was typed until `filmAt` in [`players.ts`](../../internal/publishing/players.ts) finds a film in it. Until then it is held, as half a date is, and never sent. Pasting over the whole box takes the film at once. The title stays when someone pastes the same film again, and goes with another one.
- **The preview has a still in place of each frame,** as large and with the same words. The frame a page is previewed in may load nothing, so a player could only fail there.

`test/media-values.test.tsx` holds what they show and store.

## Framing one use of a picture

A cover may hold `"crop": { "x": 30, "y": 0, "zoom": 150 }` beside its `asset` and `alt`. It belongs to that exhibition, like the description. Another exhibition with the same picture has its own, or none. [The storage guide](../../internal/persistence/README.md#linking-an-image-or-a-record) owns the shape: whole percentages, all three or no crop at all.

**In the editor**, this is under **Framing here**. [Frame the cover](../../docs/user-guide.md#frame-the-cover) has the steps. **Zoom** goes from 100% to 400% and comes first, because of the frame’s shape (below). **Horizontal** and **Vertical** are the point to look at, from the left and from the top. **Reset framing** changes nothing else.

The small picture and the page follow at once, and the draft is saved half a second after the last movement, like typing. Every control is an ordinary slider, so the arrow keys, Page Up, Page Down, Home and End work, and Escape goes back to the page. Someone who may only read the cover sees the numbers and can’t move them. Choosing another picture starts without framing, because the numbers belong to the picture they were made for. Choose the first one again before leaving the exhibition, and its description and framing come back.

**What a template does with it.** Without a crop, it shows the whole picture its own way. With one, it draws a frame of its own shape that hides what sticks out, and a picture that fills it:

```html
<span class="frame"><img style="object-position:30% 0%;transform:scale(1.5);transform-origin:30% 0%" …></span>
```

```css
.frame { display: block; width: 100%; aspect-ratio: 4/5; overflow: hidden }
.frame img { display: block; width: 100%; height: 100%; object-fit: cover }
```

- The shape is the template’s, not the editor’s. [`example/site.ts`](example/site.ts) uses 4 by 5, the shape of its pictures, for the exhibition page and the list card, at every width. So framing a picture moves nothing around it.
- Put `data-wb-occurrence` on the frame. On the picture, the frame would cut off its outline.
- Check the numbers before printing them into a style. The server checks a cover only where the site has [declared that field](../../internal/persistence/README.md#linking-an-image-or-a-record). Here, anything but three whole numbers in range shows the whole picture.
- Preview and public pages come from the same function. `test/crop.test.ts` holds that they differ only in the marks, and that the other exhibition’s page doesn’t change by a byte.

At 100% zoom, a picture of the frame’s own shape already fits, so `x` and `y` change nothing until it is larger. A picture of another shape moves along its longer side.

Not built: a separate crop for phones or for each place on the site, dragging, and a warning when the subject is cut off or the picture is too small for its zoom. The visitor’s browser does the framing: the whole picture is still sent, so a crop hides nothing private.

`browser/crop.check.ts` does this by keyboard at 1440 and 390 pixels against the stand-in, compares two covers that differ only in framing, and publishes one to the test site. The small picture in the editor is always 4 by 5, so for a template with another shape, trust the page beside it.

## Previewing the site

The site renders its own pages. The admin supplies a `PreviewAdapter` (in [`src/contracts.ts`](src/contracts.ts)) and gets back complete HTML plus a list of occurrences: which fields appear where. The template marks each one with `data-wb-occurrence`, and marks parts of a grouped value, such as each end of a date range, with `data-wb-part="<field ID>"`. The comments on `Occurrence` and `RenderedPage` there state the rules for whoever writes an adapter. Never identify a field by its text or position. Give an occurrence an ID that stays the same from one drawing to the next, such as the slot and the record, and is used once on the page. A position in the ID changes when something above comes or goes, and keyboard focus on the page is then lost. In [`example/site.ts`](example/site.ts) the list prints the closing date first, and two exhibitions share an opening date, to catch exactly that.

**By keyboard**, Tab moves through the page’s areas and Enter opens the field, or [begins typing](#typing-on-the-page) where that is possible. Where an area has parts for two or more fields, each part is a stop of its own, in the order the page prints them, so Closes can be chosen as directly as Opens. Escape in the field, or **Done** on a phone, goes back to that same part. When the page is drawn again, focus follows the field. Someone who has gone on to another field in the moment that takes keeps the keyboard there.

**The fields never depend on the page.** If nothing is marked on a page, whatever the adapter listed for it, the editor says **Nothing on this page can be chosen. Use the fields instead.** If the page can’t be drawn, it says so and the fields still save. On a narrow screen, **Show fields** opens them in both cases. A record with no page opens in its fields.

`browser/mapping.check.ts` proves it on a page whose template changes while the editor is open: the range is printed the other way round, the chosen end stays marked, and each end still opens and saves its own field. It draws the real editor on a page of its own, [`browser/mapping-page.tsx`](browser/mapping-page.tsx), with synthetic drafts in memory. It also reads every page of the test site over plain HTTP and finds no marks, field IDs or scripts.

**A label is only a name.** Values and marks go by field ID, so a developer can rename a field without touching content. `browser/labels.check.ts` renames Cover image, Opens and Closes for two exhibitions at 1440 and 390 pixels, and gives Closes the name Opens had. Both keep every stored value and revision, their pages lead to the same fields, and an edit under the new name lands in the same field of one exhibition. The screen starts again with the new labels, as after a new build of the site. In a page that is already drawn, the words a screen reader hears for an area keep the old label until it is drawn again.

**What can be changed is always outlined.** In **Edit** the frame draws a dashed line round every listed area, and a full one with a name beside what the pointer is on. Both are drawn as an `outline` and a label out of the page’s flow, so they move nothing. The label goes where it covers no words, as the one for a chosen area does. A click on words or a picture outside every area sends `nothing`, and `onNothing` says why with `whyNot`. `locked` in it means that the template marks the part and the adapter didn’t list it. A click on the empty page says nothing. With a site’s own template, areas of entries that aren’t in the server’s `mayChange` aren’t listed. `browser/writing.check.ts` holds this.

**The integration must:**

- Treat a key missing from a draft’s `body` as withheld. Don’t print it as empty or fill it from another source. The example prints **Not shown to you**. When a field goes out of sight the editor starts a new frame, so an old page can’t keep showing it while the next one is slow or fails.
- Use the renderer that serves visitors, and leave the marks out of public output. The preview must otherwise be the same HTML.
- Return the occurrences the person may see and edit. The frame removes any mark that isn’t among them before drawing. An area of another entry can be returned with `other`, which names it and says where it opens: nobody can type in it. The editor then says whose it is and offers to open it, and the [full screen preview](#full-screen-preview) opens that field. Without `other` it is plain page content, with no outline and no keyboard stop. A part naming a field that isn’t in its area’s list is removed too, and pressing it opens the area. The admin checks every choice against the list again.
- Render a draft from the body it is given, and a served page from the release of the destination in `source`. There can be several, so the server is asked for that one by name.

[`src/preview-bridge.ts`](src/preview-bridge.ts) draws that HTML in a sandboxed frame with an opaque origin. A `<link>` is taken out. Its policy allows inline styles and `data:` or `blob:` images and fonts, one script of ours, and no remote files. The site’s scripts, embedded frames, forms and redirects don’t run, and links are stopped before the browser follows them. A site that needs its own scripts or remote assets to draw its page won’t preview faithfully yet; the separate preview origin in the [admin contract](../../docs/architecture/24-admin.md) is still to be built.

**What is written on `<html>` and `<body>` counts too:** a class, a `style` or a language there, and the page’s `color-scheme`. They are taken over with each drawing, and go when the next one lacks them. Styles that are the same stay where they are, so what moves on the page doesn’t begin again. `browser/looking.check.ts` shows it, on [a page of its own](browser/looking-page.tsx).

**A page that is only looked at keeps what someone did in it.** With `mode="browse"`, a change on the same page is worked into what is there, and what is the same isn’t touched. So an opened part, a text that was typed or selected, the scroll position and a movement stay. Two lists are matched by what is in them, so something put in at the top doesn’t turn each part into the next one. While someone edits, the page is put in whole, because its areas are listed anew each time. A `<details>` that was open then stays open, as long as the page has as many of them. It can still be opened by its heading, unless that is an area or in one.

**`land` brings someone to a place on the page,** as a link or Back does. `at` is the name of a part of the page, or `''` for its top. `step` names the place in the browser’s history, and with `back` they come to where they were when they left that step. So three parts of one page are three places. A new `n` is a new visit, on the page that is there or together with the next one. A change after that moves nobody. `browser/looking.check.ts` holds this too.

**`foot` says how much of the window’s foot something lies over,** in pixels. The frame then puts that much room after the end of the page, and keeps what it brings into view above it. On a computer, a page that fits its window gets none for something small, because the scroll bar could make it narrower.

**Something at the side can cover the page without moving it.** A preview that fills its place is `--wb-under` wider than that place, so a screen that gives it less room and sets that to the same amount leaves the page exactly as it was, and it can be scrolled sideways. When the frame has brought an area into view it says where that is, in `shown`, and `PreviewFrame` scrolls sideways if it is out of sight.

`failing` replaces the words for a page that can’t be drawn, where there are no fields to go on with.

The frame can only say which listed areas it marks, what was chosen, typed or followed there, and that Escape or P was pressed. The admin accepts a message only from that window, for that session and the current render, and then checks the occurrence against its own list. Each guard has its own proof in `browser/editor.check.ts`: a real message is copied, right session and render included, and sent from the admin’s window and from a second sandboxed frame. Both are refused. For the session, a real choice is sent again from the preview’s own window with nothing else changed, because a message from any other window is refused before its session is looked at. The same message from the preview works, and stops working for an older render, another session or an area that isn’t listed. Page content goes to the frame over a private channel, not window messages. If something did take the frame elsewhere, the channel ends with the old document, the new one receives nothing, and the admin replaces the frame.

### The whole site around one draft

An installation draws every page from [`GET /api/site`](#what-the-server-provides), with the open draft in place of what is stored. [`connected/site-content.ts`](connected/site-content.ts) keeps that answer and the pictures that pages have needed. [`connected/site-preview.ts`](connected/site-preview.ts) makes the `PreviewAdapter` from it, through [the function a release uses](../../docs/architecture/01b-site-parts.md#what-a-template-gets).

- **`pages`** gives the entry’s own page and then those that show it. A page is drawn with and without the entry to find out, at most 40 of them, and never another entry’s own page. `reach` answers for any other page that a link leads to.
- **A page keeps the address it was listed under** while someone changes that address, until the site is read again. One that is off the site is drawn at an address that only its editor has.
- **Whose a mark is** comes from its `entry`, from the end of its ID, as in `cover:paper-weather`, or from a field that only one entry has, such as the site’s phone number. A mark that none of these explains is dropped.
- **`showing`** also finds what leaves no mark, such as a colour or a menu, by drawing the page with another value.
- **A picture** is asked for when a page first needs it. The page waits 600 milliseconds for it and is then drawn with words in its place, and once more when the picture is there.
- **A picture’s bytes go to the frame once.** The HTML has a short name in their place, which `Pictures.standIn` gives, and `RenderedPage.pictures` says what each one stands for. The frame keeps them as `blob:` images, so a page with 300 pictures is drawn again at every key without sending them again.
- **The site is read again** every few seconds, by its mark. What is on screen stays until something newer has come, and also when a read fails.

**`lookAt` draws a page as visitors would have it** if the whole draft were published now. It asks the template with `purpose: 'public'`, so there are no marks and no words such as “No title yet”. An address without a page gives the site’s own page for that, asked for as a release asks. A template that stops at something unfinished is asked for the editor’s drawing instead. With an entry’s ID in `off`, that page is there although it is off the site.

`test/site-preview.test.ts` shows each of these on a small invented template.

### Where the site’s code runs

**Only import a project you trust.** General explains where the code runs. The server uses a separate process and the browser runs the code in a worker created by a sandboxed frame. These limits do not make arbitrary projects safe.

**Never in the admin’s own page.** That page has the session of whoever is signed in, and whatever runs there could approve, publish or read a secret while it is typed. So it gets the site’s code as text, hands it over a wall and has pages back.

```text
the admin’s page  ──  a line  ──  a worker, made by  ──  a frame, /workbench/site-code
SiteCode asks                     the site’s code        sandbox, an origin of its own, a policy that loads and sends nothing
```

| File in [`connected/site-code/`](connected/site-code/site-code.ts) | Does |
| --- | --- |
| `site-code.ts` | Asks one question at a time, tells what is large once, and stops what doesn’t answer. `SiteCode` is all that the screens know of the site’s code |
| `answers.ts` | Looks at each answer before it counts |
| `in-frame.ts` | Makes the frame and takes it away |
| `page.ts`, `frame.ts` | The frame’s page and its policy, which the server builds when it starts. Its one script only makes the worker |
| `inside.ts`, `works.ts`, `template.ts`, `facts.ts` | Run in the worker with the site’s code: what can be asked, and how it is found out |

- **The frame is the wall, and the worker is how to stop it.** A worker draws text without a document, so there is no link to follow, no window to open and no `RTCPeerConnection`. It runs beside the admin and not in its way. The site’s code is in no frame that has a document.
- **It isn’t the frame that shows the page.** What is on a page could otherwise speak for the code that drew it, and one that never ends would take what is on screen with it.
- **An address can still belong to two drafts.** The server’s collection declarations travel with the site. The worker builds the lists of public fields, and gets the selected entry ID for an editor’s page, a visitor preview and the question of whose fields it shows. The ID is part of the cache key. In [the browser check](browser/entries.check.ts), two portfolios have the same name. Opening one, then the other and back again must show the chosen entry each time. On phones the table reserves a line for publication state while the answers arrive.
- **One question, one answer.** Anything else that comes over the line isn’t heard: something nobody asked for, a second answer, an old number. Each question has a number that nobody can guess, so nothing can be answered ahead. An answer is taken apart by its names. A page has to be text, an area has to have fields the site has, an entry has to be there. The rest is left behind. The screens go through these lists, so each has a limit: 5,000 pages, addresses of 2,000 letters and 50 parts, and 2 million letters in all of them. A drawing can name up to 100,000 fields across its marks, counting a shared list each time it appears. An oversized drawing or an error with a non-text message fails that request and leaves the next one free to run. [The message tests](test/site-code.test.ts) send both before a good drawing. **No sentence of the admin’s comes from there:** it says why an entry has no page as `{ why: 'unfilled', fields }`, and [`on-site.ts`](#whether-an-entry-has-a-page) has the words.
- **After five seconds without an answer it is stopped,** by taking the frame away. The next question gets a new one, and the same one isn’t asked again. The preview says that it couldn’t be drawn, and what was on screen stays. Fields work and save all the while.
- **A page that never ends costs the others one wait, not one for each save.** The worker says which page it begins to draw while it looks for something. One that didn’t end is left out of that for ten minutes, or until someone has seen it end, and twice as long the next time. So an entry’s list of pages can lack it meanwhile. After three such pages it isn’t looked for any more where an entry shows, nor whether a field does. What else was asked with it is still answered.
- **Without a place for the code to run in, that is known at once.** `away()` says so, every question is refused straight away, and another place is tried every ten seconds. Then whatever couldn’t be told is asked again. The screens say that the pages can’t be shown just now, and never that the template stopped.
- **The fields never wait for it.** After two seconds the editor opens them beside an empty place for the page (`pageLater`), which has the page’s width, so nothing moves when it comes. With less room, a page that comes later waits behind the fields, under **Put the page first**.
- **A page that someone waits for goes first.** What can be done in parts, such as where a value shows, stops after 12 milliseconds and goes on when nobody waits. A page for words that have been typed over since isn’t drawn: `still` in a `PreviewAdapter`’s questions says so.
- **What only the template knows comes later,** so the screens keep what they had until it is there. [`connected/use-site-code.ts`](connected/use-site-code.ts) has that: `useWhole` gives another site only once as much is known of it as of the last. A place on screen for something that comes later is there from the start.
- **It costs a letter about a millisecond.** With 300 exhibitions, from asking to having the page took 1.1 ms in the middle and between 1.4 and 2.7 at the 95th for one exhibition, where drawing it on the spot took 0.8 and 1.0. For the page that lists them all it was 3.6 and between 4.1 and 6, against 2.5 and 3.6. That is 100 times each, twice, on 25/12/2026, in a thread of Node’s and not in a browser.
- **Pictures stay outside.** The code gets a picture’s name and the short name in place of its bytes. Those short names are each screen’s own, so the editor and a full screen preview that follow each other in one tab don’t mix them up.

**In the admin’s own policy** nothing is there for the site’s code. It can start no worker, and `/workbench/site/<digest>.js` comes as plain text, which no browser runs as a script. The local example (`pnpm local`) has no site’s code. Its pages are drawn by [a file of the admin’s own](example/site.ts).

**What it doesn’t close:**

- What the code is given it can put on the page, also into a link. If someone follows that link in the full screen preview, the address goes along with it.
- What a browser does of its own accord with a link that is on the page, such as asking for its server’s name before anyone follows it. `<link>` is taken out of each page, and the frame says that it wants none of this (`x-dns-prefetch-control`). No policy forbids it, and it hasn’t been measured.
- It can use up a computer’s memory, which a browser may answer by closing the tab. An answer of that size also has to be taken in by the admin’s page before it can be refused.
- Firefox and Safari can run such a frame in the same process as the admin. Then the wall is what the browser’s own code keeps apart, and not the computer’s memory. Chromium on a computer gives a sandboxed frame a process of its own.
- **It was tried in Chromium only.** The frame needs a worker made from text in a sandboxed frame, with an `import()` in it. As documented, that takes Firefox 114 or Safari 15. Where it can’t be made, there is no preview, the screens say that the pages can’t be shown just now, and the code is never run in some other way.

A document preview uses its label, address, type and size. The isolated template gets no document bytes. For a film the preview replaces the frame with its still before showing the page, so it contacts no player.

`test/site-code.test.ts` goes through the questions, the checks, lies, code that never ends and what is in the admin’s bundle, with the real worker’s program in a thread of Node’s. `test/use-site-code.test.tsx` goes through how the screens keep what they had. [`test/late.test.tsx`](test/late.test.tsx) has whole screens whose answers come late, or for which there is no place at all: the editor, the full screen preview, a field’s details and a fixed copy. `later` in `test/directly.ts` holds each answer back until it is let go. Use it for a new screen, because `directly` answers at once and hides whatever comes too late. It lays nothing out, so what moves is for the browser checks. [`apps/server/browser/site-code.check.ts`](../server/README.md#test-it) has the wall itself, in Chromium.

### Whether an entry has a page

[`connected/on-site.ts`](connected/on-site.ts) answers this once for every screen: does what is in a collection have a page, and if not, why, and who can change that? It asks the site’s own template, with only what this person may read, so no sentence names anything they can’t see. What the template shows comes from [behind the wall](#where-the-sites-code-runs) as `Facts`, and the words are made here. Give it what `useWhole` says, which is null when the template stopped, and what `useAway` says, for when it can’t be asked.

```ts
const { own, where, problem, without, named } = onSite(all, collections, 'portfolio');
// own: 'none', problem.why: 'unlinked', problem.by: 'owner', and problem.says and problem.fix in words
```

| `why` | What is so | `by` |
| --- | --- | --- |
| `stopped` | The template fails, so nothing can be said of any page | `developer` |
| `away` | There is [no place for the template to run in](#where-the-sites-code-runs) just now. It is tried again by itself | `editor` |
| `unlinked` | An owner made the collection. [The site’s code asks for none of it](../../docs/architecture/01d-pages-for-any-collection.md), and no field of the site’s own links to it | `owner` |
| `closed` | The site’s code asks for it, and only owners can see it, so nothing of it ever goes out | `owner` |
| `unshown` | A field links to it, and none of the pages that were tried shows its name. Or the site has no entries of its own, so there is nowhere for such a field | `developer` |
| `unfilled` | The template makes its page once `fields` hold something | `editor` |
| `unnamed` | A page seems to be the entry’s, but its ID isn’t in the address between two slashes, so nobody can tell | `developer` |
| `left-out` | The template makes none, or none beside the other entries | `developer` |
| `unseen` | Only from `whyNoPage`: this person sees no page, and may not see all that it depends on | `owner` |

- **A collection that the site’s code draws** needs no trying. The server says with the site what the code asks for, in `draws`. `drawnOn` puts it on each collection as `drawn`, and every screen goes by that: which entries have pages, which fields go out (`outOf`), and what is published by itself (`goesOut`). `everything(…)` gives the template their entries through the same function as a release, without the fields that are only the owners’.
- **`whyNoPage`** gives the reason for one entry of the site’s own collection, and **`pagesByEntry`** where each has its page. An ID counts wherever it is between two slashes, as for the preview.
- **`showsField`** says whether pages show a field of that collection. It draws them with several values, for invented entries that have passed, are to come or are on now, and for up to sixteen that are here. `true` needs a page that differs from one value to another, and for a link the name itself. `false` is strong but no proof, because a template can wait for something rare, so word it that way. Undefined means: say nothing.
- **What can’t be known isn’t said.** `own` is `unknown` while the site is read, while its template stops, and for a collection without entries whose template gives an empty one no page. **Only an owner is told how the site is.** The server tells them who owns each collection, and by that they are known here. Anyone else may lack a field or a collection that a page depends on, so `where` and `whyNoPage` say what they can see, and `problem` is null for them unless the template stops.
- **An empty field is found by trying,** not by reading the template: every gap is filled, and each is emptied again that makes no difference. That its page then comes is promised only if it does with any value and beside the other entries. A field that isn’t in someone’s answer is never called empty.
- **The template gets copies,** so one that fills a gap in what it is given changes nothing on screen. One page of each kept template stands for the others.
- **Answers are kept with the `Everything` they are about.** Until one is there, its question counts in `facts.missed`, and `settled(…)` is undefined for whatever was worked out without it. With a thousand entries and three hundred pages, a question takes some milliseconds the first time. An editor that makes a new `Everything` at each change should ask about the stored site.
- **The editor** says it in the place of the page. [`connected/no-page.ts`](connected/no-page.ts) turns the reason into `noPage` of `RecordEditor`: a title, the two sentences, and either the fields to fill in or the screen to go to. The place has the width the page will have, so when the page comes no field moves. If the fields to fill in are locked for someone, it says who to ask. When an open entry loses its page, fields that were hidden come back. With less than 1,000 pixels, or beside another page that shows the entry, a sign next to the title has the same words. For anything that has no page and needs none, such as an artist whose name shows on an exhibition’s page, it says nothing.
- **Not covered:** a template that reads a field its project never declared. The preview shows it, and a release leaves it out.

`test/on-site.test.ts` holds each of these, on both example sites and on templates of a few lines.

### What is typed in another tab

The editor of a site with a template tells the same person’s other tabs what is on its screen, at each change and before it is saved. [`connected/elsewhere.ts`](connected/elsewhere.ts) does both sides, over a `BroadcastChannel` whose name has the person’s ID in it. It stays inside the browser: the server hears nothing, nothing is stored, and neither a site at another address nor the preview’s frame can listen.

- **`tellOthers`** says it from the moment an entry opens until it closes, or until its access ends. It answers when a tab asks.
- **`Elsewhere`** is for a tab that shows it. `over` lays the unsaved values over what the server gave that tab. **A field the server didn’t give there is ignored,** so a tab that still holds something this person may no longer read can’t show it.
- **A tab that is gone takes its unsaved words along.** It says so when it closes. One that has said nothing since it was last asked is gone too, so call `ask` every few seconds.
- **`ahead`** says that a tab has saved something newer than what was read here, so the site can be read at once.

`test/elsewhere.test.ts` holds this, also with messages that make no sense.

## Typing on the page

A text can be typed where the page prints it. [The design](../../docs/architecture/24a-editing-on-the-page.md) says what a click does and why. This is how it is built.

**The frame types, the admin decides.** [`src/preview-bridge.ts`](src/preview-bridge.ts) makes the element itself editable, as plain text, at the moment of the click: a phone brings up its keyboard only then. It reports the whole text and the caret in `write` messages. [`src/page-writing.ts`](src/page-writing.ts) is the admin’s side, with no DOM and no React:

- **A start** counts only in an area listed on the page it was typed on, for a field in `textsOf`: a text this person may change. That page is a drawing of the draft which the frame may still have. Its messages come in order, so an older drawing no longer counts once the frame has said it drew a newer one, and nothing begins once it has said it is in **Browse**. So words typed just before someone goes to another page or version, or to **Browse**, are kept, however late they are heard. Going to another entry ends everything typed for the last one. Anything else is answered with `stop`.
- **After that** only the same start and area are heard, whatever page is drawn meanwhile. The field comes from the admin’s own record of the start, never from the message.
- **When the person goes elsewhere,** letters may still be on their way. `leave` asks the frame to end, and listening goes on until it says `done`. `stop` is for when nothing more may be written: it ends at once, and the page shows the draft again.
- **Many letters can arrive at once,** when the admin was busy drawing. Each is a drawing of the editor, so an effect that runs for every letter must not set state itself: React takes fifty of those in one go for an endless loop and stops.
- **The text goes to `DraftSession.edit`,** like a key pressed at the side. Saving, checking, conflicts and recovery are the session’s.
- **Someone else’s text** goes the other way in a `text` message, with the caret moved by `follow`. If a letter is sent just before it arrives, that letter was typed over a text nobody has any more, so `DraftSession.clash` keeps both and asks. If the newer text is the person’s own, typed at the side, the two are put together where they fit, and otherwise the newer one stays. In a long text someone else’s words are put together with the person’s too, as when a save finds them, and it asks only where that can’t be done.

**Where it may be typed** is worked out in the frame at each drawing: the area or part leads to one text and its words are exactly the stored ones, not cut off, and not in a button or label. Spaces at its ends don’t count, and repeated ones, which a page draws as one, show while it is typed. For empty texts `PreviewFrame` asks the adapter for the same page once more with a stand-in word, which is never shown. So an adapter’s `render` must have no effect but its answer. Another entry’s area is never typed in, even where its words are the same: the frame is told which those are, and the admin leaves them out of what it listens to.

**Lines.** Templates print them in three ways: kept as they are, a `<br>` for each, or a paragraph for each part between empty lines. In the same unseen drawing every long text holds a few stand-in lines. The frame finds the way that gives exactly those back, and prints and reads the text by it from then on. A text whose lines the page doesn’t all show is edited at the side. Browsers each do something else at a new line, a paste, or a deletion across paragraphs, so the frame does the first two itself and after any other change puts back what the template would print.

**Undo** is the frame’s own, because setting the element right breaks the browser’s. It covers what was typed since the start. Once someone else’s words may be in the text (`shared`), it does nothing and says so, as the [field at the side](#writing-a-description-together) does.

**Someone typing here is in that field.** `onType` and `onTyped` tell the editor when it begins and ends, so a [sign](#wording-draft-state) waits as it does for the field itself. When someone else’s words come into the text, a line over the foot of the page says so.

**The element being typed in is never replaced.** A new drawing is put around it: its neighbours, and those of everything it is inside, are swapped, and their attributes follow. If the new page nests it differently, the drawing waits. Afterwards the page is drawn whole, but not while a button is held down, or a click could miss. On a touch screen that press comes only after the finger is up, and counts as one too.

**When another draft takes its place,** or none, what someone types still ends in the draft it began in. After a page on which nothing could be typed, such as one that a site serves, the frame is told anew how the long texts are printed.

`test/page-writing.test.ts` holds the decisions. `browser/writing.check.ts` does it in Chromium at 1440 and 390 pixels on [a page of its own](browser/writing-page.tsx), with sixteen ways of printing a title and seven of printing a description. It compares every position before and after, types while drawing is slow, holds the page’s messages back while someone leaves, and sends the preview’s own message again with one thing wrong at a time.

**Not shown:** Safari, Firefox, a real phone’s keyboard, a screen reader. It needs `contenteditable="plaintext-only"`, which Firefox has had since version 136, March 2025. Where an element can’t be made editable, the click opens the field at the side.

## A field above the page

A date, a choice or a picture isn’t printed as it is stored, so nobody can type on it. When someone chooses one on the page, `RecordEditor` draws its field a second time, in [`Above`](src/ui/Above.tsx) beside that part of the page. For one end of a date range it draws both.

- **It is the same field.** `FieldSheet` with `just` draws those few with the same session, signs and menus. A half-typed date is in the session, so it goes along both ways, and what was said about pictures chosen before is kept once for both. The field at the side follows, but `elsewhere` keeps it from being read out twice.
- **Where it lies** comes from the frame, as a `box` with the choice and in `place` when that part moves. It is a claim like any other from there: `readFrameMessage` takes only four sensible numbers, and `Above` uses them for nothing but its own place, inside the window. It goes under that part, or over it, or to its right or left, wherever it covers none of it, and stays on that side while it can.
- **It ends** with Escape, which gives the keyboard back to that part of the page, or with a press or the keyboard going anywhere else. That press does what it was for. If the page, the version or the width changes instead, the keyboard goes to the same field at the side, or to the page while the fields are hidden. Another window coming to the front doesn’t end it, and neither does a dialog that was opened from it.
- **Not everywhere.** On a phone the field comes up from the bottom, as before. On a page that a site serves, the click goes to the field at the side, because that is the draft.

`browser/above.check.ts` does this in Chromium at 1440 and 390 pixels against the local example.

## Edit an exhibition: the local example

```sh
pnpm --filter @wiblet-internal/admin example
```

Open the first printed address, `http://127.0.0.1:4310/` by default (`PORT` changes it). The second, one port higher, is the isolated test site: finished pages only, with no access to drafts or the admin. It listens on this computer only and needs no network, account or database. The gallery, its people and its artists are invented. Drafts live in the example’s memory and reset when it stops. The controls in the bar at the top are not part of the admin. They change who you are, disconnect it, lose a reply, have Ana change the same date or keep an old page on the test site.

**[Use Wiblet](../../docs/user-guide.md) has the steps** for changing a draft, sending it, approving, publishing and going back. Change them there, with the screen. To try them here, correct the date of **Tides**: type `12 feb` in **Opens**. What the steps rely on:

- **Room.** In a wide window the page opens with its fields beside it. With less room, including on a phone, the page comes first and the fields open when you choose something.
- **A date** can be typed in many ways, and shows its day once it is used. Enter uses it, and Escape puts the old text back. The text is selected again after either, but only while you are still in that box, so moving straight on to **Closes** never sends its date to **Opens**.
- **Beside the draft,** a field’s three dots say what Test site serves now. Visitors still get 5 February.
- **Put the fields first** and **Put the page first** are two views of the same draft. P hides or shows the fields, and never fires while you type. **Browse** changes nothing. **Show what Test site serves** switches the page to that, and the row above the page says which one it shows.

What each message means and what to do is in [the list of messages](../../docs/user-messages.md#editing). It is the full list. Change it with the words on the screen, and the few rows of it at the end of the user guide.

**Releasing only that date.** In the example Jo edits, and Kit (**Be Kit** in the bar at the top) reviews and publishes. The site asks for someone who didn’t work on the change. Tom’s cover and Ana’s description are named after **Left out**.

- **A tick covers the value you saw.** If someone changes the draft after you tick a field, its tick comes off and the screen says so. A different date you chose stays, and doesn’t change the draft.
- **An approval** covers this copy, this destination and the review rules named under **Exact copy**. If any of them changes, it ends.
- **Publishing** switches, reads the pages back, and says **Published and checked** only if they match.

[Every message on these screens](../../docs/user-messages.md#sending-and-publishing) is in the same list.

To undo a release, [go back to an earlier one](../../docs/user-guide.md#go-back-to-an-earlier-release), or correct the field and send that for review.

## The connected workbench

[`connected/`](connected) is the admin on a real server: sign in, open the draft, save it, see the page. For local synthetic data only.

### What the server provides

[`connected/connection.ts`](connected/connection.ts) makes every request, all to its own origin with the session cookie. No request names a person or a site.

| Request | Answer |
| --- | --- |
| `GET /api/auth/get-session` | `{ user: { id, name, email } }`, or `null` when nobody is signed in |
| `POST /api/auth/sign-in/email` `{ email, password }` or `{ email, password, authenticator }` | 2xx and a cookie, checked with get-session. 400, 401 or 422 means refused, 429 means wait |
| `POST /api/auth/sign-out` `{}` | 2xx once the session has ended |
| `GET /api/draft` | 200 with a `ReadResult` from [`src/contracts.ts`](src/contracts.ts) |
| `POST /api/draft` with a `SaveRequest` | 200 with a `SaveResult`, including `denied` |
| `GET /api/schema` | 200 with [the collections and fields](../server/README.md#collections-and-their-entries) this person has a use for. 404 means there is only the one the entry brings. `POST` makes one change, for an owner |
| `GET` and `POST /api/collections/<id>/entries` | As for `/api/exhibitions`, for a collection an owner made |
| `GET /api/site` | 200 with `{ mark, entries, names, mayChange }`: everything this person may read, and the IDs of the entries they may change something in, [to draw every page from](../../docs/architecture/01b-site-parts.md#drawing-the-whole-site). With `?mark=<mark>`, a server may answer `{ mark }` alone when nothing has changed. 404 means it has no such answer |
| `GET /api/pictures/<id>` | 200 with `{ id, label, src }`, where `src` is a `data:image/` address. It is asked for once. 404 means that this person may not see it, or that there is none |
| `GET /api/entries/<id>/uses` | 200 with `{ status: "ok", uses }`, what links to that entry |
| `GET /api/exhibitions` | 200 with `{ entries: [{ id, title }] }`, only those this person may open. 404 on the first read means this server has just the one draft above. Once any read has had a list, even one overtaken by a later read, it counts as a failed read |
| `POST /api/exhibitions` `{ title, operationId }` | 2xx with `{ id, title }` once it is stored, and the same again for the same request. 400, 409 or 422 if it isn’t accepted, 403 if this person may not create one. None of those may leave a new one behind. `values` can say what else it begins with, by field. A 422 with `{ error: "address" }` or `{ error: "values" }` is about those |
| `GET` and `POST /api/exhibitions/<id>/draft` | As for `/api/draft`. An exhibition that isn’t there is 200 `denied`, exactly like one this person may not open, so the answer can’t show that a hidden one exists |

On **Sign in to Wiblet**, leave **Authenticator code** blank for ordinary password sign-in. If your installation uses [strict sign-in](../server/src/mcp/installed-issuer.md), enter the current six digits from your authenticator app, including any leading zeros. A refusal with the code left blank shows the same email and password message for everyone. If you set up an authenticator, you still need a code. Each code works once. After setup or a failed attempt wait for a new code and check that your device’s clock is accurate. Contact the installation operator if you need setup or lose your device. Workbench has no self-service enrolment or reset.

`connected/recover.tsx` is the page on which someone replaces a lost authenticator with a code from the operator. **Nothing opens it yet**, and the server doesn’t answer `POST /api/recover/read` or `POST /api/recover` yet. [What they do](../server/README.md#replacing-a-lost-authenticator). It keeps the password and the recovery code only until it closes, and in nothing that it draws. When an answer is lost it says that it may be done, and a used code then sends the person to sign in.

[The form](connected/sign-in.tsx) clears the code on submission. The field only stops taking text while it waits: turning it off would put the keyboard back at the top of the page after a refusal. It sends a nonempty code as a six-digit string in the same POST and never retries without it. The server enforces the installation’s policy. Showing the field does not activate strict sessions.

An installation’s entry, [`connected/installed.tsx`](connected/installed.tsx), also asks `GET /api/setup` when nobody is signed in, and shows **Welcome to Wiblet** until it has an owner. Whatever either form has to say comes above its button, in a place kept for it, and the field it is about has an outline. [The server’s guide](../server/README.md#claiming-an-installation-and-seeing-what-is-in-it) has the answers. A claim is sent once, and then signs in as anyone would. Inside, [`connected/installation.tsx`](connected/installation.tsx) is **General**, the first of an owner’s settings. It shows what `GET /api/installation` lists. A failed read keeps the last list and says it may be out of date. Then come where the site is published and who may approve there, from [`GET /api/settings`](../server/README.md#who-has-access), which an owner can change. [`connected/asking.tsx`](connected/asking.tsx) sends such a change, here and under **People**, one at a time, and after no clear answer offers only the same one again. Under that is who signed in and out, from [`GET /api/sign-ins`](../server/README.md#who-signed-in-and-out), read on opening and on returning to the window: the newest hundred, and **Show older**. It says who, when and whether they signed in, signed out, or had a session ended for them or removed from the database. It can’t end a session. The card above it has the command that does.

Until there is a site it asks again every few seconds, so an import shows without a reload. Then it reads the imported template from `/workbench/site/<digest>.js`, as text, and gives the workbench that site’s fields and pages. Nothing from `example/` is in this entry’s bundle. To add a screen, put it in the `screens` list there, with [where it goes](#the-list-on-the-left). The template runs [behind a wall](#where-the-sites-code-runs), and never in the workbench’s own page. It still draws what visitors get, so [bringing one in is an owner’s or the operator’s decision](../../docs/setup.md#import-a-site).

- **[`connected/release-connection.ts`](connected/release-connection.ts) asks about releases** at `POST /api/release/<name>`, in the shapes of [`src/release-contracts.ts`](src/release-contracts.ts). [The publishing guide](../../internal/publishing/README.md#over-http) lists them. An action whose answer is lost is only ever looked up by its operation ID.
- **An exhibition’s `id` never changes and is never reused.** It goes in addresses, so it is 1 to 100 letters, digits, `_` or `-`. `title` is a string, empty if there is none, and need not be unique. The list is refused whole if an ID repeats or breaks these rules.
- **Creating carries an operation ID,** so [the server makes only one](../server/README.md#creating-one-once), however often the request arrives. Chromium can send it again by itself when a connection drops. The page never does. After a lost reply `create` says `unknown`, and the page keeps that title and ID until the person tries again and gets a clear answer. This outlasts the form, but not a reload or signing out. While one is out, this tab won’t send another. A repeat that is `denied` leaves the first try unknown.
- **401 on any of these but sign-in means the session has ended.** The workbench closes and kept work goes. Someone signed in without access gets 200 and `denied`.
- Any other status, no answer in 8 seconds, or a body that isn’t one of those shapes is an unknown outcome. A save is then repeated unchanged, never reported as failed or saved.
- `draftId` in a save is the one the server gave in its last read. If a read names a different draft, the answer is refused.
- Each read and save also asks who is signed in, because another tab can change the cookie. If it is someone else, this tab closes. A save checks first and a read checks after. The cookie could still change between the check and the save, so the server’s record of who saved is the one that counts. Allow for these requests in any rate limit.

Unsent work is kept in `sessionStorage` under `wiblet:draft:<person>:<exhibition>:<draft>:`, so clearing one exhibition leaves the others. It survives a reload while signed in. Signing out, an ended session, or someone else signing in removes it. A draft that is reopening by itself when that happens stays shut, however late the answer, and its kept work isn’t sent. Closing it or switching away stops it too, but its unsent work stays for next time. Two things hold this, and both are needed: the connection refuses every answer once it has ended, and a closed `DraftSession` ignores what it asked for.

### What a field may choose from

`GET /api/exhibitions/<id>/choices/<field ID>` lists what this person may use for `cover` or `artist`. [The server’s guide](../server/README.md#choosing-a-cover-and-an-artist) owns the rules; it is in checkouts that have `apps/server`. The types here are `Choice`, `ChoicesResult` and `ChoicesGateway` in [`src/contracts.ts`](src/contracts.ts).

```json
{ "status": "ok", "choices": [{ "value": "tide-lines", "label": "tide-lines.svg" }] }
{ "status": "denied" }
```

- **The draft stores the `value`**, as `artist` itself or as `asset` in `cover`’s `{ asset, alt, crop }`. There is no other request: choosing is an ordinary save.
- **The list is advice.** The server decides on every save. If something can’t be used, it answers `{ "status": "invalid", "issues": { "cover": "…" } }` and stores nothing from that save. The field shows the reason, and everything typed is kept and sent with the next choice. The session drops a reason that is blank or isn’t text, so the field keeps its own help, and one that is about a field that save didn’t carry, because that would tell of something this person can’t see. The refusal itself still counts, and the screen still says the server refused. The refused retry of a save that may already be stored is `denied` instead: then nothing is sent until **Save again**.
- **If access to what the draft names ends**, the draft leaves the field out and the screen says **Not available to you**. Other fields still save, and the server keeps what was there.
- **A picture’s bytes come from `GET /api/pictures/<id>`,** as `{ id, label, src }`, once a draft names it. Those that a draft names when it opens arrive with the list. One chosen later says **Reading the cover image…** on the page until it is here, and one that doesn’t come is asked for again every few seconds. 404 means this person may not see it.
- **An answer is refused whole** if it repeats a `value` or has a `src` that isn’t a `data:image/` URL. The preview frame can’t fetch, so an address would need a different design. A server that sends `src` in the list, as older ones do, isn’t asked for it again.
- **404 means the server has no list for that field**, so it doesn’t check what is chosen. The field then offers the built-in examples and says so. Once a field has had an answer, a 404 for it is a failed read instead. In a local copy older than its lists, `pnpm local:add-choices` adds them. A server with a single draft isn’t asked.

[`src/choice-lists.ts`](src/choice-lists.ts) keeps one draft’s lists and stops when you switch. It reads them on opening, on returning to the window, after a refused save, every few seconds after a failed read, and once for each value a list doesn’t have, because a colleague may have chosen something newer. Lists of names are read every few seconds as well, because a name can be corrected at any time. Pictures never change and can be large, so theirs aren’t: a corrected name of one shows when the list is next read. **It never changes the draft.** What was chosen stays until the person picks something else. Where a list hasn’t been read, the screen says it can’t show the choice, not that the choice is gone.

### Serve it

[`connected/workbench.tsx`](connected/workbench.tsx) has the screens and no site of its own. An entry gives it a `Project`: the site’s name, its fields and [its code](#where-the-sites-code-runs). The fields may be left out when the server always says which there are, as an installation does. [`connected/main.tsx`](connected/main.tsx) is the entry for the local example. An entry can also pass `screens`. Each has a label, an icon, an address starting with `#/`, [where it goes](#the-list-on-the-left) and something to draw. One that is `deep` also answers at every address below its own. Opening one waits for unsaved work like any other switch.

Bundle the entry, which mounts into `#root` and imports its own styles. From `apps/admin`:

```sh
pnpm exec esbuild connected/main.tsx --bundle --format=esm --jsx=automatic --target=es2022 \
  --define:process.env.NODE_ENV='"production"' --outdir=<somewhere ignored by Git>
```

Serve `main.js`, `main.css` and [`connected/index.html`](connected/index.html) under `/workbench/`, with `cache-control: no-store` on the page. The marks and drawings are asked for under `/workbench/brand/`, and `brandFile` in [`src/brand/files.ts`](src/brand/files.ts) answers those addresses. A content security policy on that page also applies inside the preview frame. The frame needs its own inline script, inline styles and `data:` and `blob:` images, so `script-src 'self'` alone leaves the preview empty.

For the example, the draft needs the six field IDs in [`example/fixture.ts`](example/fixture.ts): `title`, `opens`, `closes`, `artist`, `cover` as `{ asset, alt, crop }`, and `summary`. The page comes from [`example/site.ts`](example/site.ts), filled only from the draft. Its images come from the server’s list, or from the built-in examples if there is none. Nothing else from `example/` is used, and the draft’s own page is listed as **Its own page**, because a new draft has no title yet. The page shows only the selected exhibition, so the site’s list of exhibitions contains just that one, and the site’s home page is offered only for `tides`, the one it names. On a server set up for publishing, the preview can also show the page **Test site** serves.

### The source link

[`connected/source.tsx`](connected/source.tsx) shows **Source code** and **AGPL-3.0 licence**, with a line that says whose code it is. It is on every screen for someone who isn’t in yet, because `Door` has it, at the foot of [the first launch](#the-first-launch), and under **Sign out** for everyone else, which is behind the three dots while [the sidebar is collapsed](ui-guide.md#a-screen). Keep it in all three: a changed Wiblet has to offer its source to [everyone who uses it over a network](../../docs/architecture/33-licensing.md#the-source-link), and whoever is at the sign-in page does already.

It reads the address from [the page the server sends](../server/README.md#claiming-an-installation-and-seeing-what-is-in-it), not with a request, so it is there from the first moment, moves nothing and works when the server no longer answers. Without that page, as in the checks here, it leads to Wiblet’s own repository and says that this copy may differ. Both links open a tab of their own, so nothing unsaved is lost. On a phone the menu stays open behind it.

### The list on the left

[`src/ui/Shell.tsx`](src/ui/Shell.tsx) draws it, and [`connected/workbench.tsx`](connected/workbench.tsx) says what is in it. It has places, never single entries, so it stays the same length however much there is.

| Where | What | `under` |
| --- | --- | --- |
| First | **Home**, for a site with a template. For someone who may prepare a release, also **Changes**, with how many entries differ from what visitors have | |
| **Content** | **Pages** for a server that gives [the whole site](#the-whole-site-around-one-draft), each collection by its plural, and **Media** for whoever has a field that holds one | `content` |
| **Site** | **Menus**, **Site details** and **Design**, where the site has them, and **Releases** for anyone who may take part in publishing | `site` |
| At the foot | **Help**, also in the settings’ list, for a server that keeps [how far someone is with the tour](#the-tour-and-help). Then **Settings**, and the person’s own name, which opens **Your account**. Under them the person’s address and **Sign out**, then **Collapse sidebar**. [How that works](ui-guide.md#a-screen) | |
| The settings, a list of their own | **Back to the site**, **Your account**, and for an owner General, Source, People, Agents, [Keys](#keys) if a stage needs or has one, and Collections and fields | `settings` |

- **What someone may not use isn’t there.** The server still decides. An address typed by hand gets the screen’s own answer.
- **Nothing comes later and pushes the rest down.** The list appears once it is known what this person may do. If publishing or the site’s pages haven’t answered after three seconds, the rest appears without them. The count has room beside its name.
- **Changes** is `#/changes`: [the review screen](#use-it) for everything at once, with what is wholly this person’s own work ticked. Its count is asked for on opening, on coming back, after moving to another place, and every 30 seconds while the window is in sight.

### Collections and fields

The site’s own collection is at `#/exhibitions`, under whatever name the site gives it. Each one an owner made is at `#/in/<collection>`, with its own list, form and entries. Its entries have no page, so they open as a sheet, with where they are used above.

- **What the server says decides what is here.** The Workbench reads the structure with the lists, and again every few seconds. It reads everything afresh when that answer’s `mark` has changed. [A site’s own pages, menus and settings](../../docs/architecture/01b-site-parts.md) are in the answer too, marked with `part`. **Collections and fields** and the lists leave those out: nobody made them as a collection. **Collections and fields** confirms a change over the foot of the screen until someone closes it. If a collection has gone while someone has unsaved words in one of its entries, they stay there with what they typed. **Used in** above an artist belongs to that entry alone, and goes with it.
- **A field added while a draft is open** appears in it. `DraftSession.merge` and `ChoiceLists.know` tell the open draft about it, so nothing is opened again and what someone is typing stays.
- **Those screens** are for someone who may change the structure: the list at `#/structure`, one collection at `#/structure/<collection>`, and one of its fields beside it at `#/structure/<collection>/<field>`. [Their design](../../docs/architecture/24c-collections-and-fields.md) says why, and what can’t be done yet. [`connected/structure.tsx`](connected/structure.tsx) draws them. The windows for a change are in [`structure-forms.tsx`](connected/structure-forms.tsx), and the kinds of field with their words in `HOLDS` there. They only ask: the database decides.
- **What an owner put away** comes in the same answer, only for owners, as `away`. It has a list of its own below the others, and keeps its address. `useStill` asks what every stage still serves of it, with `/api/release/still`. The window waits for that answer, ten seconds at most, and has its room from the start. A field that is put away or brought back changes its place in the list. If what was pressed goes with that, the keyboard goes to the field’s line there once it is drawn, or to its heading while its details are open. For a collection it goes to the top of the screen.
- **What the code asks for and isn’t here** has a list of its own, **The site’s code asks for**: collections on the first screen, from the template’s `draws`, and fields on a collection’s own (`waitedFor`). One button sends all of it in one request, with the IDs in the code. `makeable` leaves out a link to a collection that isn’t here yet, and `withNames` gives a field another name if something there has its own. What was put away isn’t asked for again.
- **What is still served is counted in pages** where an entry that the code draws can be among them, and else in the site’s own entries (`onPages`).
- **After no clear answer** the same request is offered again, with the same operation ID. What was typed is still there if the window is closed and opened again.
- **What visitors have of a collection or a field** comes from [`on-site.ts`](#whether-an-entry-has-a-page). It draws the site’s pages, so it is asked for one collection or field at a time, and the screen is there before. While it isn’t known, nothing is said. Which template draws its pages has its words in [`drawn-by.ts`](connected/drawn-by.ts), for every screen that says so.
- **An order shows at once.** Several quick moves are one wish: the newest order is sent when the one before has its answer. If a colleague only renamed something meanwhile, it is asked for again by itself. If they moved, added or lost a field, theirs shows, with the reason. What was saved stays on screen until it has been read.
- **On a server without `/api/schema`,** there is one collection, with the fields the entry gives.

[`collections.check.ts`](../server/README.md#test-it) does the whole journey in Chromium on an imported site, up to the pages visitors get. `browser/structure.check.ts` goes through the screens over a stand-in, at 1280, 390 and 320px, with refusals, lost answers and a colleague who was quicker. The check’s site is in `browser/structure-world.ts`. The screen looks for news by itself every four seconds, and that can fall at any point in a check. So one that needs it not to know something yet holds that look back (`unread`).

### Components

An owner of a site whose code [declares components](../server/src/react/README.md#a-shared-frame-on-two-cards) finds **Components** in Settings, under Collections and fields. Each component has its variants, each variant the Design settings it follows, and below it the places it stands in and the pages that use that template now. A page opens in its editor, and **Open Design** leads to the settings. Nothing is changed on this screen. A site without declared components has no such entry, and `#/components` says that there are none.

- **The site’s code is asked where it always runs,** [behind its wall](#where-the-sites-code-runs). `SiteCode.components()` gets lines of text from there. [`src/components.ts`](src/components.ts) reads only the four kinds of line that the compiler writes, with IDs in the form a declaration allows. Anything else is left out, and the screen says that there are more than are listed. At most 400 lines count.
- **`componentsFor` decides what someone gets.** Without the whole site there are no page addresses, only templates and settings that person has, and always the word that there may be more. A setting they can’t see is never named, also not beside a page field that changes it. The screen is for owners, so it shows everything.
- **A place is known from trying the code,** so one that is drawn only now and then can be missing. The screen says so. **Not seen on a page** isn’t proof that a component can go.
- **There are no drawings of the variants yet,** and no list of components that carry pictures or films.

`test/components.test.tsx` holds the rules and what each state says. [`browser/components.check.ts`](browser/components.check.ts) opens the screen at 1280 and 390 pixels, with a stand-in for the server and Quarry Steps’ code made to declare components.

### The list of a collection

[`connected/entry-list.tsx`](connected/entry-list.tsx) draws it: what is so for the whole collection, then a table of its entries. [`connected/collection-list.ts`](connected/collection-list.ts) works out what stands in the table, and [`connected/trouble.ts`](connected/trouble.ts) what is wrong with an entry, both without a browser.

- **Above the table** are its template and the address of one of its pages, how many entries it has and how many of them aren’t published, its fields, and one sentence from [`onSite`](#whether-an-entry-has-a-page). When no page shows the collection, that sentence says so to an owner, and **What to do** opens the rest. **Settings** leads to `#/structure/<collection>`, only for someone who may change it.
- **The columns come from the collection’s own fields.** A link comes before a date, a choice of the design and a short text, and there are three at most. An end is in the column of its start. A picture is a small box beside the name. For a collection whose entries have no pages there is also **Used in**, and the state is that of its name: it goes out with what uses it on a page of the site. The columns depend on the fields alone, so none appears or goes when the entries are read.
- **A sign beside a name** says what stops that entry from going out: an empty name, a picture without a description, an end before its start, or a link to something without a name. A field that no page shows stops nothing, nor does anything but the name of an entry without pages. An entry without a page has one too, if others have a page. Where none has, it is said once, above the table. Only whoever may change an entry gets its sign. A link to something that this person can’t open is **Not shown to you**.
- **Fewer entries have an address:** `~attention` or `~changed` after the list’s own. The order is kept in this tab for each collection, and the words someone looked for until they sign out or reload.
- **Nothing moves as the rest is known.** The names come first, from the list, unless the order or the search goes by something else, which it then waits for. The bodies come with [the whole site](#the-whole-site-around-one-draft), the states with the comparison, and the last changes by [a request of their own](../server/README.md#when-each-entry-last-changed), again on coming back and five seconds after anything on the site has changed. Each has its place from the start.
- **A long list** draws its first 200 rows, and the rest when someone asks. Searching and ordering go through all of them. Pictures are read as they come near the screen.
- **On a phone** each entry is three lines under each other, and a menu named **Order** stands in for the heads of the columns.
- **On a server that gives only names,** it is a list of names.
- **An entry without a page** has **Publishing** where the others have **Review changes**. It says what the entry goes out with, or why it can’t.

`test/collection-list.test.tsx` holds the words, the order and who is told what. `browser/entries.check.ts` has it in Chromium at 1280 and 390 pixels, on [Ninefold Yard](../../projects/gallery/README.md) with two invented collections: that nothing moves, each state of the list, someone who can only read, and 1,000 entries.

### Home

[`connected/home.tsx`](connected/home.tsx) is the screen at `#/home`, where someone lands who signs in to a site with a template, unless the address already names another screen. [`connected/home.ts`](connected/home.ts) works out what is on it, without a browser.

- **What can go out** comes from the comparison that counts the changes on the left. The picture beside it is the front page as the server says it is published, and nobody can press anything in it.
- **A site whose project says nothing of entries** hears nothing of them. Its own collection, Site entries, is always there. While it is empty `/api/schema` has it with `unused`, and it stays out of the menu, of **Needs you**, of Collections and fields, of what a link can go to and of what an agent can be let in to. Agents still names it for one that was let in before. Nobody can make the first entry (`drafts.stands_in`), as no page would show it and it could never go again. An agent isn’t told of it.
- **Needs you** is worked out here from the whole site and from the copies that wait, asked for every 30 seconds. The server says which of those this person may approve, because it knows who worked on them. What stops an entry from going out is found as it is for [its list](#the-list-of-a-collection). After those come collections that no page shows, for an owner, and entries without a page. Someone who can’t add anything is shown only copies, nobody is told about an entry that they can’t change, and only owners are told about Site details and Design.
- **Nothing is called empty before it is known.** Publishing, the comparison, the copies and the front page each say so when they can’t be read, and are asked again by themselves. The front page is read again only once another release is served, because the server reads the whole release for it.
- **On a site that has just come in** nobody publishes yet, so an owner has [`first-visit.tsx`](connected/first-visit.tsx) in that place: that it is in, and what people do next, each step leading to its own screen. Steps come from what is there, so a site without pages of its own has no **Edit a page**. That one says Done once a page that this person opened here has been changed. Whether someone was invited or an agent let in isn’t known on Home, so those never do. An owner whom someone took out of every stage has no first steps, because publishing is on. So for an owner without a stage Home waits until [the server has said whether it is](connected/tour/published.ts). If all the stages are private, the server names none to them, and then they do have the first steps. **Hide this** is kept in `localStorage`, for this person. Until then an empty **Needs you** is left out, because there is something to do.
- **Where you left off** is up to five entry IDs in the browser’s `localStorage`, under the person’s ID. Signing out takes them away.
- **On a site with several stages** it is about the one that changes go to, as the lists are, and names it. The address of a private one is Wiblet’s own, which lets them in. Someone who takes part only in a private stage has it named too. Copies that wait are asked for at every stage someone takes part in, each on its own, and each says which it is for.
- **Both lists come together,** and what can go out keeps its room from the start, so nothing on the screen moves once an answer is there. The first steps take exactly that room if it was on screen for a while (`data-kept`). Only when publishing takes over three seconds to answer, and then says that this person has no part in it, does that place go.

`test/home.test.ts` holds what is named and to whom, `test/home-screen.test.tsx` what is said while something isn’t known, and `browser/pages.check.ts` has it at both widths, with everything out, with nothing out, with a server that doesn’t answer, and with three stages.

### Pages

[`connected/pages.tsx`](connected/pages.tsx) has the list at `#/pages`, a page that only a developer changes at `#/pages/look/<its address>`, **New page**, and the two changes to a page that ask first. Such a question goes with its page: when another one opens, it isn’t asked about that. [`connected/pages.css`](connected/pages.css) has the little that the shared styles don’t. A page, a menu and the site’s settings open in the editor like any entry, at `#/in/<collection>/<entry>`.

- **Everything comes from [one reading of the site](#the-whole-site-around-one-draft).** The list is what the template and the kept pages make together, so it is also right for a project without pages of its own.
- **Whether visitors have a page** comes from the comparison that counts the changes on the left, so it needs a person who takes part in publishing. On a screen under 360 pixels a row leaves out the page’s template, so that its name isn’t cut.
- **A page has the fields of its template,** after the template itself. The others stay in the draft. The editor gets a schema with only those fields, and in `all` the rest, which are hidden and not gone. One that waits for the person, such as two values to choose from, comes back at the end until that is settled.
- **Making a page is asked once,** as for [any entry](#what-the-server-provides). Its address and template are its first edit, not a second request. A title or an address that can’t be used gets its sign beside it and its outline, whether this screen or the server says so, and the keyboard goes there. The line above the button then says to look at what is marked. Otherwise it is for what concerns the whole form, such as no clear answer.
- **[`connected/menus.tsx`](connected/menus.tsx)** has the list of menus at `#/menus`, and says where the parts are on the left: **Pages** first under **Content**, then **Menus**, **Site details** and **Design** under **Site**. A menu is put in order in the editor, beside the page that shows it. The last two are one entry each, so their name opens it.

[Change a page of the site](../../docs/user-guide.md#change-a-page-of-the-site) has the steps, and [the messages](../../docs/user-messages.md#pages) are in the list.

`test/pages-screen.test.tsx` holds what each row says. `browser/pages.check.ts` does all of this in Chromium at 1280 and 390 pixels, on [Quarry Steps](../../projects/quarry-steps/README.md) and [Ninefold Yard](../../projects/gallery/README.md) as if they had just been imported. It also checks that nothing moves when a dialog or a field has something to say. Its server is a stand-in, [`browser/example-server.ts`](browser/example-server.ts), so it shows nothing about what the real one allows. A colleague’s change there reaches the page and the fields in two answers, in any order, so a check waits for the one that it uses next.

### Full screen preview

[`connected/full-screen.tsx`](connected/full-screen.tsx) is the draft of the whole site in the whole window, at `#/draft/` and a page’s path. [The design](../../docs/architecture/24b-full-screen-preview.md) says what it is for, how it differs from **Open this copy**, and why. It takes the place of the sidebar and everything else, behind the same sign-in and on the same connection.

- **The way in** is a link that opens a tab of its own: `full` on `RecordEditor`, which gets the page on screen, and a button on **Pages**. A page that is kept here, or that is an entry’s own, is opened by its ID, at `#/draft-of/<entry>`. So one can also be seen while it is off the site, or while another has the same address. As soon as it has an address, that takes its place. Any other page is opened by its address. [`connected/draft-address.ts`](connected/draft-address.ts) has the addresses, and says where a link on a page may lead.
- **It reads the site** as the editor does, every two seconds, and lays [what is typed in another tab](#what-is-typed-in-another-tab) over that. [`asVisitor`](#the-whole-site-around-one-draft) draws the page.
- **A page is followed** when its address changes. The address in the bar changes without a step in the history. `placeOf` decides this.
- **A page that stops being drawn** stays as it was, and a line over it says so. If what this person may read gets less, the frame is begun anew instead, so the old drawing can’t stay. `hides` decides that. A page that isn’t in the frame yet when the template stops says so in its place.
- **The bubble** at the bottom right is the only control, and lies over the page. Escape hides it and brings it back. It has **Edit** if the page prints anything of an entry in the server’s `mayChange`, which `shownOn` finds out. For someone who may change anything at all, the button’s place is there from the start and on every page, so the bubble never grows or shrinks.

**Editing in it** is [editing on the page](#typing-on-the-page), [a field above it](#a-field-above-the-page) and the same `FieldSheet` as in the editor, in [`connected/full-screen-fields.tsx`](connected/full-screen-fields.tsx).

- **The page** is drawn by `anyPage` in place of `asVisitor`: the editor’s own drawing, of any page. It has the areas of every entry in `mayChange` and drops the rest. The first of these drawings is still worked into the page as one to look at, and only then does the frame get the mode `edit`. So turning it on moves nothing.
- **One entry at a time is the one being typed in:** the page’s own, until someone chooses something of another. That opens its draft, and once the page is drawn for it, `point` goes to the field: beside what was chosen, or at the side. Back on the page’s own, `choose` has the frame do what that click does there. [`connected/open-drafts.ts`](connected/open-drafts.ts) keeps a `DraftSession` for each until the preview is left, so the last one goes on saving, and tells other tabs what is typed in any of them.
- **The fields** lie over the page: `full-screen.css` takes their width off the preview’s place and gives it back in `--wb-under`. They stay in the page while hidden. `fieldsLeft` and `leaveFields` keep in `localStorage` whether this person hid them. `alsoOn` is what else on the page can be changed, from `shownOn` and `mayChange`, and the design, which no page marks. Below 700 pixels they come from below, `foot` is as tall as they are, and they begin closed each time.
- **What a page’s fields need to know of the site** is `useSiteFields` in [`connected/pages.tsx`](connected/pages.tsx), which `SiteFields` is made of. The screen itself needs the warnings, so it gives them to `useFields` as `tools`. `pageSchema` leaves the fields that the page’s template shows, as in the editor.
- **`useComing`** tells the page which field someone comes to, in both editors.
- **`useFields`** gives the panel what `RecordEditor` has: signs, menus, and what has to be decided. If a draft that isn’t on screen waits for a decision, it is asked with whose field it is.
- **What begins in a draft ends in it.** The page can go, by Back or because a right ended, while someone types. `PreviewFrame` keeps the session that the typing began in until it is over. The panel belongs to one entry too, and closes with it.
- **Kinds of field that aren’t `SMALL`,** such as a menu, have room only among the fields at the side, so choosing one brings those up.

`test/full-screen.test.ts` holds the addresses, the links and what is followed. It also holds which areas a page has while editing, and the one word for all drafts; `test/open-drafts.test.ts` holds that each goes on saving. [`apps/server/browser/full-screen.check.ts`](../server/README.md#test-it) does it all on the real server, in two tabs. It compares each page with the published test site, in every word and in the place of each part. [The steps](../../docs/user-guide.md#see-it-as-a-visitor) and [the messages](../../docs/user-messages.md#full-screen-preview) are in the guides.

### Your account

At `#/account`, from the person’s name at the bottom left, on any server. [`connected/account.tsx`](connected/account.tsx) uses [these requests](../server/README.md#your-own-account). A name is saved on leaving its field, and shows on the left at once. A new password has a dialog, because it signs the others out. With strict sign-in the dialog asks for a code as well, also if the first answer about the account never came. A browser is named from what it says about itself, which is enough to know one’s own and proves nothing.

### People

An installation’s owners have it at `#/people`, and one person at `#/people/<id>`. [`connected/people.tsx`](connected/people.tsx) only asks: [the server](../server/README.md#who-has-access) decides, and its answers are read in [`connected/people-access.ts`](connected/people-access.ts).

- **What a job permits is in words in [`connected/jobs.ts`](connected/jobs.ts),** shown under the ticks before anything is sent. The rule itself is `due` in the database. If one changes, change the other.
- **A link is only on the screen that made it.** Its code goes in the address after `#/join/`, which a browser keeps to itself, and from there only into the body of a request. [`connected/join.tsx`](connected/join.tsx) is what it opens, before anyone signs in, also in a browser where someone is. Once it is used, or not wanted, the code goes from the address too.
- **With strict sign-in** the same screen has the new key, or asks for a code from the app someone has. The code leaves its field before it is sent. Nobody is signed in by it, because it doesn’t count twice: they go to signing in, for the next one.
- **After no clear answer** the same request can be sent again with the same operation ID. If that made a link, it can’t be shown again, and the screen says so. If what is read next shows that a change of jobs was done, it counts as saved. What was ticked since stays, and isn’t.
- **An invitation, a new link and taking access away each have a dialog,** so the list stays where it is. The keyboard goes into it, and back to the button after it. What someone may do is changed on their own screen, with **Save** at the top.
- **What each choice of jobs permits lies in one place,** as tall as the longest, so ticking one moves nothing.
- **The list is read** on opening, on returning to the window, every ten seconds and after each change. Someone who has gone from it is announced.

`test/people.test.ts` holds the words and what counts as an answer. `apps/server/browser/people.check.ts` walks through it in Chromium.

### Keys

At `#/keys`, in the settings, for owners. **It appears if a stage needs a key, has a stored or pending key, or its requirements cannot be read,** which `GET /api/installation` says with `secrets: true`. Nothing does yet. [`connected/secrets.tsx`](connected/secrets.tsx) is the screen, [`connected/secret-access.ts`](connected/secret-access.ts) reads [the server](../server/README.md#keys-for-services) and seals, and [`connected/secret-words.ts`](connected/secret-words.ts) has what it says about each.

- **A key is in one place on the page, the field it is typed in.** It is never in React’s state, an address, storage or a log. **Allow this and save** seals it with [the code that the Bridge opens it with](../../internal/bridge/seal.ts), for one destination, and empties the field before anything is sent. What is kept to ask again after no clear answer is the sealed copy.
- **Reuse a Production service key** starts unchecked on every entry. The owner supplies the value for the destination and must acknowledge possible effects on real orders and quota. The browser sends one sealed copy. No stage is asked to confirm equality. **What was done** shows when the owner accepted this risk and for which stage. This entry does not identify the key or confirm delivery.
- A saved removal is a request until the stage confirms it. **Stored keys** marks keys whose current purpose cannot be checked. Only a successful read can classify a key as **No longer needed**. A failed refresh never confirms removal. Turning off can take up to 30 seconds and cannot recall requests already sent. Operators can check fingerprints separately. The owner sees the addresses, with new ones marked.
- **Without `crypto.subtle` it takes nothing** and says why. A browser has that only over HTTPS and on the computer itself. Wiblet answers only there today, so this is for later.
- **Every change has a window,** so choosing **Off** or explicit reuse can be read before it holds.
- **State, detail and buttons have room for the longest,** so nothing moves while a stage answers. Trouble is a sign beside the stage’s name. **What was done** has a window, because a list that grows at its top would push everything under it.

`test/secrets.test.tsx` holds the words, what leaves the page and what is read out. `apps/server/browser/secrets.check.ts` enters one in Chromium, with the real server, three live sides and a made-up service, and looks for it in every request, answer, store and log. It also checks keyboard entry, a narrow screen, a stage returning and removal of a key that is no longer needed.

### Use it

[Use Wiblet](../../docs/user-guide.md) has the steps, from signing in to signing out. [`browser/guide.check.ts`](../server/README.md#test-it) follows them on the real server. What they rely on:

- **A new entry is made in a window,** from **New exhibition** at the top of the list. Closing the window while it is being made doesn’t stop it, and takes nobody anywhere. The list then shows what became of it. [`connected/entry-list.tsx`](connected/entry-list.tsx) is the same for every collection.
- **A server with only one draft** opens it straight away, and there is nothing to create.
- **A switch waits for unsaved work** and then happens by itself. The browser’s Back button asks too. Work you leave is kept in this tab, and is saved when you open that exhibition again, unless you had something to settle there.
- **Someone else’s words** join yours in **Description** when their save lands and your page next reads the draft, within a few seconds. Your caret stays by the same words. See [writing a description together](#writing-a-description-together).
- **Releases** appears for anyone who may take part in publishing, and **Changes** and **Review changes** only for someone who may prepare a release. [Set it up](../../internal/publishing/README.md#try-it-on-this-computer) first.
- **Signing out** removes what isn’t saved, so it asks first.

[The messages here](../../docs/user-messages.md#the-list-and-signing-in) are in the list for editors.

### Writing a description together

[What someone sees](../../docs/user-messages.md#writing-a-description-together) is in the list of messages.

**Someone else** stands for a name, because the local server doesn’t say who changed a field. Both messages are only read out, politely, and the sign beside the field has the first. While you are in the box, the same message isn’t repeated, however much the other person types, and nothing is said about it while you are in another field. The one exception is your own unsaved words being joined, which is said wherever you are. Nothing arrives while an input method is composing a character.

[`src/ui/LongText.tsx`](src/ui/LongText.tsx) does this. `browser/text.check.ts` holds it in Chromium, with a colleague who saves to the same drafts in the page’s memory. It also undoes a date by keyboard, alone and after that colleague changed it. [The server’s own check](../server/README.md#two-people-one-description) does it with two browsers and PostgreSQL.

### How the screens are checked

`browser/connected.check.ts` runs these steps in Chromium against **a stand-in server inside that file**. For two competing covers it presses the keys, follows focus and reads the names, roles and live text Chromium offers a screen reader. `test/draft-session.test.ts` covers the moments a browser can’t place exactly: a newer cover arriving after the choice, before its save is sent and while that save is out. **None of this is a screen-reader test.** The G1 check still needs a person to do it with one: hear the conflict, compare the covers, settle it, and say which is in the draft. Then again with the lists unavailable and no descriptions: say what they can and can’t tell, and find a way on without losing their choice. It covers a server with a list and one with a single draft. It also holds the answer that would reopen a draft after an outage until the person has signed out, lost the session or opened another exhibition: nothing of the draft comes back and nothing is sent. It waits until the stand-in holds that answer, not only until the browser has asked, or a quick answer could get in first. It loses a cover save before it is stored and after, at 1440px and 390px, and requires the same words for both until the server answers. It proves the screen and its requests. It does not prove Better Auth, the real server, PostgreSQL or a restart.

**Losing access to an artist during a conflict** is checked at 1440px and 390px, settling the conflict with the keyboard only. Two people choose different artists, the page is loaded again while the lists can’t be read, and then:

- **Both artists are withdrawn.** Their names and IDs leave the page, the preview and the tab’s storage. Nothing is sent, and the draft keeps the colleague’s choice.
- **Only yours is withdrawn, and you choose it before anything can say so.** The save is refused and never called saved, and the draft keeps the colleague’s choice. The withdrawn name isn’t shown. When the list comes back you can choose another artist. Until you do, the refused ID stays in the page’s markup as the value of your own unsaved choice, though not as text anyone can read or hear.

Here the stand-in withdraws an artist by dropping it from a list in memory, and makes the lists unavailable by answering 503. That doesn’t show that the real server withdraws access, hides the name in every reply or refuses the save. The [connected journey](../server/README.md#test-it) checks that with artists, against PostgreSQL. The phone width is a resized desktop window, not a phone. How the names come back by keyboard is checked with covers only. Both fields use the same comparison component.

### Let an agent in

[`connected/agents.tsx`](connected/agents.tsx) is a screen for owners of a site: let a program work in the drafts of the whole site or some of it, give it more time, end it, and see who did what. The [server’s guide](../server/README.md#letting-an-external-agent-in) owns the rules. This only asks. It is at **Agents**, in the settings.

[Let an agent work on your site](../../docs/user-guide.md#let-an-agent-work-on-your-site) has the steps. What they rely on:

- **It begins with what most people want:** the whole site, to read and to change drafts. Adding and what only owners see are never ticked by themselves.
- **What is said at the foot has all of it,** and changes with each choice: what the agent can do, at which address its token works and for how long. For some of the site, it also names what the agent will know by name because something links there.
- **What only owners see is named,** as it is now, beside its tick. The sentence says whether it is included. A part or an entry that only owners see can’t be let in to without that tick, because the server would give nothing of it. With nothing of the kind in what was chosen, the tick does nothing and isn’t sent.
- **Single entries that are in a ticked part aren’t offered.** What is ticked stays in sight while you search, and when the list can’t be read again. The list has its own room, so nothing under it moves.
- **It says what the site calls its own things.** An exhibition is only the example.
- **The token is shown once.** It is only in this screen’s memory, so leaving or reloading loses it, and nothing can show it again. Escape doesn’t close its window. It isn’t in the settings or the command.
- **It says connected only when the server has seen the token.** That is `lastUsed` in the list, which the screen asks for every ten seconds anyway, so the steps ask nothing of their own. A list that can’t be read is neither yes nor no, and it says so.
- **How to connect it** has the same steps for one that is there, without the token. Whoever may see the agent may read them.
- **Give it a new token** lets in a new agent with the same name and reach, then asks for the old one to end: two requests the server already had, in that order, so nothing ends before there is something in its place. The form starts from `reach` in the list, which holds only what this owner may see. What it can’t give again is counted, except what the server doesn’t show this owner, and for some of the site it waits until the parts and the single entries have been read, because without them they would be left out in silence. If the old one ends while the form is open, nothing is made in its place, because someone may have ended it on purpose. The form reads the list again just before it asks, and asks for nothing if it can’t. Only the server could close the moment between the two. If the old one isn’t ended for certain, it says so, with a button to end it, until it has ended. That is kept for each apart from what else is said, so ending another agent doesn’t hide it. It is forgotten when the screen is left; the old one is then still in the list. One with single fields isn’t offered this, nor a Full Owner while the server doesn’t offer those. A new Full Owner belongs to whoever makes it. Because the old one is ended and not carried on, the agents that a Full Owner let in end with it, and the form says so.
- **Full Owner and Never expires are offered only if the list says so,** in `capabilities`: `ownerV1` and `neverExpires`, each exactly `true`. Anything else, or nothing from an older server, is no. A Full Owner is sent as `preset: 'owner-v1'` with no `reach`, and one that never ends as `hours: 'never'`. What they mean is the server’s to decide, at each request. [The specification](../../docs/specification.md) has it, under Full Owner and Never expires. The words here follow it: agents that an ended one let in end too, and Never expires takes away the last day and nothing else. It ends agents and says nothing of people an agent let in, or of what it published. The words here take that to mean that both stay. Whoever builds the server has to keep to that or change them, and has to settle what becomes of an invitation that is still open. No server in this repository says that it can do either yet. The checks here use a stand-in for one that does. So the walk through the user guide can’t meet these words on a screen, and [`guide.check.ts`](../server/browser/guide.check.ts) names `agents.check.ts` for them. When a server offers them, take them out of that list.
- **When an offer goes while the form is open, the choice stays as it is and nothing is made with it.** The form says so, and never puts something smaller in its place. Someone has to choose that, or wait. It says that in the place of what the token would do, which has the room, so nothing moves. For these choices too, the form reads the list again just before it asks, and asks for nothing if it can’t, or if something in the form was changed while it read. The same goes if this person is no longer an owner, or the old one isn’t in the list. If another look overtakes that one, the newer answer decides. The look every ten seconds waits while one is on its way, so a slow server doesn’t keep the form waiting for good. That a token may have been made without its answer stays in sight while the form is open, whatever is said after it, and for each time it happened. What can be chosen is as it was when the form opened. A Full Owner’s new token is never made as one with less.
- **One choice makes a Full Owner,** with no second step. It is never chosen by itself for a new agent; a new token begins with what the old one had. Whole-site access never stands for it. The words at the foot also say that it ends with its maker’s ownership.
- **A reach with a part that this page doesn’t know** says so in the list, and gets no new token here, because that part may be what holds the agent back.
- **More time** counts from now and keeps the token. **End** asks you to confirm.
- **Who did what** is for the whole site, newest first, with a link to each entry. It opens with agents only, because that is quick on any site, and looks again every ten seconds. **Show older** gives 100 more.
- **The list never makes an agent’s reach look smaller than it is.** A part whose name can’t be read is counted.
- **An agent that was lent single fields,** as all were at first, is listed with those. The screen makes no more of that kind.
- **The list can also show a Full Owner and one that never ends,** so that a server that has them doesn’t make the whole list unreadable. A Full Owner comes with `preset` as `owner-v1`, which stands before `reach`, and one that never ends has `never` as `expiresAt` and no **More time**. Any other preset, and any act in **Who did what** that the page is too old to know, is said to be unknown, never left out or shown as less. [`test/agent-access.test.ts`](test/agent-access.test.ts) holds the reader to it.

[The messages here](../../docs/user-messages.md#agents) are in the list too.

`<Agents person link entries schema editAt contained />` takes the signed-in person, their `Connection`, the exhibitions they may open, the schema, where an entry is edited and whether Wiblet runs in Docker, which decides [the settings it gives](../server/src/mcp/README.md#connect-it). [`connected/agent-access.ts`](connected/agent-access.ts) makes its requests by the rules of `connection.ts`: same origin, the cookie alone, and a check of who is signed in after each read and before each change. When that person has gone, it asks the connection for its list, which ends the session and clears the screen. It looks again every ten seconds and when you return to the window.

- **Letting an agent in is asked once.** The request carries its own ID, because Chromium sends a `POST` again by itself when a connection drops. The server then makes only one.
- **Someone who isn’t an owner** sees only agents they let in earlier, and can end them.
- **Ending an agent takes its button away.** If the keyboard was on it, it moves to the heading, whenever a look at the list first lacks that agent.

`browser/agents.check.ts` covers this with a stand-in server, on a page of its own: by keyboard, at 390 pixels wide, with lost and refused answers, and that the token is nowhere in the page, storage or address once it is hidden. It shows nothing about what the real server allows. [`apps/server/browser/agents.check.ts`](../server/README.md#test-it) uses the real one, and the real MCP program.

### Media

[`connected/pictures.tsx`](connected/pictures.tsx) is a screen for everyone who has a field that holds a picture. [Media](../../docs/user-guide.md#media) has the steps, and [the server’s guide](../server/README.md#pictures) the rules. It is in the `screens` list of `workbench.tsx`, with `deep` set, because each picture has an address: `#/media/<id>`. The ways to see fewer have one too: `#/media/~no-description` and `#/media/~not-used`, and a picture’s ID can follow either. [Documents](../../docs/user-guide.md#documents) are at `#/media/~documents`, which [`connected/documents.tsx`](connected/documents.tsx) draws under the same title and filters.

**It was called Pictures,** at `#/pictures`. The owner wanted Media. `renamed` puts an old address right before the Workbench acts on it, so a kept link still works. Only the address and what people read have the new name. Where one picture is meant, such as a field or **Choose or add a picture**, the word stays. So do the stored data, `/api/pictures`, `pictures` in a project’s file, and the names in the code, where a document always has its own.

| File | Does |
| --- | --- |
| [`picture-connection.ts`](connected/picture-connection.ts) | The requests, through the signed-in connection’s `exchange`. Reads at most four pictures at once, and keeps about 60 MB of them while the person is signed in |
| [`shrink.ts`](connected/shrink.ts) | Makes the file that is sent. `fit` decides size, type and quality, and is tested without a browser. `prepare` draws |
| [`document-connection.ts`](connected/document-connection.ts) | The same for documents, and which files are taken for one |
| [`uploads.ts`](connected/uploads.ts) | The queue, one line for pictures and one for documents, because those can take minutes. One for each connection, so it goes on while someone looks at another screen |
| [`picture-library.tsx`](connected/picture-library.tsx) | What is on screen while the pictures are read, a thumbnail in a box that is there before it is, search, the order, and the dialog that takes files |
| [`picture-words.ts`](connected/picture-words.ts) | Puts together the words two people wrote about one picture, and says which ones clash |
| [`replace.ts`](connected/replace.ts) | Puts one picture in another’s place in one draft, through the ordinary draft gateway |
| [`picture-dialog.tsx`](connected/picture-dialog.tsx) | The same grid over whatever someone was doing |
| [`picture-replace.tsx`](connected/picture-replace.tsx) | The places a picture is used, with a tick and an answer for each |

- **The browser makes the copy that is sent:** upright, at most 2400 pixels on the long side, WebP from quality 86 down to 50 until it is under 1,000,000 bytes, and then smaller by a quarter at a time. A browser that can’t write WebP makes a JPEG, or a PNG if a part is transparent. Drawing it again leaves out the camera’s details. Nothing keeps the original. An SVG is sent as it is, up to 4 MB, and [the server](../server/README.md#an-svg) takes the drawing out of it.
- **A file’s key is the operation ID of its request.** **Try again** sends the same bytes under the same ID, so one whose answer was lost can’t be added twice. Its bytes are only in this tab: reloading loses them.
- **`Correct` in `pictures.tsx` saves a document’s name too,** as words that have nothing but a name. So both keep what someone typed in the same way when an answer is lost, a colleague is faster or they look elsewhere. `typed` and `names` in `libraryOf` hold it, and stop the tab from closing.
- **`useOrder` keeps each one’s place** while the screen is open. New ones are at the end until someone chooses an order or closes the box they added them in.
- **A grid asks for a picture when it is nearly in sight.** The list itself has no pictures in it.
- **The order is this person’s, kept in the tab** with `link.keep('media')`. `arranged` puts the newest first to begin with, or by name, by how many places use it, or by size. What can’t be told comes last, and those that are alike stay by name. Each then keeps its place while the screen is open, whatever changes. The order is made anew when someone chooses one, and when they close the box in which they added something, so that it is where they look first. One that arrives after the box was closed goes to the end, because they are looking at the rest. `found` also looks through the titles of what uses a picture, which the server gives only to whoever may read them.
- **Words are sent with the revision they were read at.** They go when someone leaves a field. After `stale`, words that only one of the two changed are put together and sent again. If both changed the same ones, the person chooses. What couldn’t be saved waits in `libraryOf(link).typed`, with the words and revision it was written over and any choice still open. It says so under its picture, and is sent when someone comes back to it. After an answer, what they typed meanwhile is put together with the newest words, not laid over them. Words that had no clear answer are remembered as this person’s own, all of them until an answer comes, so taking them back is sent too and never asked about.
- **`unfinished(link)`** is true while a file is on its way or words wait. Signing out and closing the tab then ask first.
- **Focus** goes to the name of the picture that opened, and back to that picture in the grid when it closes.
- **Nothing moves the pictures.** One opens beside the grid, or over it from below on a narrow screen, and every thumbnail has the same box. What is known of its file is in two columns, names and values. The dialog has room for **Add a new picture** from the start, whoever opens it. One that no longer fits a filter, because it was just described, stays while it is open.
- **Replacing is an edit of each draft by this person.** `swap` reads the draft, changes that one field and saves with a new operation ID. When it is `stale` it looks again, up to three times, and stops if another picture is there by then. A lost answer is repeated exactly. Places go one after another, because one entry can have the picture twice.
- **The dialog is a `<dialog>`,** so the browser keeps the keyboard in it and gives it back to the button that opened it.
- **In a field,** `PictureLibrary` is a React context that `ImageValue` asks for one more control below its list. The Workbench gives the button and the dialog, and reads the entry’s own list again before it sets the value, so a picture added a moment ago is never shown as missing. A suggested description is filled in only where there is none. Without the context the field is as it was.

`test/pictures.test.tsx` covers all of this but the drawing. Opening the chooser on a fresh page shows the first read. After a visit to Media the same connection already has a list to show while it checks again. [`apps/server/browser/pictures.check.ts`](../server/README.md#test-it) does the whole journey in Chromium, against the real server.

### The first launch

[`connected/first-launch/`](connected/first-launch/) is what an owner sees until there is a site: **where it comes from, what it needs, what it looks like, and then it is in.** Home says the rest. It asks the server through `SourceLink` in [`contract.ts`](connected/first-launch/contract.ts) alone.

| File | What |
| --- | --- |
| `contract.ts` | Everything the server says and can be asked. Each answer is the whole state |
| `where.ts` | Which screen fits a state, and each host’s own words for its deploy keys. No React |
| `use-source.tsx` | One question at a time, looking again while the server works, and asking for the password once more over a step, which then goes on by itself |
| `frame.tsx` | `Desk` and `Step`: a sheet that keeps its size, with the way back and on at its foot |
| `welcome.tsx` | `Welcome`, in place of `Claim`: the code first, then who they are |
| `first-launch.tsx`, `screens.tsx`, `git.tsx`, `keys.tsx` | `FirstLaunch` and its steps |
| `source-screen.tsx`, `on-its-way.tsx` | `SourceScreen`, for Settings: [below](#where-the-site-comes-from) |

- **Git can be skipped at every step.** **Skip, start a new site** is beside **Back**, from the address to the page that shows the site. It leads to the name of a new site. What was typed in the step is gone, a fetch that is under way ends, and a key that was added stays among the keys.
- **The screen comes from the state.** Only a form that nothing was sent from yet is in the address, `#/start/new`, `#/start/git` or `#/start/folder`. So a reload, a second window and a terminal all lead to the same step. Don’t add a step that only the browser remembers.
- **It ends on Home.** Once the server says that there is a site, `FirstLaunch` puts `#/home` in the address and calls `onOpen` by itself. The last step stays on screen, still at work, until the admin takes its place.
- **Back always leads to the choice,** and takes nothing away. There is one filled button, always at the same place. Where a step has several uses for it, as at a key, `show` in `main` says which words are on it, and it is as wide as the longest from the start.
- **The foot lines up with what is above it.** The filled button ends where that ends, and the words of Back, or a note, begin where it begins.
- **The room for trouble is kept,** under the field it is about, or above the foot where it is about the whole step. The words are the server’s.
- **Workers:** the Compositor at a new site, the Runner at an address and while it is fetched. The Lamplighter stands [on Home](#home) after it. Nobody at a key, a server to agree to, a password, or anything wrong.
- **A key that they have comes first** and is chosen from the start, as the owner asked, unless one is here already. The card beside it says that a new one is for this repository alone, and is the safer choice.
- **A key is in the form’s memory only** until it is sent, and is cleared once it was taken. It never goes into the address or the browser’s storage.
- **The first page is a stranger’s.** It is drawn in a frame with an empty `sandbox`, and `shut` puts a policy before anything in it, so that it runs nothing and asks nobody. Its pictures and fonts have to be in it, as `data:`.
- **`Welcome` looks at the code only at the end,** because the server takes all four answers together. A wrong code leads back to its own field, and the rest stays typed.

`test/first-launch.test.tsx` draws every moment in [`browser/first-launch-link.ts`](browser/first-launch-link.ts), a made-up link with invented people, sites and keys.

[`browser/first-launch.check.ts`](browser/first-launch.check.ts) goes through them over the same link in Chromium: a made key and one of their own, the password, Back, a reload, no answer, a phone, and that a sheet and its buttons stay where they are. It ends with Home on a site that has just come in, at six widths. For pictures of every step, from `apps/admin`:

```sh
WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright node --import tsx browser/first-launch.pictures.ts <a folder for them>
```

### Where the site comes from

`SourceScreen` in [`connected/first-launch/source-screen.tsx`](connected/first-launch/source-screen.tsx) is for an owner, under Settings, once a site is in.

- **Look for changes** reads the newest version and shows what would change, in the words of `wiblet update`. Looking changes nothing on the site. **Bring them in** sends back the mark of what was shown, so nothing else can come in. It goes into the drafts, and visitors see it once someone publishes.
- **On its way to visitors** is `OnItsWay` in [`on-its-way.tsx`](connected/first-launch/on-its-way.tsx). It only reads, over the admin’s own `line`, and leads to the drafts, **Changes**, **Releases**, **General** and the site itself. `stepOf` picks the words, and draws nothing. It never says that something is published before the server has, and never ticks the page design. Its room is kept for the longest answer and `.wb-next` keeps its button and its second line in place, so nothing moves. Where a title breaks depends on the computer’s fonts, and whether a button fits beside it on its label, so on phones the button has a line of its own. The check tries several widths, goes from the shortest button to the longest, and scrolls to the card first. It compares again when something was brought in, and an answer from before that no longer counts. Nothing in it is announced: it asks every 30 seconds, and the notice after **Bring them in** names the card. The example has no card, because nothing can be brought in. It asks beside the Workbench’s own count of changes, so this one screen compares the site twice as often. `test/on-its-way.test.tsx` has each case, and [`source-to-test.check.ts`](../server/browser/source-to-test.check.ts) goes the whole way on a real server.
- **Keys** has each key’s server, fingerprint, when it was made or added, and when it was last used. More shows its public half, uses it or removes it. The one that the site comes in with can’t be removed. A key whose secret is gone says so beside its name. Adding and making one is for the server of the repository.
- **Servers you agreed to** can be forgotten, and are asked about again the next time.
- **A folder that the server doesn’t name** is one from outside `projects/`, or from before Wiblet kept it. The screen then has no **Look for changes**, and shows [the two commands](../../docs/setup.md#connect-a-repository-later) that give it one.

### The tour and Help

[22b](../../docs/architecture/22b-first-time-tour.md) says who is shown what, and why. All of it is in [`connected/tour/`](connected/tour), with its looks in `connected/tour.css`.

| File | Has |
| --- | --- |
| `steps.ts` | `stepsFor`, which makes the steps and their words from the places this person has. It draws nothing and asks nothing |
| `progress.ts` | How far they are. What someone does shows at once, and in one tab the last press wins. After no answer it is sent again by itself. Each press says which one it was made on, so it never undoes another tab’s. Nothing can be pressed before the server has said how far they are |
| `tour.tsx` | The card, and the question before it. `Shell` puts it in through `tour`, before the work, so one step back with the keyboard leads to it. There is neither before the server has said all that the steps go by. `goTo` takes the keyboard to the step’s title, from Help too, but only if the card shows it within 3 seconds and nobody is in an `input`, `textarea`, `select`, `contenteditable` or a preview’s `iframe` by then. A card that is drawn anew while the keyboard is in it gets it back by the same rule, with 3 seconds from then |
| `published.ts` | Whether publishing is on, asked only for an owner who takes part in no stage. The tour and Home wait for it, so that nobody is told to turn on what the server says is on |
| `help.tsx` | **Help**, at `#/help` |
| `practice.tsx` | The page to practise on, at `#/help/practice`: `RecordEditor` with a gateway that keeps the draft in memory. Its word beside the title is `standing`, Practice, because nothing is stored |

- **A new place in the sidebar isn’t in the tour by itself.** Five steps are the most. If one of the five moves or gets another name, change `steps.ts`, [the user guide](../../docs/user-guide.md#take-the-tour) and the checks with it.
- **Say only what this person can do.** A step’s words come from their places and jobs, and never name one that they don’t have.
- **`toured` on a `NavItem`** draws the line at its edge. It isn’t a ring, because a ring says where the keyboard is. It is only for the eye, because the card names the place.
- **The card says how high it is** in `--tour`, and what scrolls has that much room at its foot. A new kind of area that scrolls has to be added in `tour.css`. `apps/server/browser/tour.check.ts` goes to every place with Tab and to its end, and fails for what stays covered. `Notices` stand above the card, so neither moves the other. In a window 500px high or less they lie over it.

### Check it against the real server

In a checkout that also has `apps/server`, from the repository root:

```sh
pnpm local:fixture   # once: an invented person and an empty exhibition
WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright \
  pnpm --filter @wiblet-internal/admin exec node --import tsx --test browser/real-server.ts
```

It starts that checkout’s server and private database, signs in, creates an exhibition if the server has a list and otherwise uses the one there, fills it in, and stops both with an edit still on screen. After a restart the edit settles in the same tab, and a second sign-in reopens the draft and its page. Then it signs out. If the server has lists, it also gives two exhibitions different covers and artists, switches between them, and chooses a cover the server doesn’t list. For that one step the browser is shown an out-of-date list; the refusal is the server’s own. **It writes to that checkout’s synthetic content**, adding up to three exhibitions each run if there is a list, and stops the server and database at the end. `test:browser` doesn’t run it. Stop `pnpm local` first, because both use the same database. `PORT` changes its port (4329), and `WIBLET_CHECKOUT` names another checkout to use.

It fails without the fixture instead of creating one. If sign-in says there were too many tries, wait ten seconds and run it again.

## Using the components

`src/index.ts` exports `Shell`, `DraftLine`, `RecordEditor`, `ReviewChanges`, `ReleaseScreen`, `ReleaseList`, `StageList`, `BringScreen`, `DraftSession` and `ReleaseSession`. It also exports the [shared pieces](ui-guide.md#the-pieces) every screen is made of, and `Icon`. [`example/app.tsx`](example/app.tsx) is the reference wiring. An address it doesn’t know shows the list of exhibitions. The host creates one `DraftSession` per open draft and keeps it outside the editor, so changing views can’t lose work. `useFields` has all that `RecordEditor` does about the fields of one draft apart from where they are on screen, for a screen that shows them another way. Pass `choices`, a `ChoiceLists`, when the server decides what a field may point at; without it the schema’s own options are offered. Give `RecordEditor` a `key` of the record ID, so nothing on screen carries over from the last record. It passes a `RecordSchema`, a `PreviewAdapter` and what each destination serves. `ReviewChanges` takes the `ReleaseGateway` directly; `ReleaseScreen` follows a `ReleaseSession`, created once per copy. A new fixed copy gets its own address so a reviewer can be sent to it. `onFrozen` says whether to go straight on, for [one person alone](releases.md#one-person-one-press). `ReleaseList` lists the copies waiting and what was served before. `ReleaseScreen` offers **Start again** only if you pass `onRebuild`, which gets the values and any new page design. `ReviewChanges` assumes every changed record shares the schema it is given, and knows about unsent work only for the record being reviewed. Pass `served={undefined}` while a destination is being read and `served={null}` when it can’t be; the editor says so instead of assuming nothing changed. With several destinations, the first is the one fields are compared with and put back to. `DraftLine` counts differences itself, and only while both sides are on screen. An image’s description belongs to that image: choosing another starts an empty one with a reminder, and going back brings the first one back while the editor stays open. One typed before any image is chosen goes with the first. A date field’s `notBefore` names another field. An earlier date gets a warning that uses that field’s label, and the draft still saves. A record with no page gets the sheet alone.

Components hold no sample data, site names or gallery rules. They use system fonts in place of the brand’s, whose files are private. Import `src/ui/admin.css` once. [How the admin looks and behaves](ui-guide.md) has the rules for a new screen, and names every colour.

Layout follows the room, not the device. From 1000px of work area, fields sit beside the desktop page. Below that the page switches to its phone layout beside them. At 700px or less, tapping a part brings up only that group and the page shrinks above it, so the chosen part stays visible. **Show fields** brings up every field, and they all stay there while you move between them. An open calendar follows its field when the sheet scrolls or the window changes size. Links in the bar above the page are at least 24px high, so they can be hit by touch.

**Keyboard focus on the review screen.** An answer may be slow, may fail, or may arrive because the list refreshed by itself. The rules hold for all three:

| Control | While waiting, or if it fails | When it goes away |
| --- | --- | --- |
| **Compare again** | Keeps focus | The **Send for approval** section, or **Try again** if access has ended |
| **Try again** | Keeps focus | The heading **Choose what goes in** |
| **Find out** | Keeps focus | The **Send for approval** section, or the loading message if there is still no list. If a copy was made, the copy opens instead |
| **Send … for approval**, **Publish …** or **Look at the copy before publishing** | Keeps focus, also when refused | They stay, and can’t be used while **Find out** is offered |
| **Include … too** | Nothing to wait for | The **Send for approval** section |
| **Send a different date**, **Use the draft’s date**, **Leave …** | Nothing to wait for | The date field that opened, or the row’s tick box |

On a copy, **Look again** keeps focus until the copy opens. Then focus moves to the heading that says its state, unless the person has moved on.

**A repeated answer is always new text.** The message sits in a live region, which announces only changes, so the same words twice would be silence. Each press shows **Comparing again…** and then a new count. Pressed again before an answer, it says how many times you have asked. A refresh nobody pressed for adds nothing, and a different answer starts again. Checked as changes to the region in Chromium, not with a screen reader.

Someone who has moved to another control, or clicked elsewhere, stays where they are. If anything else they were using goes, focus moves to **Choose what goes in**, or to the message that replaced the list. `ReviewChanges.tsx` moves focus only when the control that has it is removed, never because a request ended. Mark a new control with `data-keep` if another can take its place, and `data-to="sending"` if it leads to the sending section. While one works or can’t be used, set `aria-disabled` and ignore the press: `disabled` drops focus in Chromium.

## Check it in a browser

```sh
WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright pnpm --filter @wiblet-internal/admin test:browser
```

Playwright isn’t a workspace dependency yet, so point at an existing install with its Chromium (tested with 1.66.1). Set `WIBLET_SHOTS` to an existing folder to keep pictures. A click inside the page reaches the editor as a message, so wait for its effect: a check that counted straight away failed about once in 40 runs. The checks start their own example on free ports. For releases they read the test site over plain HTTP and compare it with what was approved, including the draft work that must not be there. They also cover keyboard and touch correction, reordered dates, conflicts, lost replies, reload while disconnected, access loss, frame isolation, 200% zoom, 390px and 320px, and dark appearance.

**Not shown by these checks:** other browsers, real phones, screen readers, or whether someone new understands the screen. The [G1 roadmap](../../docs/roadmap.md) requires the last two.

## Releasing a reviewed change

[`src/release-contracts.ts`](src/release-contracts.ts) is the boundary the admin expects from a release service. [The local server](../server/src/releases/gateway.ts) implements it. [`src/release-session.ts`](src/release-session.ts) follows one fixed copy (a candidate) and has no React dependency. The [publishing rules](../../docs/architecture/08-publishing.md) decide the behaviour.

A copy starts from **what the destination serves now** plus explicit values. It never starts from the draft minus some fields, so a correction can be 12 February while the draft keeps 19 February. Freezing, approving, publishing and checking are four separate acts.

**The integration must:**

- Work out `pages` from rendered output, and `leftOut` from the draft at the moment of freezing. Never include a change nobody chose.
- Refuse an intent whose digest, destination, generation or policy version no longer matches, or that has an unresolved blocker, at the moment it takes effect. The admin’s own checks only decide what to offer.
- Answer `compare` from one release: `serving`, `differences` and the whole live `records` must belong together. The review screen reads nothing else about the live site, so a failed status read elsewhere can’t take it down.
- Read `serving` from the destination. A record of the last publish isn’t evidence.
- Answer `operation(id)` with `applied`, `not-applied` or `unknown`. `not-applied` is a promise: an action with that ID can’t take effect later, even if the request is still travelling. If that can’t be promised, answer `unknown`.
- List in `activation.check.pages` every page in the candidate’s `pages`, with exactly the same `path`, and any others it read. `matched` with a page missing is shown as not fully checked. Return an empty list only when the copy changes no page. The types can’t express this.
- Return blocker text and reasons that are safe for this reader.

[`src/compose.ts`](src/compose.ts) builds the request. It stops a field with unsent work, two values or an unresolved question, and leaves unrelated ones alone. It checks a date range against what will be served, using the comparison’s own `records`, not against the draft. If the destination was corrected after a draft value was written, it asks which one goes out. The answer counts for that correction only; a newer one asks again. A tick covers the value the person saw: `carry` takes it off when the draft’s value changes or the difference disappears, and the screen names each one until it is ticked again. A field someone came here to send, but which no longer differs, is named too. A date chosen with **Send a different date** stays, unless access ends: then nothing is ticked until the person does it. These checks save a round trip; the server must repeat them. [`src/release-status.ts`](src/release-status.ts) words each state and claims success only when the published pages matched. It doesn’t take `check.state: 'matched'` on trust: the check’s own `pages` must include every page in the candidate’s `pages`, and all of them must match. A contradiction, a gap or an unexpected empty list is worded as unconfirmed. A page that didn’t answer is called that, not wrong, in both the headline and the **Checked** line.

**Reads can overlap**, because **Look again** can be pressed more than once and every action ends with a read. The example’s timer refreshes the draft, not the copy. `ReleaseSession` ignores a read once a later one has answered, so a slow one can’t bring back a copy, or an approval button, after access has ended. A read that failed is not an answer: an earlier denial that arrives after it still closes the copy, and one that came before it stays **No access**. A copy, or **Copy not found**, asked for before a denial but arriving after it isn’t shown; it is read once more. If an action is refused and the copy can no longer be read, it says only that the action didn’t happen: the server’s reason can quote the copy.

On the review screen a denial counts even if a later comparison is still out, and removes the list. A list asked for before that denial isn’t shown when it arrives: the screen asks once more, because only a question asked after the denial can show that access is back. Any other overtaken answer is ignored. There is no time limit on a comparison. **Try again** or **Compare again** is offered the whole time one is out, and the person decides when it has taken too long. **Compare again** sits below **Send** while the list is being read, so **Send** doesn’t move when a list arrives. If the comparison fails, the out-of-date alert appears above and does move it; **Send** is off until that is resolved. Each press only reads. It never repeats a request for a copy, and **Send** stays off until the latest comparison answers.

**When a reply is lost** the session never sends the action again. It asks about the operation ID, and while the answer is unknown it offers nothing else. **Look again** during such a lookup reads the copy and leaves the lookup to finish. The ID is kept in the `RecoveryStore` you pass, and is read before the copy, so a reload that can’t reach the server still says the outcome is unknown. The example uses `sessionStorage`, which lasts for one tab: closing that tab, or opening the copy in another, forgets the question. There the server’s generation check is the only protection against a second publish. The browser itself is less careful: Chromium repeats a POST when a reused connection drops, so the server must act at most once for an operation ID. `ReviewChanges` does the same for a copy being made: give it a `RecoveryStore` of its own, and coming back asks about the earlier request before offering to send another. Losing access doesn’t cancel a request already sent. If a copy was made, its address opens when the reply arrives, and the server decides again whether this person may see it. After `not-applied`, a person may choose to publish again as a new action. An old error reopened after a newer release offers no retry and no restore. A publish is followed by one check, whether its reply arrived or was looked up. A failed check offers only another check, because the switch already happened. A finished check of a copy that changes no page offers nothing. On the list of releases, the question about a lost reply takes the place of what was said there before. If the keyboard was on that, it goes to the heading.

[`example/memory-releases.ts`](example/memory-releases.ts) imitates the service in memory with a single live pointer. It shows the admin copes with these answers. It does not prove atomic activation, durable receipts or serving while management is stopped.

**Not on these screens.** The [admin plan](../../docs/architecture/24-admin.md) also asks for the following. [What G1B has shown](../../docs/evidence/g1b/README.md) says what the server and its journeys add.

- Comparing whole pages before a copy exists. While something is blocked, **Review changes** still compares the values, but the pages can be compared only once a copy is made.
- Comparing picture files or a page’s metadata.
- The draft’s own saved state on the copy’s screen, which shows only the copy, its approval, the switch and the check.

**Keeping the guards honest.** `browser/release.check.ts` holds the reply to a copy request, ends access, and counts requests. A refusal and a lookup that finds no copy each have their own check that the old list can’t be sent, because they reach that guard separately. `test/release-session.test.ts` counts what the admin sends, because the stand-in would refuse a second publish anyway and hide a missing guard. [`test/memory-releases.test.ts`](test/memory-releases.test.ts) checks that the stand-in refuses what a server must: another digest, destination, generation or policy, a missing approval or right, a reused operation ID, and a late arrival after `not-applied`. A real service should pass the same cases.
