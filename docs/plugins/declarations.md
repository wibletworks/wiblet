# Plugin declarations for offline checks

Contract 1 has a small, closed set of declarations. This is the reference for the [in-memory validator](../../internal/plugin/validate.mts). It covers the [Forms example](../architecture/02a-plugin-system.md#a-package) and the transactional mail and analytics roles below. Other features in the design remain proposals.

For site owners and agents, passing this check changes nothing on a site. It grants no rights and sends no email. There is no install command or new setting to use yet. Never put credentials, actual addresses of recipients or submission data in a package.

For a complete local exercise, [build Guestbook from the template](build-a-plugin.md), compare its admin page with a site view and generate a project lock.

## Try the examples

From the repository root with Node 24 run

```sh
node --test internal/plugin/validate.test.mts apps/server/test/plugin-package.test.ts
```

The [tests](../../internal/plugin/validate.test.mts) read the JSON examples from the guides, supply invented files, compare digests and exercise refusals. The folder tests remove their temporary files. No services, packages to install or Docker rebuilds are needed.

Start with the Forms example linked above, unchanged. To request optional notifications, add these two fields at the top level.

```json
{
  "settings": {"office": {"type": "email", "required": true}},
  "uses": [{"service": "email.transactional", "major": 1, "purpose": "submission.notice", "recipient": "office", "template": "submission.notice.v1"}]
}
```

A separate synthetic provider package can declare the following manifest. The endpoint is illustrative. The validator never looks it up.

```json
{
  "id": "resend", "publisher": "example", "version": "1.0.0", "contract": 1,
  "name": "Transactional mail", "says": "Send transactional messages.",
  "needs": [], "guides": ["guides/use.md", "guides/build.md"],
  "settings": {"from": {"type": "email", "required": true}},
  "provides": [{"service": "email.transactional", "major": 1, "secret": "key", "sender": "from"}],
  "secrets": {"key": {"purpose": "Send transactional email", "required": true, "use": "bearer", "address": "send"}},
  "addresses": {"send": {"method": "POST", "url": "https://api.resend.com/emails"}}
}
```

Use the exact keys and constants shown. Each role has one service and one required email setting named by reference. Only the provider declares one required bearer secret and one destination, also by reference. The setting and secret names must differ. No defaults or literal values. Use a lowercase HTTPS DNS name with at least two labels beginning with letters and an explicit path of lowercase letters, digits, underscores or hyphens in each segment. Maximum 256 characters overall. No wildcards, port, query, fragment or credentials. This checks spelling only. A future transport must enforce approved hosts and public destinations at connection time, prevent redirects and bind each secret to the approved address.

The [service binding](../architecture/14-services.md) is separate from package dependencies. No package can require a provider in `needs`. A consumer must declare at least one visitor add operation. It needs no provider for this check. This does not establish readiness to notify. No direct visitor mail operation, bulk delivery, provider code, provider site source, tables or human rights on the provider.

## Provider registration contract

A `provides` item offers a capability. A `uses` item requests one. For transactional mail both identify `service` as `email.transactional` and `major` as 1. Version matching is exact. The only supported purpose is `submission.notice`. It is explicit on the request and fixed by this limited provider profile on the offer. Support for other purposes needs a reviewed extension. The provider example is independent of its package name. Two providers may offer the same service under distinct IDs.

The provider's `sender` references its own email setting. Its `secret` references a bearer credential declaration bound to a single POST endpoint. The consumer references only its own `office` email setting. Neither package can name the chosen provider, approve a stage, declare an active binding or confer a send right. A visitor, member, agent or person with a table right gains no service authority. A package version is independent of a service major.

**Default off.** Registration records an offer only. The stage must separately select exactly one enabled compatible provider and have explicit owner approval for the consumer, purpose, sender and recipient. Missing, revoked, ambiguous or incompatible bindings must block notification. Never fall back to the first or last provider or another stage. Forms can still store entries. Correct the stage binding and review affected pending work before retrying.

The future registry must take declarations from the same validated immutable bytes as the package pin. The validator returns pins only. No approved registry record format, adapter, permission check, stage selection or dispatch is implemented here. Preserve these distinctions when translating `service`, `major`, `purpose`, `recipient`, `template`, `sender` and `secret` into that interface.

## Compatibility with the offline examples

Compared with `docs/plugins/resend-api.md` at `219de791197fa82902e8595b465a38b3632224de`, the consumer requests the same service, major, purpose, recipient and template. The manifest uses `service` where the notice uses `uses`. The exact proposed notice after an eligible stored submission is

```json
{"uses":"email.transactional","major":1,"purpose":"submission.notice","recipient":"office","template":"submission.notice.v1"}
```

Only the owner selects the office mailbox for a stage. Never take it from visitor input. The host still has to authenticate the consumer, verify the owner's approval on every attempt and bind the notice to one stored event. Keep the entry even when notification is unavailable. Retry only an explicitly retryable rate limit with the same job, generation and bytes. A lost acknowledgement needs manual reconciliation.

The original 0.1.0 Resend fixture restricts the consumer to Forms. Its `provider.json` uses a dotted `mail.key` reference, repository guide paths and additional permission and route restrictions. It is incompatible with this package schema. Never silently rename the secret or drop those restrictions. Packaging needs a reviewed binding and a separate grant on each stage. No consumer receives the provider's URL or key.

[Resend 0.2.1](resend-api.md) supplies a contract 1 manifest with `mail-key` and `sender` references. It passes the [off-only store check](offline-store.md). Never alias an older credential to the new reference. The additional offline profile remains opaque and supplies no host enforcement.

When moving from the earlier offline example, replace the team setting and reference with office and add the fixed template. Recheck new package bytes under a fresh version. Never edit an approved pin in place.

Compared with `internal/publishing/build.md` at `a67311db68458e1c2305524b3c38838267aa78b5`, the returned pins fit format 1. The validator allows 32 packages and the build allows 64. The example visitor add corresponds to `forms.send` with effect `act`. Human rights never become visitor operations. The manifest alone cannot supply ordered input and output fields, the reviewed presentation digest or the mapping to stored answers. The build expects one ordered input shape per action. Different field sets for that action and the encoding of questions and privacy text still need agreement. No compiler or provider adapter runs during validation.

Change overlong IDs and versions in source and update all references together before preparing a new reviewed package.

## Data packages

Use the required envelope fields in the provider example. A data package also requires nonempty `tables`, `operations` and `rights`, with optional `site` and the notification pair above. No other attributes at any level. Use unique JSON keys and unsigned integer tokens for numbers. IDs start with a lowercase ASCII letter and continue with lowercase letters, digits or hyphens, up to 63 characters. Package IDs, publisher IDs and operation names have a 61-character limit. The package ID `site` is reserved. Avoid `constructor` and `prototype`. Labels, purposes, name and summary are nonblank plain text up to 500 UTF-16 units without control, format or unpaired surrogate characters.

Declare up to eight tables. Each requires these four fields.

- `columns` holds up to 32 names. Require `state` with 1–16 distinct IDs. Reserve `form` for a form reference of type `form`. Other types are `text?`, `long?`, `email?`, `answers` and the table name followed by `?` for an optional self-reference. Table names cannot be state, form, text, long, email or answers.
- `personal` and `list` each name one or more distinct existing columns. Mark all text, email and answers columns personal. Listing them still requires access.
- `keep` covers each state exactly once. Each rule names one state or a nonempty array in `in` and a duration in `days`. All durations are 1–3650 whole days. Owners still need to review actual retention.

Each of up to 32 operations requires `do` and `by`. Declare each used human right once with a label in `rights`. Omit unused rights. All targets are local.

| do | by | Other required fields |
| --- | --- | --- |
| add | visitor | `to` table with form column, `from` equal to form, `spam` with trap true and then.state naming a state, `same` with days and as naming a self-reference |
| list | read | `of` table |
| move | handle | `in` table and `to` states |
| set | handle | `in` table and `columns` of optional text or long text |
| export | export | `of` table |
| delete | delete | `from` table |

State and column selections are nonempty arrays without duplicates. For example, changing delete to use read fails even when both rights exist. Correct the declaration and check again. A future runtime must separately enforce stage grants, protect submitted fields from editing, and verify the approved form mapping.

## Project-owned admin views

[Try the operations with synthetic records](operations.md) for an offline example of host checks, paging and versioned changes. The example supplies its own reviewed form and view scope. It opens no runtime operations.

A website developer can design a project view against a plugin's public operations without modifying or rebuilding the plugin. This is the intended contract for the admin integration. There is no view loader, export registry or invocation API in the offline validator.

Keep the view and its requested references in project source. For contract 1, use the stable qualified operation ID `<plugin-id>.<operations key>` and identify the reviewed interface by contract number, publisher, package ID, exact version and digest. Derive the required right from the validated operation’s `by` and the effect from `do`. Never resolve by a label, table name, package folder, latest version or a right supplied by the view.

The [Forms example](../architecture/02a-plugin-system.md#a-package) and Forms 1.0.4 at `f9c17ef` declare these IDs. This table records candidates for the future public catalogue. **No operation is exported to a project view by the current store.**

| ID | Effect | Required plugin right | Boundary |
| --- | --- | --- | --- |
| `forms.read` | Read | `read` | List permitted entries only |
| `forms.sort` | Action | `handle` | Move to a declared state |
| `forms.note` | Action | `handle` | Change the note only |
| `forms.export` | Action | `export` | Separate disclosure and download checks |
| `forms.delete` | Action | `delete` | Separate destructive action checks |

For example, an inbox view requesting `forms.read` and `forms.note` could show a permitted list to someone with only `read`. A note change by that person must fail at the host even if a client exposes the control. The visitor operation `forms.send`, internal jobs and provider offers never become admin actions through the view. A view needs no plugin source, direct table access, credentials or transport.

Before enabling any reference, the host needs an explicit public export catalogue with versioned input, output, field visibility, concurrency and error contracts. The manifest currently names actions and rights but lacks those schemas and an export decision. Reject undeclared, incompatible, disabled and unapproved targets. On every call recheck the authenticated person's current site, stage, record access and plugin right alongside the approved view scope and exact enabled pin. A site membership, view installation or package pin grants nothing. On change or revocation, stop affected calls and revalidate the project references against the reviewed catalogue. Keep the ordinary admin available. An independent API version and compatibility policy across different package pins remain open.

## Maintainers

Call `validatePlugins(packages, history)` once per stage. Supply up to 32 private, stationary file maps, one per package, from relative path to Uint8Array. Use the [offline package rules](../architecture/02a-plugin-system.md#offline-package-inspection) for paths, guides, limits and digest. Each hard dependency names only publisher, id and version. Versions have three unsigned decimal parts of at most six digits each without leading zeros. Supply every dependency exactly once. Results are dependency-first records of publisher, id, version and digest. Supply up to 4096 prior records from that stage as history. Omitting history compares only this set. Never truncate history to pass the check.

A publisher conflict, cycle, missing dependency or different bytes at the same version throws before returning any records. Restore the original bytes or assign a new version and update dependents. A different version still needs compatibility and approval checks. Unsupported declarations require a contract change before use. No data migration or rollback runs here.

The existing folder inspector remains an envelope check and cannot yet admit the mail fields. Maps cannot prove the absence of links, empty directories, source changes or overwritten entries. The [offline store](offline-store.md) adds capture and verified copies for a trusted stationary directory. Runtime integration still needs independent approval, authenticated stage history, recovery and secret controls. Keep runtime keys separate per stage. Sharing an external credential requires a deliberate owner override and warning. Neither a credential nor an override belongs in this contract.


## Analytics event offer

The contract 1 validator accepts a provider with the ordinary identity, name, summary and two guides, empty `needs` and exactly one offer in `provides` matching `[{"service":"analytics.events","major":1}]`. The [reference package](../../plugins/posthog/package/plugin.json) is one example. No settings, secrets, addresses, site, tables, operations, rights or service requests are allowed. No consumer role is defined for this service.

The project lock records the offer by complete package pin. An OFF receipt gives no authority to collect, activate, send, inspect events or add a tool to an existing key. Keep the stage choice, actor and sponsor permissions, and occurrence consent separate. The frozen alpha image has a different validator checksum and requires independent review before integration.
