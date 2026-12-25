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

Expect `c6b37a82e1683f5d93ea37d10dd1c1340e02916598e11b30e80f288d8fedf679` and eight passing tests. The [working enquiry example](build.test.ts) also changes the package after review and tries a stage with an older form. Both must fail. All eight passed locally with Node 24.22.1.

## Private format 1

Use `JSON.stringify` on a compiler-owned `Build`. Pass only the validated snapshot on to other components. The input limit is 256 KiB of UTF-8. Object key order and formatting whitespace are immaterial. Array order matters, so emit lists in stable order. Duplicate keys, escaped spellings, unknown fields and noncanonical numbers are refused. Only plain identifiers, enumerated values, versions, booleans, the contract number and digests belong in the schema. Never persist raw rejected input or echo it in diagnostics.

- `readBuild(text)` parses and recursively freezes a fresh snapshot. Its digest is the lowercase SHA-256 of the [canonical JSON](delivery.ts) of the whole build. Include format 1, an exact compiler version, a positive safe integer contract, and the existing drawing code digest in `draw`. Versions are three decimal components of at most six digits each without redundant leading zeros.
- `live` is null or the SHA-256 from `bundleDigest(buffer)` of one private server bundle, 1 byte through 4 MiB. Keep the actual immutable bytes separately under that digest. The checker reads them without executing or retaining them. It cannot detect credentials hidden in arbitrary bytes or labels. Compiler isolation, source review and credential exclusion remain necessary. Keep source maps, storage paths, addresses, stage names and secrets out of builds.
- Pin up to 64 plugins by unique ID, publisher, version and package digest. Use the [visitor ID grammar](../bridge/visit.ts) for IDs and operation name segments. A dotted operation starts with the plugin ID or the reserved `site` for the live bundle. At most 128 operations declare `read` or `act`, `visitor` or `member`, and ordered input and output fields. Each operation digest covers its declaration, provider pin or bundle digest, format, compiler and contract. This subset describes data shapes. It grants no rights.
- Up to 128 forms each provide an ID, `to` such as `forms.send`, a nonempty ordered field list matching a visitor action's input, and `presentation`, the digest of the compiler's reviewed questions and privacy text. Fields have an ID of at most 60 characters excluding `wiblet-key`, a kind of `line`, `long`, `email` or `date`, and a boolean `required`. Each list takes up to 50 unique fields. No files. A form digest covers its declaration and target operation digest. Only the derived `/-/forms/<id>/<digest>` goes into markup. This proposed compiler representation still needs agreement with Forms on presentation encoding and resolving different field sets for one generic action.

## Check a frozen copy

1. Call `candidate(text, pages, bytes)` with an already validated delivery Manifest and a Buffer or null. It verifies the live bytes and drawing identity, refuses a sending page without any declared form, and hashes format 1, build digest, content digest and delivery manifest digest. Keep this digest inside the private reviewed record. The existing public manifest stays unchanged. The caller still checks every file, form placement, privacy and rendering. The module cannot verify these from identifiers alone.
2. Call `checkCandidate(text, pages, bytes, approvedDigest, stage)` again from retained bytes. Obtain the expected digest independently from the authorised review record. Never derive it from the incoming copy or latest draft. The Inventory comes from the authenticated destination and reports supported contracts, exact enabled pins and provisioned operation, form and bundle digests. A purely static build accepts null inventory and still requires a match with approval. A plugin alone counts as a live requirement here.
3. On any exception stop before switching. For a missing stage item, restore or provision the exact version and retry the same reviewed copy. For a changed payload, recover the original bytes or get a fresh review. Never rewrite a pin in place. Retain old builds with their compiler and helpers. A new format needs a separate reader and compatibility tests.

## Future integration only

[Reviewed publishing](README.md) will need to bind the candidate to the destination, base generation and policy, then recheck human authority. Agents cannot approve or publish. Transfer the exact copy privately and keep it inactive. Preflight destination identity, contract support, plugin availability, allowed capabilities, keys and recoverability. Provision the immutable live artifacts and compatible data changes. Recheck inventory and authority before one atomic pointer switch for pages and live operations. A failed check leaves the previous release serving. Going back requires another compatibility check and must preserve operational data. Static releases skip live provisioning. Ordinary site code and plugin changes should require no container rebuild.

Development, Test and Production each need an independently deployable Bridge with its own PostgreSQL, worker, network, storage, runtime keys and upgrade schedule. A shared machine still shares hardware failures. External integration keys are separate by default and sharing requires a warned, explicit owner override. Runtime keys never cross stages. Stage isolation, recovery, secrets, parser and Forms integration, and independent review remain outstanding for this path. These tests establish no runtime or gate acceptance.
