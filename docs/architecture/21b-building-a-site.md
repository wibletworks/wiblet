# 21b · Building a site: what gets in the way

Findings and one round of work, 25/12/2026. The owner put it before plugins. It takes a few things from [21a](21a-developer-cli.md) and [15](15-sdk-library.md), which describe far more.

## How it was tried

On Linux with Node 24, without a Mac or a browser. Both sites and everyone in them are invented.

- **A seed swap,** built by the author of this page and then broken in 27 ways.
- **A repair café,** built by an agent that had never seen Wiblet and had only the guides. It read about 13,000 words of them and 3,100 of example code before its first `check`, which passed. Then it made six mistakes on purpose. `check` caught none of them properly.

## What got in the way

| | Found | What becomes of it |
| --- | --- | --- |
| 1 | **`check` said “is sound” while words went missing:** a misspelt field, a field that no page shows, a text that can’t be pressed or isn’t made safe | **Built.** [Worth a look](../../projects/gallery/README.md#worth-a-look) |
| 2 | **Most of a template wasn’t about the site.** About 100 of the café’s 148 lines were what every site needs, copied by hand | [React](25-technology-stack.md#25a--website-authoring-decision), which brings most of it, and Wiblet the rest |
| 3 | **There is no place to start.** The guide says to copy an example that has no editable pages, and the other’s guide sends you back | **Built.** [`starter/site`](../../starter/site/README.md), and [one guide](../react-pages.md) from it to a site that is in use. Since then also [`starter/blank`](../../starter/blank/docs/README.md), with all that writing pages takes |
| 4 | The same ID in four or five places | **Built.** [Fields in the page’s code](01c-fields-in-code.md) |
| 5 | Some mistakes have no line. “Leads to no field” doesn’t say which word | Its own words and line for each |
| 6 | **A private site’s folder could be committed by accident** | **Built.** [Git leaves it alone](../setup.md#import-a-site) |
| 7 | You can’t see a page as an editor does without an installation, nor your own “Page not found” | **Built.** The preview’s bar has both, and an address that isn’t there shows the site’s own page |
| 8 | An editor completes no field and marks no misspelt one | **Built.** `check` and `preview` write the types of an entry’s fields from `wiblet.json`, and a developer may explicitly run full TypeScript on a trusted local project only. Ordinary checks do not run it, as it can follow files outside the project. Fields of a page are written where they are used, so there is no name to get wrong |

**What worked and stays:** messages about `wiblet.json` and the fixtures, a broken import, a syntax error, and the preview a quarter of a second after a save.

## Choices

- **Finding a silent mistake never stops a site that works.** It is told, and an import or an update goes on. Otherwise a site that is on someone’s computer could no longer be updated.
- **This repository adds no folder to `projects/`.** Git writes over a file it ignores without asking, so a later version could replace someone’s site of the same name. The starter lives in `starter/`, and is copied.
- **The starter brings its own instructions for a coding agent.** In `projects/`, an agent reads the rules for working on Wiblet itself.
- **Nothing here names the [Bridge](07-bridge.md)** to a site’s developer, as [the owner decided](../decisions/direction.md#the-bridge-runs-the-published-site--25122026).

## Not in this round

Plugins and a kit for them. `wiblet init`, `inspect` and the rest of 21a: nobody missed them. Machine-readable output: the agent worked from the words. Published packages and a licence are the owner’s decision. Since 25/12/2026 there are both, for [a site project of its own](../site-project.md), and the owner has said yes to publishing them.

## Shown when

1. The repair café is built again by another agent that hasn’t seen Wiblet, with the same instructions. Compared: words read, lines about Wiblet, and the six mistakes. **Done, 25/12/2026:**

| | Before | After |
| --- | --- | --- |
| Words read before the first `check` | 16,100 | 5,700 |
| Lines that aren’t about the site | about 100 of 148 | about 50 of 149, mostly styles and the layout |
| Six deliberate mistakes that `check` names, with a line | none | five. The sixth, a menu to a page that isn’t in the list, stopped at the menu’s line and now says to add the page |

It found eleven more things, and an independent review as many. Those that lose words without a sign are mended. Left: a message such as “No who mended it yet” reads badly for some labels.

2. A site is made from the starter, imported, edited, published and updated: [`starter-site.test.ts`](../../apps/server/test/starter-site.test.ts). **Done,** with Wiblet run by Node. In Docker, `check` was tried on it without a network and with the folder read-only, and import wasn’t.

**Not shown by that:** a Mac, Windows, a person new to it, or an editor’s own completion.
