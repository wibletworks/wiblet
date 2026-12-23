# 27 · Data architecture and migrations

G0 discussion draft. Extends 01 (runtime schemas), 08–11 (releases, workspaces, collaboration, media), 17 (contacts), 20 (distribution) and 25B–C. PostgreSQL is the agreed primary database. This proposes behaviour, not applied migrations or a new runtime. The critical failure is restoring yesterday’s design and silently losing today’s enquiry.

## Confirmed product decisions

1. Support admin-defined and code-defined content models, with one explicit authority per definition. Preserve plugin-owned definitions and controlled ownership transfer.
2. Offer optional, extensible business data contracts through the SDK for exchange between plugins. Do not mandate a common internal database layout.
3. By default preserve retained published releases, named milestones and explicitly protected revisions with their recovery dependencies. Automatically consolidate older ordinary edits under configurable retention rules. Never reclaim dependencies needed for restoration or active work. Consolidation does not reset operational records or override lawful erasure requirements.

Implementation mechanisms and test plans below remain proposals.

## A field changes while the site stays live

A gallery has two exhibitions with the same artist. One is live; its redesign is in a separate workspace. A new design replaces a free-text venue with a relationship to a Venue collection. A submitted form arrives from yesterday’s browser tab. The operator must be able to see exactly which venues can be matched, resolve ambiguity, preview the affected pages, publish the new design and restore the old release without replaying or deleting the enquiry.

## Authority and storage

- Editorial: stable page or entry IDs, schema revisions, fields, links, routes, navigation, global overrides and media placements. Workspace heads select revisions. A release pins resolved public projections and dependencies, never moving heads. Reusable templates and bespoke pages use the same record contract. A routed entry owns its path directly; do not create a duplicate page.
- Operational: live contacts, consent, enquiries, stock, reservations, deliveries and jobs. Use domain transactions and explicit compensation, not editable branches. Test uses separate fixtures and credentials. A published product description may roll back; stock is rechecked at reservation. Historical price belongs on the order, not a lookup of today’s catalogue.
- Control: grants, identity, secrets, service bindings and runtime trust are evaluated now. Preserve audit evidence without embedding credentials or full personal payloads. A rollback cannot reinstate a revoked grant.
- Source and files: Git holds site source and code-owned declarations. Local private filesystem or S3 holds versioned bytes. PostgreSQL records object identities, references and integrity. Retain approved derivatives independently of source storage. Search and reverse indexes are rebuildable, never authoritative.

## One owner for each definition

A site-defined collection may be managed in the admin or supplied by reviewed site code. A plugin owns its type implementation, not all records using it. Each definition has one authority, stable ID, owner and revision. Other interfaces propose changes to that authority. For an admin-owned schema generate types; for a code-owned one generate a reviewable source change. Transfer ownership explicitly, preserving IDs, validating references and fencing the prior writer. Never infer a transfer from a matching label. A design default is inherited unless overridden; a record creation default does not rewrite old records.

## Logical persistence contract

Scope keys and foreign keys by site. Separate stable identity, immutable revision, mutable workspace head and stage release pointer. Store validated scalar values as JSONB keyed by stable field IDs. Real links use typed rows with owner revision, field, item ID, position and target. A release pins the target revision. Use relational uniqueness for paths, external IDs, retry keys and exclusive relationships. Link removal is not target deletion. Prevent deletion of active targets by default, allow authorised reassignment, and respect historical retention. Filter before pagination and counts; never disclose restricted dependencies through impact reports. Cyclic content links can exist; limit expansion and reject recursive render or computed-value cycles. Index only measured query paths.

Append snapshots for typed edits first; share unchanged objects across workspaces. Persist rich-text updates with author, schema, epoch and sequence before acknowledgement. Compact from proven checkpoints, preserving reconstructible history for retained revisions. Group edits for the history UI separately from durability. Restore creates a new draft revision using current validation; if incompatible, preview mapping or read-only inspection. Never mutate history to effect undo.

## Writes and publication

Authenticate and scope the operation. Resolve retry identity before stale clocks, comparing the payload fingerprint and reauthorising any returned result. Check schema, epoch, current grants, touched field clocks and relation targets under consistent locks. Revalidate merged values without requiring the caller to read protected fields. Commit revision, edges, head, audit, receipt and outbox atomically. Emit no external effects inside the transaction. On lost acknowledgement retrieve the receipt. Never infer failure from timeout. An authorised freeze takes a consistent cut and pins dependency revisions, media, code, plugin packages and target-specific output. A change to a referenced artist can affect both exhibitions; approval covers the selected result, not unrelated drafts.

## Migrations are different operations

1. Platform SQL: expand storage compatibly, deploy compatible readers/writers, perform resumable backfill, verify under concurrent activity, then retire old paths only after the rollback window and compatibility checks. Old Bridge payloads must still be decodable. Mixed incompatible binaries block upgrade.
2. Editorial schema: label changes preserve identity, optional fields start absent. Required additions require verified backfill. Type changes, tighter rules and removal require impact review. For a venue conversion introduce a new relation ID, retain the original field and proposed mapping. A label match is a suggestion, not evidence of identity. Require explicit mapping for ambiguous values. Never coerce unknown into empty. Compare drafts, deployments, API consumers, comments, templates, workflows and plugin bindings. Unknown external consumers remain an explicit risk.
3. Plugin data: run versioned, scoped steps against a private namespace. Require dry-run impact, storage headroom, tested recovery path and explicit migration authority. Do not grant arbitrary SQL on core. Support forward repair where reversal would lose newer writes. Separate package activation from website publication.

Plan against pinned inputs. For incompatible editorial changes fence affected writes, checkpoint collaboration, build a shadow generation, verify all rows and links, then atomically switch only the intended workspace if inputs and authority still match. Resume by migration ID and batch checkpoint. On pre-switch failure discard no source values and reopen the original; on uncertain switch inspect the committed generation before retry. Preserve pending edits for explicit rebase. Old workspaces remain on their own schema until explicitly migrated; cross-schema promotion requires a reviewed mapping. Do not promote the transformation as a live website change. Avoid long transactions and global downtime; if safety requires a maintenance window, say so before starting.

## Plugin exit and retention

Allow simple plugin-owned collections and separately scoped operational stores with conditional writes and outbox. Disable stops execution, retains data and makes unavailable fields read-only. A replacement must declare mapping, version and reconciliation. Do not assume shared capabilities imply compatible private data. Preserve original IDs or an explicit translation table, source provenance and deduplication keys. Reconcile in-flight receipts before enabling a replacement writer.

Retain full named release dependencies while the release is restorable. Protect workspace heads, common ancestors, outstanding proposals, unresolved comments, migration checkpoints and applicable holds. Prune only after reachability and policy checks, a dry-run report and grace period. Distinguish archival, irreversible erasure and off-host backup expiry. Keep personal data out of public release history by default. If an erasure invalidates a retained release, mark it unavailable rather than silently rewriting an approved manifest. Restore backups fenced from external effects; reconcile later suppressions, deletion records and receipts before reopening. An exported public copy cannot be recalled automatically.

## Independent review · amendments

Claude Sonnet identified two failure paths. Adopt the cross-schema check: map each entry using the source revision, field clock, value fingerprint, target revision and mapping version. In the new schema the old field is read-only provenance. Fence the affected workspace, not shared immutable ancestors. A later old-space correction from Studio 4 to Studio 4B or a changed target invalidates that mapping. Require fresh resolution before promotion, including direct stage publication across the transition.

Clarify public intake using 07 rather than applying editor clocks. Preserve pinned form decoders through supported release and retry windows. Check current policy; for keyed attempts resolve a prior receipt scoped to site, trusted stage, form and unique attempt before applying new-write constraints. Compare canonical submitted fields under the original contract, not a new schema or raw transport bytes. Return only a safe acknowledgement, never personal data by retry key. Retain necessary validated context and stable references under retention policy, not unrestricted raw request bodies. A revoked binding cannot accept new writes. Unsupported forms give an explicit recovery path. No exactly-once claim for unkeyed posts. Test an old tab, lost acknowledgement, retry after upgrade and retry after rollback: one durable keyed enquiry and one outbound intent. Run with Forms at its integration gate, not as an extra G1 dependency.

## Evidence required

G1: create Artist and link two exhibitions, rename a label and add an optional field, reject stale/hidden writes across admin, API and MCP, lose an acknowledgement and retry, restore an old release while keeping a newer durable edit-operation receipt and draft. Visitor Forms receipts belong to G3. Gate destructive conversions, provider transfer and pruning separately. Later rehearse interrupted venue migration before and after switch, stale collaborative edits, independent workspace promotion, old Bridge reconnect twice, provider loss, retained media and restore on a clean offline host. Measure storage growth and recovery time before promising retention periods. No runtime tests claimed here.
