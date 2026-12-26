# 23 · Security architecture | G0 review

G0 design and proposed acceptance cases. Read with [identity](16-identity.md), [admin](24-admin.md), [updates](30-updates.md) and [recovery](31-recovery.md). No mandatory vendor account or security paywall.

## Design and acceptance cases

A · Trust boundaries. Separate public delivery, private preview, management, member identities, agents and workloads. The host operator remains trusted. The editor owns authorisation, not the site frame. Test: a Test form declaring Production cannot reach its data, queues or credentials; a stale preview selection cannot change another record. Stop management and cold-load an approved static route.

B · Sign-in. Single-use local owner claim, maintained auth components, revocable sessions, passkeys, password plus MFA, offline recovery codes and optional SSO later. Test losing mail and SSO: restore authorised access locally, require new factors, revoke affected sessions and delegations, keep setup closed and preserve independent approval rules.

C · Permissions. Deny unless a complete grant covers action and scope. Apply restrictions and check again at effect time. Test editing an exhibition with read-only Artist access via a linked field, admin, API and MCP. Reject the Artist write and stop further subscription disclosure after revocation.

D · Extensions. Verify approved origin and exact dependency set separately from safety and compatibility. Default to isolation; refuse if unavailable. Reviewed in-process code is explicitly trusted server code, not sandboxed. Infrastructure consent is separate. Test changed nested dependency invalidates trust, and safe start bypasses a broken admin replacement without touching Live.

E · Agents. Apply [Full Owner and Never expires](../specification.md#full-owner-and-never-expires). Treat external content as data. Check live authority at each effect. Exercise permanent and expiring keys, revocation during work, rotation, isolation, policy drift and redacted auditing. No MCP-specific privilege ceiling or approval ritual.

F · Secrets. Local generation, separate references per service and stage, sensitive stores and backup protection, redact before logging. Decryption is not ownership. Test clean offline restore with older data: no automatic credential reuse, old sessions or provider sends. Apply later revocations and erasures before reopening; quarantine unresolved records when newer evidence is unavailable.

G · Public intake. Narrow Bridge operations, bounded requests and storage, type checks and attachment quarantine outside public media. Persist receipts and delivery intent before confirming. Test cached form, rejected attachment, lost acknowledgement and two reconnects: one receipt per valid keyed attempt, never promise exactly-once plain unkeyed POSTs.

H · Hosting. One-host Compose default, private storage and database, distinct management and public origins, no host control socket for app, builds or plugins. Test missing volume on restart: stop with recovery guidance rather than treating it as a new installation. A single machine is not redundancy.

I · Privacy. Record custody stays with the source. Equal email is not proof of identity. Apply source permissions to indexes, counts, exports and suggestions. Test two customers sharing an inbox; a Forms operator must not learn bookings. Restore an older backup without reviving marketing consent. Suppress sends when status cannot be determined.

J · Incidents. Local ownership, evidence retention, host-side recovery, verified offline updates and explicit installation authority by default. Test suspect trusted backend during interrupted update: isolate management, preserve evidence, recover from known-good software, rotate exposed credentials and reconcile writers and uncertain external sends before resuming. Disabling the plugin alone is not recovery.

## Confirmed product decisions · 23/12/2026

1. Strong sign-in for all management accounts from first use: user-verified passkey or password plus MFA. Fresh verification for high-impact actions. Website members separate.
2. Documented local emergency owner recovery with independent pre-enrolled recovery proof, mandatory audit and notifications where available. Neither mailbox nor a backup key alone grants ownership. No publication override.
3. Require a second separately held recovery copy and a tested unlock to label a site recovery-ready, not to start a bare install. No default vendor escrow.
4. If independent intake loses contact with the policy authority, permit ordinary low-risk receipts only under a short, bounded, configurable authorisation. Apply known revocations immediately. Require current authority for high-risk writes and external effects; on expiry reject new intake clearly, preserve committed receipts and safe retries. Offline internet access alone is not a policy outage.
5. Provide retention defaults per data class with owner confirmation before accepting personal data, plugin declarations, legal holds, deletion and backup expiry. Preserve separately recoverable suppression history; never promise immediate deletion from disconnected copies.

## Review clarifications · 23/12/2026

The independent design review retained all five decisions. The following checks remain unrun.

- 2 · The supported recovery path requires local control AND separately held, pre-enrolled proof. Test refusal with either alone and successful recovery without email or SSO. This guards against remote account takeover, not an operator with unrestricted control of the machine.
- 3 · Bind readiness to the current recovery kit, destination, key versions, verified second copy and last clean-environment decryption of a protected synthetic record. Changing destination or rotating keys immediately marks it stale. Exercise rotation and require a fresh successful rehearsal before restoring the label, per §31.
- 4 · Explicitly designate eligible low-risk forms. Require authenticated, versioned, expiring policy and revocation information. Never renew locally from stale state. Show the maximum delay before unseen revocation takes effect. Default to no disconnected writes unless a short finite limit is configured. Test revocation during disconnection: stop on receipt or expiry, whichever comes first; reconnect and reconcile without discarding committed receipts. A separate signed list is one possible implementation, not a mandatory additional service.
