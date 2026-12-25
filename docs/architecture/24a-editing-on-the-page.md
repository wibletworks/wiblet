# 24a · Editing on the page

Design, 25/12/2026. Asked for by the owner that day, and [built before G2](../roadmap.md#before-g2--a-site-someone-can-run). Extends [24 · Admin and preview editing](24-admin.md), which stays in force. [What is built](#order-of-work) is at the end.

**Click a title on the page and type there.** The words change where visitors will read them, in the site’s own type. The field at the side follows, and both are the same draft. Nothing is published by it.

**What can be changed shows without looking for it.** While someone edits, every part they can change has a thin dashed outline, in a blue that can be seen on light and dark pages. Under the pointer it is a full line, with the name of what a click would edit, such as **Edit Title**, or **Phone in Site details** for something of another entry. A field that they may read but not change has it too, and opens with the sign that says so. None of it takes room, and **Browse** has none of it. A click on words or a picture without an outline says why nothing happens: they aren’t set up to be changed there, or belong to something this person can’t change. The owner asked for this on 25/12/2026: an outline that only came under the pointer was too easy to miss.

It works on any page the editor draws, whatever collection it belongs to, and the site’s own pages once they open in the editor. It isn’t a page builder: nobody can move, add or style anything here. What can be changed is still what the site’s template marks and the person may change.

## What others do, and what we take

| Seen | Taken | Left |
| --- | --- | --- |
| Mailchimp’s site editor, Webflow, Chronicle: one click puts the caret in the text, with a thin outline round it | The same. No “edit” button first, and no box that replaces the text | Their formatting bar. Our text is plain, so there would be nothing on it |
| Mailchimp: a picture has a few actions over it, Replace and Alt | A small panel beside the picture, above the page | Resizing and dragging. The template owns the shape |
| Microsoft Copilot’s pages: a title becomes a boxed input when clicked | | The input’s own size and type. The words move when you click, which [our rule](../decisions/direction.md) forbids |

## The rule underneath

**What is on the page must be exactly what is stored, or it isn’t typed there.** A template can print a title as it is, or shorten it, put words round it or change its letters. Only the first can be edited in place without surprising someone.

The page decides, area by area, each time it is drawn:

| The area prints | A click |
| --- | --- |
| One text field, word for word, with every line of it to be seen | Puts the caret where you clicked. The pointer is a text cursor there |
| An empty text field, with or without words such as “No title yet” | The same. Those words stay, faint, until you type, so the line keeps its height |
| A date, a choice, a linked entry, a picture | Opens [a small panel](#dates-choices-and-pictures) beside it |
| Text that the template shortens, joins, reformats or cuts off | Goes to the field at the side, as before. The pointer is a hand |
| Several fields, and the click is on none in particular | Goes to the first of them at the side |
| Something of another entry, such as the site’s phone number | Changes nothing. A line over the foot of the page says whose it is and offers to open that. In the [full screen preview](24b-full-screen-preview.md#editing-in-it) its field opens beside it instead |

A mark still says **which** field an area is. Comparing the words only answers whether they are printed unchanged, so two fields that happen to say the same can’t be confused. For an empty field there is nothing to compare, so the editor draws the page once more, unseen, with a stand-in word, and looks whether it comes out alone. A long text is tried in the same way with a few lines, to see whether the page puts them in paragraphs, breaks them or runs them together.

**So existing templates work as they are.** There is no new attribute. A template that prints `<h1 data-wb-occurrence="title:x">Tides</h1>` can be typed in. One that prints `<h1 …>Tides, a show</h1>` can’t, until it puts `data-wb-part="title"` round the title alone.

## Typing a text

| Do this | It does |
| --- | --- |
| Click or tap | Starts, with the caret there. Dragging selects words, except where the template’s own spacing has to be put aside first. The side field is marked but doesn’t take the keyboard, and the page doesn’t scroll |
| Enter, on an area reached with Tab | Starts, with the caret at the end |
| Type | The page and the side field change at once. The draft is saved half a second after you stop, as at the side |
| Enter | In a short text, finishes. In a long one, a new paragraph where the page has paragraphs, and a new line where it shows lines. Nothing where neither would be seen |
| Shift+Enter | In a long text, a new line, where the page shows lines |
| Escape | Finishes and keeps what you typed. The area stays chosen, with the keyboard on it |
| Tab, Shift+Tab | Finishes, and goes to the next or previous area without starting it |
| Click elsewhere | Finishes. On another text, starts there |
| Paste | Words only. Line breaks that the page wouldn’t show become spaces |
| Undo, redo | For what was typed since you started. After that, for a short text, **Undo my change** at the side |
| Drop | Nothing. A dropped picture or file can’t become text |

- **Escape keeps.** Everything saves as you type, so an Escape that threw words away would take back something already stored. The side fields work the same way.
- **Browse** never starts typing. Neither does the page a destination serves, a fixed copy, or a field that is locked. Changing to Browse finishes.
- **Spell check** is the browser’s, in the page’s language. **Input methods** compose in place, and nothing else touches that text until the character is finished.
- **The outline and its label** are drawn over the page and take no room. The label goes beside the area, over it or under it, wherever it covers no words. With lines close on every side it covers as little of them as it can. The label says what you are in, such as **Title**, and, when other pages print it too, **Title, also on 2 other pages**.

## Keeping three things in step

There is one value: the draft session’s. The page and the side field both show it and both send it changes. Neither writes anywhere else.

While someone types, the page is redrawn **around** the words, never through them. The element with the caret stays where it is, and everything beside it is replaced, so the caret, the selection, the keyboard on a phone and undo survive. If the new page is built so differently that this can’t be done, it waits until they finish. The page is drawn in full when they do.

What someone is pressing isn’t replaced until they let go. Otherwise the click that ends one edit could miss what it was aimed at.

### Two people, refusals and lost connections

[The rules for a draft](../../apps/admin/README.md#saving-a-draft) don’t change. On the page they look like this:

| | What happens |
| --- | --- |
| Someone else changes this **long text** | Both edits are put together, as at the side. Theirs appear in the text and the caret stays by its words. Undo turns off, and says why |
| Someone else changes this **title** too, even while a letter is on its way | Yours stays on the page. The draft has theirs until you choose, where two values are always shown. The keyboard isn’t taken while you type |
| Someone else changes it before you type | Their words replace the old ones in place |
| A save is refused | Your words stay. The reason is beside the field and in the state word |
| The connection goes | You go on typing. The state word says so, and this device keeps a copy |
| You lose the right to change it | Typing stops there. Words not saved stay at the side to copy |
| You lose sight of it | It leaves the page and this device, as before |

### A value that other pages print

Typing changes the field, so it changes everywhere the field is printed. The label says how many other pages that is before the first letter. A linked entry is different: **an artist’s name on an exhibition can’t be typed over**, because that would rename the artist everywhere or quietly make a second one. The panel there chooses another artist.

## Dates, choices and pictures

A date is stored as a day and printed as words, so there is nothing to type into. A click opens a panel beside it, above the page, so nothing moves:

- **A date:** its box, and its calendar from there. A range from two fields shows both, starting at the end you clicked.
- **A choice or linked entry:** the same list as at the side.
- **A picture:** which one, its description, and the framing sliders, with the page behind it following.

They are the side field’s own controls, so they check, save and warn in the same way. While they are in use there, the ones at the side follow and aren’t read out as well. Escape closes the panel and gives the keyboard back to the area. A click anywhere else closes it and does what it was for. A date half typed stays, to be put right at the side. On a phone the fields already come up from below for just that area, which does the same job with more room. That stays.

## Phone, keyboard and screen reader

- **Phone.** A tap starts typing and brings up the keyboard. The sheet of fields doesn’t open over it. **Show fields** has the rest.
- **Keyboard only.** Everything above works with Tab, Enter and Escape.
- **Screen reader.** An area that can be typed in says “Press Enter to edit Title here”. While typing it is a text box named after its field. Changes by others are announced as at the side.
- **The side fields stay complete.** Nothing can be done only on the page.

## Safety

The page is drawn from a template, so it isn’t trusted. [The preview’s limits](24-admin.md#trust-the-render-not-the-text) all stay: the sandbox, the content policy, no site scripts, no write from inside the frame.

- **The frame says what someone typed. It never says that it may be stored.** The text goes to the draft session, which checks the right to change that field, and the server checks again.
- **A start** is accepted from the right window and session, in an area on the admin’s own list for the page it was typed on, for a text field that this person can change. That page shows the draft, and the frame hasn’t yet said that it drew a newer one.
- **What follows** must name that same start and area. Anything about another area, or a start that has ended, is ignored. The admin, not the message, knows which field it is.
- **Where an area is,** the frame also says, so that a panel can lie beside it. That is only used to place the panel, and never outside the window.
- **It is text.** The frame reads characters, not markup, and the admin never puts them into HTML. The template escapes them, as it does for the side field.
- **Visitors get none of this.** The script exists only in the preview.

## What a template must do

Nothing new for most. To be typed in, an area or part names one text field and prints its value alone:

- Escape it, and don’t trim, shorten, join or change its letters in code. CSS can do anything it likes to how it looks, but a text that CSS cuts off is edited at the side.
- For a long text that may have several lines, let the page show all of them: with `white-space: pre-wrap`, a `<br>` for each line, or a `<p>` for each paragraph, split at the empty line between them. Where the page runs lines together or leaves some out, a text that has any is edited at the side.
- Don’t put it inside a `<button>`, `<summary>` or `<label>`. A link is fine.

Everything else keeps working as it does today: the click opens the field at the side.

## Not in this

Formatting, links inside text, moving or adding parts, dropping a picture on the page, renaming a linked entry from another page, and typing a date into a sentence. Rich text needs [its own design](10-collaboration.md#delivery-boundary) first.

## Order of work

| Slice | State |
| --- | --- |
| 1. Titles and short text | Built, 25/12/2026. [How it works](../../apps/admin/README.md#typing-on-the-page) |
| 2. Long text | Built, 25/12/2026. [How it works](../../apps/admin/README.md#typing-on-the-page) |
| 3. Dates, choices, linked entries and pictures | Built, 25/12/2026. [How it works](../../apps/admin/README.md#a-field-above-the-page) |

**Shown when,** for each slice, in a real browser at 1440 and 390 pixels: the page doesn’t move when typing starts, saves or ends; the page, the side field and the stored draft hold the same words; the caret stays put through redraws and a colleague’s change; a message for another field, an ended edit or an older page writes nothing; and a template that changes the words still opens the side field.

**Needs a person:** a real phone’s keyboard, a screen reader in daily use, Safari and Firefox.
