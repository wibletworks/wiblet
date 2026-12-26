# Checking a private build against a reviewed release

[build.ts](build.ts) implements a small part of [the compiler design](../../docs/architecture/07c-compiler.md). It works on data in memory. Neither site authors nor editors need to change anything. Plain templates and React pages keep their existing drawing contract. No command consumes this format yet. There is no new way to approve, publish, execute code or open a form.

## Try it as a developer or coding agent

From the repository root with Node 24, run the following. It needs no packages, login, network, service or cleanup.

```sh
node --input-type=module <<'JS'
import { readBuild } from './internal/publishing/build.ts';
import { sha256 } from './internal/publishing/delivery.ts';
const text = JSON.stringify({
  format: 1, compiler: '1.0.0', contract: 1, draw: sha256('drawing code'),
  live: null, plugins: [], operations: [], forms: [],
});
console.log(readBuild(text).digest);
JS
node --test internal/publishing/build.test.ts
```

Expect `c6b37a82e1683f5d93ea37d10dd1c1340e02916598e11b30e80f288d8fedf679` and eleven passing tests. The [working enquiry example](build.test.ts) also changes the package after review and tries a stage with an older form. Both must fail. All eleven passed locally with Node 24.22.1.

## Private format 1

Use `JSON.stringify` on a compiler-owned `Build`. Pass only the validated snapshot on to other components. The input limit is 256 KiB of UTF-8. Object key order and formatting whitespace are immaterial. Array order matters, so emit lists in stable order. Duplicate keys, escaped spellings, unknown fields and noncanonical numbers are refused. Only plain identifiers, enumerated values, versions, booleans, the contract number and digests belong in the schema. Never persist raw rejected input or echo it in diagnostics.

- `readBuild(text)` parses and recursively freezes a fresh snapshot. Its digest is the lowercase SHA-256 of the [canonical JSON](delivery.ts) of the whole build. Include format 1, an exact compiler version, a positive safe integer contract, and the existing drawing code digest in `draw`. Versions are three decimal components of at most six digits each without redundant leading zeros.
- `live` is null or the SHA-256 from `bundleDigest(buffer)` of one private server bundle, 1 byte through 4 MiB. Keep the actual immutable bytes separately under that digest. The checker reads them without executing or retaining them. It cannot detect credentials hidden in arbitrary bytes or labels. Compiler isolation, source review and credential exclusion remain necessary. Keep source maps, storage paths, addresses, stage names and secrets out of builds.
- Pin up to 32 plugins by unique ID, publisher, version and package digest. Use the [visitor ID grammar](../bridge/visit.ts) for IDs and operation name segments. Start with a lowercase ASCII letter, then lowercase ASCII letters, digits or hyphens, at most 61 characters total. Exclude `prototype` and all own names of Object.prototype. A plugin operation is `plugin.action`. The reserved `site` prefix instead takes one or two segments for the live bundle.
- Up to 128 operations (32 per plugin) declare an effect of `read` or `act`, an audience or right, input and ordered output fields. Each operation digest covers its declaration, provider pin or bundle digest, format, compiler and contract. Up to 128 forms each provide an ID, target, nonempty ordered field list and `presentation`, the digest of reviewed questions and privacy text. Fields have an ID of at most 60 characters excluding `wiblet-key`, a kind of `line`, `long`, `email` or `date`, and a boolean `required`. Each list takes up to 50 unique fields. No files.

## Map a declaration to a build

Try the [offline form builder](form.md) to produce a private snapshot and disabled preview from one pinned package. For the visitor add declaration with `from: 'form'`, use the following build operation. The [two-form test](build.test.ts) exercises this shape.

```json
{"id":"forms.send","effect":"act","by":"visitor","input":"form","output":[]}
```

Only pinned plugins with at least one targeting form can use this input. The accepted schemas are the exact forms in this build targeting the action. Enquiry can have name, from, message and day while question has just from and message. Never union or pad them. Existing array inputs still require an exact ordered match. Each form digest covers its own declaration and the target operation digest. Only the derived `/-/forms/<id>/<digest>` goes into markup.

For staff operations carry the declaration's `do` and `by` together with field arrays. List requires read, move and set require handle, export requires export and delete requires delete. List reads and mutations act. Export effect classification still needs agreement. None may receive forms. Only site operations can use `member`. These checks confer no permission. The future adapter must compare every operation against the exact validated package bytes, including its declared rights. A digest alone cannot establish that correspondence. The host must independently enforce owner approval, stage grants and caller rights. No agent access to entries.

Compared with Forms at `f9c17ef` and plugin declarations at `1db2afb`, the offline builder proposes required flags, presentation encoding and column checks. Stored answer mapping, results and the complete staff schemas remain unsettled. The tests use synthetic flags and presentation hashes. Earlier private examples with more than 32 plugins, nested plugin action names, reserved IDs or plugin member access must be corrected and reviewed again. Never modify sealed builds.

### Optional notifications

A consumer can request `email.transactional` major 1 for `submission.notice` through its pinned package declaration. The recipient is a setting reference and the template is `submission.notice.v1`. No additional build property, provider dependency, endpoint, credential or stage binding belongs here. A separate provider registers the capability. Only an explicit owner-approved selection of one compatible provider on that stage can enable notifications. Missing, ambiguous or revoked bindings leave intake available and alerts off. No fallback or backfill. The registry and dispatch are separate work.

## Check a frozen copy

1. Call `candidate(text, pages, bytes)` with an already validated delivery Manifest and a Buffer or null. It verifies the live bytes and drawing identity, refuses a sending page without any declared form, and hashes format 1, build digest, content digest and delivery manifest digest. Keep this digest inside the private reviewed record. The existing public manifest stays unchanged. The caller still checks every file, form placement, privacy and rendering. The module cannot verify these from identifiers alone.
2. Call `checkCandidate(text, pages, bytes, approvedDigest, stage)` again from retained bytes. Obtain the expected digest independently from the authorised review record. Never derive it from the incoming copy or latest draft. The Inventory comes from the authenticated destination and reports supported contracts, exact enabled pins and provisioned operation, form and bundle digests. A purely static build accepts null inventory and still requires a match with approval. A plugin alone counts as a live requirement here.
3. On any exception stop before switching. For a missing stage item, restore or provision the exact version and retry the same reviewed copy. For a changed payload, recover the original bytes or get a fresh review. Never rewrite a pin in place. Retain old builds with their compiler and helpers. A new format needs a separate reader and compatibility tests.

## Future integration only

[Reviewed publishing](README.md) will need to bind the candidate to the destination, base generation and policy, then recheck current authority. Current draft agents cannot approve or publish. Under the [target policy](../../docs/specification.md#full-owner-and-never-expires), check approval and publication separately for people and agents, including independent review by root person. Transfer the exact copy privately and keep it inactive. Preflight destination identity, contract support, plugin availability, allowed capabilities, keys and recoverability. Provision the immutable live artifacts and compatible data changes. Recheck inventory and authority before one atomic pointer switch for pages and live operations. A failed check leaves the previous release serving. Going back requires another compatibility check and must preserve operational data. Static releases skip live provisioning. Ordinary site code and plugin changes should require no container rebuild.

Before taking an attempt, match both form ID and full digest to the sealed live build or a still-eligible retained build during the proposed seven-day grace window. Never resolve by name alone or substitute today's schema for an old page. Enforce current policy even for retained versions. This lookup and expiry are future runtime work.

Development, Test and Production each need an independently deployable Bridge with its own PostgreSQL, worker, network, storage, runtime keys and upgrade schedule. A shared machine still shares hardware failures. External integration keys are separate by default and sharing requires a warned, explicit owner override. Runtime keys never cross stages. Stage isolation, recovery, secrets, parser and Forms integration, and independent review remain outstanding for this path. These tests establish no runtime or gate acceptance.

### Project-owned admin views

A site developer should be able to add an enquiry list in the site project using the installed plugin’s public read and action operations, without forking the plugin. Compile and version the view separately. Future private admin build metadata may pin the extension digest, installed package and exact operation contract versions. Keep view definitions, staff data and admin assets out of public release bytes. An admin-only edit should leave the website candidate digest unchanged. Publishing or rolling back the website must never activate or revert an admin view.

The admin host must check the installed operation versions and enforce the current user’s rights on the chosen stage for every call. For example, a reader may list enquiries but cannot save a note without handle permission. A custom view cannot widen that access, read secrets or query the database directly. Refuse incompatible operations and restore a reviewed compatible view. Never include unreviewed arbitrary project code in either bundle.

Format 1 has no admin extension property. The separate admin view contract will define its schema, renderer and API. Before integration, verify that a view-only edit leaves public bytes identical, that a changed plugin contract disables incompatible calls and that revoking handle permission blocks the next write from an already open view.
