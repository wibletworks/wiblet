# First draft storage check

This is an internal, synthetic database test, not a server or an installation. From the repository root use Node 24 (tested 24.24.0, native TypeScript stripping, not a typecheck), pnpm 12.30.1 and Docker Compose with `up --wait` (tested v5.8.1 on Linux x86-64). No application dependencies. Prepare the pinned PostgreSQL image in compose.test.yaml and the pnpm cache first. An empty cache needs an approved connected preparation step (`pnpm install --frozen-lockfile --ignore-scripts`); the test never pulls an image.

```sh
pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm test
```

With the image loaded, `node --test internal/persistence/draft.test.ts` also works without pnpm. Run once at a time per checkout on a local, trusted Docker engine. The test uses a checkout-specific Compose project, a new schema per run and a retained test volume. It restarts and stops its own PostgreSQL service. No TCP listener, network or host port. Local trust inside this test container is for synthetic data only. Never use this configuration for an installation. If interrupted, check `docker compose ls`, match the project to this checkout and stop it with `docker compose -p <project> -f compose.test.yaml stop`. Keep the volume for diagnosis. If the image is missing, load the exact digest before retrying.

## Access decisions

The owner approved these for G1A on 23/12/2026:

1. **Grants** live in the same PostgreSQL database as drafts, so one transaction can check a grant and save.
2. **Draft IDs** inside the server are unique and opaque. The database enforces which site each belongs to.
3. **Revocation** takes turns with saves. Every wait has a limit, and a timeout never saves or grants anything.
4. **Field permissions** follow one policy. Admin, HTTP and MCP must all call it, with no separate rules of their own.

Sign-in is not decided. Actors here are synthetic names. The sections below say which parts exist.

## Which site a draft belongs to

`SELECT create_draft('north', 'home')` creates an empty draft and returns its stored ID, a random UUID. `north` is the site and `home` is the ID clients use. The same name on another site is a separate draft. Never send the stored ID to a client.

The database refuses a second draft with the same site and name, a stored draft mapped twice, and any change to or removal of a mapping. There is no way to rename, move or delete a draft yet. Each needs its own design, because grants and receipts depend on the mapping.

Drafts added straight to `drafts` have no mapping. Only storage tests do this.

## Who may read and save

`draft_grants` holds one row for each actor, site, draft, action (`read` or `save`) and field. The host adds and removes rows with ordinary SQL. Rows can carry an expiry.

```sql
INSERT INTO draft_grants (site, name, actor, action, field) VALUES ('north', 'home', 'ed', 'read', 'title');
SELECT * FROM load_draft('north', 'home', 'ed'); -- 1 | {"title": "Open day"}
```

- Nothing is allowed without a row. There is no "all fields" grant, so a field added to a site later stays closed until someone grants it.
- A grant cannot name a draft its site does not have.
- `load_draft` returns the granted fields only. It gives no row when the actor may read nothing, and does not say whether the draft exists.
- It does not mark that something was withheld. The revision number counts every edit, so a reader can tell that some field changed, but not which.

`save_draft(site, name, actor, operation, base, body)` saves on the same terms. Send every field the actor can read, with their changes:

| The body | Result |
| --- | --- |
| Changes fields with a `save` grant | Saved. Fields the actor cannot read are kept as they are. |
| Repeats a field that may be read but not saved | Allowed while the value is unchanged. Changing or adding it is `denied`. |
| Names a field the actor cannot read | `denied`, whether the value is right, wrong or absent from the draft. This holds even with a `save` grant, so saving a field needs both grants. |
| Leaves out a readable field that has a value | `stale`, nothing written. The sender's view is out of date, perhaps because access was just widened. Read again and retry. |

Leaving a field out never deletes it. Send `null` to clear one.

A retry is checked against current grants before its receipt. It is `denied` if the actor can no longer read every field it named, or no longer save every field it changed. Otherwise it returns the original revision, even if the actor has gained fields since. `edit_requests` records which fields each request named, because the stored body also holds fields the sender never saw. Do not prune it.

### Taking access away

Delete the grant rows, or update them to narrow or expire them. The database makes the change wait for a save of that draft already in progress, and makes later saves wait for the change. When your transaction commits, no save that relied on the old grant can still land. Commit promptly: while it is open, saves to that draft wait.

| What waited | Limit | After the limit |
| --- | --- | --- |
| A save | 3 seconds for the draft | An error, nothing saved. The client repeats the same request. |
| A revocation | 8 seconds for each draft | An error and **access is unchanged**. Tell the person it has not taken effect and try again. |

Repeat the whole revocation if it fails. One statement that covers several drafts changes all of them or none. The limits are provisional, to be reviewed against measured saves.

A read does not wait. One that began before the revocation committed may still return what the actor could see then.

`granted_fields` is the single field policy. Any new way to read or save must call it. Do not copy its rule into an API, MCP tool or screen.

Not built: roles, teams, collection-wide grants, explicit restrictions, delegation from a person to an agent, and a record of who granted what. The [identity guide](../../docs/architecture/16-identity.md) needs all of these. Until delegation exists, give an agent its own narrow rows.

## Storage contract

At READ COMMITTED, lock one existing draft before looking up an attempt. A complete JSON object is the next draft value, not a patch. Each successful edit is also its receipt. Retry with the same draft, authenticated actor, operation ID, base revision and JSON value. Return the original revision even after later edits. Reject changed intent (`mismatch`), out-of-date new writes (`stale`), absent drafts (`missing`) and invalid input (`invalid`). Re-read and reconcile stale work rather than retrying over a newer value. Only acknowledge after transaction commit. In a `REPEATABLE READ` or `SERIALIZABLE` transaction, `save_edit` raises an error and saves nothing, because it could not see an edit committed while it waited. Correct the caller's transaction, then repeat the save.

The tests discard a reply, verify a different PostgreSQL start time, retry, then check stored rows and actor/draft isolation. Normal restart is not a power-loss test. The harness uses fixed SQL fixtures only. No public SQL access: integration still needs stored site mapping and grants, field schema validation and migrations. Do not prune receipt rows.

## Reading a draft

`SELECT * FROM read_draft('one')` returns the latest committed revision and its complete body. The function does no authorisation. Outside storage tests, go through the [gateway](#reading-and-saving-for-a-signed-in-actor).

| Result | Meaning |
| --- | --- |
| No row | The draft does not exist. |
| Revision `0`, body null | The draft exists with nothing saved. Use base `0` for the first edit. |
| Revision `n`, body | Use `n` as the base for an edit to this body. |

Revision and body come from one snapshot. A read does not wait for a writer and never shows its uncommitted edit. It can therefore be out of date as soon as it returns, so `save_edit` still checks the base.

Do not use a read to decide whether an unacknowledged save failed. The save may still be waiting to commit, or a later edit may have replaced its body as the latest. Repeat the same `save_edit` call instead: it returns the original revision or completes the save.

An edit that can be read must also survive a restart. That needs `fsync` and `synchronous_commit` left `on`. The tests check those two settings, not the crash behaviour: a normal restart would keep the edit with either one off.

## Reading and saving for a signed-in actor

`draftGateway(host, actor, site)` in `gateway.ts` returns `read(draftId)` and `save(request)`. Results match `DraftGateway` in the admin's `contracts.ts` at `0b8c42c`, without the optional `changedBy` and `issues`. The server takes `actor` and `site` from its own session. Names inside a request are ignored.

```ts
const drafts = draftGateway(host, session.actor, session.site);
await drafts.save({ draftId: 'home', operationId: 'edit-84', baseRevision: 0, body: { opens: '2027-02-12' } });
// { status: 'saved', revision: 1 }, or { status: 'denied' } without a current grant to save
```

This is not yet a working permission system. The `host` must supply two parts, and only synthetic versions exist, in `draft.test.ts`:

- `transact` runs the work in one `READ COMMITTED` transaction with bound text values, on a connection whose `search_path` is the draft schema. The driver may leave their types open or declare them as text. It resolves only after `COMMIT` is confirmed.
- `access` returns the stored draft ID for this actor, site, draft and action, or null. It runs inside that transaction and must lock what it relied on until the end, so a revocation takes effect before or after a save, never during it.

Nothing reaches a draft until `access` gives its stored ID. The test's `test_grants` table is not a proposal. These need an owner's decision before a server uses the gateway:

- **Where grants live.** The interface assumes they can be locked in the draft's own database transaction. A separate identity service could not promise that.
- **How a revocation meets a waiting save.** With locked grants, a revocation waits for a save already in progress, including one queued behind another writer. The next call is denied. Decide whether that wait is acceptable and how long it may last.
- **Field permissions.** `access` answers for the whole draft and never sees the body. A save replaces every field, so do not give it to anyone limited to certain fields.
- **How a site's draft maps to a stored ID**, and which database driver to use.
- **Request size.** The gateway sets no limit. The server must, because PostgreSQL refuses very large bodies with an error the client would repeat.

| Result | When |
| --- | --- |
| `denied` | No current grant for this action. Hidden and absent drafts look the same. An exact retry is denied too, without saying whether the first attempt was stored. |
| `missing` | Access is granted but the draft does not exist, or no draft could have that ID. |
| `invalid` | The operation ID, base revision or body cannot be stored. Decided before the database is asked. |
| `saved`, `stale`, `mismatch` | As in the storage contract. |
| Rejected promise | Unknown outcome. Repeat the same save. |

`invalid` covers NUL characters, broken surrogate pairs, values JSON cannot hold, nesting beyond 100 levels and operation IDs that are empty or over 200 characters. PostgreSQL would raise an error for some of these. The client would have to treat that as unknown and repeat it forever. The gateway does not check field types or required fields.

A draft with nothing saved reads as revision `0` with body `{}`. Keep the text of a rejected promise on the server: a database error can quote the body.

**Two sites can use the same names.** One actor may use the same draft ID and operation ID on both. Each save, receipt and retry belongs to the stored draft that `access` returned, so an identical request on the second site is new work there. An operation stored only on the other site counts as unknown: it saves if its base revision is current here and is `stale` if not. It is never a `mismatch` or a replay. A denied call runs the access check and nothing else, so it cannot reveal the other site's content or receipts. This holds only if `access` gives each site's draft its own stored ID. The gateway cannot detect a host that returns one ID for two sites. The test proves this with synthetic grants, not with a real site mapping.

If you ever cache replies, include the site in the key. A copy of the gateway with a cache keyed on the actor and the whole request, but not the site, passed every earlier test.

When changing the gateway, keep the access check before the receipt lookup, and never add a denied result that depends on whether the draft exists. Stay within ES2023, the library level the admin compiles against.

## Repeatable setup

Create the schema once:

```sh
psql -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA gallery'
```

Then set `search_path` to that one name and apply `draft.sql`. Repeat only this command:

```sh
psql -v ON_ERROR_STOP=1 -c 'SET search_path TO gallery' -f internal/persistence/draft.sql
```

The file is one SQL statement, so it applies completely or not at all. It needs no surrounding transaction. Applying it again keeps existing edits and replaces the function bodies with those in the file. A changed return type is refused and nothing changes; that needs a migration. An advisory lock makes overlapping setups take turns. Without it, two first-time setups can collide even with `IF NOT EXISTS`.

| Setup says | Do this |
| --- | --- |
| `draft setup needs search_path to name one existing schema` | The path is empty, lists more than one schema, is temporary, or names a schema that is absent or not usable by this role. Nothing was created. Correct the path or create the schema. Setup never picks another schema for you. |
| `relation "drafts" already exists, skipping` | Normal on a repeat. |

The functions name their schema on every table. A caller's own `search_path` or temporary tables cannot redirect a save. Such a caller must name the schema when calling, for example `SELECT gallery.save_edit(...)`.

If the schema is renamed or restored under another name, reads and saves fail with `does not exist` until you run setup there. Nothing is saved or acknowledged meanwhile, and existing drafts are kept.

This is not a migration. An existing table is left exactly as it is, even if its columns differ from the file, and no difference is reported. Changing a table needs a versioned migration, which does not exist yet. Until then use a new schema for a changed table definition.

## Two writers on one draft

The race test keeps two `psql` connections open. The winner saves inside an uncommitted transaction. The loser submits the same base revision. The test continues only once `pg_blocking_pids` names the winner's backend as the one blocking the loser, and checks that another draft still saves meanwhile. After the winner commits:

| Step | Result |
| --- | --- |
| Loser's waiting save, base 0 | `stale`, no row written, winner's body unchanged |
| Loser reconciles and retries the same operation at base 1 | `2`, and `2` again if repeated |
| Loser resends that operation at base 0 | `mismatch`, because its receipt now records base 1 |

A `stale` reply leaves no receipt, so a client keeps its unsaved body and may reuse the operation ID at the new base. This covers two connections on one server, not multiple management processes or a crash during commit.

## Changing the test harness

An earlier draft of this test hung. Keep these rules:

- Do not find a session by searching `pg_stat_activity.query` for text in your own query. It counts itself, so that check passed only after the lock holder had finished and the writers never overlapped. Compare backend PIDs.
- Send statements to a live session through stdin. `psql -c` sends one message, and PostgreSQL can buffer every reply until the final statement ends. A marker before a sleep is therefore not visible in time. `-q` is not the cause.
- Subscribe to a child's output and `close` when spawning it. A listener added after exit never fires, so the test and its cleanup wait forever.
- Bound every wait. PostgreSQL cancels statements and ends idle transactions after 10 seconds, child processes stop after 30, and session tests time out after 40. Cleanup belongs in test hooks, not after an await that might not settle.

If a run fails, the hooks close its sessions and stop the service. A killed test process cannot run hooks: its sessions close, or at most finish the running statement within its 10-second limit. The container stays up until you stop it as described above. To find it, run `docker compose ls -a` and match the config file path to this checkout.
