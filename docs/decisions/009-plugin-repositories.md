# Plugin repositories and the public SDK

**Direction agreed by the owner, 25/12/2026.** This is a decision about the future division of the code, not a new installation feature. No repository has been created or moved, no package has been published, and there is no permission here to install or enable anything. See the [plugin design](../architecture/02a-plugin-system.md) and [G3 gates](../architecture/07d-what-g3-builds.md).

## Where the code belongs

| Repository | Future responsibility |
| --- | --- |
| `wibletworks/wiblet` | The platform, host and compiler, the versioned public Plugin SDK, specification, compatibility test kit and curated guides. Keep the current built-in package snapshots and their tests for conformance until the hand-off below. |
| `wibletworks/wiblet-plugin-forms` | Official Forms package, its site helpers, declared operations, owner and developer guides, independent tests and releases. |
| `wibletworks/wiblet-plugin-resend` | Official Resend implementation of the generic transactional email capability, its settings, secret requirements, adapter tests and releases. |
| `wibletworks/wiblet-plugin-template` | A starter for anyone’s independent plugin, including a third-party publisher, with only public interfaces and synthetic local exercises. |

The last three names are proposed, until the owner asks to create them. Keeping all changes in the core forever makes plugin authors depend on its internals and release cycle. Splitting now would instead move an unproved contract, duplicate the same work and obscure which version was tested. The split comes after conformance and one real isolated runtime journey. Preserve existing licensing and notices; a separate repository does not grant licence exceptions. Follow the [owner’s licensing decision](direction.md#licence--25122026) and any required further review before distribution. This note neither chooses another licence nor changes existing permissions.

Forms asks for `email.transactional`, major 1, for an optional `submission.notice`. It does not depend on Resend’s repository, package ID, key, endpoint, implementation or presence. The owner independently approves a stage’s compatible provider and its bounded sender and recipient. Without that grant, the form keeps its ordinary receipt without sending; a later provider choice must not turn an earlier suppressed notice into a send. A different provider can implement the same public capability without a Forms or core special case. Resend-specific configuration stays in Resend and the host’s stage-local secret service.

## What is kept until extraction

The following are exact **offline candidate** pins from local reviewed package snapshots, all publisher `wiblet-works`, declaration contract 1. They are not installed packages or released assets. The public contract validator at `2ce2a1a` was used to hash every tracked package file as data (not to import plugin code). The actual 1.1.0 package is different from an earlier synthetic in-memory 1.1.0 used in a test; never admit both histories as the same version.

| Package | Candidate and folder | SHA-256 package digest |
| --- | --- | --- |
| `forms` 1.0.4 | `2df1f8b9`, `plugins/forms/` | `b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd` |
| `forms` 1.1.0 | `2df1f8b9`, `plugins/forms-1.1.0/` | `c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341` |
| `resend` 0.2.1 | `ba614250`, `plugins/resend/` | `b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8` |

A package pin is publisher, ID, version and the hash of the validated bytes. A separate manifest hash, release artefact checksum and build digest serve different purposes; none can stand in for another. Keep the snapshots unchanged and the tests tied to these exact pins until the first genuine isolated runtime end-to-end check, public SDK stability and independent review. No substituting latest branch tips or silently rebuilding a published version.

At extraction, retain meaningful author/commit history, provenance and notices. Independently reproduce each reviewed package, publish immutable release artefacts with checksums and signatures, and retain the old exact compatibility fixture pins, test expectations and curated guides in the core. If moving files changes bytes, it is a new version, not the old pin. The SDK kit must run against a third-party example using its public interface alone. Do not lose old fixture history or weaken a test just to complete the split.

## The SDK as a contract

Publish a versioned, documented interface and compatibility kit from the core, with stable examples, types/schema, value and size limits, error vocabulary, compiled-artifact format, declarations and supported capabilities. Keep SDK release version, declaration `contract` (currently 1 in offline exercises), individual capability major, and plugin package version distinct. Document compatible host/SDK pairs and the declared capability majors in a matrix. A compatible change retains the old contract and its tests; an incompatible change needs a new version, explicit support on the host, a migration and an independent review. Do not guess compatibility from a package’s version or make an unknown declaration work by falling back to private code.

The host is the authority, not a plugin’s tests, version or signature. On a captured immutable file inventory, verify the trusted publisher, manifest and supported contract, full pin, release checksum/signature and approved trust record. Validate all paths and bounded declarations; refuse unknown or malformed fields, dependencies, incompatible builds and unexpected files before execution or staging. Verify each plugin’s requested operations, capabilities, stage, rights and version against fresh trusted host state again at every boundary. Passing CI or being in an official repository is not permission to run or to receive a credential. Keep installation **off** until an explicit owner approves that exact stage pin and the operations it needs. Do not clone or run Git repositories from the runtime; import a reviewed local release artefact. Nothing requires Tailcat, a hosted registry, a source account or a network connection to inspect a package. Publishing a GitHub release is a separate publisher workflow, not an installer dependency.

## What the starter must teach

The future template uses only the public SDK. It should contain the sections below, with an invented publisher, data and addresses. An author can replace the example but not bypass the host checks.

| Part | What it shows |
| --- | --- |
| Package and declaration | `plugin.json` with stable publisher/ID/version/contract, declared tables and provisioning, required capabilities, operations and explicit least privilege. Examples show generic consumer and provider roles without naming a real key or service. Provision from declarative schema in a reviewed stage transaction, not arbitrary SQL. No secret in source, fixtures or logs. |
| Rights and settings | Visibly off by default; separate read, handle, export, delete and other declared rights; bounded rows/columns, explicit owner decisions, denial/expiry/revocation and auditable changes. Do not accept a role, table, destination, stage or secret selected by untrusted input. Never hand raw database access or a host credential to a plugin. |
| Admin and project extension | Use host-rendered native registered pages, design tokens and controls with strict schemas, bounded data and host-authorized operations. A site developer uses a separate reviewed project view declaration to extend an allowed plugin page without modifying private APIs or granting extra rights. Optional custom elements are future isolation work: use a clear native fallback until a separate sandbox, bounded versioned channel, no DOM/network/storage/session/secret access, keyboard escape and failure recovery have been proved. Test both Day and Ink, keyboard, phone and zoom. |
| Developer environment | An isolated personal Development Bridge linked to the existing management server through an approved, scoped pairing. Only its own synthetic data, packages, tests and separate credentials; no Test/Production data, grants or publication authority. Connectivity may be local or use an owner-approved transport without a mandatory Tailcat dependency. This developer workflow is proposed, not a command to use now. |
| Tests and manuals | Contract, hostile inventory and malformed manifest, permissions, stale grant/replay, cross-stage isolation, receipt and undo/recovery, dependency and compatibility-matrix cases, and local disposable PostgreSQL integration under a verified isolated fixture. Include owner/user steps, developer examples, refusals, upgrade/rollback and cleanup instructions. Test with an unfamiliar developer who uses only the guides and public SDK. |
| Release and deployment | Independent clean-build CI across supported host/SDK versions; immutable package, version, digest, archive checksum, signature and provenance; reviewed published release workflow. A stage owner pins an artefact and reviews migration/rollback and retained records separately for that stage. Secrets remain stage local and inaccessible to a project, other plugins or the publisher. Never activate, migrate or send on someone else’s behalf merely because the fixture passed. |

## Acceptance before the split

1. **Runtime evidence first:** run a disposable real HTTP → visitor receipt → actual isolated stage PostgreSQL → authorised native admin record journey with the actual Forms 1.1.0 declaration, and a separately approved mock email provider. Demonstrate no provider/off/revoked/expired grant and denied read/handle, exactly-once receipt and notice decisions, clear failure and recovery; no real addresses, delivery, credentials or owner data. Repeat after restoring a stage without admitting stale authority. Keep the genuine 1.0.4→1.1.0 upgrade, schema/pin and rollback checks.
2. **Public interface gate:** publish the candidate SDK specification and compatibility matrix in the core, test bounds, malicious packages, stale grants, both native/admin and project extension, and independent isolation. A new developer must build and check the starter and a second compatible provider from the docs without private host imports. A custom element may remain unavailable; native pages must work without it.
3. **Extraction gate:** independently review history, artefact contents, licences/notices, version/digest/manifest/checksum/signature, compatibility tests and preserved fixture pins. Owner approves creating the named repositories and separate release publication. Repeat end-to-end checks with release artefacts, not source branches; host installation remains off by default.
4. **Later operational acceptance:** require exact-head CI, stage-scoped owner approvals and manual checks including actual permission denial, secret isolation, upgrade/restore and rollback. Record the limits of each test; human G0–G3 acceptance, production deployment and any real email are separate decisions. None is proved by this design or the offline pins.

Revisit this decision if the runtime and SDK do not give an independent third-party implementation the same authority boundary as the built-ins, or if extraction cannot preserve the reviewed artefacts and their history. Keep snapshots in the core until those conditions are accounted for; do not create repositories simply to satisfy this plan.
