# Check a private installation handoff

**Offline preview.** A synthetic release can be signed, transferred in memory and verified for exactly one stage. The only successful result is `verified-held`, with packages off, execution disabled and activation false. No site is running. The [original handover choices](../README.md) still apply. A source export, installation recovery and a deployment export have separate grants.

## Repeat the check

Use Node 24 and Python 3 from a checkout with the reviewed files. No packages, external keys or services are needed.

```sh
node --test tools/deployment-export/install/install.test.mts
```

The [five tests](install.test.mts) use the gallery frontend, a synthetic dependency pair based on the checked-in Forms declaration, in-memory Ed25519 keys and the actual pinned source context. They independently reopen the package set in reverse order. They change each of 36 distinct synthetic runtime objects and check refusal. They also exercise wrong targets, sibling collisions, dependency cycles, changed history, modified guides and re-signed attempts to add commands or credentials. No persistent output or cleanup is required.

The source reference is cached upstream main commit `68b741af11b23b713bca8fc113fb3451c217cc0f`, tree `511d6a031166da2ea4c8d6faf665bf0abf76a6c3`. All 81 Git blob contents in the [portable input list](../portable/sources.json) match this revision. This inventory includes the Bridge and site sources, relative source dependencies, workspace lockfile and notices. The signed manifest pins the context and inventory bytes. Changing a pin requires new review.

## Transfer contract

1. Management resolves the frozen target, private inventory, stage history, public delivery, build and release approval. In the [recipe module](recipe.mts), closure uses the [platform package validator](../../../internal/plugin/validate.mts) to validate exact publisher, ID, version, package bytes, guides, declarations and dependencies. Supply the complete build set including transitive packages. Bind the deterministic dependency-first fingerprints as the build's plugin list and commit to that order with the private package lock digest. The platform workspace lock remains pinned separately by the context. Retain raw private packages on their authorised channel.
2. The private host supplies all three stage records under one installation and site. Each must have a unique database, management and Bridge signing fingerprints, certificate pins, sealing fingerprint and separate identities for releases, PostgreSQL, Keeper, private identity, sealing, control and visitor storage. The target pairing and storage fingerprint are bound to the recipe. Unrelated sibling rotation is allowed when isolation remains intact. Trusted host inspection must establish these identities before and again at any later mutation.
3. Propose a digest of the canonical recipe for independent review. The export function rechecks the [signed envelope and closed status](../envelope.mts) before signing with a dedicated key. The signature covers the UTF-8 domain `wiblet private install preview 1`, a newline and canonical JSON. The shipment contains exactly archive, envelope and recipe buffers. It carries no owner key, connection endpoint, raw private package, secret binding, volume contents or status proof. Only independently reviewed public content may enter the archive.
4. The importer supplies its own trusted signing keys, approved digest, exact release target, local package history, fresh private status, observed graph, source context, inventory and content-addressed artifact set. It checks signatures and canonical bytes, reconstructs the recipe, validates stage isolation and dependency order, and independently hashes every pinned local image manifest, config, ordered layer, archive, tool, settings, notice, source and SBOM object. Missing, altered or extra inputs refuse the handoff. Never retrieve a missing private object automatically. Preserve the running stage, correct the private prerequisites and request a newly reviewed handoff for changes.

## Integration handoff

- **CLI owner.** The [developer CLI](../../developer-cli/README.md) keeps source and deployment separate. Use the [CLI contract](../../../docs/architecture/21a-developer-cli.md) for future plan, request, scoped status and protected download operations. No command, MCP key or installer grant is registered here.
- **Package owner.** Supply immutable package maps, stage-specific history and a verified right to use and redistribute each dependency. Keep packages disabled. Imported bytes alone confer no authority to install, present a capability, migrate data or send a notification.
- **Runtime owner.** This checks byte identity against synthetic records. The 36 objects are short test strings. Private status is simulated and the proposed review digest is computed by the fixture. There is no live owner decision, certificate verification, package installation, execution or freshness witness here. Shipping requires an independently measured receipt, authority checks, semantic image verification and a rehearsed boot.
- **Capacity coordinator.** The earlier private commissioning list identified 20 unknown pins, 16 offline package archives, two isolated Linux ARM64 runs, an independent supervisor and an anti-rollback witness. Recalculate the dependencies on this revision before requesting capacity. No worker or build is approved by this check.
