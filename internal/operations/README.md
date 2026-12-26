# Operation contracts

These helpers are private to the application. Installing them adds no tool or route. See [the operations design](../../docs/architecture/13-operations.md).

Use [catalogue](catalogue.mts) to describe the trusted service, including every effect. Change its revision when its schema, policy or behaviour changes. For example, `core.entry.set_field` at major version 1 becomes `core_entry_set_field_v1`. Reject duplicate names at composition, including names produced by different IDs.

In [registration](registration.mts), `inventory.review` freezes explicit selections. A historical full selection stays a snapshot. Do not convert it to a new owner grant when adding a module. A resource selection also pins the installation, workspace, site, destination, identities, source, resource and restrictions. Moving the same declared operation to another package binding must deny access until reviewed again.

For an executable binding, give `registeredService` an exact decoder, the ordinary domain service and a public result projection. Its host must acquire the current resource under a transaction, authenticate the grant, check every effect against current policy and roll back on throw. Recheck at commit. Do not send external effects from this transaction. A descriptor or guide alone cannot authorize a call.

On Node 24 run `node --test internal/operations/catalogue.test.mts internal/operations/registration.test.mts`. These examples use transaction doubles. They cover drift, collisions, exact selection and revocation without connecting to a database.

The root `pnpm test` command includes `internal/operations/*.test.mts`. Executable MCP grants use the [schema-bound dispatcher](../../apps/server/src/mcp/dispatch.md#reviewing-a-schema-and-a-connection). An expiry is either a positive safe integer deadline or an explicit `null` for no time limit. An omitted value, invalid clock or missing grant always fails closed. The operation host must enforce revocation and ancestry regardless of expiry.
