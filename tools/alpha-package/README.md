# Prepare private alpha inputs offline

This is a service-free source check for an isolated synthetic Test installation. It makes no account, grant, pairing, database, container or approval. Keep the result private. No signing, registry access, external delivery, production or public release is part of this procedure.

## Prepare

Use Node 24 and pnpm 12.30.1 in a stationary trusted worktree. Review the index first. The manifest records the staged Git tree separately from HEAD. An unsigned staged tree has no release authority. Git must already trust and locally hold both signed commits below. Keep the source and dependencies immutable during the run. Use a private parent outside the repository and a fresh absolute path for OUT.

```sh
pnpm install --offline --ignore-scripts --frozen-lockfile
node --test tools/alpha-package/plan.test.mjs
node tools/alpha-package/prepare.mjs "$OUT"
node tools/alpha-package/check-runtime.mjs
```

The [preparer](prepare.mjs) verifies the Git signatures on combined host `dbccb542f67d066c09580d237b9905dfd506a729` and Forms source `e62b1b031573e6920c529674d46a073c13143e32`. Missing objects or trust stop preparation. This proves the input commits only. It does not sign the generated kit or create the fresh project approval, installed receipt or Test grant. Treat any interrupted directory as incomplete.

- **Project** contains the five signed-source Forms 1.1.1 files at `project/plugins/forms`, with digest `3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01`. Use this exact directory in a disposable synthetic project. Keep the existing example and older approved versions untouched.
- **Author** contains the historical 0.2.0 fixture at `author/node_modules/@wiblet/plugin-kit`. The pinned local TypeScript compiler emits the validators. The test runs its Node example with no registry. The author kit has no standalone bin command. The container retains its existing Node and executable Wiblet wrapper. Neither host-only adapters nor SQL travel in the author kit.
- **Supervisor SDK** contains the current private 0.4.0 build under `supervisor-kit/`, including its generated native page validator, registration example, LICENSE and NOTICE.md. Its 20 files are hashed separately from the historical example. The developer CLI and author tools stay outside the runtime image.
- **Host check** is a separate signed-source import fixture under `host-check`. Tests load the fifteen SDK modules against the matching store and exercise local management refusals without starting a listener. Never deploy it or replace the current management or stage host with this fixture.
- **Management and Test** contain separate SQL inputs in the order in `manifest.json`, matching the joined Keeper migrations. Only the designated coordinator may use them with the separately reviewed management and Test provisioners. Keep role creation, synthetic credentials, pairing, policy, signature and approval checks in the supervisor. Never run these fragments as a standalone bootstrap. Do not mount the whole output into any service.
- **Manifest** records paths and SHA-256 hashes. Verify the exact staged tree with `git write-tree` and recheck the files before handoff. The manifest is local evidence, not a signature.

## Guarded startup plan

This package targets joined source tree `a2365b5db8381850095476b276d5c98b1ee146c8`. Preparation verifies the SHA-256 digest of the raw `git ls-tree -rz` records outside the seven packaging files listed in `prepare.mjs`. A changed runtime requires a fresh independent review and pin. The manifest records the complete packaged tree separately. The image plan includes thirteen pinned internal plugin files, fifteen SDK runtime modules and nine SDK SQL files. The tenth migration, `apps/bridge/src/off-owner.sql`, travels with Bridge. The manifest records the runtime modules and migrations under `imageSDK`. Tests trace local imports with third-party packages external. This does not verify a built image.

1. Hold startup until independent review and an isolated slot. Verify the manifest tree, hashes, notices, offline dependencies and both built targets. Use invented data only. Compose defaults to `local-demo` for prepare and Workbench. Their shell commands refuse other modes before invoking Wiblet. The Workbench published port stays on loopback. This guard covers those two Compose commands only. Direct Node callers do not read this variable.
2. Follow [Keeper setup](../../docs/plugins/keeper-off.md) with separate management and private Test roles. Apply the three management migrations after prerequisites. Keeper loads seven Test inputs relative to its own module and creates the binding after the first script. Do not use the historical jobs fixture. Require independent pairing, lease, signed plan, vault and role checks. Stop on missing authority or uncertain state.
3. Follow the [private in-process supervisor](../../docs/plugins/test-off-supervisor.md) instructions. Supply the generated `supervisor-kit/index.mjs` from this preparation as the supervisor kit. Verify its hashes first. The historical signed author example above is a separate fixture. The image includes the project lock reader and server modules. No new command, environment switch or HTTP route starts them. Keep the independent approval writer outside the listeners. Require the verified MFA owner, live lease, signed Test plan, vault and separate approval before delivery. An OFF receipt alone gives no intake or visitor authority.
4. The normal CLI calls `prepareInstalled` before opening state. It supplies no trusted Test adapter. A separate reviewed supervisor must select private loopback with `WIBLET_PRIVATE_LOOPBACK=1` for contained management, use an ephemeral port without a published port, and pass the matching installation and live Test scope to `startInstalled`. Follow the signed OFF exchange, confirm delivery and reopen both stores before visitor use. Verify strict sign-in and consent, listener isolation, refusal after lease loss and retained state on restart. Stop and reconcile any partial exchange before retrying. Never infer activation from static markers.

Keep the [distribution](../../docs/architecture/20-distribution.md), [Bridge](../../docs/architecture/07a-bridge-runtime.md), [plugin](../../docs/architecture/02a-plugin-system.md) and [developer CLI](../../docs/architecture/21a-developer-cli.md) boundaries. No MCP permission, operation, authentication exception or licence change is introduced.
