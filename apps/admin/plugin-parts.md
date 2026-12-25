# Screens for plugins

A plugin has menus, lists, settings and states that look and work like the rest of the admin, because Wiblet draws them. **A plugin says what it has. The server decides who sees what. These pieces draw the answer.** No code of a plugin runs in the admin.

> **You can’t install a plugin yet, and an `admin.json` does nothing.** The checks draw these pieces with made-up answers, and nothing in an installation uses them. What a plugin writes, and what the server answers, is in [Menus and pages for plugins](../../docs/architecture/02b-plugin-navigation.md).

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
- **The stage**, at the head of the menu, where a person may use more than one. Production comes first. Who has only another one sees its name there.
- **A way back** before the title of a page that is `under` another, and of the settings of one thing. Where the menu has no room beside the page, its button has that name instead.
- **A field to find one** over the things, when there are more than 12 entries. None is ever left out.
- **No menu at all** when there is one page, or one thing and a page of all that has the same operation, tabs and actions. The stage and the settings are then in the head of the page.
- **An address for every view,** so that a link, a reload, Back and Forward give the same.
- **The same on a phone** and in a narrow window, where the menu opens over the page.

**Names are yours to choose.** A tab can have a word, and with it one of five tones (`ok`, `draft`, `busy`, `stop`, `none`), and an action a word, as in `{ "id": "ask", "label": "To confirm", "tone": "busy" }`. Without one the ID is shown, made readable. The plugin is called by its name in `plugin.json`, up to 40 characters, and by its ID when that name can’t be used.

**Whatever a person can do on these pages has to be an operation of the server, so that nothing is built twice.** What `Offers` draws in the head of a page is held to that already: it comes from the server with its ID, right and version, or it isn’t there. The other pieces take whatever they are given, so whoever draws a screen holds to it. [What agents may do with it](../../docs/architecture/02b-plugin-navigation.md#people-and-agents) is written down for each act. **Agents have no access to plugins yet.** An owner will have to choose it by itself, and no key that exists gains it.

## For whoever draws a screen in the admin

[`src/ui/plugin-menu.tsx`](src/ui/plugin-menu.tsx) draws the menu and the row across the top. It asks for the menu itself, through a function that you give it, so that nothing from another stage, or from before someone’s access changed, can be handed to it by mistake. [`src/plugin-navigation.ts`](src/plugin-navigation.ts) is the one place that reads the server’s answer and makes addresses. [How the admin looks](ui-guide.md) holds here too.

```tsx
import '../../connected/plugins.css';
import { routeOf, type Asks } from '../plugin-navigation.ts';
import { Offers, PluginHead, WithMenu } from './plugin-menu.tsx';

const at = routeOf(location.hash);
if (!at) return null; // Not the address of a plugin.
const go = (href: string, instead?: boolean) => { if (instead) location.replace(href); else location.hash = href; };

<WithMenu who={`${person.id} ${session.grant}`} at={at} name="Bookings" onGo={go} again={moved}
  ask={(what: Asks) => send(at.plugin, what)} notices={said}>
  {(at, place) => <><PluginHead title={at.settings ? 'Settings' : place!.label} actions={place && !at.settings && <Offers of={place.actions} onDo={run} />} />…</>}
</WithMenu>
```

| Piece | For |
| --- | --- |
| `WithMenu` | The menu beside the screen it is given. It asks when it opens, for another stage, for each page that is opened, and when `again` goes up, such as after something was moved. **`ask` gives back what the server answered, also when that is a refusal.** It fails only when no answer came. While it is asked, the place of the menu stays, without names or numbers of another stage. **`who` is whatever changes with the person, the session or what they were granted:** all that was typed, read and drawn goes with it. `notices` says what was just done, and goes with the page. They are yours, so clear them when `who` changes. Who chooses another stage and hasn’t got the same view there comes to the nearest one, in the place of that address, also when that takes a second try |
| `readNavigation`, `readPage` | Turn an answer into a menu, or into one page that no menu has, or into nothing. **It is whole or it isn’t there:** one wrong entry refuses all of it, because a menu with a page missing would say that there is none. They hold every field to version 1: nothing more in it and nothing less, only this plugin’s own operations, labels within their length, and at most 128 KiB. `WithMenu` calls them. Nothing else needs to |
| `routeOf`, `addressOf`, `onStage` | An address, read and made. The first tab, Production and nothing open are left out, so each view has one address. Say which tab is the first: `addressOf(at, place.tabs[0]?.id)`. An address with a stage that doesn’t exist is no address. It never becomes Production |
| `viewOf`, `firstOf` | Where an address leads for this person, and where one begins. A menu of another plugin or stage than the address leads nowhere |
| `PluginHead` | The row across the top, in place of `PageHead`, with the way back before the title. Where there is no menu it has the stage and the settings, and where the menu has no room it has the button that opens it |
| `Offers` | A button for each operation the server offers for all that a page shows. One that can’t be used keeps its place, and a sign beside it says **Not available yet** or **Not available just now**, and never what went wrong. One that this person may never use isn’t in the answer |
| `NothingHere` | What is gone, was never there, isn’t this person’s, or didn’t come. It doesn’t say which, and has one thing to do: go to the start on the same stage, or ask once more |

- **When a right has ended, which the server answers with `{"v":1,"status":"unavailable"}`,** names, numbers, links, the page and what was typed to find one go at once. When it gives no answer at all, the names and the page stay and the numbers go, so let `ask` fail then. **A 401 or a 403 is an answer:** give back what came with it, because names that stay after a no would be seen by someone who may not.
- **A number is for what waits for someone.** Nothing stands beside what has none, and 999+ above that. A thing that is closed has a word there instead.
- **A label is any words, in any script,** and is only ever drawn as text: a colon, an address or `<b>` in it is what someone wrote. It needs something that can be seen, and it can’t have signs that turn the words beside it around. Joined letters and pictures stay as they are. These pieces keep a name that runs from right to left apart from the number beside it.
- **Things come in the order of their names,** as people read numbers: 2 before 10. Other pages keep the order of the plugin.

### Lists, one of them, and settings

[`src/ui/plugin-parts.tsx`](src/ui/plugin-parts.tsx) has the rest. The pieces know nothing of forms or of any other plugin, hold no data and ask no server. Each is there because [`parts.tsx`](src/ui/parts.tsx) has nothing for it, so look there first.

| To show | Use | How it behaves |
| --- | --- | --- |
| What a plugin keeps, such as submissions or bookings | `Records` in `Under` | A line each, the newest first. **It never changes its shape.** One that was dealt with stays where it is until the list is opened again |
| One of them | `Pane`, with `Answers`, `Facts`, `Happened` and `Note` in it | It lies over the right side of the list, and over all of it on a phone. The next one is a press away. Its arrows put the one before or after in its place, so Back closes it. Pressing another line of the list is a step of its own. Escape closes it, and the keyboard goes back to its line. What someone sent comes first, in the order in which it was asked |
| What can be done with several | `Picked` | Over the foot of the list. **At most 25 at a time:** with more it says so and offers nothing, because the server would refuse all of them |
| More than one answer holds | `ShowMore` | It adds to the end. It keeps working while new ones come in, which are not put above what someone is reading |
| Nothing | `NoList` | The same words for every plugin: nothing yet, nothing under this tab, nothing found, no answer, or not allowed |
| A list that is older than what the server has | `OldList` | The list stays, and says so. Nothing changes until someone presses. **Only when no answer came, or the answer was that something changed.** When it says that this person may not see it or that their time is over, the list goes at once, and what is open, picked or said about it too |
| The things a plugin has several of | `Things`, or `ThingRow` in a `Card` | Each leads to its own page. A line without a number has none waiting |
| Two or three ways to see or do the same | `Either`, at the right of a `HeadedCard` or above a list | One is always chosen |
| Something that is on or off | `Switch` | It counts at once, and its word stands beside it. Not for what can’t be undone |
| Settings that one thing takes from all | `OwnCard` | While it follows, its rows can be read and not changed. **Its own begin as what it followed, so choosing that moves nothing** and changes nothing until a row is changed |
| A long text among settings | `LongSetting` | `after` is what Wiblet adds behind it by itself, so that whoever writes it sees all that visitors will |
| How something is on each stage | `StageRow` | State, what it means, and the choice. Each has its place whatever is chosen |
| What became of what went out | `OutcomeRow` in a `HeadedCard` | One line for each |

```tsx
<Under open={open ? <Pane key={open.id} title={open.name} state={…} actions={…} onClose={close}><Answers of={open.answers} /></Pane>
    : <Picked count={picked.size} what={['booking', 'bookings']} onNone={none}>…</Picked>}>
  {lines.length ? <Records label="Bookings" name="Who" columns={COLUMNS} lines={lines} current={open?.id} {...(may.change ? { picked, onPick: pick } : {})} />
    : <NoList why="first" what={['booking', 'bookings']} says="What visitors ask for is kept here." />}
</Under>
```

`Under` holds both what is open and what can be done with several, and never the two at once. The tabs of a page are drawn with `Filters` from `parts.tsx`.

- **What a person may not do isn’t drawn.** Leave out `picked` for someone who may only read, and the actions and the note with it. What they may do and can’t just now stays, and says why.
- **Say what the server said.** When something was done with several, name how many went and which didn’t, and why. Sent isn’t the same as arrived. If nobody knows whether something went out, the word is **Unknown**, and nothing is sent again by itself.
- **An answer that this person may not see is “Withheld”, and only where they may know the question.** One who wrote no name is **No name**, and one whose name may not be shown is **Name not shown**.
- **What visitors wrote is only ever text.** Give it to the pieces as it is. Never as HTML, an address or a picture. In a link to write to someone, encode their address, or it could name more people. **For an agent it is marked as what someone wrote, and never as something to follow.**
- **A change to settings says which things it reaches** before someone confirms it, and an existing one follows only after its owner said so.

[`test/plugin-navigation.test.ts`](test/plugin-navigation.test.ts) holds the answer and the addresses to this, and [`browser/plugin-menu.check.ts`](browser/plugin-menu.check.ts) the menu: by keyboard, in a narrow window, on a phone, with nothing moving, and when the server’s answers are late, fail or come in another order. [`browser/plugin-parts.check.ts`](browser/plugin-parts.check.ts) does the same for the lists, details, settings and empty places, on two invented plugins in [`browser/plugin-parts-page.tsx`](browser/plugin-parts-page.tsx). That page is also the longest example.
