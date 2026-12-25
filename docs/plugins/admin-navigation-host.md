# Plan server access for plugin navigation

**Reserved for review.** No navigation declaration, package field, endpoint or grant is available here. The [current package contract](declarations.md) stays closed. Keep the approved package unchanged. A visual preview gives no access to data.

The host team reserves `internal/plugin/admin-navigation-host/` for the future schema checks, operation binding, projection and tests. This is a source ownership reservation only. The admin library team owns the declaration draft and visual components. Review that draft together before choosing names, shapes, limits or a contract version. Do not implement a second declaration in a plugin or project.

## What the host must check

| Capability awaiting the draft | Required server check |
| --- | --- |
| Menus, groups, tabs and headers | Resolve only authorized destinations. Omit empty containers and any label, default choice or ordering gap that would disclose a hidden destination. |
| Items drawn from data | Read through a declared, permitted operation. Restrict instances, records and fields before deriving labels, ordering, paging or applying the visible item limit. Bound query work, returned items, nesting and response size. |
| Counts | Require explicit aggregate access. Count only visible records for that destination under the same review. Omit a disallowed count. Show zero only for an authorized empty result. |
| Subpage addresses | Resolve stable host-owned route identities within the correct site, stage and installation. A rename or reorder must preserve the route. Reject duplicate, ambiguous, reserved or colliding identities without silently picking a winner. |
| Project extensions | Allow only explicitly public operations granted to this person and approved project revision. Intersect the project selection with the host projection. Never allow a project to read tables or widen access. |

The host verifies the authenticated person, current installation and package digest, approved revision, stage and grants on every request, including a direct link. Recheck the destination independently of the menu. A hidden destination and a missing destination must be indistinguishable to the caller. Keep unauthorized identifiers, labels, counts, raw records and internal errors out of client payloads. Never send an unfiltered catalogue for the browser to trim.

Accept only reviewed plain text and host-resolved destinations. Reject arbitrary URLs, HTML, scripts, style instructions, query text and callbacks. Refuse invalid declarations before registration. Keep privileged diagnostics separate from the reader response. Hidden data must not change visible pagination, collisions or overflow messages.

## Evidence required before enabling anything

Use invented records for at least two unrelated plugin types. A form on several pages is one possible instance. The [inbox rehearsal](record-ledger-v1.md) illustrates a scoped operation and per-review paging. Its Forms-specific permissions and storage are confined to that exercise.

- Compare replies before and after adding, editing or removing inaccessible instances. Include counts, group visibility, tabs, order, route resolution and continuation behavior.
- Exercise permitted zero counts, withheld counts, bounded expansion, collisions, invalid destinations, stale revisions, cross-stage links and revocation between menu load and selection.
- Show that a project extension loses an item immediately when the operation ceases to be public or the person loses access. Verify that a failed projection clears prior data.

These are planned checks. The next step is to reconcile the admin library draft with [declared operations](operations.md) and identify any missing host permissions before implementing a versioned contract.
