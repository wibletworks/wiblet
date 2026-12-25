# Check plugin navigation before showing it

**Offline prototype for reviewers.** The [sidecar checker](../../internal/plugin/admin-navigation-host/sidecar.mts) and [host projection](../../internal/plugin/admin-navigation-host/project.mts) exercise the design at `44c71c25e3c49fda3d4c7a9665aa63c80e4b3811`, with the stage and permission rules below. No running package loader, admin screen, HTTP endpoint or MCP tool calls them. They grant no rights. The [package contract](declarations.md) and installed packages are unchanged.

## For owners and readers

Select the intended stage before asking for pages. Search the complete menu locally by name, for example for a calendar or form. Search needs no further request. Renaming it keeps its identity. A closed instance can still have readable records. A closed label replaces its badge. An overall count includes only records that this reader may see, including visible records on closed instances. No count means the view did not supply one. An authorized zero is distinct.

A page link can stop working after a change of access. Clear cached names, badges, routes, search text and open records on denial or when switching stage, account or grant. A hidden page and a missing page give the same unavailable result. A visible action can be temporarily unavailable. Permission to open a page never permits a change by itself.

## Check a proposed package

Run the [synthetic examples](../../internal/plugin/admin-navigation-host/navigation.test.mts) with Node 24 from the repository root.

```sh
node --test internal/plugin/admin-navigation-host/navigation.test.mts
```

Call `inspectNavigation(files, registry, dependencies, history)` in an isolated host review. The current package validator checks the proposed package set and trusted history. Its digest already covers all file paths and bytes. The host compares that result with the reviewed pin, then separately parses optional root `admin.json`. No sidecar returns null and leaves existing behavior alone. Changing a sidecar changes the digest. Supply real version history in any later integration and publish changed bytes under a new version. Never add a field to contract 1 or modify the existing Forms package in place.

The ordinary package validator alone does **not** validate sidecar semantics. A future installer must run both checks on the same immutable bytes before registration, quarantine the entire invalid proposal and keep the last approved installation separate. Only a maintainer sees validation errors. Do not send the declaration or operation registry to a client.

```json
{
  "version": 1, "icon": "entries", "place": "visitors",
  "pages": { "all": { "title": "Guestbook", "right": "read", "read": "read" } }
}
```

- The version 1 sidecar accepts up to 64 KiB of UTF-8 with unique keys. The place is visitors, content or site. Icons use a closed list. The draft's `form` token is provisional and needs an agreed host icon before UI integration. No file, script, arbitrary URL, HTML, frame, styles or supplied routes are accepted.
- One optional `things` kind names one and many. It must match the independently reviewed instance registry for this site, stage, generation and pin. A table column cannot select a kind. Each instance has a stable ID, current approved name and closed flag. Reject duplicate or reserved IDs including settings, site, plugins, admin and project. Do not silently pick a winner.
- Up to eight page templates have local keys. Supply a title of up to 40 UTF-16 units or an `each` kind for an instance name. A page can sit under one parent. A child of an instance page uses the same instance. The parent must remain visible. Roots must be in the menu exactly once, with one implicit root allowed when the menu is absent. At most three groups reference up to twelve pages, with labels up to 24 units. Subpages can be reached directly without a group.
- Each read must match the manifest list operation and right. Counts select distinct table states. Tabs take two to six unique states or the named `aside` host filter only when supported by that read and granted separately. Aside cannot double as a state or supply a badge count. At most two actions target the same table. Each needs a host registration with the exact operation, right and version. Settings come only from declared settings plus current host access.
- An approved project revision may supply up to eight additional static pages in a final site group under `site.plugin.page`. Every referenced operation must be public at registration and still public at use. An explicit project ceiling further restricts instances, references, counts and actions. No direct table access is available.

## One projection for admin and MCP clients

The prototype takes an immutable server catalogue, current installation, independently authenticated identity, fresh operation grants, compact request JSON and trusted time. Only the JSON string may come from a client. Host inputs are synthetic. A real host must check them under the same current authority as the operation, including any stricter agent restrictions. No navigation permission or implicit owner authority is added.

```json
{"v":1,"action":"menu","stage":"test"}
```

```json
{"v":1,"action":"open","stage":"test","page":"one","thing":"contact"}
```

Every request includes the exact stage, using dev, test or production. No missing stage defaults to production. Static pages use a null thing. The server returns the selected stage, the IDs of currently accessible stages, plugin metadata and projected groups or a fresh single item. A route uses stable plugin, page and optional instance IDs. URL formatting belongs to the host. A page returned by open is a description only.

The fixture accepts up to 128 reviewed instances and 10,000 unique record references with host-supplied table, instance and state. It intersects the read grant with visible targets, references and permitted states. Each matching reference contributes once to a union count. An action on an aggregate page must cover every included target. A single non-instance plugin uses a null target. The menu is one complete authorized snapshot. Each template expands in stable instance ID order. Clients search the returned labels locally. The menu request accepts no query, offset, limit or cursor. There is no continuation field. Refresh after changes. The separate [record list](record-ledger-v1.md) still uses an opaque cursor with at most 25 submissions per page.

The stage registry allows up to 128 instances before authorization. The reply also has a 128 KiB ceiling across all expanded templates. A registry over the limit, duplicate or reserved IDs, inconsistent instance references or an oversized reply fail the entire request. Never keep a partial menu or retry with a smaller limit. On unavailable, discard the whole previous snapshot, including any local search results. Ignore late replies for an earlier stage, identity or grant.

Both clients consume the same `NavigationReply`. It includes permitted business labels, counts, tabs, settings availability, qualified read and action IDs, exact rights, versions and availability. No hidden IDs, raw record references, grant lists or instance registry cross the boundary. The caller must reauthorize every page, record and operation through the same reviewed operation registry. Never execute an action from this reply alone.

## Presentation handoff

Existing string IDs remain valid in the sidecar. A page can instead label individual tabs and actions as in this example. Use plain text. Render it as text even if it resembles markup. The fixed tones match the five native design states.

```json
{
  "title": "All submissions", "right": "read", "read": "read",
  "tabs": [{"id":"new","label":"New entries","tone":"busy"},"open"],
  "actions": [{"id":"export","label":"Download entries"}]
}
```

A decorated entry requires an ID and label. A tab may also specify one of `ok`, `draft`, `busy`, `stop` or `none`. Explicit tab labels use at most 24 UTF-16 units and action labels at most 40. A string entry uses its validated local ID as the label. Missing tone defaults to `none`. Duplicate IDs across either spelling within a list refuse the declaration. No entry can declare an availability reason, permission, count, URL, custom color or style.

The following fields apply equally to the authorized admin and MCP projection. The exported `NavigationReply` is the source of truth for the offline contract.

| Field | Meaning |
| --- | --- |
| `title` | Verified package name if safe and at most 40 UTF-16 units, otherwise the verified plugin ID. The stable ID remains in `plugin`. |
| `things` | Optional object with `one` and `many` from the digest-covered kind, up to 24 units each. Absent for a plugin without that kind. |
| `stage.at`, `stage.of` | Explicit current stage and authorized stage IDs in dev, test, production order. No automatic switch or default stage. |
| `item.tabs`, `item.tabDetails` | Parallel ordered arrays of permitted IDs and objects with `id`, `label`, `tone` and optional numeric `count`. The same item shape appears in `groups[].items[]`. |
| `item.actions[]` | Objects with qualified `id`, `label`, `right`, `version`, boolean `available` and optional `reason`. A label never changes which operation runs. |

The optional final host argument to `projectNavigation` accepts up to two other stage reviews. Supply only independently authenticated, current reviews for this site, plugin, publisher, person and session. Each stage uses its own installation, pin, generation, identity and grants. Only a successful menu projection adds a peer stage ID. Ambiguous duplicate stages are omitted. No peer name, operation, reason or count travels with the ID. A switch needs a fresh request and authority for that stage. Failure of the selected stage returns only `{"v":1,"status":"unavailable"}`.

State visibility requires the state grant. The optional host `stateIds` ceiling can narrow it further. Counts intersect that ceiling, the reviewed operation, target, references and any project limits. Revoking a state removes its label, tone and count. Revoking counts removes numbers. Closed instances supply a word instead. The host filter `aside` has its own grant and a count only when the permitted records carry complete boolean markers. Never infer the marker from spam.

An unauthorized action is absent, including its label and reason. A permitted and available action omits `reason`. A permitted but unavailable action uses `not_registered` when the reviewed operation lacks a runtime handler and `not_ready` for temporary or unspecified unavailability. An undeclared operation still fails registration. Private failures never become display text. A client should offer a retry only when appropriate and recheck the actual operation before use.

## Still required

Connect the approved package validator and authenticated server registry, enforce bounds and projection in restricted storage, recheck revocation transactionally and prove parity with the actual UI and MCP tools. The [inbox rehearsal](record-ledger-v1.md) remains a separate Forms exercise. The synthetic navigation model does not fetch business records, implement Settings, render components or execute any action.
