# Finding reviewed guides in a stored package

[Help and MCP](manual-core.md) can use a package's own topic catalogue. The trusted host passes the same registrations and current stage registry to the native reader and the MCP dispatcher. The existing Test supervisor selects Forms 1.1.1 and uses its explicit review. This change adds no approved publisher, release, provider or agent.

## Register a package

1. Review the full package pin, the declared guides, their audiences, contracts, links, assets and content. Follow the [installation manual contract](../../docs/plugins/installation-manual.md). For a package with metadata, write the UTF-8 representation of `JSON.stringify({ contract: 1, topics })` in `manual.json` before building the package. The reader accepts at most 65,536 bytes and 2–32 topics.
2. From the independently reviewed bytes record `manifestDigest` (SHA-256 of the exact metadata file) and `guideSeal({ pin, manifestDigest, contract: 1, topics })`. Keep the full package pin including its digest. A metadata change requires a fresh pin and review.
3. Supply `{ pin, manifestDigest, guideSeal }` in the trusted host's `reviews` array for [localManual](src/local-manual.ts) or [installedManual](src/installed-manual.ts). Existing packages without metadata still require their complete external topic review. Never generate this registration from an incoming request or by scanning the storage directory.
4. Hold the authenticated stage selection through the read. The current release must independently match the pin and seal. The host checks session and owner access for native plugin help, and exact agent, access and release approval for MCP. Recheck authority before returning the answer. One registry selection covers one active package per call. A multi-package stage registry and general supervisor enrolment remain separate work.

Storing or preparing a newer package leaves current search unchanged. A switch selects the new edition. An old approval cannot open it. After withdrawal, normal search omits the plugin. Core guidance remains available and the separately authorized OFF inventory remains outside search. No package code executes.

Discovery-only MCP queries search permitted titles and IDs before limiting results to 50. A body-only term cannot change the count. Readers with a read grant can search text and contracts. The two audiences may see different topics on the same release.

## Check locally

Run from the repository root with Node 24.

```sh
node --test apps/server/test/mcp/{manual-discovery,manual-core,installed-manual,dispatch}.test.ts internal/plugin/installation-manual.test.mts
```

The [discovery test](test/mcp/manual-discovery.test.ts) uses two synthetic editions in a private temporary store. It calls the native search handler and MCP tools in process with scripted identity, database and registry decisions. It exercises neither a live Keeper nor a provider. For installed verification, compare the active release and version across Help and MCP, check title and body isolation, then repeat after a switch, grant withdrawal and disablement. A successful core search alone does not establish a plugin lease.
