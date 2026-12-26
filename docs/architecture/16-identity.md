# 16 · Identity, permissions and delegation

G0 · Accepted product direction, 22/12/2026. Implementation and proof pending. · [Decisions](../decisions/direction.md) · [Operations](13-operations.md) · [Publishing](08-publishing.md) · [Assignments](10-collaboration.md) · [Shared services](14-services.md)

**Give someone a job, show exactly what that permits, and let the owner end access without losing the work.** Default deny. Keep authorisation in Wiblet even if another provider authenticates the user. No external identity service, SMTP or hosted Wiblet account required to administer a standalone installation. This specifies behaviour, not an authentication library or a working security boundary.

## Agreed scope

Each installation manages its own access. Defer cross-installation organisations. Support custom roles alongside presets, temporary access to pages, entries and previews, and named agents with recorded issuers. Plugins may register permissions and role presets but cannot grant them on installation. Offer website membership as an optional first-party capability. Configure sign-in providers independently for management and website members, with separate sessions and permissions even when using the same provider.

## Invite someone for a job

On desktop or mobile: Settings → Access → Invite person. Choose **Editor**, limit to Exhibitions in Main, allow replacing the hero placement using approved media, expire Friday at a displayed date, time and zone. Before sending, show:

> Can edit exhibition drafts and preview their own changes. Cannot replace shared originals, read enquiries, publish, invite others or change access. Access ends at the time shown. Two existing team memberships also apply.

Calculate this summary from effective permissions, not the proposed role alone. If another team already grants publishing, say **Still able to publish via Publishers** and offer to review that membership before proceeding. A narrow invitation cannot quietly promise a restriction it does not impose. For genuinely separate work issue a task-limited session with a hard ceiling. Reopening a saved invite rechecks issuer authority and changed access before confirmation.

Support expiring review invitations for one frozen candidate, with explicit view/comment rights, no automatic access to the workspace or successor. Show exactly which rendered content and assets are shared. Require an authenticated recipient; a forwarded preview URL is not an invitation. If restricted material cannot be separated safely, refuse the preview rather than silently sharing it. An authorised released page may of course be publicly readable independently.

## Identities, not just roles

| Principal | How it starts | Boundary |
|---|---|---|
| Management person | Owner bootstrap or invitation | Site membership, teams, scoped roles, sessions |
| External agent | Named installation principal | Dynamic owner authority or an explicit granular grant under [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) |
| Service account | Explicit integration or isolated plugin installation | A named workload, limited operations, resources and destinations, no interactive admin account |
| Website member | Optional site account, invitation or enabled registration | Own site and public account realm; never a management session |

Use opaque immutable IDs. Teams are groups of management people, not shared logins. Record client, actor, delegator, task and executing service distinctly. A credential authenticates a principal; it is not the principal. An ordinary third-party application acting for a person is a delegated client, not automatically a new team member. A plugin processing a request cannot substitute its broader service grant. Separately authorised background duties use a narrow workload identity and record the originating event. Sessions and credentials never move with a workspace, export or stage clone.

## Roles are presets, scope is the boundary

Start with a solo owner. Show team controls on invitation. Use additive role grants with explicit restrictions, not a giant checkbox grid by default.

| Starting preset | Normal scope | Does not imply |
|---|---|---|
| Owner | Installation custody, recovery, access policy and solo publishing | Bypassing team independence, reading raw stored secrets or impersonating a user |
| Site administrator | Manage normal site settings and bounded membership invitations | Ownership, changing protected policy, production service bindings or automatic release rights |
| Editor | Create and change permitted drafts, use approved assets and submit | Schema changes, shared original replacement, publication |
| Developer | Inspect contracts, submit source contributions and run isolated previews | Repository credentials, executable installation, production data or publication |
| Reviewer | Compare and approve eligible fixed candidates | Editing the candidate or activating it |
| Publisher | Activate an approved candidate for a named destination | Approval, changing the payload or restoring an earlier release without separate authority |
| Guest | Inspect a specific authorised preview and optionally comment | Workspace browsing or formal approval |

Allow multiple roles, team assignments and later custom presets. A grant pairs exact operations with its own site, space, destination where relevant, collection, record/placement, field, conditions and expiry. Stable IDs survive renames. Treat source workspace and deployment destination independently. Granting test activation does not isolate edits in Main. Creating records needs collection-level rights; being able to edit a field does not grant permission to publish, export or change the schema.

### Evaluation, in order

1. Resolve the authenticated realm, client, principal and target from trusted bindings. Reject inactive accounts, wrong audience, tenant, stage or stale delegation. Reject missing dimensions for an operation that requires them.
2. Find complete grants matching **both** action and resource. Never combine the action from one role with the scope from another. Explicit matching restrictions win across all memberships. Require a separate positive decision for each additional effect. Deny unregistered operations. As soon as a registered action is available to an owner, Full Owner includes it. Granular grants retain their existing limits across upgrades. New records inside an explicitly granted collection may inherit access; a granular grant does not silently gain sensitive fields or new capabilities.
3. Intersect with session, client, current delegator, assignment mode, active claim, plugin and provider limits as applicable. Apply independence, confirmation, expiry, safety and required authentication strength. An invitation or role edit requires a separate right to delegate each permission within bounds. No self-grants, including through teams, role definitions, SSO mappings or indirect plugin operations.
4. Filter before querying, counting, sorting, previews, relationship traversal, media URLs, exports and event delivery. Outside the authorised view, missing and hidden look alike. Restrict derived outputs too. A public website must never rely on hiding a button to enforce access.
5. Recheck current authority and expected state atomically at commit. Check again before queued effects and each subscription delivery. Record the decision, relevant policy revision and reason without logging credentials or private payloads. A denial does not create a content revision.

**Access inspector:** “Can this person publish this release to Production?” Return yes, no or needs a step, with a plain reason, grant sources, expiry and corrective action. Run the same evaluator without acting. Permit simulation only to authorised administrators within their own scope. A person may inspect their own safe denial reason, not another person’s restricted memberships. No sign-in-as-user feature required.

## Agent and service access

Implement [Full Owner and Never expires](../specification.md#full-owner-and-never-expires). Persist an explicit authority mode distinct from the expiry choice. A missing or unknown mode must never resolve to owner. Preserve recognised legacy grants, including their expiry, sponsor checks and resource boundaries. Store a verifier. Deliver a new key once through protected private custody, never in a transcript or log. Never give an agent a human session cookie. Record issuer, principal, installation, authority mode, lifetime, creation, last use, rotation and revocation without logging the credential.

Bind each Full Owner grant to its root human owner on this installation. Persist the immediate issuer and immutable parent grant for every delegated key. Reject missing, cyclic or inconsistent ancestry. Serialize issuance, rotation and effects against changes to the entire chain. Recheck every link before committing and invalidate descendants atomically under the specification. Reject a stale queued action even if the owner has since returned. At each request and at commit, verify that the creator still holds ownership and apply the current owner policy. Do not copy an operation list. End the grant in the same transaction that removes ownership, including demotion or removal of the creator. This applies to timed keys and Never expires alike. Signing out alone leaves the grant active. Show an owner which keys remain active and allow explicit revocation. For delegated granular grants enforce the applicable sponsor ceiling. At rotation and one-time handoff verify the same root, current chain, effective rights and credential generation atomically. Reject even an owner who could use another root’s replacement to approve their own contribution. Test cross-root denial in both directions, same-root privilege escalation, ordinary rotation retaining children and incident revocation ending them. Never let a task borrow a broader credential. Do not count a key as a human recovery account. Apply the same last-owner and independent decision checks as for a person.

### Historical scoped alpha behaviour

The following records what shipped in the prototype. Its lifetime cap, agent-specific limits and reserved actions do not define the product target.

**Decided by the owner, 24/12/2026, for G1:**

- Better Auth signs people in. Wiblet alone decides what an agent may do.
- Only a site owner issues an agent's token. Each one is random, belongs to one delegation, can be revoked and is shown once. Only its hash is stored.
- A token lasts 24 hours unless the owner chooses otherwise, and never more than 30 days.
- An owner or the delegator can end it at any time.
- An agent never has more than both its own grants and what the delegator may do now.
- Successful and refused writes are recorded, without what was written.
- Approval and publication stay with people throughout G1.

This covers a private prototype with synthetic data. An owner does this under Agents in the Workbench. There is no fresh sign-in check before issuing. The [local server](../../apps/server/README.md#letting-an-external-agent-in) says what is built.

**Changed by the owner, 25/12/2026:** “an agent isnt just for a single collection. They can be for literally the whole install/site.” Until then an agent was lent single fields of one draft. The prototype retained the earlier limits. Within them, this was settled for the build:

- **The owner chooses how far an agent goes:** the whole site, some collections and parts of it, or single entries. What is made there later is covered too, so nobody has to come back for it.
- **What it may do there is a second choice:** only read, or read and change drafts. Adding new entries is a switch of its own.
- **What is kept to the owners is a third.** Without it, a collection or a field that only owners see isn’t in any reach, also when it is made later. That is how this keeps to “new sensitive fields do not silently inherit it” above.
- **A link gives a name, and no way in.** An agent that may work on exhibitions sees what the linked artists are called, because it has to choose one. It can’t open them.
- **What it was let in to never changes.** More access is a new agent, with a token that someone had to make.
- **30 days stays the most at a time, and an owner can renew.** The limit is there so that no agent goes on because everyone forgot it. A longer time would give that up. Making someone put in a new token each month would only break what works, and wouldn’t make anyone look harder. So a running agent can get up to 30 more days from now, from an owner who chooses it with the agent in front of them. The token stays. Each time is on record. One that has ended stays ended.
- **An agent adds at most 100 entries a day,** because no entry can be removed yet.

**An installation holds one site,** so an agent for the whole installation is an agent for that site. A delegation names its site. If an installation can hold more one day, an owner of each has to let the agent in there.

### Target release and workload policy

Follow [publishing](08-publishing.md) for the same review and activation rules on every surface. A granular release grant is separate from a draft grant. Full Owner needs no extra release credential.

CI and plugin jobs use distinct identities per workload and environment. Prefer short-lived credentials, narrowly scoped rotation and explicit expiry. Separate production from test. Never put a management credential in shipped page JavaScript. A disabled plugin loses its active capabilities; preserve audit records and reconcile unfinished external effects.

## Website accounts without admin accounts

The optional member capability supplies a common sign-in and stable site-local member reference. Shopfront can show the current member’s orders. Bookings can show that member’s appointments. A membership plugin can supply an entitlement such as access to a course. Each plugin owns its own records, checks its own operation and receives only the necessary claims. Reading another plugin’s records needs an explicit sharing contract. A contact can exist without a login. Matching emails never link records or transfer order history. Require proof of both sides for linking, with a reviewed recovery path when proof is unavailable.

A staff member shopping on the public site signs in separately even if both realms use the same identity provider. Use distinct issuers or audience-bound clients, cookie boundaries and server-side sessions. No automatic staff role based on domain. The static site can deliver a public shell; the [Bridge](07-bridge.md) or approved account runtime authenticates protected requests. Private data must not enter a public build or shared cache. If an authorised membership check cannot be made, leave public content working and show private features as unavailable. Test identities cannot retrieve production orders.

## Sign-in, recovery and removal

- Follow the [management authentication and recovery floor](23-security.md): user-verified passkey or password plus MFA from first use, fresh verification for consequential actions, local control plus separate pre-enrolled proof for emergency recovery.
- Bootstrap the first owner once, locally, with single-use proof of installation control. Close setup atomically. No default password or first-public-visitor ownership. Use maintained authentication components and server-managed sessions with protected cookies, request forgery protection, rotation, expiry and session revocation. Offer passkeys, password plus MFA and offline recovery codes. Require fresh strong verification for ownership, policy, production delegation, sensitive exports and recovery changes. Never depend on email alone to recover ownership.
- Later support optional OIDC sign-in and SSO. Bind issuer and subject within a realm; do not trust matching email. External groups map only to explicitly approved bounded roles. Require tested local recovery before enforcing SSO. Detect stale group authority and fail closed for privileged actions. Keep a documented, audited local recovery procedure independent of a broken provider or mail binding.
- Invitations are short-lived, single-use and recipient-bound. Provide a secure handoff option without configured email. Never place invitation secrets in logs. Require acceptance and fresh checks before granting rights. Protect the last recoverable owner from concurrent removal. Transfer ownership only after verified acceptance and recovery enrolment.
- Suspend first. Invalidate sessions, pending invitations issued by that identity, task claims, sponsor-dependent delegated credentials and affected approvals. End creator-bound grants and their descendants on suspension, emergency account recovery or loss of ownership. Restoring ownership does not reactivate those grants. Stop new subscriptions and block pending writes. Keep committed edits and attribution. Show outstanding ownership transfers, sponsored agents, independently issued service credentials needing review, and tasks to reassign. Never claim to recall already downloaded data or reverse an external action in flight. Restoring an account does not revive revoked grants or tokens.

## Review refinements · proposed

Claude identified three gaps. Adopt these safeguards in the design:

- **Policy changes:** authorise separately under the existing policy. In independent team mode require a second eligible non-beneficiary to approve weaker release rules or equivalent expansions of release authority. Do not enable this mode without a second eligible person and a recovery plan. Invalidate affected approvals and require a new candidate under new rules. Never grant a contributor an exception through a policy edit. If nobody eligible remains, pause releases rather than automatically reverting to solo.
- **Recovery:** warn when only one recovery method remains. For a locked-out self-hosted owner, provide a local-only, single-use installation-control ceremony distinct from ordinary sign-in. Reset access to the existing owner, revoke active management sessions and affected delegations, require new factors, record the event and notify other owners. Do not reopen setup, change publication policy or restore authority to an ex-owner. The machine operator is a trust boundary; application roles cannot constrain someone controlling the host.
- **Destination view:** answer “Who can publish to Production?” Show effective publishers, their grant paths, expiry, and separate lists for pending invitations and conditional access. Distinguish eligibility from permission for this exact candidate. Preview what revocation removes and what remains before confirmation. Include a one-step emergency suspension for authorised administrators, subject to last-owner protection.

## Proof before adoption

G1 uses local identities, Main, editor, independent reviewer/publisher and a scoped external agent. Repeat allowed and denied cases across admin, HTTP and MCP. Race revocation against commit and reconnect; no new data arrives after revocation, no rejected edit reaches peers. Try editing a hidden relationship, retry after loss of rights, and combine Edit on Exhibitions with Read on Artists: changing Artists must fail. Verify audit attribution. Test solo and team approvals separately.

Later: invite a guest, forward the link, change the candidate, expire access mid-preview and attempt to browse the workspace. Test team overlap in the access inspector, simultaneous last-owner removal, SSO outage and offline recovery, plugin upgrades, an agent release containing a hidden shared change, and two members requesting each other’s orders. Use synthetic data. Require an unfamiliar owner to explain who can publish and revoke the relevant connection without support. No runtime evidence yet.
