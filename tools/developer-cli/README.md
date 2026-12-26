# Developer CLI offline rehearsal

Use this private local package to check the start of a site project. The name `wiblet-dev-rehearsal`, version 0.0.11 and executable names are provisional. Nothing is published or reserved. It can sit beside the merged `wiblet` site package. Keep the existing preview and check scripts. Installation management remains with the operator CLI.

## Choose the right command

| Working context | Command owner | Effects |
| --- | --- | --- |
| [First launch](../../docs/architecture/22a-first-launch.md) on an installation | Operator `wiblet new <name>` or the Workbench | Creates a named project in its own Git repository. Use this for normal installation setup. |
| Repository management | Operator `wiblet connect`, `trust`, `forget`, `keys` and `pull` | Connection and trust belong to the installation. A person handles fingerprints and private keys. Review the pull plan before using its code. Bringing in a project does not publish it. |
| [Standalone site](../../docs/site-project.md) with trusted dependencies | `npm run name -- "Harbour Gallery"`, `npm run dev`, `npm run check` | Choose a name first. Otherwise preview or check can set the initial ID. Review and commit changes to both wiblet.json and package.json. The site package owns rendering and compiler diagnostics. |
| [Maintainer packaging](../site-package/README.md) | `pnpm site-package` and `pnpm site-project` | Build the site package and copy the blank project with an optional local package reference. A rewritten dependency changes its bytes. |
| Private developer diagnostics | `wiblet-dev inspect`, `config validate`, `build verify`, `bridge doctor` and `bridge plan` | Inspect files and fixture output locally. No operator dispatch, site ID assignment, connection, pull or key management. |

**Moving from 0.0.7.** Replace the private `init` with `starter copy` and its pristine `check` with `starter verify`. Both old spellings now return usage error 2. Use the scoped pair only for an offline byte-exact copy of an already supplied starter, before installing packages or naming the site. They leave Git and installation state alone. No global alias for `wiblet` is installed by this package.

To verify the handover offline on macOS with cached workspace and site dependencies, run `pnpm install --offline --frozen-lockfile --ignore-scripts` from this repository, then `node --test tools/developer-cli/site-handoff.test.mjs`. The test creates both tarballs locally, uses the official copy command, installs into a disposable site from the pnpm store with a hoisted layout and runs the official name and check scripts. Preview is verified by script mapping only. No server, external repository or registry is needed.

## Find the right command

Run these from the folder containing the named site's wiblet.json, using the installed local binary.

```sh
./node_modules/.bin/wiblet-dev commands --json
./node_modules/.bin/wiblet-dev help source
./node_modules/.bin/wiblet-dev source status --json
./node_modules/.bin/wiblet-dev auth status --json
```

In version 0.0.11, `commands` lists runnable syntax under `local`. The `siteScripts` and `operator` arrays identify separate tools. The `held` object describes unavailable functionality. Use `help` for the topic list. A help topic such as `help export` documents a gap. Trying to run `export` returns usage error 2.

- `source status` combines the same checks as `inspect` and `config validate`. Read `project` for package wiring and `config` for validated configuration. A missing adapter is reported even if configuration passes. An unnamed blank returns `config_id` (exit 1). Use the trusted site's name script first. No Git commands run. Repository state, remote access and freshness remain `unchecked`. Use the installation Workbench for a private repository and review the fingerprint and pull plan there.
- `auth status` reports an offline client with `signInSupported: false`. Exit 0 only means the report was produced. Identity and grants remain `unchecked`. Sign in through the installation UI. Keep passwords, keys and tokens out of arguments. The client never reads an installation session or a Git credential.
- `help bridge` explains the local checks. Pairing and live runtime access are unavailable. The same applies to remote export and invoking core or plugin operations. No help entry authorizes an operation.

With offline workspace dependencies installed, run `node --test tools/developer-cli/*.test.mjs` from the repository root. The inventory test reads the operator's command definitions and the official starter script names without invoking either. The packed binary has no server dependency.

## Private host adapter

Version 0.0.11 ships `connected.mjs` for a trusted host. The standalone executables still run offline. There is no mounted sign-in flow or command-line selector for this adapter. A host imports its own pinned module and calls `await connected(args, resolve)`. Never load it from an untrusted project. The callback must authenticate one current caller for the selected installation and site on every invocation. Return null on refusal. Keep credentials inside the transport. An agent must never inherit a browser session.

The result contains `code` and one newline-terminated format 1 JSON string in `stdout`. These exact argument sequences are for the host adapter only.

| Arguments | Evidence returned |
| --- | --- |
| `auth status --json` | For a person, the current session expiry from GET /api/account. For an agent, the expiry and content reach from the ordinary /api/agent/site request with an empty body. A field-only refusal stays a refusal. Whole-site content access confers no installation rights. |
| `source status --json` | GET /api/source using the current person's session. The server checks ownership. Returns site and repository presence, source selection and busy state. No address, branch, key, folder, name or freshness claim. Agents cannot use this path. |
| `docs list --json` and `mcp list --json` | Sorted registered operation names from the caller-filtered list. Docs selects the four known manual reads within that list. An empty list gives no evidence of unfiltered availability. |
| `doctor --target test --json` | Calls core_diagnostics_health_v1 with an empty object only if listed. The dispatcher must check authority again. Check result.status for healthy, degraded or unknown. Exit 0 means a report was returned. |

Implement `get` for a person or the ordinary MCP `ask` for an agent. Both return an HTTP status and decoded body under `said`. The optional `operations` is the already resolved, request-local dispatcher for that same caller. It must supply permission-filtered `list()` and independently authorized `call(name, input)`. Never substitute a static catalogue. Missing authority returns exit 1 with denied. Invalid or unavailable evidence returns exit 1 with unavailable. Unsupported syntax returns exit 2 before resolving. A host must bound transport time and response size, enforce scope and expiry and refuse redirects. This package does not provide that transport.

Run the following checks from the repository root with workspace dependencies installed.

```sh
apps/server/node_modules/.bin/tsc --noEmit --strict --exactOptionalPropertyTypes --noUncheckedIndexedAccess --allowJs --checkJs --skipLibCheck --target es2023 --module nodenext --allowImportingTsExtensions tools/developer-cli/connected.contract.mts
node --test tools/developer-cli/connected.test.mjs tools/developer-cli/package.test.mjs
```

The tests use synthetic responses, the real source route with a synthetic owner check, and the ordinary MCP site tool. They intercept fetch and socket connections in the adapter tests. The operation dispatcher is simulated. No live session, database, OAuth, Bridge or export is exercised.

## Installed OAuth proof

For a private host, import `privateCli` from `wiblet-dev-rehearsal/oauth.mjs` in the trusted installation. Pass the argument array and one preconfigured host. The [fixture](proof/installed.mjs) runs this entry from a clean npm install. The two standalone binaries still have no login switch. Never load a host, dependency or callback from site configuration.

- An agent host supplies the installation's canonical HTTPS origin, registered public client ID, exact HTTPS callback, the owner's MCP SDK, an exchange function and a browser handoff. The policy allows only the installation's pinned metadata, issuer, token and MCP endpoints. Production transport must enforce response limits, request cancellation, a trusted callback receiver and private origin policy.
- Run one of `auth login --json`, `mcp list --json`, `docs list --json` or `doctor --target test --json` through that host. Each invocation uses a fresh authorization code with S256 PKCE, state and issuer checks. The only requested scope is mcp. Login checks discovery after authorization. It saves nothing for later commands. There is no token argument, refresh or credential cache.
- A person host supplies a resolver for the ordinary signed-in session. Use `auth status --json` and `source status --json` there. The source route checks ownership. The agent path refuses source status without opening the browser. It never reads entire project files to infer Git state.

For the offline proof, use a separate clean disposable checkout at one of the three signed server revisions in [run.sh](proof/run.sh), with its own workspace dependencies already installed using `pnpm install --offline --ignore-scripts --frozen-lockfile`. From this CLI repository root run the following with that checkout as the argument.

```sh
sh tools/developer-cli/proof/run.sh /path/to/disposable-server-checkout
```

The script verifies the server commit and clean checkout, compares two local packs, prints SHA-256, installs offline and checks an actual command's JSON. The synthetic issuer uses Better Auth in memory, the owner's MCP client and the common installed dispatcher. The browser function simulates sign-in and consent with a fixture identity and simulated MFA. No listener opens. The default proof checks denial only for Test health. Its narrow grant lists only core_agents_list_v1. Docs is empty and Test health is denied. Separate checks exercise the manual registry and owner source route with synthetic authority. The [extended health proof](proof/README.md) adds a positive five-second Test health report through OAuth and checks withdrawal, ownership loss and creator changes in memory. A real browser, persistent sign-in and live installation remain unverified. Treat a permission denial as final.

## Try it without installation

With Node 24 and npm 11 on macOS, from the repository root, run

```sh
node tools/developer-cli/cli.mjs --help
node tools/developer-cli/cli.mjs --version
(cd starter/site && node ../../tools/developer-cli/cli.mjs doctor --json)
(cd projects/gallery && node ../../tools/developer-cli/cli.mjs inspect)
node --test tools/developer-cli/package.test.mjs
```

The third command should print

```json
{"format":1,"ok":true,"result":{"nodeMajor":24,"configFormat":1,"templateDeclared":true}}
```

The test packs twice and compares integrity and file inventory. It creates a fresh consumer, locks and installs the local tarball with npm ci, installs the launcher into a separate temporary prefix, exercises both binaries and deletes the temporary tree. npm runs offline with lifecycle scripts disabled. No Docker, registry, accounts or global machine installation needed.

## Create and verify a clean starter

Use `wiblet-dev starter copy gallery --from blank --dry-run` to list the 20 files. Remove `--dry-run` to create a new folder, then run `wiblet-dev starter verify gallery` **before editing**. Both folders are explicit direct children of the current trusted, stationary directory. Use portable names beginning with an ASCII letter or digit and containing only letters, digits, hyphens or underscores. Avoid reserved device names. No absolute paths, parent traversal, symlinks or existing destinations, even empty ones.

For a real copy, use macOS with an installed system `/usr/bin/python3` (tested with 3.9.6) and a local destination on the same filesystem as `/private/tmp`. The CLI refuses real installation outside macOS, including Linux and Windows, with `install_unavailable`. Tests simulate both platform selections on macOS. Native support requires separate filesystem evidence. Dry runs and read-only checks need only Node. A dry run verifies inputs and names, not filesystem support.

Only an actual starter copy invokes the bundled Python helper. Node passes a directory descriptor for the working directory and verified bytes over a pipe. The helper runs in isolated mode with an empty environment. It prepares a private, randomly named directory under the root-owned sticky temporary directory, uses descriptor-relative operations without following links, reads back all files and checks their inventory. It moves the complete directory into place with one exclusive rename. It never opens the destination for writing or removes it. A competing file, link or directory wins the name without being replaced. If the parent or destination changes around the move, check the original location before retrying. Keep the source, package and system runtime trusted and stationary. This does not protect against another process controlling the same account, machine failure or changes after installation.

The source is the exact [standalone starter](../../starter/blank/README.md) from main at `4b0f4ad2`, tree `d6381bc7e62e74ab65ae59d73dda0ae9ef283120`. It includes the guide changes after [#119](https://github.com/wibletworks/wiblet/pull/119). Supply it separately. The CLI ships the SHA-256 inventory and reads no Git history. The following maintainer example needs the exact object in the local repository. It runs entirely offline, from the repository root with Node 24 and Git. If the object is missing, stop and obtain the reviewed starter through the project owner.

```sh
(
  set -eu
  export GIT_NO_LAZY_FETCH=1 GIT_NO_REPLACE_OBJECTS=1
  revision=4b0f4ad2e7e6d0ce64f923a21082278e8563aa08
  cli="$PWD/tools/developer-cli/cli.mjs"
  demo=$(mktemp -d)
  printf '%s\n' "$demo"
  git archive --format=tar --output="$demo/blank.tar" "$revision:starter/blank"
  mkdir "$demo/blank"
  tar -xf "$demo/blank.tar" -C "$demo/blank"
  cd "$demo"
  node "$cli" starter copy gallery --from blank --dry-run
  node "$cli" starter copy gallery --from blank
  node "$cli" starter verify gallery --json
)
node --test tools/developer-cli/starter.test.mjs
/usr/bin/python3 -I -S -B tools/developer-cli/install_test.py
```

Expect a list of relative files and the exact starter revision. The copy command also reports `created`. The copy preserves the original licence, guides, blank ID and package manifest. **The starter’s site package URL is provisional.** Do not follow its installation instructions until that dependency is available and reviewed. No dependency install, Git initialisation, ID assignment, script execution or package rewrite occurs. Use the CLI from the parent project. A new starter has no developer CLI pin of its own. Remove the printed disposable folder when finished.

- `starter verify` compares names and bytes against the pinned clean tree. Extra files, even a new lockfile, fail the comparison. It does not compile, validate edits or replace the site package’s own check. On `starter_drift` (exit 1), compare against a separate pristine copy. Never reset personal work to satisfy this test.
- `target_exists` or `invalid_target` (exit 2) means choose a new destination or verify the source directory and permissions. `usage` covers invalid names and options. For `install_unavailable` (exit 2), check the system Python, filesystem and platform. There is no fallback copy.
- On `install_failed` (exit 1), check permissions and free space. The helper attempts to remove only the private entries it created. A crash or cleanup error may leave a private `.wiblet-init-` directory in the system temporary area. For `install_unknown` (exit 6) or interruption, stop and inspect the original parent, target and any owned staging residue. Verify the target with `starter verify` before deciding whether another copy is needed. Never remove a replacement or assume the move failed.
- The starter test compares pinned local Git objects with the official site-project file list and the bytes it copies. It packs and installs the CLI offline, checks the generated bytes and exercises mismatches, links and no-overwrite behaviour. Refresh the pin only after reviewing the next starter revision and tests with its owner. This local workflow grants no server, API or MCP authority.

## Check an edited site and plan a personal preview

Work from a trusted, stationary site root. These four read-only commands always use the current folder. They do not invoke the compiler or load any site code.

| Command | What it checks | What to do next |
| --- | --- | --- |
| `wiblet-dev config validate` | Format 1, known top-level keys, ID, name, local template, paired schema and fixtures, basic field declarations and text title field | Correct the named category. Run the site compiler separately for types, field options, collections, pictures, content and rendering. |
| `wiblet-dev build verify` | The compiler’s format 1 fixture record in dist, site ID, exact inventory, HTML SHA-256 values and aggregate digest | Rebuild from trusted source in a clean folder before relying on the snapshot. |
| `wiblet-dev bridge doctor` | Both checks above and the resulting local fixture digest for personal Development | No daemon, port, device, credentials, transport or runtime is probed. |
| `wiblet-dev bridge plan --json` | Adds the loopback preview, private mutual TLS requirement and remaining owner and environment prerequisites | Compare `buildSha256`, `stage` and `capability` with the intended synthetic request. No request, approval or pairing occurs. |

The diagnostic profile accepts normal JSON.stringify spelling with flexible spacing. Duplicate keys, alternate escapes or numeric spellings can fail `config_shape`. For `config_id`, give the blank starter its own ID before validation. For `config_name`, use a short single-line name. For `config_template` or `config_fixtures`, use regular files with portable relative paths, no links, hidden segments or traversal. Only their metadata is checked. For `config_schema`, check labels, unique field identifiers, supported field types and title selection. This is a subset of the [site compiler](../../apps/server/src/project.ts).

For `fixture_invalid`, use a clean dist from the same site. This reader accepts the compiler’s exact JSON layout with index.html at the root and under simple route segments using ASCII letters, digits, underscores or dashes. Extra files, changed bytes, links, wrong-site and publishable records fail. A consistent fixture can still be stale or untrusted. The digest proves neither current source nor authorship. Never serve or ship a fixture based on these checks. The plan is a local checklist with `canPair: false`. The [personal Bridge workflow](../../docs/architecture/21a-developer-cli.md#personal-development-bridges) separately owns review, revocation and credentials.

### Reproduce a clean fixture build

From this repository with the workspace dependencies available in the local pnpm store, use the operator build on a fresh copy of a trusted synthetic project. Only the separate operator command runs site code. Keep the printed scratch folder for inspection and remove it afterwards.

```sh
(
  set -eu
  pnpm install --offline --frozen-lockfile --ignore-scripts
  cli="$PWD/tools/developer-cli/cli.mjs"
  demo=$(mktemp -d)
  printf '%s\n' "$demo"
  cp -R projects/gallery "$demo/gallery"
  test ! -e "$demo/gallery/dist"
  (cd "$demo/gallery" && node "$cli" config validate)
  node apps/server/src/wiblet.ts build "$demo/gallery"
  cd "$demo/gallery"
  node "$cli" build verify
  node "$cli" bridge doctor
  node "$cli" bridge plan --json
)
node --test tools/developer-cli/preflight.test.mjs
```

The integration test packs and installs the CLI offline. It edits the name in disposable gallery, quarry and starter copies, builds each twice with the shared compiler and compares digests. It checks tampering and refusal paths without remote access.

### Repository handover

Keep site source, fixture output and approved deployment bundles separate. The export workstream at `7d5b4aa2` handles a reviewed synthetic release. This CLI has no repository writer and refuses export commands. A future private repository handover requires the [deployment export review](../../docs/architecture/21a-cli-roadmap.md#gate-4--portable-frontend-and-remote-bridge), a verified destination and expected ref, independent grants and checks for release hooks. No fixture digest grants source or deployment access.

## Pin a disposable project

In a POSIX shell from the repository root, with a trusted npm configuration, use a new temporary folder. The following commands write only rehearsal files and npm state. They leave your checkout’s dependencies alone.

```sh
export npm_config_offline=true npm_config_update_notifier=false
demo=$(mktemp -d)
(cd tools/developer-cli && npm pack --offline --ignore-scripts --pack-destination "$demo")
cp starter/site/wiblet.json "$demo/"
(
  cd "$demo" || exit 1
  echo '{"private":true,"scripts":{"diagnose":"wiblet-dev doctor"}}' > package.json
  npm install --offline --ignore-scripts --no-audit --save-dev --save-exact ./wiblet-dev-rehearsal-0.0.11.tgz
  npm ci --offline --ignore-scripts --no-audit
  npm run --silent diagnose -- --json
  npm install --offline --ignore-scripts --no-audit --global --prefix "$demo/prefix" ./wiblet-dev-rehearsal-0.0.11.tgz
  "$demo/prefix/bin/wiblet-dev-launch" doctor --json
)
printf '%s\n' "$demo"
```

The last install and launch are optional. Remove the printed temporary directory after inspection. The copied header works even without a template on disk. A real project must retain the reviewed tarball and commit its relative devDependency and lockfile together. Restore with offline npm ci from trusted inputs.

The optional global command `wiblet-dev-launch` also requires a matching install in the current folder, including for help. It checks the exact devDependency (version or local tarball), npm lock entry, SHA-512 integrity field shape and matching installed version. It compares the manifest and all six runtime files byte for byte with its own copy and runs its own identical code. npm ci verifies archive integrity. The launcher does not authenticate the lockfile or verify signatures. Use only trusted tools and stationary local directories. Linked installs and workspaces with hoisted dependencies are outside this rehearsal.

## Optional shell completion

Run `node tools/developer-cli/cli.mjs completion bash` from the checkout or `wiblet-dev completion bash` with the trusted binary on your path. Replace `bash` with `zsh`, `fish` or `powershell` for that shell. Inspect the printed registration script before copying it into the current shell. For zsh, initialise completion first with `autoload -Uz compinit && compinit`. Start a fresh shell to discard the session change.

The script suggests a fixed list of commands and flags for both executable names at any position. It does not check argument order or suggest paths, targets or projects. The CLI writes no startup files. Completion never runs the CLI or queries a project when you press Tab. Generating the script through the launcher still requires its usual pin checks. With `--json`, result contains `shell` and `script`. An absent or unsupported shell returns usage error 2.

## Current contract

- No arguments, `help` and `--help` print usage. `--version` reports the package version. `doctor` checks Node 24 and only the current folder’s `wiblet.json`. There is no parent walk or fallback to another project. It checks format 1 and a nonblank template string using JSON.parse semantics. An ID, schema and fixtures are optional here. No path is followed from JSON. It does not validate the full schema, render, create an ID or check the referenced file.
- `inspect` adds a read-only inventory of the merged site tooling. It reports whether an ID is declared, whether the project names a wiblet dependency and whether its name, dev and check scripts exactly match the starter. An unset ID matters because running the site tool can assign one. No ID value, script text, dependency source or path is printed.
- `siteAdapter` is `absent` when the local node_modules/wiblet folder is missing, `present` when its package declares the expected wiblet bin and lib/start.js exists as a regular unlinked file, or `unrecognized` for an incomplete or different layout. Presence says nothing about version compatibility, authenticity, npm shims or runtime behaviour. Inspection never executes those scripts or follows bin paths from package metadata. A standalone project may lack package.json. For `invalid_site_package`, check JSON and use a regular local install without linked directories or files. Use the site tool separately for actual preview and checking in a trusted project.
- All commands accept one `--json` before or after the verb. They never prompt. Exit 0 means success. Exit 1 means starter drift, failed configuration or fixture checks, or installation failure. Exit 2 means invalid usage, unsupported installation, runtime, project input or launcher mismatch. Exit 6 means an uncertain installation outcome. Plain errors go to stderr. JSON always writes one format 1 object to stdout with ok and exactly one of result or error. A failure carries a stable code and corrective message. Unknown arguments are never echoed.
- For `usage` check help. For `node_version` switch to Node 24. For `missing_config` change to the project root. For `invalid_config` check encoding, JSON syntax, links and permissions. For `invalid_header` check format and template. For `pin_mismatch` compare the launcher and locked release and restore the reviewed installation. The 1 MiB per-file limit applies to JSON inputs (including the lockfile), starter files and fixture HTML read for verification, and files the launcher compares byte for byte. These must be regular files without links. For the site package’s `lib/start.js`, `inspect` checks only file metadata with `lstat`. It never opens that entrypoint and imposes no size limit on it.
- The standalone binaries use no network, authentication, caches or project code. Only installation needs a helper process. The commands grant no access and register no HTTP or MCP operations. Preview servers, the SDK, Bridge connections, pairing, remote writes, JSONL and releases remain outside this package. Future remote verbs require the same registered operation, granular scope, validation and receipt as the admin, HTTP and MCP. See the [comparison and delivery tests](../../docs/architecture/21a-cli-roadmap.md). Independent product and architecture, docs and MCP review remains required on the exact revision.

The package test targets POSIX npm shims and symlinks. Bash and zsh registration and PowerShell completion were exercised on macOS. Fish output is covered by package tests only. Windows, other Node versions, provenance and live host compatibility remain unverified.
