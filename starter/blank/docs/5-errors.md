# 5 · When something is wrong

`npm run check` and the preview say the same things, each with its file, its line and **To fix it**. Mend the first one first: it often takes others with it. Below are those that people meet most, with why.

## It stops at these

| It says | Why, and what to write |
| --- | --- |
| useState needs a script in the visitor’s browser | A page is drawn once and has no script. The same goes for `useEffect` and the others. For something that opens and closes, use `<details>` |
| `<button>` has onClick, which needs a script | The same. Make it a link, or take it out |
| This file says “use client” | Take the line out, and what needs a script with it |
| clsx isn’t a file of this project | A page can’t use a package from npm. Copy what you need into the project |
| There is no ./hom beside template/pages/home.tsx | The path in an `import` is wrong. It is seen from the file that it stands in |
| panel is in a component that isn’t always drawn | A field is asked for in a component that is only drawn sometimes. Ask for it at the top of the page’s own component, and hand it down |
| lead is read while the template loads | A field’s `value` or `filled` is used outside a component. Move it inside |
| lead.toUpperCase is not a function | A field isn’t a string. `lead.value?.toUpperCase()` to decide something, `{lead.as(words => words.toUpperCase())}` to print it |
| lead starts as two different things on one page | The same ID is used twice with other words. Give one another ID, or write what it starts with once |
| lead is a field of two kinds | The same ID is a `text` here and a `longText` there. Give one another ID |
| `<p>` holds a date, which React can’t draw | Turn it into words first, with `Intl.DateTimeFormat` |
| The style of `<p>` is written as words | `style={{ color: 'red' }}`, as in any React |
| Styles can’t bring another file | There is an `@import` or a `url(…)` in a style sheet. [Import the file in your code](2-pages.md#styles) |
| CSS modules aren’t there | Name the file `.css`, and [print it in the layout](2-pages.md#styles) |
| / links to /visti, which isn’t a page | Correct the link, or add the page to the list in `template/site.tsx` |
| / has a script, a frame or a `<base>` | Take it out. A film is [a field](2-pages.md#films-and-files). Link to a map |
| There is a page for each entry, under /events, and wiblet.json says nothing of what an entry is | `entryPages` doesn’t say which collection it is of: `entryPages('/events', Event, { of: events })` |
| about stands for two things | Two collections have the same ID for a field, or a field of an entry has the ID of a collection. [Which can be the same](3-fields.md#ids) |
| lead is something else on this site already | A field of a page, of `details` or of `design` has the ID of a field of an entry, or of a collection. Give one another ID. [Which can be the same](3-fields.md#ids) |
| lostHeading is a field of pages, and this isn’t on one | “Page not found” and the layout have no fields of their own. Use `details.text(…)` |
| / isn’t the same page for an editor and for visitors | Something in it follows chance or the clock, such as `Math.random()`. Take that out |
| The manifest can’t have “colour” | There is a key in `wiblet.json` that Wiblet doesn’t know. Take it out |

## Worth a look

These stop nothing, and are probably a mistake.

| It says | Why, and what to write |
| --- | --- |
| /logo.png is a picture on /, and nothing is at that address | There is no `public` folder. [Import the picture](2-pages.md#pictures) |
| / has a picture from another site | Visitors wouldn’t see it. Copy the file into the project and import it |
| / has a form, and sending it does nothing | Give an address to write to, with a `mailto:` link |
| Nobody can press Lead (lead) on / to change it | It is printed from `` `${lead}` `` or `lead.value`. Print the field itself, `{lead}`, or use `as` |
| No page shows Motto (motto) | A field of `details` or `design` that is asked for and never drawn. Print it, or take it out. If it only decides something, such as from which day events are listed, say `on purpose` in a comment on the line above |
| lead is asked for, and nothing is drawn or decided with it | It is compared as it is, or forgotten. Write `lead.value === 'x'`, or take it out |
| A list of entries is on a page, and wiblet.json says nothing of what an entry is | `useEntries()` doesn’t say of which collection: `useEntries(events)` |

## TypeScript finds this

A wrong type, such as `<p tabIndex="no">`, is told with its line. It stops no import, so the site is still “sound” and the check ends well. Mend it all the same: it is a mistake, or the editor and the check no longer help you with the next one.

## It doesn’t start

| It says | What to do |
| --- | --- |
| `404`, from `npm install`, with `wiblet-` and a version | The release that `package.json` names isn’t published. **Leave the address, and never take `wiblet` from npm:** that name isn’t Wiblet’s. Is there a Wiblet on this computer? Then have it [make the folder](1-start.md#if-wiblet-made-the-folder), or clone your site into its `projects/`. An agent asks before it does that. If there is no Wiblet, it stops and tells the person |
| This site has an ID already, from `npm run name` | It has its name. Change `"name"` in `wiblet.json` instead, and leave the ID once the site is in a Wiblet |
| Wiblet needs Node 22.15 or newer | Install a newer [Node](https://nodejs.org) |
| `wiblet: command not found` | Run `npm install` in this folder, and then `npm run check`, as `wiblet` alone isn’t found. **Never `npx wiblet` before that, or `npm install wiblet` in another folder:** that would fetch whatever someone else has put on npm under that name |
| address already in use | Another program has the port. Put another one before the command: `PREVIEW_PORT=4400` for that of a Wiblet, and `PORT=4400` for `npm run dev` |
| wrong-host. The preview is at http://127.0.0.1 … | Open the address as it was printed, and not with `localhost` |
| The project has no ID yet | Run `npm run check` once, which writes one. In `projects/` of a Wiblet nothing does: settle what the site is called, and write the line that the message gives into `wiblet.json`. Commit that file |
| This project was made with Wiblet 0.3, and this is 0.2 | The Wiblet that takes the site is older than the project, or newer. It goes on. If something isn’t known there, bring that Wiblet up to date |

## Nothing complains, and it still looks wrong

- **The words round an empty field show.** `notice && …` is always true. Write `notice.filled && …`.
- **Your new words don’t show in Wiblet.** What a field starts with is only for a new site. Change the words in Wiblet.
- **A date or a count stands still.** Pages are drawn when someone publishes. Nothing on them can follow the clock. [What to do for events](4-collections.md#what-is-coming-up).
- **A link says `tel:undefined` for an editor.** `phone.filled` is always true for them. Write `phone.value ?? ''` in an address.
- **A picture lies over the page.** Someone zoomed in on it. [Put it in a frame](2-pages.md#pictures).
- **How it looks, and whether everyone can use it,** no check can tell. Look at each page at the width of a phone, go through it with the Tab key, and look at it before anything is written.

Next: [Into Wiblet](6-into-wiblet.md).
