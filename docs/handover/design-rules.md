# How the admin looks and behaves

The rules that every screen of the admin was built by, agreed with the owner on 24 and 25/12/2026. [The guide to its parts](../../apps/admin/ui-guide.md) has each part and how to use it, and is right where the two differ. The words in `code` are parts in `apps/admin/src/ui/parts.tsx`, or classes in `admin.css`. Don't add colours, sizes or a stylesheet of your own.

## Nothing shifts (the owner's general rule)

What is on screen stays where it is. Saving, loading, a count, a picture arriving, an error, someone else's change: none may push anything.
- **May appear later?** Keep its place from the start (state word, field sign, end of a row).
- **More to say?** Put it above the page: a tip, `More`, `Dialog`, or a `Notice` over the foot of the sheet. No strips that push the page down, and no detail that opens because a field got focus.
- **Loading:** keep title, filters and sidebar. `Waiting` rows, as tall as the real ones, only in place of the list, and only after half a second. Reading again keeps the old rows until the new ones come. Never say "empty" before the server has.
- **Buttons:** `Words` keeps the width between Save and Saving…. Ignore more presses until there is an answer.
- **Counts:** room for the longest. **Pictures:** fix the box first. **Long names:** two lines, then cut. Missing value: words such as Not set.
- **Test it:** `moved(page, step)` from `apps/admin/browser/still.ts` returns what moved while a step ran. Assert `[]` for each step of a screen: save, fail, load, count, picture, tip, menu.

## Five versions of every screen

Loading, empty, failed, too much, full.
- **Empty** is three messages: nothing yet (what goes here, first step), nothing found (what was looked for, a way to clear it), nothing left (say so).
- **Failed:** only the part that failed says so, in plain words, with Try again. Everything else keeps working. Keep every word someone typed.
- **Small choices** (a tick, an order) show as done at once and go back with a reason if refused. Not for publishing or deleting.
- None, one and many have their own words.

## Screen

- Sidebar on the desk colour, everything else on one sheet. No box inside a box.
- Top row of the sheet (`PageHead`): crumb and h1 on the left, one state word beside the title, actions on the right.
- One filled button a screen (`data-main`), always at the right end of that row. The others are outlined or quiet.
- Long reading and settings screens: one column, up to 720 px (`wb-col`). Lists use the full width.

## Sidebar (site manager)

Home, Changes (with a count) · Content: Pages, then each collection by its plural, Media · Site: Menus, Design, Releases · at the bottom Settings and the person.
- Collections, not their entries. Entries belong to the list.
- Settings has a sidebar of its own, starting with "Back to the site": General, People, Agents, Collections and fields, Installation.
- Wiblet's small mark once, at the top, above the site's name.
- Each item: icon, text label, optional count. [Which icon means what](../../apps/admin/ui-guide.md#icons-and-drawings). `aria-current="page"` marks the place. Hide what someone may not use.

## State and notices (editing, publishing)

- One word beside the title: Saving, Saved, Not saved. It changes in place and moves nothing. Same slot on every screen that saves.
- Undo and review for one field go in its `More` menu, not in a panel that opens under the field. Help is a `Caution` with `tone="help"`.
- A `Notice` over the foot of the sheet only when a person must decide (two values, access lost, no answer). Never a bar that pushes the page.
- Status is a word with a dot that repeats it (`Status`): Published, Changed, Not on the site, Needs a description.

## Lists

- `Rows` and `Row`: one line, 44 px, title in medium weight, quiet detail after it, status and time at the right end. On a phone two lines, 60 px.
- Group by what differs from the live site: Changed since publishing, then On the site. Filters are a row of words under the title.
- New goes in the top row, not in a form under the list.
- Empty (`Empty`): a drawing for what would be here (`spot`), what this is for in one sentence, and one button. Where it fills the page (`whole`), one of the six workers stands there instead. Trouble has neither.

## Changes and publishing

- One row an entry, ticked, opened only on request to show On the site beside Yours. What can't go says why on its row, with the fix beside it.
- The main button says how many: Publish 3. For someone who can't publish alone: Send 3 for approval.

## Forms

- Beside a page: label left (104 px), value right, no outline until hover or focus. Long text goes under its label.
- Settings: `Card` with one `SettingRow` a choice: name, its effect underneath, the control at the right.
- On a phone labels go on top, text is 16 px and targets are 44 px.

## Dialogs and menus

- `Dialog` only for something that can't be undone or needs a few fields to begin. Its button names the act ("Delete Visit"), never OK.
- `More` for the rest of an item's actions. Reordering always has Up and Down as well as dragging.

## Design and Media screens

- Settings at the left, the real page at the right. Pictures: a grid, with one picture's details beside it.

## Always

- Text contrast 4.5 to 1 and control outlines 3 to 1 in both Day and Ink, visible focus, 390 px and 200% zoom without sideways scrolling. No outside font, script or service, and no new package.

## The screens

[The design of a site's own parts](../architecture/01b-site-parts.md) says why.

- **Home:** first what is ready to publish, beside a small picture of the live site. Then Needs you, one row each with its fix. Then where they left off.
- **Pages:** `Rows` in address order, a child page indented under its parent. Title, address in quiet text, template and status at the right. A page whose words are in the site's code says "In the site's code" as its status, and opens to look at.
- **One page:** the editor, exactly as for an entry. Its template is the first field, with Change beside it.
- **New page:** a `Dialog` with three things: template (a radio list, each with its line of help), title, address filled from the title.
- **Change template:** the page both ways, side by side (one above the other on a phone). Under them three short lists: Kept, Not shown but kept in the draft, Still needed. The button is "Use Words".
- **Menus:** one `Card` a menu. Each item a row with a grip, its label, where it goes, and Up, Down and More.
- **Site details:** `Card` with `SettingRow`s, saved as you type, state beside the title.
- **Design:** settings at the left, the real page at the right. A colour is a swatch, its value and a plain sentence if text on it is hard to read.
- **Media:** a grid, newest first, with an order to choose. One picture's details open beside it, from below on a phone. Filters: All, No description, Not used. Search also finds one by what uses it.
- **People:** one row a person: name, address, what they may do in words. Taking access away is in its own card at the end.
- **Your account:** in Settings, first, under the person's name. Name, password, where they are signed in.
- **Settings:** has no page of its own. It opens on the first item someone may use.
- In the sidebar, Site details goes under Site, above Design.

## Trouble beside a field

The owner: an icon beside it, not a box, with a tooltip, so nothing shifts.
`<Caution id about tone>words or nothing</Caution>` from parts.tsx, right after the field's name and outside the `<label>`. Always render it, so it keeps its 24 px. Add its `id` to the control's `aria-describedby` while it has words.
- `caution` (amber): missing or odd, and saved. Say what is missing and what it stops: "Add a description for people who can't see this picture. You can't publish without it."
- `stop` (red): not accepted, said first: "Not saved. A web address starts with https://"
- `help` (quiet question mark): what the field is for.
- **The field gets an outline in the sign's colour by itself** (the owner's wish), as long as the control's `aria-describedby` holds the sign's `id`. It takes no room. While someone is in the field it looks like any other field in use. `aria-invalid="true"` gets the red one too.
- The tip opens on hover, keyboard focus and tap, closes with Escape, and is read out with the field. That is all built in.
- It comes when the person leaves the field, never while they type, and goes as soon as it is right. What is missing already shows on opening.
- One sign a field, the worst first.
- A tip is easy to miss, so the same problems are counted in words in the top row ("2 things to fix", goes to the first), on the entry's row in a list and on its row in Changes, and written out where someone publishes.

## Pieces added after the first version

- `Notices` once a screen, as the last child of `<main>`, with each `Notice` inside. `choice={{ label, of: [{ value, does, onSelect }] }}` for two values of one field.
- `More` with `about`: a quiet line at the top. As the last child of a `.wb-cell` it gets a kept place at the end of the row (or of the name's line), and shows when the field is current, hovered or has focus. No class needed. The keyboard goes field, More, next field.
- `Caution` in a `.wb-cell` goes in its `<header>`, right after the name.
- `Said` for a form's own message, above its button. `Words` for a button that changes while it works.

## Added with the lists, Structure and Agents

- `ListScreen` in connected/entry-list.tsx is a whole list screen: rows, reading, can't be read, nothing yet. Pages can use it.
- `Notices` takes `done` and `onClose` for "Visit is now called Come and see". `Notices` scrolls by itself when a notice is long, and the editor keeps room at the foot of its fields while one is showing.
- `More` with `word` opens from a word in a sentence ("2 more").
- `Dialog` keeps its top where it is. Keep what was typed in it in state, so that closing the window loses nothing. If the answer was unclear when it closed, say so in `Notices`.
- `moved(page, act)` from apps/admin/browser/still.ts returns what moved on screen. Use it in the browser check of every screen: `assert.deepEqual(await moved(page, act), [])`.
- What comes later gets its room from the start: a line, a fixed height, or a place over the foot.
