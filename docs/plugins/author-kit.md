# Author a plugin with contract 1

This local preview gives a developer a template and a byte-level manifest check before asking a site owner for review. The package is private. No installation command, activation, new MCP tool or provider is available on a site through this kit.

Follow [Build a plugin from the Guestbook template](build-a-plugin.md) to generate a local lock and prepare a handoff for review. For a plugin of your own, [make it with one command](author-tool.md).

**More columns, notes, export and deletion:** [plugin kit 0.5.0](../../tools/plugin-kit/README.md) describes and previews them. It is a candidate that contains 0.4.0 unchanged. This page is about 0.4.0, which the alpha package uses.

## Build the author archive

Use Node 24, npm 11 and TypeScript 5.7.3 on PATH. From the repository root with a new private output directory run

```sh
node --test tools/plugin-sdk/author.test.mjs internal/plugin/validate.test.mts
out=$(mktemp -d)
node tools/plugin-sdk/build.mjs "$out/kit"
(cd "$out" && npm pack --offline --ignore-scripts ./kit && shasum -a 256 *.tgz)
```

Record the source revision, compiler and archive hash with the review. Compare the archive hash against a separately trusted value before installing. For a fresh author project in the same disposable directory run

```sh
mkdir "$out/author"
cd "$out/author"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm install --offline --ignore-scripts --no-audit --no-fund ../wiblet-plugin-kit-0.4.0.tgz
```

Follow the [packaged guide](../../tools/plugin-sdk/README.md) inside node_modules/@wiblet/plugin-kit. The [consumer test](../../tools/plugin-sdk/consumer.mts) illustrates a second publisher using only package exports and generated files. The [harness](../../tools/plugin-sdk/author.test.mjs) checks the archive inventory, cold installation, example, strict types and refusal cases outside the checkout.

## Review the package

Edit the [template](../../tools/plugin-sdk/template/plugin.json) with the [manifest reference](declarations.md). Preserve both guides. Use an independent package version for any byte change. Hash the raw bytes of each relative file with SHA-256. Sort paths in JavaScript default string order, stringify the array of path and lowercase digest pairs with JSON.stringify and hash that UTF-8 text with SHA-256. This digest includes admin metadata, guides and opaque files. The SDK archive has its own separate hash.

A developer supplies the complete reviewed file set. A host must independently verify paths and exact bytes under protected custody, compare publisher, ID, version and digest with trusted history, and bind the approved source. The same digest from another source cannot substitute for approval. Do not reuse a former source fingerprint on upgrade. Resolve hard dependencies at exact versions before reviewing a new lock. A missing family never requests removal.

## Owner and agent boundary

The [stage proposal](../../tools/plugin-sdk/stage.mjs) compares evidence only. Every stage begins OFF. An owner must explicitly approve the exact action and pin on that stage. Before enabling anything the host must verify current authority, stage identity, epoch, generation, recovery readiness, permissions and migration compatibility under a held transaction. Keep service selection and consent separate. Withdrawal must close new work, invalidate outstanding authority, reconcile uncertain writes and retain records. The kit performs none of these mutations. Reject stale proposals and never carry approval between stages.

An earlier isolated Test exercise demonstrated a signed OFF reservation, installation exchange and retained receipt. It exercised a separate host. This source slice carries no runtime from that exercise and provides no evidence of activation or upgrades.

For MCP, compare only complete authorized OFF discovery metadata with checkRegistration. Treat missing visibility as inconclusive and keep privileges unchanged. Generated list and move candidates identify the human right and required scope. The host still needs the same current actor, site, stage, pin, operation, row and column checks for a person or agent. Visitor input, private columns and provider execution are excluded. Empty tools and registered false are mandatory. No authorization decision can be inferred from the report.

## Preview a site-owned inbox

Kit 0.4.0 adds a portable [review project](../../tools/plugin-sdk/project/review.mjs) and a [site view](../../tools/plugin-sdk/project/views.json). Follow [Give a site its own inbox](../../tools/plugin-sdk/README.md#give-a-site-its-own-inbox) after local installation. The owner can compare the plugin table and the site list without changing the package. The site gets no state-change operation from the example. Changing site source needs independent project review even when the package stays pinned.

The [registration preview](../../tools/plugin-sdk/registration.mjs) reuses the [native page validator](../../apps/admin/src/plugin-pages.ts) at build time. It narrows the supported fields to safe form metadata and host-managed state. The separately hashed registration proposal supplements the offline author workflow. It does not change plugin.json, bind a page into admin.json or add an operation to the central registry. Keep registration and project approvals separate. An operation listed as exported still requires current authority at dispatch. Never forward a package-wide preview to a scoped user or agent.

Run the focused integrated check from the repository root.

```sh
node --test tools/plugin-sdk/author.test.mjs internal/plugin/validate.test.mts apps/admin/test/plugin-pages.test.ts
```

The [admin page guide](admin-pages.md) covers the later rendering, accessibility and dispatch checks. Until those are integrated, use only synthetic inputs and leave every stage OFF. Rebuild and review the archive after a validator change. Do not substitute an older archive on a hash mismatch.
