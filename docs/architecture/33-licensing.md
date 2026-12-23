# 33 · Licensing and commercial boundaries

G0 direction only. Not legal advice, a licence grant or release clearance.

## Confirmed direction · 23/12/2026

The recommendations below are approved as design direction, not final legal terms. No licence applied. Acceptance checks are unrun.

1. Target AGPL-3.0-only for the core with a specialist-reviewed extension permission. Verify a modified host offers remote users the exact corresponding source.
2. Target Apache-2.0 for independent public libraries. Build and consume them without core implementation.
3. Allow proprietary plugins through documented boundaries. Review grants for each integration mode and exercise a separately packaged closed plugin before promising support.
4. Permit competing commercial hosting. Check that no vendor account, fee or non-compete blocks an independent host.
5. Keep the self-hosted platform complete; sell services and independent products. Rehearse offline installation, publishing and recovery without a subscription.
6. Automate licence inventories, change review and distribution gates. Block a seeded incompatible or unidentified component; keep the Sharp native redistribution hold until resolved.

## Why this boundary

A permissive core alone would let a hosted fork keep its changes private. Network copyleft targets that gap. A source-available restriction on competing hosts would defeat the open-source requirement. A narrow extension permission needs actual rights from contributors and review against the code that ships. A process boundary or public SDK name alone cannot establish independence. Review generated sites, copied runtime helpers, browser bundles, replacements and in-process code separately. Keep marks and artwork outside any assumed software grant.

## Evidence limits

The G0 comparison and experimental dependency screen are not a production bill of materials. The renderer experiment included optional Sharp and native libvips. Hold redistribution of that chain until exact binary contents, notices, corresponding sources and applicable relinking obligations are resolved, or omit it and verify absence. This is not a blanket rejection of LGPL or MPL software. Reassess every target, including restored offline packages. See [AGPLv3](https://www.gnu.org/licenses/agpl-3.0.html) and [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0).

## Release policy to adopt before shipping

1. **Inventory each deliverable independently.** Pin exact inputs per OS and architecture. Generate SPDX or CycloneDX SBOMs from lockfiles AND actual archives: core, browser admin, public site and search assets, SDK, CLI, plugin packs, docs, images and offline recovery kit. Include binary internals, copied snippets, fonts and every image layer. Record origin, hashes, declared vs concluded grant, linkage, notices, changes, source location, distribution rights and reviewer. A private backup is not automatically transferable to another owner.
2. **Check the direction of reuse.** Standard MIT/BSD/ISC and Apache-2.0 are generally workable into a v3 copyleft core with conditions. Preserve notices, reproduce disclaimers, mark changed Apache files and retain applicable NOTICE attributions; review patent grants. [Apache guidance](https://www.apache.org/licenses/GPL-compatibility.html) discusses GPLv3 specifically; it is not blanket AGPL approval. Do not copy AGPL core into an Apache SDK. Hold GPLv2-only combinations, custom terms, unresolved dual grants, incompatible upstream exceptions, or any component we cannot supply as required. GPLv3 and AGPLv3 have a specific §13 combination rule, not a general right to grant proprietary exceptions over others’ work.
3. **Test from the consumer side.** Build a proprietary example outside the workspace using only packed public packages. Inspect imports, compiled output, source maps and copied helpers; repeat for an admin replacement and a generated site. Test that a hosted modified build offers the exact corresponding source without disclosing private data. Download and rebuild it. Check approved notices survive minification, export and re-import.
4. **Block missing rights.** Generate THIRD-PARTY-NOTICES, full texts, covered sources and build/relink instructions alongside each exact release. Reject unknown, expired or non-transferable dependencies for that delivery path. Test offline restore on a clean machine, including recipient rights to every required plugin. Review licence changes on upgrades even if APIs do not change. No manual green tick for rights we lack.
5. **Legal sign-off.** Before public licensing, obtain specialist Australian open-source counsel review of the extension permission, contributor rights, hosted interaction boundary, combined works, client agreements and mark policy. Before distribution, clear each shipping artefact. No legal sign-off or rehearsal occurred in this review.
