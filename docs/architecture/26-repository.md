# 26 · Repository structure and packages

G0 design proposal. No scaffold, published names, licence or release implied. Goal: an independent developer can ship Forms without cloning Wiblet, while a maintainer can fix a contract and every affected adapter in one review. The most expensive failure is a plugin that passes inside the workspace but cannot install, restore or operate elsewhere.

## Fresh installation · owner decision A

Install core only. No preinstalled plugins (even inactive), starter site, sample content or profile picker. Owners explicitly add extensions. Forms stays in the development workspace as a reference plugin, not in the default installation. Core documentation and recovery must work without email or registry access. Restoring an existing installation is separate from starting blank.

Acceptance check: start fresh offline, verify an empty plugin inventory and no sample pages, then explicitly install Forms from a local package for the extension trial below.

## Source ownership

Use one pnpm workspace and lockfile for the platform. A tool that the platform never imports or ships may keep its own, as [the documentation site](../../tools/docs-site/README.md#why-it-has-its-own-install) does. Multiple repositories for mutually dependent core changes make atomic review difficult. One repository for every site, integration and brand asset would instead couple permissions and release schedules. Keep customer sites, private brand masters, operational data and credentials outside the platform. A plugin may move to a separate repo without changing its qualified ID, package format or grants. Start with Forms in-tree for conformance; develop PostHog out of tree as the independent integration test. No extra repository needed until that work starts.

```text
wiblet/
  apps/         server, admin, cli, bridge, runner
  internal/     core, persistence, publishing, execution
  packages/     contracts, sdk, site, client, testing, ui
  plugins/      forms
  examples/     gallery, standalone-extension
  docs/         decisions, architecture, shared guides
  tests/        integration, compatibility, recovery
  tooling/      checks, generation, packaging
```

Destination map, not a directory creation list. Start G1 with one server, one admin, shared contracts, a gallery fixture and the release tests. Keep domain modules as folders until an actual independent consumer, trust boundary or distribution target justifies a package. A workspace project is not necessarily an npm publication, a process or a container. The admin ships as built assets; the runner is on demand. Start with pnpm filters and ordinary scripts, no extra build orchestrator until measured need.

## What belongs in core?

Core must own what remains authoritative with extensions disabled: identity, policy, validation, content and media references, revisions, collaboration, audit, operation and capability routing, release activation and safe recovery. Keep standard editing, essentials of technical SEO and local installation usable without a marketplace. Core owns a durable receipt primitive, not a form designer. Forms owns fields, notification rules and submission workflows. Resend supplies delivery. Shopfront, CRM, analytics and external providers are optional. An official extension gets no private host imports or implicit trusted execution. A missing public primitive requires a reviewed contract change, not a special case for our plugin.

## Public entry points (proposed @wibletworks scope)

| Entry | Consumer | Must not pull in |
| --- | --- | --- |
| contracts | Runtime schemas, wire types and errors shared across clients | React, database, secrets, server implementation |
| sdk | Plugin declarations and scoped host calls | Core source, raw DB handles, UI |
| site | Site authors; separate HTML, React, server and browser exports | Admin, private projections, compiler in browser |
| client | Remote operation calls for CLI and integrations | Database, admin, bundler |
| testing | Fixtures, denial tests and provider conformance | Production credentials or implicit live calls |
| ui | Admin extensions, tokens and accessible components | Parent session access, admin internals |

Keep React optional for plain HTML. If subpaths still force runtime dependencies, split the React adapter. Package capability contracts as SDK subpaths first. Promote a domain to a separate kit only when independent providers need their own compatibility cycle. Never require a website to install admin packages.

## Dependency rules

Applications compose modules. Private implementations depend on public contracts, never the reverse. Contracts have no imports from consumers. Plugin code depends only on documented public exports and declared external packages; host discovers a plugin through its manifest, not a static import. The browser gets only the public projection. Keep the SDK independent of host storage and runtime placement. Distinguish plugin dependencies from provider bindings: Forms requests email, never imports Resend. Reject cycles, cross-package relative imports, deep imports, private type leaks and undeclared dependencies in CI, including generated declarations. Enforce using package exports, graph checks and actual external installs. These are engineering controls, not isolation for trusted server code.

## Releases and compatibility

Pin Node and pnpm for contributors. Use workspace references internally and frozen installs in CI. Root, apps and internal packages private by default. Explicit allowlist for publishable names and files. Ship one tested platform release set for management, admin, runner and Bridge with an offline inventory. Independently version public packages and plugins by semantic version. A plugin manifest declares protocol, capabilities, schema and runtime compatibility separately from npm ranges. Resolve exact transitive bytes into the installation lock. Updating an SDK does not update a live installation. A fresh in-process trust decision is required for changed executable dependency bytes.

Example: a new optional Forms hint may be compatible when omission preserves behaviour. Requiring a new field or permission is not a silent patch. Introduce a versioned operation or migration, exercise supported old clients, block incompatible activation before mutation and keep the prior release operable. Check separately deployed Bridges and retained public forms before retiring a contract. Never promise rollback of newly written records from a source downgrade. Decide supported version windows from upgrade evidence. Keep licensing decisions for 33.

## Contributor workflow and proof

Root instructions point humans and agents to the owning module, its guide, allowed imports and smallest check. Keep task guides, failure recovery, SDK examples and test fixtures beside the feature. Build installation documentation from those versioned sources and installed packages. Generate references from authoritative schemas; do not duplicate rules in Markdown. Exclude private examples, local paths, credentials and test outputs from release artefacts.

1. Change a Forms field, update the operation fixture, user guide and developer/agent example. Check the affected consumers; contract changes include all downstream adapters. Run a clean full release check separately.
2. Pack the candidate public packages and install into a clean external project with no workspace aliases, ancestor dependencies or source mounts. Build Forms using only those packages and its guides. Inspect packed files, exported types and browser output. Deliberately import a private module and require failure.
3. Start the self-hosted trial with prepared artefacts, offline. Submit with synthetic data, lose the acknowledgement and retry. Verify one durable receipt. Swap the mock mail provider without rebuilding Forms. Remove mail: receipt survives, notification is visibly unavailable. Disable the replacement UI and recover the built-in screen.
4. Change a dependency under a trusted plugin and require fresh approval. Restore the pinned release on another clean host without registry access. Withhold a required package: refuse full activation before any mutation and preserve read-only recovery.

## Independent review and acceptance amendments

Claude Sonnet identified two gaps. Adopt both: a successful in-tree build can conceal a broken external package, and booting offline does not prove handover rights or receipt continuity.

- Steps 2–4 must use the exact externally built Forms package by digest. No workspace substitution or rebuild. Verify the complete locked dependency inventory, retained bytes, documentation digests and licence entries. Test for undeclared network dependencies with outbound access blocked.
- Before transfer report Ready offline, Owner action required, External service required or Blocked for each dependency, including rights to retain and transfer it. Do not infer those rights from file possession. Queue an old-form submission on the disconnected Bridge, upgrade management, reconnect twice and require one receipt with no duplicate effect or silent discard.

These are proposed acceptance checks, not passing runtime tests.
