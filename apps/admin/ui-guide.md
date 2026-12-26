# How the admin looks and behaves

Follow this for every screen in the admin. It puts [Admin and preview editing](../../docs/architecture/24-admin.md) into practice: where things go, which piece to use and what the words say. The site someone edits keeps its own design; nothing here reaches it.

**The site is the loud part. The admin is the quiet part around it.** One place to look, one thing to do next, and nothing that moves by itself.

## A screen

- **A desk and one sheet.** The sidebar lies on the desk. All of the work is on one sheet beside it. Don’t put a box inside a box: use space, or a single line.
- **Wiblet’s mark stands once, at the top of the sidebar,** above the site’s name, and leads to Home. It is as tall as any other control, so 44px on a phone. Someone who isn’t in yet sees the mark with the word, above the title. The tab says which site it is.
- **The sidebar has places, never single entries,** each with an icon. It appears whole, once it is known what this person may use, and leaves out what they may not. A number beside a place has its room. The settings have a list of their own, with the way back first.
- **It becomes icons only when someone asks,** with the button at its foot or with Ctrl+B, which is ⌘B on a Mac, and is wide again the same way. Nothing else changes it: not a pointer, a screen that opens or a narrower window. The key needs Ctrl or ⌘, because one letter that does something on every screen gets in the way of whoever speaks to their computer ([WCAG 2.1.4](https://www.w3.org/TR/WCAG22/#character-key-shortcuts)). P in the editor falls short of that, and is open still. The key does nothing while someone writes in a field, while a dialog, menu or other box is open, in the page inside a preview, or at 820px and less. The button says it beside its name, its tip says it while there are only icons, and a screen reader has it from `aria-keyshortcuts`. If the keyboard was on something that goes, also on the screen beside it because of the other width, it moves to the button. [`Shell`](src/ui/Shell.tsx) remembers it for that person in that browser, and draws it so from the first moment. Give it `person.id`, or it is forgotten on a reload. It is kept in `localStorage` as `wiblet:sidebar:<person>`, also after they sign out. What another tab does counts there when it is loaded again. **No icon moves,** because every name keeps its room and only can’t be seen. A tip has the name for a pointer and the keyboard, though not for a finger, and a screen reader always has it, and a number is a small one above the icon: 99+ from a hundred on, and none for 0. The tip has all of it. A heading becomes a line, and the site’s name is in the tip of the mark. What `account` holds is behind three dots named **Sign out and source code**, so put nothing else there. No tip opens while that box is open, and it says what is so now: a number that this person may no longer see goes from it at once, and it stays beside its icon when something above goes. `entries` and `extension` say what kind of place it is and not which one, so there a place shows its first letter instead, or two where names begin alike. [`test/sidebar.test.ts`](test/sidebar.test.ts) holds the letters to it and [`browser/sidebar.check.ts`](browser/sidebar.check.ts) the rest. It scrolls without showing a scrollbar, which would move the icons. At 820px and less there is **Menu** in its place, as before.
- **One row across the top of the sheet.** Where you are and the title at the left, one word of state beside the title, actions at the right. On a phone, several actions have a line of their own under the title, also at the right. If a long title would be cut there, put the end of the button’s words in `wb-wide`, which a phone leaves out, with its space inside it and all the words in one `span`, and give the button all of them as its `aria-label`.
- **One filled button a screen**, `data-main`, last in that row. Others are outlined, `wb-button`, or quiet, `data-quiet`. A button names what it does: **Publish 3**, **Delete Visit**, never OK.
- **Lists use the whole width.** Reading and settings use one column of up to 720px.
- **The person’s work first.** What a screen is for comes before what it says about itself. Setup, history and technical detail come last, or behind **More**.

## Nothing shifts

**What is on screen stays where it is.** Saving, loading, a count, a picture arriving, something going wrong, someone else’s change: none of them may push anything. People press what they are looking at, and it must still be there.

| When | Do |
| --- | --- |
| Something may appear later | Keep its place from the start: the word of state, the sign beside a field, the end of a row, a button that only some people have |
| There is more to say | Put it above the page, where it covers and pushes nothing: a tip, a menu, a `Notice` over the foot of the sheet, a `Dialog`. [The tour’s card](README.md#the-tour-and-help) too, and what it covers can be scrolled clear of it, except in a low window |
| A list is being read | Keep the title, the filters and the sidebar. Show `Waiting` rows as tall as the real ones, only in place of the list |
| It is read again | Leave what is there until the new one has come |
| A button works | Keep its width with `Words`, and ignore more presses until there is an answer |
| A number changes | Give it room for the longest. Figures have one width |
| A picture is on its way | Fix its box first. Never let the file decide its size |
| A name is very long | Let it take two lines at most, then cut it. A missing value has words, such as Not set |

Only a person’s own press may open something in place, and it moves only what is below it. Collapsing the sidebar is the exception: the sheet gets wider. Prefer a tip, a menu or a second pane even then.

`moved` in [`browser/still.ts`](browser/still.ts) runs a step in Chromium and lists what moved. Use it on every screen, for each line above that the screen has.

## Five versions of a screen

Design and check all of them: **loading, empty, failed, too much, and full.**

- **Loading.** Nothing for the first half second, because most answers are there by then. Never say that a list is empty before the server has said so. For something long, say what it is doing and how far it is.
- **Empty.** Nothing yet, nothing found and nothing left to do are three different messages. Nothing yet says what goes here and offers the first step. Nothing found repeats what was looked for and offers to clear it. Nothing left says so.
- **Failed.** Only the part that failed says so. The rest stays and works. Say what failed, what is safe, and offer **Try again**. Keep every word someone typed.
- **Too much.** Very long names, an address without spaces, hundreds of rows, no picture. None, one and many each have their own words.

## State and trouble

- **State is one word beside the title:** Saving, Saved, Not saved. It changes in place, always in the same spot.
- **Show a small choice as done straight away**, and put it back with a reason if the server says no. Not for publishing, deleting or anything else that can’t be undone.
- **What something is, is a word:** Published, Changed, Not on the site. The dot beside it repeats the word. Never use a colour or a sign alone.
- **Trouble sits beside its cause:** a small sign right after the field’s name, in a place that is always kept. Its words are in a tip that opens for a pointer, the keyboard and a tap, and they are read out with the field. The field has an outline in the colour of the sign. That is `Caution`. Say what is wrong, then what it stops.

  | `tone` | When | Example |
  | --- | --- | --- |
  | `caution` | Something is missing or looks wrong, and the work is saved | Add a description for people who can’t see this picture. You can’t publish without it. |
  | `stop` | What was entered wasn’t accepted. Say that first | Not saved. A web address starts with https:// |
  | `help` | Nothing is wrong. What the field is for, where its name doesn’t say. In the sidebar it stands for **Help** | Visitors see it under the dates. |

  It comes when the person leaves the field, never while they type, and goes as soon as it is right. What is missing already shows when the screen opens. One sign a field, the worst first.
- **A tip is easy to miss, so it is never the only place.** The same problems are counted, in words, on the entry’s row in a list, among the changes, and in the top row of its own screen, where pressing the count goes to the first. What stops publishing is written out where someone publishes.
- **A `Notice`** only when nobody can go on without deciding: two values for one field, access that has ended, no answer from the server.
- **What the server decides stays the server’s.** A caution explains a rule. It never stands in for checking it.

## Lists

- One line a thing: its name, quiet detail, then its state and time at the right. On a phone, two lines.
- Group by what someone would act on, such as what differs from the site, not by when it was made.
- **New** goes in the top row and opens a `Dialog`. It isn’t a form under the list. In an empty list it stands in the middle.
- **Many things of one kind,** with the same few facts about each, are a table, as in [the list of a collection](README.md#the-list-of-a-collection). Pressing the head of a column puts it in that order, and pressing it again turns it round. A cell with nothing in it stays empty. Wrong things have a `Caution` beside the name. On a phone the columns are lines under each other, and a menu named **Order** stands in for their heads.
- **What is so for all of them** stands above the list, in a strip that has its height before anything in it is known.

## Fields

- Beside a page, a field’s name is at its left and its value at its right, without an outline until it is hovered or in use. Long text goes under its name. A line that is longer than its field ends in “…” until someone is in it.
- In settings, use a `Card` with one `SettingRow` a choice: its name, what it does, its control. A button there is as wide as its words, also on a phone.
- Something about the whole form, such as no answer from the server, has a line kept for it above the button. That is `Said`.
- On a phone, names go above their values, level with the button for more, words in fields are 16px so that the phone doesn’t zoom, and what can be pressed is at least 44px high. A field’s sign is smaller, with room around it that counts as well.

## The pieces

In [`src/ui/parts.tsx`](src/ui/parts.tsx), and exported by `src/index.ts`. They hold no data and ask no server. [`browser/parts-page.tsx`](browser/parts-page.tsx) shows all of them on one screen. A plugin’s menu, lists and settings have [pieces of their own](plugin-parts.md), which are drawn with these.

| Piece | For |
| --- | --- |
| `PageHead` | The row across the top: `crumb`, `title`, `state`, `actions` |
| `Status` | A word with its dot |
| `Caution` | The sign beside a field’s name, and its words. Always draw it, with nothing in it while all is well, so that it keeps its place. Name the field in `about`. Give it an `id`, and add that to the control’s `aria-describedby`: that is how the words are read out with it, and how it gets its outline. Put it beside the `<label>`, not inside |
| `Notices`, `Notice` | What someone must decide or know before going on, over the foot of the sheet. `choice` holds two values of which one stays. What is said about it later goes in `news`, which is read out by itself. `done` on `Notices` says that something worked, such as a new name. It stays until they close it or something newer is said. What scrolls under it keeps room at its foot, so that whatever has the keyboard comes clear of it |
| `Said` | What a whole form has to say, in a line kept for it above its button |
| `Waiting` | A list that is being read |
| `Words` | The words on a button that change while it works |
| `room` | A `minHeight` for words that change: how many lines to keep for them, and how many on a phone |
| `Rows`, `Row` | A list, and one thing in it. All of a row opens it, except what is in `actions`. Where it opens beside the list, `current` marks the one that is open. A group’s `note` says something about all of it, such as what its states are compared with |
| `Filters` | Ways to see less of a list. Each has an address of its own |
| `Card`, `SettingRow` | Settings that belong together. A row takes a `caution` of its own. Pass a function as the control and spread the IDs it gets, so that the control is read out with its name, what it does and what is wrong |
| `Several` | A long list in a `Card`: the first 30, and the rest when someone asks |
| `TickRow` | One thing in a `Card` that goes in or stays out, with how much of it does. `name` is what its tick is called. What it holds opens under it, and only when someone asks |
| `Both` | Two values of each field beside each other, such as what the site has and what the draft has. Each can have a tick, a `Caution` and a `More` of its own. Cut a very long value first |
| `Empty` | Nothing yet, nothing found or nothing left, with the `spot` for it. Also for trouble that takes a whole screen, which has none |
| `Dialog` | A few fields that begin something, or what can’t be undone. Nothing else. Escape closes it, except while `busy`. Its top stays where it is, so more in it only makes it longer |
| `More` | The rest of what can be done with one thing, with a quiet line `about` it above. As the last child of a `.wb-cell` it has a place at the end of the field’s row, and shows while the field is in use or pointed at. It is a group of ordinary buttons, reached by Tab or the arrow keys. With `word` its button is a word in a sentence. Moving something by dragging also needs **Move up** and **Move down** here |
| `Icon` | A small sign beside a word. On its own, its button needs a label. [Which one](#icons-and-drawings) |
| `Spot` | A drawing above the heading of a first step. An empty screen has it through `Empty`. [Which one](#drawings) |
| `Lockup`, `Mark` | Wiblet’s own logo. `Door` and `Shell` have them already, and no screen has a second one |
| `Press` | The press and three of its workers. Only where someone makes a new installation theirs, whole and with nothing set across it. Below 544px the Runner stands there, because the press needs 480px |

## Icons and drawings

They are [The Wiblet Works’ own](src/brand/NOTICE.md), and nothing in the admin comes from another set. `pnpm --filter @wiblet-internal/admin test` fails for an icon that isn’t in it, for a sign that a font draws, such as × or →, in a screen or in the styles, and for a drawing made on the spot: [`test/icons.test.ts`](test/icons.test.ts).

**Choose an icon by what it means, not by how it looks.** Each has one meaning, and it is the same on every screen. 16px, beside a word. If none fits, use the word alone.

The brand’s: `page` and `pages`, `template`, `menu`, `picture`, `design`, `people`, `settings`, `edit`, `preview`, `review` for changes to look through, `approve`, `publish`, `release`, `schedule` for a time, `history`, `restore` for going back to a version, `compare`, `extension` for a plugin, `host` for the server Wiblet runs on, `code`, `link`, `external` for what opens elsewhere, `search`, `add`, `remove`, `warning`, `help`, `desktop` and `phone`.

What it has no sign for is drawn in its manner in [`icons.tsx`](src/ui/icons.tsx): on a 24px square, a line of 2px with round ends, and one solid part. Add one only when a word can’t do it, and add it here.

| Ours | For |
| --- | --- |
| `home` | The first screen of a site |
| `entries` | A collection, and an entry of one |
| `form` | A plugin’s forms |
| `structure` | Collections and fields |
| `person` | One person, and one’s own account |
| `agent` | A program that someone let in |
| `key` | Keys for services on this stage |
| `details` | What there is to know about something, such as Site details |
| `document` | A PDF or another file |
| `film` | A film |
| `calendar` | A date. For a time, `schedule` |
| `text` | One line of text |
| `lines` | Longer text |
| `more` | The rest of what can be done |
| `full` | The page over the whole screen |
| `close` | Closes something. It never deletes: that is `remove` |
| `sidebar` | The sidebar with its names, or as icons only |
| `previous` | Back, or the one before |
| `next` | The one after, or opens under its row |
| `down` | Opens a list below. Turned round, it moves something up |

### Drawings

An empty screen has one, above its heading, through `spot` on `Empty`. **Where it fills the page, say `whole` too, and the worker whose job it is stands there:** one of the six Wiblets, 160px high. In a smaller place the object stands for the same idea, at 112px. A first step can have either, as `Spot` or `Worker`. The box has its size before the drawing comes, and nobody needs to see one to understand the screen.

| Name | The idea | The object | The worker |
| --- | --- | --- | --- |
| `begin` | Getting started: no site yet | An ink pot | The Compositor |
| `nothing` | Nothing here yet: a list that waits for its first | An empty tray | The Archivist |
| `search` | Looked through, and nothing is there or nothing is left to do | A magnifier over a page | The Editor |
| `pages` | Pages and the templates they are made from | A page set in type | The Compositor |
| `people` | Who may work here, people and agents | A red cap on its hook | Nobody |
| `publishing` | What goes out, and what went out last | Finished pages, tied up | The Runner |
| `history` | Earlier versions | A chest of drawers | The Archivist |
| `plugins` | Plugins | A spanner | The Machinist |
| `hosting` | Where it runs | A lantern | The Lamplighter |

- **Which one:** a subject’s own drawing if it has one, so `pages` for a site with no pages and `publishing` for no releases. Everything else has `nothing`. Nothing found is always `search`, whatever was looked for.
- **None beside trouble or permission:** not when something can’t be read, isn’t shared with this person, access has ended, or something is about to be deleted. Those are plain words. A collection with nothing in it, no menus, no pages and an address with no page have one only for someone who sees the whole site (`seesAll` in [`connected/on-site.ts`](connected/on-site.ts)), because anyone else may only not be shown what there is.
- **None while loading,** in a dialog, in a row, or beside a list that has something in it. One a screen.
- **A worker is busy with the job, and that is all.** It says nothing, waves at nobody, celebrates nothing and doesn’t move. Use the files as they are, one to a screen. `people` has none, because access isn’t a place for one. Never in a customer’s site or its preview.
- **One stands beside a list:** the Lamplighter on [Home](README.md#home), with the first steps for a site that has just come in, because that is the end of setting it up. It is there until someone hides it or publishing is on.
- **One stands in a card:** the Lamplighter, 120px high, where the tour asks someone new whether they want to look round. That is a first step. It isn’t there if the first steps on Home have it already, or during the tour.
- **It leaves when trouble comes beside it:** `away` on `Empty` keeps the room and shows nobody, while a notice says that something can’t be read, or while a panel beside it can delete.
- [`browser/empty.check.ts`](browser/empty.check.ts) opens eleven empty screens on a computer and a phone, in Day and in Ink: the words, the right worker or object, one button at most, and nothing that moves when the drawing comes late. Add yours there. Changes and Releases have the Runner, a search and an address with no page the Editor, Media, Menus and a collection with nothing in it the Archivist, and Pages the Compositor.

## Colours, words and sizes

All colours are in the first rule of [`src/ui/admin.css`](src/ui/admin.css), once for Day and once for Ink, which follows the computer’s setting. Use their names and add none elsewhere. Write styles there too, not on an element. Only a size that has to be worked out, such as `room` gives, goes on the element.

| Names | For |
| --- | --- |
| `--desk` `--sheet` `--wash` `--raise` | What things lie on: the desk, the sheet, the field in use, a control |
| `--ink` `--ink-2` `--ink-3` | Words: the main ones, the ones beside them, the quietest |
| `--action` `--on-action` | The filled button, links, and the outline of what has the keyboard |
| `--ok` `--draft` `--stop` | State, always with a word. `--amber` is only for a dot beside one |
| `--rule` `--line` `--edge` | A line between things, a button’s outline, the outline of what you type in |

- Words have a contrast of at least 4.5 to 1 on whatever they lie on, and the outline of a field at least 3 to 1.
- Text is 13px, 12px where it is quiet, 14px in fields and titles. 24px is for the title of one entry. 10px is only for the letters and small numbers of the collapsed sidebar. The serif is for the site’s name and that title.
- System fonts only. No font, picture, script or service from anywhere else, so the admin works without the internet.
- Movement is 120ms at most, and none for someone who asked their computer for less.

## Check a screen

`pnpm --filter @wiblet-internal/admin test` works out the contrast of the colours that words, fields and focus use, on what they lie on, in both looks. It refuses a colour anywhere else, anything fetched from outside, and a rule for a class that nothing has any more: [`test/looks.test.ts`](test/looks.test.ts).

For each new screen, [in a browser](README.md#check-it-in-a-browser):

1. Do all of it with the keyboard. You can always see where you are, and closing something gives the keyboard back to what opened it.
2. Look at it at 1280px, 390px and 320px, and at 200% zoom, in Day and Ink. Nothing goes past the side, and no words are covered.
3. Go through its five versions, and as someone who may only look. Run each step through `moved`.
4. Read only the words, without colours, signs and pictures. It still makes sense.

None of this shows that someone new understands the screen, or that it works with a screen reader. [The G1 roadmap](../../docs/roadmap.md) asks people for both.
