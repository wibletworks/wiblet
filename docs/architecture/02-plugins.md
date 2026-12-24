# 02 · Plugins and the developer kit

G0 design draft · [Core contract](01-core.md) · [PostHog reference](../plugins/posthog.md) · [The last print](../plugins/plugin-scenarios.md) · [Plugin composition](03-composition.md) · [Product decisions](../decisions/direction.md)

**Define once is mandatory for first- and third-party plugins.** Every operator-facing business action has one versioned [operation](13-operations.md), one authoritative handler and one policy path. Screens, shortcuts, jobs initiated by users and shipped API, MCP, CLI and SDK adapters invoke it rather than maintaining shadow handlers. Internal provider callbacks are not public actions. Validate manifests at installation and block activation on collisions, missing schemas, undeclared effects or unavailable services required by the whole plugin. For a capability-specific dependency (`requiredFor`), disable only the affected capability and explain why. Require independent UI task inventories and adapter parity tests, including denials, in plugin certification. Static checks cannot prove arbitrary code behaves; enforce at runtime through isolated storage, brokered calls and restricted network access. See [shared services](14-services.md).

**Trust boundary.** These guarantees apply to isolated contributions. Do not enable [trusted server code](25-technology-stack.md) until independent release controls are proven. Replacing a screen never grants backend privileges.

**Replace the experience without replacing the rules.** A plugin can replace the Exhibition editor, offer a different review process or add an entire storefront. It cannot make a forbidden update valid, declare its own work approved or write the active release pointer.

## 1. Three levels of contribution

| Kind | Example | Boundary |
|---|---|---|
| Declarative | Field definition, collection, validation rule, template slot | Core compiles supported primitives. No arbitrary code evaluation. Suitable for common runtime configuration. |
| Isolated UI | New field editor, navigation, full admin screen or workflow | Separate origin and restricted message bridge. No access to parent session cookies or unrestricted admin APIs. Provide an accessible fallback. |
| Executable service | External sync, scheduled job, specialised validation or form handler | Reviewed build-time package, separate process with a service identity, explicit data and egress permissions, deadlines and resource limits. No ambient database or filesystem access. |

First-party features use the published contribution surface too. G1 proves an internal field via that surface, not external package installation. G3 tests the first actual plugin, forms. PostHog remains the depth test, not a launch dependency.

## 2. Smallest example: a credit line

```json
{
  "id":"studio.credit", "version":"1.0.0", "contract":"1",
  "requires":[], "grants":[],
  "fields":[{
    "id":"studio.credit.line", "storage":"core.text",
    "rules":{"maxLength":120}, "editor":"core.singleLine",
    "output":"plainText"
  }]
}
```

This proposed manifest adds a text-derived field type, not a global field on every collection. An administrator selects it for `f_credit` in [Exhibition](01-core.md). The built-in editor, HTTP and MCP consume the same descriptor. Core validates and escapes according to the output context. No plugin gets to read entries just because it defined a type. A theme may style the credit without acquiring any additional permission.

Resolve required packages before activation. Record immutable package digests, transitive versions, compatible host and schema ranges, data owner, entry points, migrations, optional capabilities and runtime targets. Reject a missing required package, incompatible target, dependency cycle or conflicting slot winner. Optional capability absence must have a defined fallback. Site overrides outrank theme defaults, which outrank provider defaults. A replacement screen requires an explicit admin choice. Never rely on package load order.

## 3. SDK surface to prove

Use the [shared SDK library](15-sdk-library.md) for common types, validation, resolution and usage examples.

| Contract | Author supplies | Host guarantees |
|---|---|---|
| Field | Storage primitive, rules, preview, editor, migration and export format | Stable field identity, validation, accessibility fallback and revision history |
| Operation | Namespaced name, typed input/output, permission, retry behaviour and examples | Policy checks, audit, HTTP and MCP discovery and equivalent errors |
| Editor or screen | Slot, supported versions, focus and unsaved-state behaviour | Protected navigation, origin checking, focus return, timeout and recovery |
| Event consumer | Topic, field needs, retry and deduplication strategy | Committed events only, filtered delivery, delivery ID and observable failures |
| Delivery contribution | Compatible template or deterministic transformation and public input requirements | Version pinning, dependency tracking, output checks and preview parity |
| Data | Namespaced store schema, reversible upgrade plan, export and retention | Host-managed storage operations, quotas, per-site isolation and backup hooks |

For code outside the host, prefer versioned JSON messages and generated bindings over importing core internals. The SDK is a convenience layer; it cannot confer access. Keep the SDK licence question separate from runtime isolation. A process boundary is not a legal conclusion.

**Plugin editor collaboration (G3).** Version the isolated editor message bridge for stable field and item anchors, textual presence, pending/saved acknowledgements, accessible conflicts, revocation and focus return. Validate origin, session, workspace, revision and granted field on each exchange. The host owns subscriptions, thread storage and review controls. Disabling the editor must terminate its session and leave authorised threads reachable on the built-in route. Test an incompatible protocol version and a late write after disable.

## 4. Lifecycle and recovery

See [distribution, ownership and updates](20-distribution.md) for proposed package identity, grant review, activation boundaries and handover checks.

**Inspect → install inactive → validate → grant → activate → monitor.** An operator sees the owner, source, new privileges, dependencies, migration plan, affected screens and rollback path. Separate install from activation. Verify reviewed package identity before code runs. No install scripts running as the management user. An upgrade requesting more rights remains inactive until confirmed.

**During a request:** acting on behalf of a person requires the intersection of the current user’s rights, delegated scope and extension grants, checked at commit. Autonomous jobs use their own narrowly scoped service grants, not the installer’s session. Never accept roles from plugin messages. Notifications use the transactional outbox, at-least-once delivery and idempotent handlers. A plugin failure cannot undo a committed save. An unavailable mandatory validator blocks the affected write with a recovery message; an optional analytics hook cannot block publication.

**Disable is not uninstall.** Revoke grants, stop new work, invalidate sessions and reconcile operations in flight. Restore built-in screens without loading replacement code. Preserve values and unknown metadata. Provide a protected, keyboard-accessible recovery route even if the admin shell extension fails. Destructive data removal requires its own authorised, audited action after impact review and export.

**Credit example:** if only a custom control fails, fall back to the core text input using the same rules. If the type provider is disabled, preserve its last canonical value as read-only. Show why it cannot be edited. In schema 7 the host retains `core.text` and the 120-character limit. An edit to the title of `show_2` must still succeed without supplying or replacing `f_credit`. Unrelated edits may carry the opaque value forward only if the host can still validate every affected constraint. Block a new release that needs a missing provider or transformation. Offer reinstall or an explicit migration to core text. Existing public pages keep their previously frozen credit. Security revocation is different: quarantine unsafe execution and require a safe replacement release.

## 5. Replacement workflow example

An editor opens a plugin-supplied exhibition screen. The host supplies only permitted fields for this entry. The plugin proposes an `entry.patch`; the host performs the [same transaction](01-core.md) used by the native UI. A plugin can gather additional sign-offs, but the final candidate summary comes from the core on a protected origin. The approval binds the actual digest, target, base and policy. Include the provider lock and renderer contract in the digest. A provider change never rewrites a frozen manifest. Deny activation when a required grant or package is unavailable, even after approval. A migration, new lock or altered output requires a new candidate and review. Under the initial policy neither service principals nor delegated agents can approve or activate. Agents may prepare and submit for review. A rejected screen action returns an actionable error, not a silent fallback to higher permissions.

## 6. Recovery is not an upgrade

Distinguish two paths. Full editable restore verifies the complete transitive lock, migrations, permissions and storage before touching the destination. Missing required packages stop it. In a separate, isolated recovery mode, allow inspection of preserved values as read-only without executing the provider. Recover an already-rendered release only if all its required runtime artefacts are present, verified and safe. A missing editor-only plugin need not take that page offline. Never claim full restoration, reuse an old approval or automatically expose a recovered site. Rebind secrets, validate current policy, then require a fresh authorised switch.

## Acceptance cases

| Gate | Test | Required result |
|---|---|---|
| G1 | Change a label while two entries share an artist | Stable values and relationship IDs; no template rebuild |
| G1 | Submit a number as credit, then reference a hidden artist | No revision, event, raw target ID or count leak via admin, HTTP or MCP |
| G1 | Open review with a restricted artist in the candidate | No redacted approval or leak. An eligible reviewer can inspect the whole change |
| G1 | Retry an acknowledged operation after losing its reply | One revision and event; a different payload with the same key fails |
| G1 | Revoke access or change schema between validation and commit | No stale write; recoverable pending input |
| G3 | Disable `studio.credit`, edit the title and attempt a credit write | Title changes, credit remains intact and read-only; a release needing the provider stays blocked |
| G3 | Restore with the editor-only provider missing | Full restore refuses; isolated recovery preserves values and verifies the existing public output independently |
| G3 | Replace the editor, then crash or disable it | Built-in route works, values survive and the old session cannot write |
| G3 | Try to publish from a plugin service or widen grants silently | Deny before activation and record the attempt |
| G3 | Apply a theme override, restore on another host, omit a transitive dependency | Complete version works; incomplete version fails before mutation |
| G3 | Submit a designated eligible form twice with the same attempt key while management is unavailable and the policy window is open. Submit a form that is not eligible | One durable receipt and no duplicate handoff for the eligible form, or explicit failure if storage is unavailable. The other is refused clearly with no receipt ([cases](07-bridge.md#scope-and-proof)) |

An external developer or agent should be able to build the forms example using only the published contract, test fixture and guides. An undocumented host import is a failed test. Each contribution needs an editor task guide and a developer example including denial and recovery. No SDK package or runtime exists yet.

**Design review:** Claude traced provider loss, restricted approval, lock changes and restore. We adopted the first three safeguards. For restore we separated limited recovery from full activation: retained data alone cannot prove an executable release is safe. These are proposed tests, not results.
