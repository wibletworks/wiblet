# G1A · Handover

**Built, not accepted.** Every part of [G1A](roadmap.md#g1a--editing-and-recovery) that a program can check has passed. It still needs people: a new editor, a new developer and someone who uses a screen reader. It passes together with [G1B](evidence/g1b/README.md), which is built and not accepted either. [What has been shown, and what hasn’t](evidence/g1a/README.md) has each criterion, its evidence and the last results.

## What to do next

1. **Hold the sessions.** The scripts say who, how to prepare, what to ask, what to write down and when to stop: [new editor](evidence/g1a/session-editor.md), [new developer](evidence/g1a/session-developer.md), [screen-reader user](evidence/g1a/session-screen-reader.md) and the [first-site interviews](evidence/g1a/first-site-interviews.md) left from G0. Put the results in the evidence page. Don’t mark a person’s check from an automated run.
2. **Try it on a Mac** with Docker Desktop, following [the setup guide](setup.md), and with the network unplugged. [The owner ran it once with OrbStack](evidence/g1a/README.md#the-owners-run-on-a-mac), before the fixes that came of it. Everything else ran on Linux.
3. **Let someone try [collections made in the admin](evidence/g1/README.md),** the last part of G1. No session has them yet. Publishing reaches only [the test site](../apps/site/README.md), from the local example and from an installation. Never put the latest draft in place of an approved copy.
4. **Ask the owner** whether a site’s owner should be able to open what a colleague creates.

## Take over without losing work

Check `git status` and fetch before anything else. Start from `main`, on a branch of your own. G1A and G1B are merged there. The branches `build/g1b-publish`, `build/g1b-connected`, `build/g1a-complete` and the older `build/g1a-text`, `-crop`, `-setup`, `-authority` and `-records` are in it already, commit by commit: don’t merge or replay them. The two G1B branches were moved onto `main` as `build/g1b`, so their commits have other IDs there. The same goes for `ba90782` and `d649b7e` from before.

Read the [repository rules](../AGENTS.md), the [commit and review rules](../CONTRIBUTING.md), the [decisions](decisions/direction.md) and the [gate](roadmap.md). The [specification](specification.md) is the target, not a list of what exists. Give each file one writer at a time, and shared manifests and integration to one person. Use invented data only. Keep generated logins, state, tokens, pictures and private test output out of Git.

**Stop** on data loss, a silent overwrite, a right that doesn’t hold or a leak. Keep a redacted way to repeat it before you go on.

## Run the checks

Use Linux, Node 24, pnpm 12.30.1 and Docker Compose, with the PostgreSQL image pinned in [compose.yaml](../apps/server/compose.yaml) loaded. `WIBLET_PLAYWRIGHT` is the folder that holds `node_modules/playwright`, with its Chromium installed.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm test                                   # storage, the delivery folder and the test site
pnpm --filter @wiblet-internal/admin test   # the admin’s logic
pnpm test:server                            # HTTP, sign-in, setup, import, MCP and releases
pnpm --filter @wiblet-internal/admin exec node --import tsx --test browser/connected.check.ts   # and the others there
pnpm test:journey                           # the real Workbench, server and PostgreSQL
docker compose build && pnpm test:container # the Docker path
```

Run one database or browser suite at a time in each checkout. The journeys together need about ten minutes: don’t put a shorter limit around them. Some checks measure time and can fail on a loaded computer. Read the failure before you repeat one. Don’t delete a volume or make new logins to hide one.

Guides: [for editors](user-guide.md), [setup](setup.md), [server](../apps/server/README.md), [MCP](../apps/server/src/mcp/README.md), [admin](../apps/admin/README.md), [storage](../internal/persistence/README.md), [publishing](../internal/publishing/README.md), [the test site](../apps/site/README.md) and [the example project](../projects/gallery/README.md).
