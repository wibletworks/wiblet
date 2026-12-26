# 33 · Licensing and commercial boundaries

**The code is under [AGPL-3.0-only](../../LICENSE) since 25/12/2026, but for [what a site’s developer gets](#what-a-sites-developer-gets).** [Who owns what](../../NOTICE.md) has the notice and [the decision](../decisions/direction.md#licence--25122026) has the reasons. This chapter is the direction around it. It isn’t legal advice, a licence grant or release clearance.

Every package in the repository names it in its `package.json`. A new one has to as well. Only `starter/blank` names none, on purpose: whoever makes a site from it would say with it that their site is under that licence too.

## Still open

1. **The extension permission.** Not written and not granted. Its wording waits for the legal review. Until then, promise nobody that a closed plugin is allowed.
2. **Apache-2.0 libraries.** No public library exists yet. When one does, it gets its own licence file, and no AGPL code is copied into it.
3. **Legal review.** The [sign-off below](#release-policy-to-adopt-before-shipping) was meant to come before public licensing. The owner applied plain AGPL first. The review is still owed on everything it lists.
4. **Example sites.** The empty project is [under the MIT licence](#the-empty-site-project). For the others, people are told to copy [one](../../projects/gallery/README.md) to start their own, and a copy is under the AGPL as well. Whether the examples should have a freer licence is the owner’s decision.
5. **Outside contributions.** How a contributor agrees to a permission that is added later has to be settled before the first one is merged.
6. **Who counts as a user.** The admin offers its source since 25/12/2026. Whether anyone beyond the admin has to be offered it too is [for the legal review](#the-source-link).

7. **The search script of an exported site.** [`internal/publishing/find.js`](../../internal/publishing/find.js) goes into one page of [a site that is exported](../../apps/site/README.md#export-a-site-to-another-server) and runs in its visitors’ browsers. Like the rest it is under the AGPL, because only the owner can put it under the MIT licence with [what Wiblet builds into a site](#what-wiblet-builds-into-a-site). Decide that before anyone exports a site for real.
8. **The brand in the source.** Since 26/12/2026 the admin holds The Wiblet Works’ marks, icons and drawings. They are in [one folder](../../apps/admin/src/brand/NOTICE.md) with a notice of their own, and nobody is given the right to reuse them. Whoever passes on a changed Wiblet has to know what to do with that folder. Its notice says so in plain words, and those words are for the legal review. So is the Docker image, which holds the folder with its notice. So are two cases that the notice doesn’t settle: running Wiblet unchanged, and passing on an unchanged copy or its full source with the brand in it.

## Confirmed direction · 23/12/2026

The recommendations below are approved as design direction, not final legal terms. On 25/12/2026 the owner applied the licence in item 1 without its extension permission. Acceptance checks are unrun.

1. Target AGPL-3.0-only for the core with a specialist-reviewed extension permission. Verify a modified host offers remote users the exact corresponding source.
2. Target Apache-2.0 for independent public libraries. Build and consume them without core implementation.
3. Allow proprietary plugins through documented boundaries. Review grants for each integration mode and exercise a separately packaged closed plugin before promising support.
4. Permit competing commercial hosting. Check that no vendor account, fee or non-compete blocks an independent host.
5. Keep the self-hosted platform complete; sell services and independent products. Rehearse offline installation, publishing and recovery without a subscription.
6. Automate licence inventories, change review and distribution gates. Block a seeded incompatible or unidentified component; keep the Sharp native redistribution hold until resolved.

## What a site’s developer gets

**Whoever makes a site for Wiblet owes nobody their code.** The owner chose the MIT licence for two things on 25/12/2026 and 26/12/2026. Everything else in this repository stays under the AGPL, `starter/site` and the examples included.

### The empty site project

[`starter/blank`](../../starter/blank) is under the [MIT licence](../../starter/blank/LICENSE), its guides too. Some lines of its layout and styles are the same as in `starter/site`, and some sentences of its guides were in `docs/react-pages.md` before. Both have the same owner, who can give them under this licence too.

### What Wiblet builds into a site

These files end up in a site, so [they are under the MIT licence](../../apps/server/src/react/LICENSE) as well. Each begins with `SPDX-License-Identifier: MIT`.

| Where it ends up | Files |
| --- | --- |
| In the site’s own code, when Wiblet compiles a project in React | `apps/server/src/react/wiblet.ts`, `apps/server/src/react/entries.ts`, `apps/server/src/react/fields.ts`, `apps/server/src/react/jsx-runtime.ts`, `apps/server/src/react/now.ts`, `apps/server/src/react/react.ts`, `apps/server/src/react/words.ts` |
| Beside it, in what a stage keeps of the site and draws its pages with | `apps/server/src/releases/template.ts`, `apps/server/src/releases/site-design.ts`, `apps/server/src/releases/entry-design.ts`, `apps/admin/src/site.ts`, `apps/admin/src/entry-pages.ts` |
| In a page, round a film | `internal/publishing/film-frame.ts` |
| Nowhere. TypeScript reads them to check a site | `apps/server/src/react/contract.ts`, `apps/server/src/react/collection.d.ts`, `apps/server/src/react/files.d.ts` |

- **`apps/server/test/site-licence.test.ts` holds the list against the code.** It builds a site that uses all there is, and fails when a file comes along that isn’t in the list, when one in the list takes code from outside it, when this table misses one, or when more than `film-frame.ts` gives is written round a film. It can’t see words that some new code writes into a page, so look out for those.
- **A new file for sites** needs the same first line and its place in the table. Copy nothing into it that someone else has given only under the AGPL.
- **React** is in there too, under its own MIT licence. Compiling keeps the short `@license` lines of it.
- **Compiling drops the first line of each of Wiblet’s files.** The compiled code lies on the server, and goes from there to the browser of whoever is signed in, which draws the preview with it. There both licences go along, whole, at its end: [`site-notice.ts`](../../apps/server/src/site-notice.ts). Visitors get HTML. Whoever passes the compiled code on in another way puts both licences beside it. This is what was built, and not a legal opinion.
- **The empty project** keeps its `LICENSE` in every site that is made from it. Its guides say to call it `LICENSE.starter` when the site gets a licence of its own.
- A page of the site has no other code of Wiblet’s in it, but for [the search script of an exported site](#still-open). It is HTML, the site’s own styles, and its pictures and fonts. What Wiblet’s own server says to a visitor, such as after a form was sent, is a page of Wiblet’s and stays under the AGPL.

**Still for the [legal review](#still-open):** Wiblet runs a site’s code beside its own to draw a page, in the server and in the editor’s frame. Nothing of the two is one file there. Wiblet’s own side of that stays under the AGPL.

## The source link

Section 13 of the licence says that whoever **changes** Wiblet must make the changed version prominently offer its exact source, free of charge, to everyone who uses it remotely over a network. Running Wiblet unchanged doesn’t call for that.

**Built, 25/12/2026.** Every screen for someone who isn’t signed in, and the corner under **Sign out** for everyone who is, show **Source code** and **AGPL-3.0 licence**. While an owner chooses a site, there is no sidebar yet: **Sign out** is at the top right, and the two links are at the foot of the page. The sign-in page has it because whoever is there already uses the program over the network. One setting, `WIBLET_SOURCE`, leads the link to a host’s own version. [How to set it](../setup.md#if-you-change-wiblet). While someone has [the sidebar collapsed](../../apps/admin/ui-guide.md#a-screen), which starts with their own press, both are behind its three dots.

- **It never claims more than it knows.** Without the setting it leads to this repository: to the exact commit if an unchanged checkout can show which that is, and otherwise to the front page, saying that this copy may differ. A Docker image holds no Git history, so it always says that.
- **It makes the offer easy. It can’t make it true.** Nothing checks what is at a host’s address, or that they changed it along with the code. A host who changes Wiblet and sets nothing still offers the wrong source, and the page says that it may be.
- **The commit is the one the server started from.** Going by the last fetch, it was on this repository’s main branch.

**Not covered, and open for the legal review:**

- **A visitor to a published site.** That site is files from a small server of Wiblet’s, and whole copies and private stages come from the same one. Once [the Bridge](07-bridge.md) answers forms and live data for visitors, the case that they use Wiblet remotely is stronger. A link on the published site changes what its owner designed, so it isn’t there. Decide this before a form is open to visitors.
- **Whether it is prominent enough.** That is the licence’s word. The link is small text at the foot of the sign-in card and under **Sign out**, which on a phone is behind **Menu**, and on a computer behind three dots for whoever collapsed the sidebar.
- **A program that uses Wiblet for someone,** through [MCP](../../apps/server/src/mcp/README.md) or HTTP. Its answers say nothing of the source. Whoever lent it access has the admin, but the person behind the program may be someone else.
- **A site’s own code.** An imported template runs inside the admin. Whether a host’s offer has to include it is part of the wider question about combined works.
- **The words themselves.** They name the licence and link to its text. They aren’t the full set of notices that section 0 calls “Appropriate Legal Notices”.

## Why this boundary

A permissive core alone would let a hosted fork keep its changes private. Network copyleft targets that gap. A source-available restriction on competing hosts would defeat the open-source requirement. A narrow extension permission needs actual rights from contributors and review against the code that ships. A process boundary or public SDK name alone cannot establish independence. Review generated sites, copied runtime helpers, browser bundles, replacements and in-process code separately. Keep marks and artwork outside any assumed software grant.

## Evidence limits

The G0 comparison and experimental dependency screen are not a production bill of materials. The renderer experiment included optional Sharp and native libvips. Hold redistribution of that chain until exact binary contents, notices, corresponding sources and applicable relinking obligations are resolved, or omit it and verify absence. This is not a blanket rejection of LGPL or MPL software. Reassess every target, including restored offline packages. See [AGPLv3](https://www.gnu.org/licenses/agpl-3.0.html) and [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0).

## What the first check found · 25/12/2026

A first look for the owner’s licence decision, at main `1315c09`. It read the lockfiles, npm’s record for every package Wiblet and its guides’ site use, and the licence files inside the packages a running Wiblet uses. It is not the inventory of a release that the policy below asks for.

| Part | Found | Fits AGPL-3.0-only |
| --- | --- | --- |
| 66 packages Wiblet runs with, one esbuild program per platform included | 64 MIT, 2 ISC | Yes, with their notices kept |
| The rest of [`pnpm-lock.yaml`](../../pnpm-lock.yaml), for development | MIT and Apache-2.0 | Yes. Not shipped, but for [what is in the package for a site’s developer](#the-package-for-a-sites-developer) |
| 1,131 packages of [the guides’ site](../../tools/docs-site/README.md) | Permissive. `caniuse-lite` is CC-BY-4.0 data. `require-like` names no licence in its package record, but its own files say MIT | Not part of Wiblet. The site is only built locally. Look again before it is hosted |
| Fonts, pictures and copied code in the repository | Drawn or written here, as far as files, comments and history show. No outside font or picture. Since 26/12/2026 [the brand’s own marks, icons and drawings](../../apps/admin/src/brand/NOTICE.md) are there too | Yes, except the brand, which the licence doesn’t cover |
| [The G0 experiment](../evidence/g0/README.md), with a lockfile of its own | Permissive. `busboy` and `streamsearch` name no licence in the lockfile, but npm’s record says MIT | Not part of Wiblet. Not shipped |
| Sharp and libvips | Not installed by any of the three lockfiles. The guides’ site’s one names Sharp only as an optional peer | Nothing to hold today |
| `node` and `postgres` base images | Hold many packages under their own terms, GPL and LGPL ones among them | Not looked through. The images are built on the user’s computer. Do it before publishing one |

**Notices to supply when Wiblet is distributed as more than source.** `pg-types` and `pgpass` keep their licence text in their README. The `@esbuild` programs carry none, only the main `esbuild` package does. The Docker image doesn’t hold Wiblet’s own `LICENSE` and `NOTICE.md` yet, because the Dockerfile copies neither and `.dockerignore` leaves both out. The admin’s bundle keeps React’s short `@license` comments, not its full text.

Run it again when a dependency changes. [The Bridge’s plan](07d-what-g3-builds.md) adds some.

### The package for a site’s developer

Looked through on 25/12/2026, for [`tools/site-package`](../../tools/site-package/README.md) 0.1.0. `build.mts` stops when anything else gets in.

| In it | Licence | Its notice |
| --- | --- | --- |
| Wiblet’s own code | AGPL-3.0-only, and MIT for the files in `lib/react` | `LICENSE`, `NOTICE.md`, `lib/react/LICENSE` |
| `@types/react`, `csstype` | MIT | Their own `LICENSE`, beside each |

| Fetched by npm from its maker, and not in it | Licence |
| --- | --- |
| `react`, `react-dom`, `scheduler`, `esbuild-wasm`, `xmlchars` | MIT |
| `saxes` | ISC |
| `typescript`, and its program for the computer, `@typescript/typescript-…` | Apache-2.0 |

It has no picture, font or program. **It isn’t the legal sign-off** that the policy below asks for before anything is distributed. That is still owed. The owner was told so, and chose on 26/12/2026 to publish this package and the empty project before it.

## Release policy to adopt before shipping

1. **Inventory each deliverable independently.** Pin exact inputs per OS and architecture. Generate SPDX or CycloneDX SBOMs from lockfiles AND actual archives: core, browser admin, public site and search assets, SDK, CLI, plugin packs, docs, images and offline recovery kit. Include binary internals, copied snippets, fonts and every image layer. Record origin, hashes, declared vs concluded grant, linkage, notices, changes, source location, distribution rights and reviewer. A private backup is not automatically transferable to another owner.
2. **Check the direction of reuse.** Standard MIT/BSD/ISC and Apache-2.0 are generally workable into a v3 copyleft core with conditions. Preserve notices, reproduce disclaimers, mark changed Apache files and retain applicable NOTICE attributions; review patent grants. [Apache guidance](https://www.apache.org/licenses/GPL-compatibility.html) discusses GPLv3 specifically; it is not blanket AGPL approval. Do not copy AGPL core into an Apache SDK. Hold GPLv2-only combinations, custom terms, unresolved dual grants, incompatible upstream exceptions, or any component we cannot supply as required. GPLv3 and AGPLv3 have a specific §13 combination rule, not a general right to grant proprietary exceptions over others’ work.
3. **Test from the consumer side.** Build a proprietary example outside the workspace using only packed public packages. Inspect imports, compiled output, source maps and copied helpers; repeat for an admin replacement and a generated site. Test that a hosted modified build offers the exact corresponding source without disclosing private data. Download and rebuild it. Check approved notices survive minification, export and re-import.
4. **Block missing rights.** Generate THIRD-PARTY-NOTICES, full texts, covered sources and build/relink instructions alongside each exact release. Reject unknown, expired or non-transferable dependencies for that delivery path. Test offline restore on a clean machine, including recipient rights to every required plugin. Review licence changes on upgrades even if APIs do not change. No manual green tick for rights we lack.
5. **Legal sign-off.** Before public licensing, obtain specialist Australian open-source counsel review of the extension permission, contributor rights, hosted interaction boundary, combined works, client agreements and mark policy. Before distribution, clear each shipping artefact. No legal sign-off or rehearsal occurred in this review.
