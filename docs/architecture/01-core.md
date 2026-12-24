# 01 · Core, storage and runtime schemas

G0 design draft · [Architecture](../architecture.md) · [Plugin contract](02-plugins.md) · [Baseline evidence](../evidence/g0/README.md)

**One definition drives every interface.** A schema manager adds an Artist collection, gives it a name field and relates it to Exhibition. The editor can immediately pick an artist. An external agent sees the same permitted choices. Neither needs a source rebuild. A new executable field type still requires installation of reviewed code.

## 1. What belongs where

Use PostgreSQL as the sole supported primary database. Keep the database structure stable when a site changes ordinary field definitions. Use typed relational constraints for identity and references, validated JSONB for scalar values, separate logs for collaborative text and immutable files for assets. This is not an ORM model generated per collection.

| Alternative | Why not start there? | Revisit if |
|---|---|---|
| Table per collection | An ordinary admin action becomes a DDL migration. Difficult to coordinate with old revisions and plugins. | A measured hot collection needs a generated read model. |
| Flat JSON records | The [control](../decisions/G0.md) accepted a wrong type and exposed an inaccessible artist ID. | Never as an unvalidated system of record. |
| One row per scalar | Simple indexing but joins and revision reconstruction grow with the field count. | A particular reporting workload needs a narrow secondary index. |

## 2. Logical records, not final DDL

Scope every key below by site. Use composite foreign keys, not a site filter applied by the UI. A space is an editable history; a stage is a website destination. Default to one space. A future independent space can share immutable ancestors, never mutate another space’s head.

| Record | Identity and constraints |
|---|---|
| Collection / field | Permanent IDs; labels and slugs are mutable. Each definition records its owner and provider. Never reuse retired IDs. |
| Schema revision | Immutable, with collection ID, parent, constraints, field types, conditional rules and exact type-provider versions. One active pointer per space and collection. |
| Entry / revision / head | Stable entry and collection. Each revision records parent, schema revision, actor, delegator, operation, scalar values and field clocks. A head maps `(space, entry)` to a revision. An edit appends history, not a mutable JSON overwrite. |
| Edge | Source revision, field ID, stable item ID, ordinal and target entry. Target must match the declared collection and have a head in the same permitted space. Release manifests separately pin the resolved target revision. |
| Asset placement | Permanent ID for the owner, field, stable item and slot. Version the asset revision, crop and alt override with the owner revision. Separate mobile sources use distinct slots. See [Media](11-media.md). |
| Text stream | Space, entry, field, document epoch, sequence, operation ID and author. Checkpoints retain the materialised value, reconstructible collaborative state and update watermark. |
| Operation / outbox | Unique site, principal, operation name and retry key. Store input fingerprint, committed result reference and event. Duplicate retries do not emit new events. |
| Route / release | Unique normalised path per site, space and locale for drafts. A page or routed entry is the single canonical owner. Each stage points to a frozen release, never to an editable head. |

Keep a current-edge projection for reverse lookups, updated with head changes. Historical edges do not reserve a live one-to-one slot. Enforce uniqueness in that projection for exclusive relationships. Reject deletion of an actively referenced target by default and offer reassignment. When a link is protected, return a generic refusal without the hidden ID, source, count or relationship details. Removing an entry from drafts never removes retained public bytes.

## 3. Compile the definition once

```json
{
  "collection": "exhibition", "schema": 7,
  "fields": [
    {"id":"f_title", "type":"core.text", "required":true},
    {"id":"f_artist", "type":"core.link", "target":"artist", "max":1},
    {"id":"f_credit", "type":"studio.credit.line", "required":false}
  ]
}
```

These are synthetic stable IDs. The site owns the credit field instance and its values. The plugin owns the type, not the Exhibition record. The registry links the exact package and definition revision. Unknown types, cycles in computed defaults, conflicting IDs and unsupported constraints prevent activation. Restrict conditions to a typed expression set; no arbitrary script in schemas.

Compile an immutable descriptor for server validation, generated controls, storage codecs, query operators, template compatibility, HTTP schemas and MCP discovery. Cache by site, space, schema and provider lock. Apply current policy after compilation for every read; never cache one principal’s filtered descriptor for another. An unknown type blocks a **new** schema activation. Losing a provider does not deactivate an existing schema. Retain its immutable declarative rules, mark affected fields unavailable and read-only, and enforce the [disable policy](02-plugins.md). A build-time TypeScript client is a convenience, not authority.

## 4. One write, end to end

```json
{
  "operation":"entry.patch", "space":"shared", "entry":"show_2",
  "schema":7, "retryKey":"edit_84",
  "changes":[{"field":"f_credit", "expectedClock":3, "set":"Courtesy of the artist"}]
}
```

1. Authenticate. Resolve the site and current grants, including agent delegation. Reject unknown paths, duplicate changes, unexpected fields and operations outside scope. Omission means unchanged. Explicit clear is a separate operation on a nullable field.
2. Acquire the current schema and authority fences and lock the head. Resolve idempotency before testing the old field clock. Equal key and payload returns the prior result filtered through current access. A changed payload with the same key is a conflict. Never replay side effects.
3. Compare affected clocks. A stale edit to a different field can be rebased on the current head only after revalidating the resulting record. Same-field races return a permitted comparison. An image conflict must be resolvable by keyboard. Never choose the last arriving image automatically.
4. Validate using the pinned compiled schema. Check field permissions on the patch and validate the full merged result, including conditional constraints. A relation write needs both link rights and access to the target. A raw ID in a scalar is not a relationship. Resolve only declared references. Lock target heads in stable order or retry on a changed read set.
5. Commit the new revision, edges, head, audit, receipt and outbox together. Only then report Saved. No provider network calls inside this transaction. On uncertain connection loss query by operation ID. Realtime text updates also carry schema and epoch and are acknowledged only after durable storage.

Filter before totals, search, sorting, pagination, embeds, exports and events. Do not expose the existence of restricted links through IDs, labels or distinct errors. A user must be able to change the title without reading, clearing or echoing a protected field. Disallow queries on restricted fields. Index frequent fields with typed projections only after measuring a representative list query.

## 5. Evolving the model

A rename keeps the ID. An optional addition leaves old values absent. A default applies on new entry creation, not silently on read. Required additions need a verified backfill. A narrowing constraint, type change or retirement requires an impact report covering entries, templates, plugin locks and active edits.

**Text commit boundary.** In each installation/site/workspace/document epoch, enforce unique sequence and unique operation ID in storage. Under the document lock validate against committed state and current authority, append and advance the head atomically, then acknowledge and broadcast. A retry with the same actor, key and payload returns its receipt after access checks; other reuse fails. Resume from the committed watermark, including after a crash between commit and broadcast. Reset ephemeral presence on restart. G1 refuses a second writer. Before scaling, test competing writers, exactly one winning claim per generation and ordered replay of distinct accepted edits. Scalar undo is a new conditional patch, never deletion of history.

For G1, support additions and label changes. For later destructive changes: plan against pinned heads, pause affected writes, close and checkpoint text rooms, migrate into a shadow generation, validate every record and relation, then switch the generation only if the source still matches. An interrupted migration leaves the old generation active. Reject old-epoch updates; retain recoverable user input. Rollback after new writes needs a reverse migration or a new candidate, not a pointer reset that loses edits.

Freezing resolves dependencies from one consistent cut of acknowledged heads. Pin public values, exact revisions, media derivatives and renderer contract. A stale or inaccessible dependency is a review problem, not a reason to fetch the latest record. An approver must be authorised to inspect the entire candidate, including its dependencies. No approval of a redacted preview. Route the request to an eligible reviewer without disclosing hidden records. Otherwise keep it blocked. For a shared artist change show both affected exhibitions. Do not silently expand a one-page correction into a site-wide change.

## 6. First proof, not a completed implementation

[Collections made in the admin](01a-collections.md) is the G1 design for this.

Use one built-in field through the contribution contract, not a running third-party plugin. Give two exhibitions the same artist. Create a collection through the admin, inspect via MCP, change a label and submit the same valid and invalid operations via all three interfaces. Capture persisted heads, events, browser feedback and filtered responses. Then run [the shared failure cases](02-plugins.md#acceptance-cases). No real site data.
