# Rehearse a populated installation upgrade

For developers taking over the [half-merged update](../../docs/handover/README.md#the-big-update). This is a local synthetic experiment, **not** an updater, ordinary user backup, migration instruction for anyone's site, or permission to publish. The existing [container check](../../apps/server/browser/container.rehearsal.ts) starts from empty. This one is separate because it needs two real versions and a recoverable earlier installation.

## Run on a Mac or Linux development computer

Use Node 24, Docker Compose with a local Unix-socket context (not a remote daemon), and the Chromium installation from the [normal checks](../../CONTRIBUTING.md#run-the-checks). Allow Docker to build both pinned images. This can take several minutes and requires network access for the build. No network integration or real content is used while running them.

From the repository root, with `WIBLET_PLAYWRIGHT` pointing to a directory containing `node_modules/playwright`:

```sh
node tools/upgrade-rehearsal/run.mjs e678815 HEAD
```

If the Playwright package and installed Chromium cache differ, set `WIBLET_CHROMIUM_EXECUTABLE` to an existing, known local headless Chromium executable. A browser launch preflight runs before any Docker setup. Record the browser version when reporting evidence.

`e678815` is the merge containing the G2 evidence before Bridge and the new page code. Use an exact target revision when recording evidence. The script checks both revisions exist and the older one is an ancestor of the new one; it uses `git archive` to build only tracked files in private scratch folders. It does not use the working tree's `.env`, local database, untracked site or credentials. It does not clone or alter any other checkout. It uses made-up data, addresses ending in `.test`, a new random Compose project, different random loopback ports, and separate image tags. It validates the rendered Compose configuration before starting. Use **only trusted, reviewed tracked revisions**: Git archives can contain executable code, Dockerfiles, Compose includes, and application data. The validator protects against accidental reuse of another installation; it is not a sandbox for untrusted revisions. It never runs `docker compose down --volumes`, `git clean`, or tags an image `wiblet-local-app` or `wiblet-local-database`.

For a target with independent Bridges, each stage gets its own application and database tags under the random project name. The guard checks those tags too, ignores local image prefix and version overrides, and accepts only the tracked default stage tags. This rehearsal starts before the Bridge existed. It cannot move an installation that has a shared Bridge. Such an installation still stops at setup.

### Isolation guard checks

The rehearsal resolves a single local Unix-socket endpoint, refuses competing `DOCKER_HOST` and `DOCKER_CONTEXT` choices, and pins the canonical socket to every Docker command, explicitly checking and using the daemon's default Docker builder. It removes environment overrides that could switch context, builder, or Compose file. The private rendered model is checked again after re-reading; it must produce exactly the same model. The guard refuses explicit container names, non-isolated network modes, undeclared or externally named networks and volumes, nonlocal drivers and driver mounts, host/resource access, published ports other than the allocated loopback ports, and host binds except the exported read-only project directory. It checks for pre-existing project resources by name **and** Compose label, and for pre-existing image tags, before creating anything. A refusal does not adopt or remove the existing resources. Only reserved synthetic projects become candidates for cleanup, and the archive must contain exactly the volumes declared by the earlier model. If an eventual trusted Compose revision adds a legitimate new resource, review why the guard refuses it rather than loosening isolation automatically.

Run the guard-only checks without starting Docker containers:

```sh
node --test tools/upgrade-rehearsal/guards.test.mjs tools/upgrade-rehearsal/transition.test.mjs
```

These also exercise refusal of wrong names, non-local endpoints/builders, driver mounts, escaped project-directory symlinks, unsafe port bindings and existing unlabelled or labelled resources. A synthetic Git archive test also exercises a child with umask 077: the private scratch and export directories remain 0700 while tracked ordinary files are 0644 and executable files 0755. This matters because Docker copies code into an image that runs as a different, non-root user. The rehearsal fixes the archive mask, preserves archived modes during extraction and copying, and sets a readable mode on the new synthetic conversion file only; it does not change the operator’s umask or permissions of existing user files.

The separate [shared layout refusal rehearsal](../../apps/bridge/README.md) reuses these guards. Its tests simulate conflicting volume names, image tags, project labels and changed configuration. They also check that caller arguments and Docker host overrides fail before invoking Docker.

## What it exercises

- Start the earlier image, compare installation identity as [setup](../../docs/setup.md#if-another-page-answers) says, claim it, import Ninefold Yard and create an exhibition in the Workbench.
- Publish the entry to Development, Test site and Production **inside the isolated rehearsal**; read the page at each destination. Create a second editor via an invitation; change the draft without publishing.
- Stop every old service before archiving every volume under the random Compose project's label. Keep the exact old image tags, revisions, local source folder and effective port configuration. No live PostgreSQL files are copied. The scratch archives contain installation secrets, though the secrets are synthetic: don't put them in Git, logs, attachments or public storage.
- Start the new image with those same volumes; verify identity, sign in separately as the owner and editor, read the unpublished draft by its original entry ID, and compare the front page and served entry byte-for-byte on each stage with the earlier release. Any difference stops the test. It must not be fixed by quietly republishing.
- Follow the [editable pages guide](../../docs/editable-pages.md) on the old Gallery source: convert the front page into the `home` entry, build before and after, compare every fixture path and HTML checksum (not the source-identifying manifest), then run the CLI update plan. Check it says the pages look the same and the site's live copies are unchanged; accept its code only in the synthetic rehearsal. Edit the new field in the Workbench. Review the page with its new design and explicitly leave out the unrelated second editor’s entry draft. Publish to all three destinations and check their actual front pages, plus the unchanged earlier entry HTML. Write another page draft, restore the earlier Test release through the normal review and approval, and verify the old front page comes back byte-for-byte on Test alone, while Development and Production keep the new release and both newer drafts remain.
- Stop the new installation and restore the stopped old volume set into **another** random Compose project. Only the rehearsal's new empty volumes are written. Run the old application and database images, verify both sign-ins and the same draft ID, compare served bytes again. No downgrade of the upgraded database is attempted.

Keep the printed target and baseline SHAs with the result. An error is not a pass. Never hide one by recreating the affected state or changing the expectation without understanding it.

This does not test a power cut, off-host encrypted recovery, real provider data, host failure, an actual model consuming MCP, or the human evidence required by [G1 and G2](../../docs/roadmap.md). A fresh trial against the eventual integrated target revision is still required, alongside the actual features being merged. Bridge/forms receipt and recovery testing must wait for the integrated features. These limits matter: a successful older-to-newer boot and backup restore are not approval to update the owner's live installation.

## After a run

The script stops only the uniquely labelled projects it created, writes their container logs in the private scratch directory, then removes their stopped containers and private networks to conserve the local Docker address pool. It retains volumes, images, archives, and scratch folders for debugging. It prints their locations. Keep the evidence and logs separate from source files. After confirming they are no longer needed, the operator can remove the two named projects’ retained volumes, their unique tagged images and scratch folder. Inspect `docker ps -a --filter label=com.docker.compose.project=...` and `docker volume ls --filter label=com.docker.compose.project=...` with the exact random project name first. Never remove the default `wiblet` project or unrelated volumes. If cleanup fails, use only the exact random project names printed by the run. Do not prune the Docker daemon: other projects may be using it. Start another run with a fresh random name rather than editing or clearing the earlier run.

## First evidence, 25 December 2026

Passed on an ARM64 Mac with OrbStack 29.8.2, Node 24.22.1, Playwright 1.67.0-alpha-2026-12-17 using the existing Chromium headless shell from cache revision 1243. The old revision was `e678815d88fa8f82027790740e870ee91a6c7cb2`; the target was `8aad1619aa5182eb310aa409b444f69fb1d23bf5`. Both images built, all three older destinations published and checked, five old volumes were archived after stop, the newer installation preserved both people and the unpublished draft with identical served entry HTML at each destination, and the independent older-volume restore passed the same checks. The first attempts exposed a browser-install mismatch and harness-only locator/context mistakes; those were corrected, not counted as product successes. No claim is made about later pending PRs, conversion or forms.

## Extended evidence, 25 December 2026

A fresh, single run of the expanded harness passed the same exact revision pair, host, Node and browser in the preceding evidence. It preserved both entry and front-page HTML across the platform upgrade. The guided conversion produced the same fixture path and HTML checksum map, the CLI plan reported that every page looked the same, and the page kept ID `home`. Editing and publishing its words together with its new page design left the second editor's unrelated draft out at every destination. The explicitly approved Test undo restored the original front page exactly while Development and Production kept their newer versions, and both newer drafts remained. The independent old-backup restore then passed both sign-ins, original draft and all six page comparisons. The run exited zero, leaving 17 upgraded volumes and five recovered older volumes plus logs and archives, but no containers or networks for either rehearsal project. An earlier attempt ran out of OrbStack address pools; only the exact known synthetic-project containers and networks were removed to free them. No Docker setting or other installation was changed. The eventual integrated revision still needs its own run.

Guard hardening was subsequently checked with all five synthetic guard tests, plus read-only Docker Compose rendering and exact re-render comparison of both previously rehearsed revisions on the pinned OrbStack endpoint. Both models passed (old: 7 services, 5 volumes, 3 networks; target: 13 services, 17 volumes, 4 networks). No containers were built or started in this guard-only check; the full rehearsal evidence above is from the preceding harness, and a full run of the hardened harness remains due against the integrated revision.
