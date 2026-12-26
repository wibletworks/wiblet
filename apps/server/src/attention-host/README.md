# Private Test review host

The [queue](../attention/README.md) records how an operator handled an uncertain effect. The original job stays held. Handling a review never proves delivery or authorises another send.

## Mount boundaries

- Supply [importNotice](bridge.ts) with a Test transaction and a trusted current pairing. Resolve the receipt, record, release and binding aliases inside that transaction. Keep aliases stable and unique per effect. The SQL joins the [Forms receipt](../../../bridge/recovery/forms-receipt.sql), plugin operation, policy, pairing, proof, job and [send admission](../../../bridge/recovery/provider-journal.sql). It accepts a matching terminal observation only after sending. It hashes the job key in SQL. False means unavailable and carries no detail about hidden rows.
- Give [mountReview](mount.ts) the current human session authorizer and a separate issuer for verified MCP bindings. The host must hold policy through commit and supply a monotonic epoch on every authority change, including revoke and restore. Where the sign-in builds the network itself, as [remoteManagement](../mcp/oauth.ts) does, hand it `tools` instead of mounting `mcp`. Include the current actor and sponsor intersection, exact resource, saved descriptors and expiry. A final issuer comparison covers the whole list. The private handler has no automatic grant or listener.
- Give [reviewRoute](route.ts) this installation's origin and a function that checks the request's own session and answers with that person's desk, or `null`. The desk lists through `inbox` and opens one resource through `operator`. The desk decides which resources there are. The route takes `POST /api/reviews/` followed by `list`, `status`, `request`, `acknowledge` or `handled`, from the same origin, as JSON of at most 256 bytes, and refuses a bearer token. Every refusal is the same `403` with `{"status":"unavailable"}`, so it tells nobody whether a review exists. There is no route for evidence.
- Use [mountAttentionQueue](../../../admin/connected/attention-queue.tsx) in an empty authenticated slot for the whole screen: the list, one open review and the way back. It speaks to the route above. Give it a `session` value that changes with the person or their rights, and call the function it returns before any of those change. A lost answer and a refusal look the same there: nothing is sent again, and **Check again** reads what is true now.
- For a single review inside another screen, use [mountAttention](../../../admin/connected/attention-mount.tsx) in the same kind of slot. Bind its callback through the host's session and CSRF protections to the native operator. Dispose before changing selection, session or authority. Disposing ignores late replies and cannot undo an already committed action. Refresh current status after a lost reply. The access rules live on the server.

These modules leave the shared assembler and ordinary startup unchanged. No Workbench menu opens the screen yet. A desk made from an installation's own sign-ins and a durable issuer remain pending. The queue sits in the paired Test database while people and their rights sit in the management database, so the host has to hold both through commit.

## Service-free verification

Run with Node 24 and installed workspace dependencies.

```sh
node --test apps/server/test/attention*.test.ts apps/server/test/mcp/dispatch.test.ts internal/operations/catalogue.test.mts internal/operations/registration.test.mts
(cd apps/admin && node --import tsx --test test/attention-*.test.tsx)
apps/server/node_modules/.bin/tsc -p apps/server --noEmit
```

The [host tests](../../test/attention-host.test.ts) substitute a synthetic Bridge projection and in-memory SQLite. The [journey](../../attention-fixture/journey.mts) uses in-process MCP Requests with synthetic verification, two explicit pins, replay, withheld actions, human acknowledgement and handling, then revocation. The [UI tests](../../../admin/test/attention-mount.test.tsx) inject a rendering root and build a browser bundle. The earlier deadline regression on d488feea is covered separately by 31be3e72. Historical diagnostics database results do not cover this host.

## Database logins

Keeper runs [queue.sql](../attention/queue.sql) in a schema named `attention`, then [roles.sql](roles.sql), once and in one transaction in the paired Test database. Neither login owns anything, creates anything or can change or remove a row.

| Login | May do | May not do |
| --- | --- | --- |
| `attention_importer` | Read the columns that the evidence query names, and add what the Bridge observed | Read a job's request, a visitor's words or the provider's settings, or decide a review |
| `attention_desk` | Read the queue, and ask for, acknowledge or close a review that is there | Read anything of the Bridge, start or confirm a review, or change its evidence or deadline |

A trigger, `attention_entry`, holds each login to that. It compares a new row with the one before it and refuses any other with `42501`, also for an administrator. The desk's times may be at most a minute ahead of the database's clock. The trigger can't tell who pressed: the host that holds the desk login is trusted to name the right person or agent, and the importer's host to pass on what the Bridge really says.

Both arrive without a password and can't sign in. Keeper gives each its own and `CONNECT` on this one database. To take them away, end their connections, then run `DROP OWNED BY` and `DROP ROLE` for each. The queue, its history and the trigger stay, so nobody can add to it.

The Bridge's journal allows a sent job to become unknown or done, once. It has no step from unknown to done, so a review of an unknown job is closed by a person and a later confirmation can't reach it yet. The queue accepts one if the Bridge ever offers it.

## PostgreSQL proof

```sh
node --test apps/server/test/attention-postgres.test.ts
```

This needs Docker and [the test database's image](../../../../docs/setup.md#start-it-with-node). [database.mts](../../attention-fixture/database.mts) makes and removes the database `wiblet_test` and three logins in the test service, never in a real installation. Another check that needs the queue on PostgreSQL uses the same file. Run one of them at a time, because the names are fixed. [The fixture](../../attention-fixture/stage.mts) runs the Bridge's own SQL, stores an invented visitor's message with the Forms writer and sends it with the Bridge's recorder. The provider is a capture inside the program that stays silent, so the job becomes unknown the way a real one would. Two things are stand-ins: the visitor's table and `plugin_control.prepared`, which Keeper makes while it prepares a package.

On PostgreSQL 17.12 it shows that:

- a waiting or claimed job, another receipt, a wrong pairing and a restored stage start no review
- each login is refused what the table above says, including a made-up review, confirmation, deadline or time written straight to the table
- two people who press at once leave one decision, and the same request sent again adds nothing
- a review outlives the program, and the duty owner sees it after its deadline
- the [whole journey](../../attention-fixture/journey.mts) passes with a [temporary queue](../../attention-fixture/postgres.mts) for a login with the importer's rights, and its rollback leaves the queue and the job as they were
- an agent that signs in with [the official MCP client](../../attention-fixture/client.mts) and Wiblet's own OAuth code gets the two tools its owner chose, asks for a review, is refused a third, renews, and is out at once when the owner's access ends. The issuer's storage and the network between them are in memory, and the grant comes from the test, because Wiblet has no durable issuer for this yet

## Browser proof

```sh
WIBLET_PLAYWRIGHT=/path/to/folder node --test apps/server/browser/attention.check.ts
```

`WIBLET_PLAYWRIGHT` is the folder that holds `node_modules/playwright`, as for the [other browser checks](../../../../CONTRIBUTING.md#run-the-checks). It uses the database above, so don't run both at once. Set `WIBLET_SHOTS` to a folder to keep pictures. [The check](../../browser/attention.check.ts) opens the screen in Chromium with cookie sessions from Better Auth, the real route and the `attention_desk` login. It shows that:

- one person asks for a review, another acknowledges and closes it, and both jobs stay as they were, tried once
- after an answer is lost, the screen sends nothing by itself, and **Check again** shows the change that was made
- an overdue review names the duty owner, and nothing runs off the side at 320 pixels
- losing the right, signing out or never signing in shows no review, and the keyboard stays in the screen after each press

The sessions are in memory and who may do what is a list inside the check. The page holds only this screen, without the Workbench's menu or sign-in form.
