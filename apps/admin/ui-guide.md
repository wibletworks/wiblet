# How the admin looks and behaves

Follow this for every screen in the admin. It puts [Admin and preview editing](../../docs/architecture/24-admin.md) into practice: where things go and what the words say. The site someone edits keeps its own design; nothing here reaches it.

**The site is the loud part. The admin is the quiet part around it.** One place to look, one thing to do next, and nothing that moves by itself.

## A screen

- **A desk and one sheet.** The sidebar lies on the desk. All of the work is on one sheet beside it. Don’t put a box inside a box: use space, or a single line.
- **One row across the top of the sheet.** Where you are and the title at the left, one word of state beside the title, actions at the right.
- **One filled button a screen**, `data-main`, last in that row. Others are outlined, `wb-button`, or quiet, `data-quiet`. A button names what it does: **Publish 3**, **Delete Visit**, never OK.
- **Lists use the whole width.** Reading and settings use one column of up to 720px.
- **The person’s work first.** What a screen is for comes before what it says about itself. Setup, history and technical detail come last, or behind **More**.

## Nothing shifts

**What is on screen stays where it is.** Saving, loading, a count, a picture arriving, something going wrong, someone else’s change: none of them may push anything. People press what they are looking at, and it must still be there.

| When | Do |
| --- | --- |
| Something may appear later | Keep its place from the start: the word of state, the sign beside a field, the end of a row |
| There is more to say | Put it above the page, where it covers and pushes nothing: a tip, a menu, a notice over the foot of the sheet, a small window |
| A list is being read | Keep the title, the filters and the sidebar. Show grey rows as tall as the real ones, only in place of the list |
| It is read again | Leave what is there until the new one has come |
| A button works | Keep its width, and ignore more presses until there is an answer |
| A number changes | Give it room for the longest. Figures have one width |
| A picture is on its way | Fix its box first. Never let the file decide its size |
| A name is very long | Let it take two lines at most, then cut it. A missing value has words, such as Not set |

Only a person’s own press may open something in place, and it moves only what is below it. Prefer a tip, a menu or a second pane even then.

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
- **Trouble sits beside its cause:** a small sign right after the field’s name, in a place that is always kept. Its words are in a tip that opens for a pointer, the keyboard and a tap, and they are read out with the field. The sign is the same for all of them, with one of three meanings. Say what is wrong, then what it stops.

  | Meaning | When | Example |
  | --- | --- | --- |
  | Caution | Something is missing or looks wrong, and the work is saved | Add a description for people who can’t see this picture. You can’t publish without it. |
  | Stop | What was entered wasn’t accepted. Say that first | Not saved. A web address starts with https:// |
  | Help | Nothing is wrong. What the field is for, where its name doesn’t say | Visitors see it under the dates. |

  It comes when the person leaves the field, never while they type, and goes as soon as it is right. What is missing already shows when the screen opens. One sign a field, the worst first.
- **A tip is easy to miss, so it is never the only place.** The same problems are counted, in words, on the entry’s row in a list, among the changes, and in the top row of its own screen, where pressing the count goes to the first. What stops publishing is written out where someone publishes.
- **A notice over the page** only when nobody can go on without deciding: two values for one field, access that has ended, no answer from the server.
- **What the server decides stays the server’s.** A caution explains a rule. It never stands in for checking it.

## Lists

- One line a thing: its name, quiet detail, then its state and time at the right. On a phone, two lines.
- Group by what someone would act on, such as what differs from the site, not by when it was made.
- **New** goes in the top row and opens a small window. It isn’t a form under the list.

## Fields

- Beside a page, a field’s name is at its left and its value at its right, without an outline until it is hovered or in use. Long text goes under its name.
- In settings, one row a choice: its name, what it does, its control.
- Something about the whole form, such as no answer from the server, has a line kept for it beside the button.
- On a phone, names go above their values, words in fields are 16px so that the phone doesn’t zoom, and what can be pressed is at least 44px high. A field’s sign is smaller, with room around it that counts as well.

## Colours, words and sizes

All colours are in the first rule of [`src/ui/admin.css`](src/ui/admin.css), once for Day and once for Ink, which follows the computer’s setting. Use their names and add none elsewhere.

| Names | For |
| --- | --- |
| `--desk` `--sheet` `--wash` `--raise` | What things lie on: the desk, the sheet, the field in use, a control |
| `--ink` `--ink-2` `--ink-3` | Words: the main ones, the ones beside them, the quietest |
| `--action` `--on-action` | The filled button, links, and the outline of what has the keyboard |
| `--ok` `--draft` `--stop` | State, always with a word. `--amber` is only for a dot beside one |
| `--rule` `--line` `--edge` | A line between things, a button’s outline, the outline of what you type in |

- Words have a contrast of at least 4.5 to 1 on whatever they lie on, and the outline of a field at least 3 to 1.
- Text is 13px, 12px where it is quiet, 14px in fields and titles. 24px is for the title of one entry. The serif is for the site’s name and that title.
- System fonts only. No font, picture, script or service from anywhere else, so the admin works without the internet.
- Movement is 120ms at most, and none for someone who asked their computer for less.

## Check a screen

`pnpm --filter @wiblet-internal/admin test` works out the contrast of the colours that words, fields and focus use, on everything they lie on, in both looks. It refuses a colour anywhere else, and anything fetched from outside: [`test/looks.test.ts`](test/looks.test.ts).

For each new screen, [in a browser](README.md#check-it-in-a-browser):

1. Do all of it with the keyboard. You can always see where you are, and closing something gives the keyboard back to what opened it.
2. Look at it at 1280px, 390px and 320px, and at 200% zoom, in Day and Ink. Nothing goes past the side, and no words are covered.
3. Go through its five versions, and as someone who may only look. Watch that nothing moves.
4. Read only the words, without colours, signs and pictures. It still makes sense.

None of this shows that someone new understands the screen, or that it works with a screen reader. [The G1 roadmap](../../docs/roadmap.md) asks people for both.
