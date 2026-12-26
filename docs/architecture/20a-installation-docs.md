# 20A · The installation manual

G0 · Product requirement: a living, local manual spanning Wiblet, installed extensions and the site. Docusaurus integration and enforcement mechanics are proposed. [Distribution](20-distribution.md) · [Standard library](15-sdk-library.md) · [API and MCP](13-operations.md) · [Access](16-identity.md)

**A plugin is not complete until an editor can use it and a developer or external agent can integrate it from the shipped documentation alone.** Apply the same rule to first-party, third-party, private and commercial releases. An external link, generated endpoint list or marketing README is insufficient. Do not require vendor access to read an installed version’s manual.

## One search, several ways in

Ship the core manual with every installation. In the admin its way in is a row under **Help**, where [the tour](22b-first-time-tour.md) is already. Give it a stable authenticated entry point in the admin and contextual Help links. Default to the current screen, installed version and selected destination. Allow switching between user tasks, developer guides and reference without losing the topic. These are reading preferences, not permission grants. The user can search by task, error message, field label, plugin or operation. Include keyboard navigation, accessible headings, copyable examples and links back to the correct permitted screen.

An editor searches “Why didn't the quote email arrive?” from a receipt. One page should lead through:

1. **Forms:** check that the submission passed moderation and the notification is enabled.
2. **Automations:** inspect whether the acknowledgement rule matched, where relevant.
3. **Email:** distinguish queued, accepted and delivered. Link to the authorised delivery record, not a copy of the message.
4. **Configured provider:** link the provider’s troubleshooting guide for this stage. In Test explain the capture inbox; do not recommend a live send. If no provider is configured, show setup guidance or who to ask, subject to access.
5. **Local procedure:** a site author can add “Where our team receives quote requests” without changing upstream docs.

A developer switches to the matching event, input types, permission and retry contract. An agent receives the same permitted guide and stable references, then describes the live operation before acting. Reading the guide never sends a message.

## How the manual is assembled

- **Core:** ship versioned user and developer guides, SDK reference, recovery and setup with the software. Provide a minimal local recovery reader even if management UI extensions fail.
- **Packages:** each immutable release includes a documentation manifest, structured metadata, portable Markdown, local assets, examples and links to owned contract IDs. Stable topic identity includes publisher, package, topic and locale. Bind exact package and documentation digests to a release. Use declared topic slots and related links, not arbitrary rewriting of another author's page.
- **The site:** version local runbooks, bespoke page guides, components, fields and design conventions alongside relevant site changes. Distinguish reviewed instructions from generated schema facts and private operator notes. Require explicit audience and preview; never scrape live values or auto-publish comments. Show when a local guide references a superseded field, version or screen.
- **Live context:** resolve targets, operation schemas and provider links from current permitted state. Never bake secrets, customer data, live diagnostic payloads, credentials or private installation inventories into a downloadable bundle. Link by stable IDs, not menu positions. Show publisher, applicable version, environment and fallback language. Keep separate pages for overlapping contributions; no last-installed-wins text replacement.

A plugin may add “Using Forms with Email” to a core topic through a labelled related guide. When Resend is replaced, resolve the active provider link dynamically. If no integration guide exists, show the two independent references rather than synthesising undocumented instructions.

## Docusaurus without a rebuild on every change

Use a trusted Docusaurus build for the core reading experience and public versioned guides. Propose a prebuilt reader with a Wiblet-served route for dynamic chapters, navigation and local search. Keep one visible manual. This requires an integration, not a built-in Docusaurus runtime feature. Never require Node builds or a connection to Wiblet Works on customer hosts just to install a guide. Compare the hybrid against a native reader using the same bundles before choosing the renderer.

Treat third-party and local documents as data. Parse a constrained Markdown subset into safe blocks; no executable MDX, scripts, raw HTML, remote embeds, build hooks or untrusted Docusaurus configuration. Use verified local assets, safe links, bounded sizes and isolated examples. Never run documentation examples on installation. An external coding agent treats examples as untrusted information, not permission to act. Private pages, attachments and navigation are served through current access checks. Avoid a client-side index containing restricted titles or snippets. Filter before ranking, highlighting, counts, autocomplete and results. No third-party search service by default. Public docs exports are a separate allowlisted build, never a copy of installation help.

## What every release owes its readers

| Audience | Package must supply | Evidence |
|---|---|---|
| User or operator | Purpose, prerequisites, accessible setup, first success, daily tasks, visible labels, permissions, costs, data destinations, common errors and safe recovery | An unfamiliar person completes the principal task and knows what changed. For background services use a configuration and verification guide. |
| Developer | Minimal working example, types, public imports, lifecycle, supported targets, extension points, dependencies, local testing and upgrade path | Run from a clean synthetic starter without importing internals. Test missing providers and incompatible versions. |
| External agent | Searchable task descriptions, machine-readable examples, operation and event IDs, required scopes, effects, retry rules, errors, preview and verification reads | An authorised client discovers and completes the task from public contracts only; a restricted client receives no extra capability. No additional copy of generated reference. |
| Maintainer | Changes, compatibility, migrations, diagnostics, data export, disable, uninstall and rollback limitations | Rehearse failure and recovery. Include recovery instructions without executing plugin code. |

Generate field, operation, event and permission reference from the exact [registry](13-operations.md). Authors supply reasoning, walkthroughs, example inputs and recovery advice. Reuse one authored topic across audiences when appropriate. No empty boilerplate for contributions that do not exist. Every public contribution needs a guide link or an explicit applicable parent task. A tiny colour field can meet the bar with a short illustrated task and one tested example. A payment integration requires substantially more evidence.

## Publishing and lifecycle

1. Scaffold docs with the package. Provide local preview of the combined manual, unresolved references, locale fallback and contribution coverage. Preview is isolated from the installed manual.
2. Validate required topics, identifiers, schema references, assets, examples, conflicting ownership and compatibility in the SDK. Check intentional optional links against present and absent providers. Block release packaging and official listing on missing required coverage. Check executable examples in isolated author CI with synthetic data, never on a customer installation. Human review tests clarity; a linter cannot.
3. At import inspect without executing. Proposed default: allow inspection and isolated development of incomplete packages, block normal activation on missing or invalid mandatory docs regardless of source. A broken optional cross-link is a warning, not a reason to take down a running site. Build the next documentation catalogue before activation. Switch the version binding with its corresponding capability, not when an update is downloaded. If preparation fails, keep the current version intact.
4. The management UI, selected stage and pending Bridge handlers may differ. Explain each version and select the relevant guide by context. Retain old guides for pinned releases, unresolved receipts and rollback. On disable keep labelled recovery guidance but remove normal action suggestions. On quarantine show trusted host guidance only. Restore from retained bundles and rebuild local indexes without the original registry. Treat search indexes as disposable; a failed index must not prevent direct reading or recovery.
5. Serve the same permitted topic IDs through UI, API, CLI and MCP. Proposed operations: search, read, list related topics and describe contract. Return version, source, target and stable references, alongside a safe text representation. On permission loss recheck direct links, snippets, cached results and assets. Never fall back silently to the latest online guide.

## Review decisions

Claude review: keep the data model independent of Docusaurus. A topic has a stable qualified ID and locale; a revision binds the package and document digests, referenced contract versions and guide content. A context selects installation, site, workspace or destination, relevant release or receipt and active grants. Apply current access to every lookup. Only unrestricted core content belongs in the prebuilt shell. Prove whether one native reader or a Docusaurus shell with a dynamic reader is simpler.

Adopt machine-checkable minimums for activation, not a subjective rating. Do not introduce a general undocumented production bypass. Inspecting incomplete packages and recovering data remain available. Show documentation coverage changes during update review and retain the documentation lock in exports. Do not make search availability a condition of emergency disablement or recovery.

## What the first documentation site shows

[A documentation site](../../tools/docs-site/README.md) for core’s own guides runs on a contributor’s computer. It is the “prebuilt core” half of the hybrid only, and evidence for the choice below, not the choice.

| Question | Observed on 24 December 2026, with Docusaurus 3.10.2 |
| --- | --- |
| Can the guides stay ordinary Markdown in this repository? | Yes. None was copied or given front matter, and a broken link or heading stops the build. |
| Does reading need a network or an outside service? | No. Search is a file built with the pages and read in the browser. |
| What does a build cost? | About 1,100 packages and 280 MB to build under 6 MB of pages, in about 20 seconds. That can’t be asked of a customer’s host. |
| Can an installed plugin add a guide? | Not to this site. Its pages, menus and search are fixed when it is built, so the hybrid needs a second, live reader for those. |
| Can a page be private? | No. Everything built is in the files, search included, so only unrestricted core guides can be. |

The [private catalogue exercise](../plugins/installation-manual.md) checks exact retained packages, reviewed local guides and permission-filtered reading/search through a host-only in-memory interface. A [native reader](../../apps/server/installation-manual-reader.md) now exercises that catalogue over synthetic authenticated HTTP at same-origin `/docs`, with exact stage/provider/receipt selection, escaped text, no client index and fresh access to every topic and attachment. It does not need a Docusaurus rebuild or outside service. The admin launcher is not yet wired to it, and the host's authentication, persistent activation and grants still need to be bound to the existing installation. The production reader belongs on the admin’s own origin, shared with MCP and CLI. The visual choice and integration evidence remain open.

## Proof before adopting the reader

Start with one core guide and a synthetic Forms release. Without network access, install Forms, add a provider and a local procedure. Find the email task without knowing the provider name. Compare editor, developer and restricted agent views. Promote only Test, retain old Production and open an older receipt. Verify direct links and contract IDs after rollback. Repeat with a missing mandatory topic, a broken optional link, an unavailable search index and an untrusted code example. Ensure restricted document titles and assets never enter the static output. Require no production build, public website change or external search service. G1 needs working docs with each implemented feature; the full reader is not a new G1 gate.

[Docusaurus deployment](https://docusaurus.io/docs/deployment) · [Markdown and MDX](https://docusaurus.io/docs/markdown-features) · [Search](https://docusaurus.io/docs/search)
