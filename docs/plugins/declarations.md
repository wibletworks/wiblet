# Plugin declarations for offline checks

Contract 1 has a small, closed set of declarations. This is the reference for the [in-memory validator](../../internal/plugin/validate.mts). It covers the [Forms example](../architecture/02a-plugin-system.md#a-package) and the transactional mail roles below. Other features in the design remain proposals.

For site owners and agents, passing this check changes nothing on a site. It grants no rights and sends no email. There is no install command or new setting to use yet. Never put credentials, actual addresses of recipients or submission data in a package.

## Try the examples

From the repository root with Node 24 run

```sh
node --test internal/plugin/validate.test.mts apps/server/test/plugin-package.test.ts
```

The [tests](../../internal/plugin/validate.test.mts) read the JSON examples from the guides, supply invented files, compare digests and exercise refusals. The folder tests remove their temporary files. No services, packages to install or Docker rebuilds are needed.

Start with the Forms example linked above, unchanged. To request optional notifications, add these two fields at the top level.

```json
{
  "settings": {"team": {"type": "email", "required": true}},
  "uses": [{"service": "email.transactional", "major": 1, "purpose": "submission.notice", "recipient": "team"}]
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

## Data packages

Use the required envelope fields in the provider example. A data package also requires nonempty `tables`, `operations` and `rights`, with optional `site` and the notification pair above. No other attributes at any level. Use unique JSON keys and unsigned integer tokens for numbers. IDs start with a lowercase ASCII letter and continue with lowercase letters, digits or hyphens, up to 63 characters. Avoid `constructor` and `prototype`. Labels, purposes, name and summary are nonblank plain text up to 500 UTF-16 units without control, format or unpaired surrogate characters.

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

## Maintainers

Call `validatePlugins(packages, history)` once per stage. Supply up to 32 private, stationary file maps, one per package, from relative path to Uint8Array. Use the [offline package rules](../architecture/02a-plugin-system.md#offline-package-inspection) for paths, guides, limits and digest. Each hard dependency names only publisher, id and version. Versions have three unsigned decimal parts of at most nine digits each without leading zeros. Supply every dependency exactly once. Results are dependency-first records of publisher, id, version and digest. Supply up to 4096 prior records from that stage as history. Omitting history compares only this set. Never truncate history to pass the check.

A publisher conflict, cycle, missing dependency or different bytes at the same version throws before returning any records. Restore the original bytes or assign a new version and update dependents. A different version still needs compatibility and approval checks. Unsupported declarations require a contract change before use. No data migration or rollback runs here.

The existing folder inspector remains an envelope check and cannot yet admit the mail fields. Maps cannot prove the absence of links, empty directories, source changes or overwritten entries. Integration still needs one private immutable snapshot, a copy verified against its digest and stage history, independent review, recovery and secret controls. Keep runtime keys separate per stage. Sharing an external credential requires a deliberate owner override and warning. Neither a credential nor an override belongs in this contract.
