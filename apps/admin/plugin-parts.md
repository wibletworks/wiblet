# Screens for plugins

A plugin has menus, lists, settings and states that look and work like the rest of the admin, because Wiblet draws them. **A plugin says what it has. The server decides who sees what. These pieces draw the answer.** No code of a plugin runs in the admin.

> Nothing in an installation uses this yet. The checks draw it with made-up answers. What a plugin writes, and what the server answers, is in [Menus and pages for plugins](../../docs/architecture/02b-plugin-navigation.md).

## For whoever writes a plugin

You write one file, `admin.json`, beside `plugin.json`. It names pages, the right and the operation behind each, and a menu. You don’t write addresses, HTML, styles or scripts, and you can’t choose colours, sizes or places.

**A small one** has one page. It gets a place in the sidebar and no menu:

```json
{
  "version": 1, "icon": "entries", "place": "visitors",
  "pages": { "all": { "title": "Guestbook", "right": "read", "read": "read" } }
}
```

**A larger one** has several of something, such as forms or calendars. It writes one page for all of them together and one page that stands for each. The menu then has every one that a person may read, by name:

```json
{
  "version": 1, "icon": "calendar", "place": "visitors",
  "things": { "calendar": { "one": "calendar", "many": "Calendars" } },
  "pages": {
    "all": { "title": "All bookings", "right": "read", "read": "read", "count": ["ask"], "tabs": ["ask", "coming", "past"] },
    "one": { "each": "calendar", "right": "read", "read": "read", "count": ["ask"], "tabs": ["ask", "coming", "past"] }
  },
  "menu": [ { "pages": ["all"] }, { "label": "Calendars", "pages": ["one"] } ]
}
```

What you get without asking:

- **Settings**, last in the menu, for whoever may change them, and a page of settings for each thing.
- **The stage**, at the head of the menu, where a person may use more than one. Production comes first.
- **A field to find one** when there are more than 12 entries. None is ever left out.
- **No menu at all** when there is one page and one thing. The stage and the settings are then in the head of the page.
- **An address for every view,** so that a link, a reload, Back and Forward give the same.
- **The same on a phone** and in a narrow window, where the menu opens over the page.

**Names are yours to choose.** A tab can have a word and one of five tones, and an action a word, as in `{ "id": "ask", "label": "To confirm", "tone": "busy" }`. Without one the ID is shown, made readable. The plugin is called by its name in `plugin.json`, up to 40 characters.

**Whatever a person can do on these pages is an operation, and an agent with the right key uses the same one.** A page can’t offer anything else, so there is nothing to build twice. Say what each operation needs, and the server holds people and agents to it.

## For whoever draws a screen in the admin

[`src/plugin-navigation.ts`](src/plugin-navigation.ts) is the one place that reads the server’s answer and makes addresses. [`src/ui/plugin-menu.tsx`](src/ui/plugin-menu.tsx) draws the menu and the row across the top. Neither asks a server or keeps anything. [How the admin looks](ui-guide.md) holds here too.

```tsx
const at = routeOf(location.hash);                       // null when the address isn’t one of a plugin
const nav = readNavigation(answer, { plugin: at.plugin, stage: at.stage }); // null when it isn’t as agreed
const go = (href, instead) => { if (instead) location.replace(href); else location.hash = href; };

<WithMenu who={`${person.id} ${session.grant}`} nav={nav} at={at} name="Bookings" onGo={go} onAgain={ask}>
  {(at, place) => <><PluginHead title={place?.label ?? 'Settings'} actions={place && <Offers of={place.actions} onDo={run} />} />…</>}
</WithMenu>
```

| Piece | For |
| --- | --- |
| `readNavigation` | Turns the answer into a menu, or into nothing. **It is whole or it isn’t there:** one wrong entry refuses all of it, because a menu with a page missing would say that there is none. It holds every field to version 1: nothing more in it and nothing less, only this plugin’s own operations, labels within their length, and at most 128 KiB |
| `routeOf`, `addressOf`, `onStage` | An address, read and made. The first tab, Production and nothing open are left out, so each view has one address. An address with a stage that doesn’t exist is no address. It never becomes Production |
| `viewOf`, `firstOf` | Where an address leads for this person, and where one begins. A menu of another plugin or stage than the address leads nowhere |
| `WithMenu` | The menu beside the screen it is given. While the server is asked (`nav` is undefined) the place of the menu stays, without names or numbers. A menu that isn’t the one of the address counts as none yet. **`who` is whatever changes with the person, the session or what they were granted:** what was typed and remembered goes with it. Who chooses another stage and hasn’t got the same view there comes to the nearest one, in the place of that address |
| `PluginHead` | The row across the top, in place of `PageHead`. Where there is no menu it has the stage and the settings, and where the menu has no room it has the button that opens it |
| `Offers` | A button for each operation the server offers for all that a page shows. One that can’t be used keeps its place and says **Not available yet** or **Not available just now**, and never what went wrong. One that this person may never use isn’t in the answer |
| `NothingHere` | What is gone, was never there, isn’t this person’s, or didn’t come. It doesn’t say which, and has one thing to do: go to the start on the same stage, or ask once more |

- **When a right ends, or can’t be told, give `null`.** Names, numbers, links and what was typed to find one then go at once. When only the numbers couldn’t be read again, leave them out and keep the names.
- **A number is for what waits for someone.** Nothing stands beside what has none, and 999+ above that. A thing that is closed has a word there instead.
- **A label is any words, in any script,** and is only ever drawn as text: a colon, an address or `<b>` in it is what someone wrote. It needs something that can be seen, and it can’t have signs that turn the words beside it around. Joined letters and pictures stay as they are. These pieces keep a name that runs from right to left apart from the number beside it.
- **Things come in the order of their names,** as people read numbers: 2 before 10. Other pages keep the order of the plugin.

[`test/plugin-navigation.test.ts`](test/plugin-navigation.test.ts) holds the answer and the addresses to this, and [`browser/plugin-menu.check.ts`](browser/plugin-menu.check.ts) the menu: by keyboard, in a narrow window, on a phone, and with nothing moving.
