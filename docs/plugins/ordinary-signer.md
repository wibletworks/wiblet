# Approve ordinary plugin decisions

For maintainers of the private supervisor. An owner signs each step that [installs](ordinary-packages.md), [turns on](ordinary-on-test.md) or removes an ordinary plugin on Test. This guide is about whose signature counts, and for what. [The whole workflow](ordinary-workflow.md) shows where it fits.

This is source with tests, for synthetic data on one computer. **No route, screen, command or MCP tool reaches it, and it refuses every stage but Test.** It never sees a private key.

## Set it up

1. Install `test-owner-signer.sql`, `ordinary-authority.sql` and then [`ordinary-signer.sql`](../../apps/server/src/ordinary-signer.sql) in the management database, once each and as its administrator. The last one adds one table, `ordinary_owner_decisions`. The server's own logins can't read or write it. To take it out, stop the supervisor and drop that table first.
2. [Enrol a new key](test-owner-signer.md) for a signed-in owner. It gives a `lease`, which lasts ten minutes at most.
3. Make this purpose from the lease, and give it to the workflow:

```ts
const signer = lease.ordinary({ scope, services: { admin, bridge }, signal, current });
const deciding = ordinary.signing(signer);
```

`scope` is the confirmed pairing. `services` holds the public keys that the admin and the Bridge talk with, because the owner's key may be neither. `current` answers `true` only while this pairing is the current one, and `signal` ends when it is withdrawn. None of these may come from a request.

**The Bridge trusts one owner key for a stage.** Every enrolment has a new key. So Keeper has to call `rebindOrdinary` with it, and both programs need `ownerSpki` with the new key. This closes every plugin that was on. Turn each one off and on. Nothing turns itself on again.

## Approve one step

```ts
const review = await deciding.review({ action: 'turn-off', id: 'guestbook' });
// Show the owner all of review.message. Their vault signs exactly those bytes.
const signature = await review.approve(proof);
const sent = await deciding.send(review, signature);
```

`approve` takes one try within 60 seconds. A newer review ends an older one. It writes the approval down, and only then gives the signature that `send` takes.

If `send` answers `unsure`, or its answer is lost, **send the same review and signature again**. That can't happen twice. Don't make a new review until you know, because a later approval for the same plugin replaces the earlier one.

Listing plugins, stopping one and giving access need no signature. They are on `ordinary.owner(session, epoch)`.

## What it is good for

| The signature counts only if | Otherwise |
| --- | --- |
| The installation, site, Test stage, database, key epoch and owner are those of this pairing and this enrolment | The owner is never asked |
| The words have not expired, and don't outlive the enrolment | The owner is never asked |
| It covers the exact action, package digest, version and revision, and for turning on also the operations and table digest | The signature doesn't fit |
| Its one-time value was never approved before, in any enrolment | `approve` fails |
| This enrolment wrote the approval down. A valid signature alone isn't enough | `send` refuses and doesn't stop the plugin |
| Nothing was approved later for the same plugin | `send` refuses |
| For turning on: the plugin wasn't stopped since | `send` refuses. Make a new review |
| The enrolment, the owner's session, role and credentials and the pairing are still current | `send` refuses |

`send` checks the last four when it starts and again just before the decision first leaves for Test. The owner's session and role are then held until Test has answered.

## If it fails

- **A failed check of the enrolment or the pairing ends the enrolment in this process.** That includes a database that didn't answer. Enrol again.
- A wrong signature, a late one or a second approval of the same words only ends that review.
- If turning on fails before Test has the decision, the plugin is stopped. That approval is used up, so make a new review.
- If the management database was put back, [an owner has to call `renew()`](ordinary-workflow.md#when-a-copy-is-put-back). Enrolments that came back with it need the running process that made them, so they can't approve anything after a restart.

## Limits

- Revoking an enrolment doesn't call back a decision that has just left. The last check is a moment before that. Look at the list afterwards.
- Approvals are kept without a time limit. Nothing deletes them yet.
- The vault and its display are the operator's own. The tests use a made-up one.

## Check it

`apps/server/test/ordinary-workflow.check.ts` signs in and enrols for real, then tries each refusal above. [What it needs](ordinary-workflow.md#check-it).
