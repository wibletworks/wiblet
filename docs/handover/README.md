# Handover · Start here

For whoever picks up Wiblet next, a person or an agent, with no memory of what came before. **State as of the evening of 25/12/2026.** Git is right wherever it differs from this page: fetch, then check.

**In one paragraph.** Wiblet is a code-first CMS that people host themselves. A site is code in `projects/<site>`; the words, pictures and collections in it are edited in the admin, reviewed, frozen and published. G1 (editing and publishing) and G2 (Development, Test site, Production) are built and on `main`, and wait for sessions with people. G3 (the Bridge, plugins, forms) is under way. One big update is half merged: finish it, try it whole, then hand it to the owner.

## Read in this order

1. This page.
2. [AGENTS.md](../../AGENTS.md) and [CONTRIBUTING.md](../../CONTRIBUTING.md): the rules for commits, reviews and docs.
3. The note of the piece you take, in the table below.
4. [How the admin looks and behaves](design-rules.md), if you touch a screen.
5. [The roadmap](../roadmap.md), [the decisions](../decisions/direction.md) and the design page that the note names. [The specification](../specification.md) is the target, not a list of what exists.

## Where everything is

| Folder | What it is |
| --- | --- |
| `apps/server` | The server: sign-in, content, releases, agents over MCP, and the `wiblet` command |
| `apps/admin` | The admin, in React |
| `apps/site` | Builds and serves a site’s fixed copies |
| `apps/bridge`, `internal/bridge` | The live side of a published site, with a database of its own |
| `apps/intake` | Keeps what a visitor was told was received while the admin is away |
| `internal/persistence`, `publishing`, `files` | Storage, releases and large files |
| `projects/gallery`, `projects/quarry-steps` | Invented example sites |
| `docs/architecture` | Designs. `01a` to `01c` content, `02a` plugins, `07a` to `07d` the Bridge and G3, `08a` stages, `21b` building a site, `24a` to `24c` the admin |
| `docs/evidence` | What has been shown for each gate, and what hasn’t |

## The big update

**On `main` already:** fields written in a page’s code (73), the Collections and fields page (75), full screen fields (70), agents for the whole site (79), a finder for silent mistakes (82), the Bridge’s live side (78), the server’s wall around a site’s code (84), Put away (85), a store for large files (86), the AGPL-3.0 licence (81), a link to Wiblet’s source in the admin (89), the references and the guide for coding agents (92).

Pages for any collection (88) and this handover (95) are in too. 96 waits only for green checks: it was reviewed twice, and 88, which it needed, is in.

**Still open.** [How far each one is](status.md), with its commit, its checks and what fails, is newer than this table.

| Pull request and branch | What it is | Goes in | Note |
| --- | --- | --- | --- |
| 93 `build/make-what-code-asks-for` | One button makes the collections and fields the code asks for | When green | [Fields and collections](fields-and-collections.md) |
| 95 `docs/handover` | This handover, the setup guide corrected, and a guide to changing a site in use | When green | [The guides](docs.md) |
| 96 `build/big-releases` | A whole import goes out in one copy, and a refused copy says which limit it met | After 88, stacked on it. Its mended points want a second look | [Put away and releases](put-away-and-releases.md) |
| 80 `build/svg-in-media` | SVG pictures | Not yet. Its last review found four kinds of small file that can make a browser very slow, which are being mended. Then one more look | [Media](media.md) |
| 91 `build/bridge-visits` | What a visitor sends is taken exactly once | When green | [G3](g3.md) |
| 83 `build/react-pages` | Pages in React, a starter, React collections. Reviewed | When it is joined with `main` and green | [Site building](site-building.md) |
| 94 `build/check-gaps` | Eight faults in the project check. Not reviewed yet | After 83, whose commits it has | [Site building](site-building.md) |
| 87 `build/page-frame` | A wall around a site’s own code in the browser | When reviewed, green and joined: it conflicts with `main` | [G3](g3.md) |
| 97 `build/documents` | Documents in Media, and large files in releases. Finished | After 80, whose commits it has, and 91. Then a fresh review | [Media](media.md) |
| 98 `build/page-documents` | A document or a film on a page. Unfinished, and tests fail | After 97 | [Media](media.md) |
| 99 `build/bridge-secrets` | Keys and passwords for plugins, sealed for one stage. Unfinished | After 91 and 87, a second review, and its screen | [G3](g3.md) |

**Then, in this order:**

1. The Bridge set up in the background, secrets, and the rest of G3 up to forms: [G3](g3.md).
2. Documents, films and what follows them: [Media](media.md).
3. The guides held against what was built, and tried again by new agents: [The guides](docs.md).
4. **Try the whole update** from an older installation that has content, people and releases: back up, update, convert a page, edit, publish through the three stages, undo. Connect a real AI model as an agent, which nobody has done yet. Fix what that shows.
5. **Tell the owner once,** with a fresh prompt for their Mac. See [the last message](#the-last-message).

The rest of G3 follows: installing plugins with limits, a kit for plugin authors, bookings with website accounts. Then G4, a rehearsal with a first site, and G5, cutover. Neither has been started.

**Leave these branches alone:** every `walk/…` is a throwaway trial. `docs/site-reference` and `fix/agent-words` are older copies of 92 (merged), and `docs/setup-guide` of 95. The `build/g1…` and `build/g2-…` branches, and any other with a merged pull request, are in `main` already, some with other commit IDs. `build/starter` is the same as `build/react-pages`. `build/put-away-with-wall` and `build/pages-with-site-code-wall` were joins made for testing.

## What the owner has decided

Quoted words are the owner’s own. Don’t reopen these without asking.

**How to work**
- Working software before polish. Make the engineering calls yourself, and merge after an independent review and green checks.
- **Ask first** about putting anything on the web (the docs site too), spending, the licence, and major changes to the product or its architecture.
- Never put the owner’s own site, its name or its content in this repository. It is public.
- Documentation comes with every change. “I want a user or their agent to have all the tools they need to build on this platform in the documentation.”

**The admin**
- “As a general rule of thumb I always want to avoid shifting in the admin UI.” A problem is an icon beside the field with a tip, not a box that pushes things. The design follows apps such as Linear.
- The sidebar says Media, not Pictures. A collection’s page has its settings and a table of its entries.
- Templates stay in code. There is no page builder.

**Building a site**
- A field is written once, in the page’s code, “and have Wiblet detect it”. Nobody declares it again.
- Sites are written in React with TypeScript. Any collection can have pages of its own.
- The developer builds a site “as normal, without any knowledge of the bridge”; the compiler fits it to the Bridge.

**The Bridge and plugins**
- Every published site runs on the Bridge: “any IO stuff goes through the bridge, and the bridge is like the runtime for the site”. A simple installation has the admin with its server, and the Bridge, which serves the site as well. Larger ones may put the front end at an edge.
- “The user shouldn’t really need to config the bridge, it should be more of a background thing that’s put together when the site is compiled.” So: **no Bridge setup and no Bridge screen on a normal installation.** Only choices about the site show, such as keys and who reads entries, and faults come in plain words.
- Development runs everything too. Each plugin key is separate by default, the same as Production, or off. Databases are always separate. The test site has its own database and secrets, and catches email.
- A plugin’s own code runs inside `quickjs-emscripten`. Forms is the first plugin, bookings with website accounts the second.
- Forms: owners and people they pick read entries. Kept for a year after being handled, two if not. A line about privacy. No files.

**Agents**
- They read, change and add drafts within a reach that an owner sets, behind the same checks as people. Only people approve and publish.

## Not decided, or not told

Raise these when they matter.

- Long text is plain, with no links or bold. Rich text would be a piece of its own.
- A site can’t grow far past 800 pages. Mending it means that each imported site approves a new page design once.
- An owner who shares a live key with Development later has to type it again.
- Whether a site’s owner may open what a colleague creates.
- The sessions with people for G1 and G2 are still owed: a new editor, a new developer, someone who uses a screen reader every day. The owner knows, so don’t keep asking. Scripts are in [the evidence](../evidence/g1a/README.md).

## Known gaps

- Never tried: Safari, Firefox, a real phone, a screen reader, a real WordPress export, a real AI model through MCP.
- Tested on Linux. The owner runs it on a Mac with OrbStack, and each update there has shown something Linux didn’t.
- `pnpm typecheck` doesn’t cover `apps/admin`, because React’s types aren’t installed.
- The admin has no Help link, because the docs aren’t on the web.
- On a phone, the edit bubble in the full screen preview can cover the last lines of a page.

## How to work on it

- **One branch for each outcome,** from today’s `main`, with small commits that carry their tests and docs.
- **Before a merge:** a review by someone who didn’t write it, a join with today’s `main`, and the whole GitHub run green, about 20 minutes. GitHub enforces only **Documentation per commit**. The rest is on you. Merge one at a time where files overlap.
- **Several agents at once:** give each file one writer. These are the busy ones: `contracts.ts`, `shapes.ts`, `project.ts`, `update.ts`, `content.ts`, `compose.yaml`, `Dockerfile`, `prepare.ts` and `structure-forms.tsx`.
- **Checks:** [the commands and what they need](../../CONTRIBUTING.md#run-the-checks). A few measure time and can fail on a busy computer: read the failure before you run it again.
- **Only people pass a person’s check.** Never mark one from an automated run.
- **Keep out of Git** the logins, state, tokens, pictures and private test output that runs leave behind.
- **Stop** on lost data, a silent overwrite, a right that doesn’t hold, or a draft that leaks. Keep a way to repeat it before you go on.

## The last message

The owner is waiting for one message when everything is done, not one for each piece. It carries a prompt for the coding agent on their Mac that:

1. **Backs up first:** stops Wiblet, copies **every** `wiblet_` volume (the Bridge added several), `.env` and the project’s folder, tags the current images `:before`, and notes the commit.
2. **Updates:** `git pull --ff-only`, `docker compose build`, `docker compose up -d`.
3. **Converts the site page by page** with [the guide](../editable-pages.md), keeps every ID, and compares each build with the one before it.
4. **Runs** `docker compose exec wiblet wiblet update projects/<site>`, shows what it would do, and waits for the owner’s yes.
5. **Never** publishes, and never runs `docker compose down --volumes` or `git clean`.

It also says what is new for them: agents can add entries, behind a switch of their own, up to 100 a day (Settings, Agents, **Let an agent in**), and the open points above that now matter.
