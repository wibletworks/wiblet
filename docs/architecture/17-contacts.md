# 17 · Shared contacts

G0 · Accepted direction: recognise the same person across participating plugins, keep the directory simple and leave CRM workflows to plugins. Mechanics below are proposed, not implemented. [Identity](16-identity.md) · [Shared services](14-services.md) · [Operations](13-operations.md)

## One person, several interactions

Alex enquires through Forms, buys a print, books a tour and subscribes to a newsletter. With confirmed links, a permitted operator can search once and open one contact. Show basic details, source and verification state, tags and a short list of permitted activity links. “Tour booked” opens Bookings. Keep dates, attendees and payment details there. If the operator only has Forms access, show the enquiry and no hint of other activity. No empty restricted sections, leaked totals or last-activity timestamps from hidden records.

## Where the directory stops

Offer Contacts as an optional first-party capability independent of member login. Start with search, create, edit, archive, tags, linked activity and duplicate review. A contact may have no login. A member login is not itself a customer record. A CRM plugin can add notes, pipelines, deals, tasks, scoring, segmentation and sales automation using stable contact references. Removing the CRM leaves the directory and all unrelated links intact. No mandatory master database for products, addresses or every other SDK type.

- **Contacts** owns a stable site-local ContactRef, display name, contact points with provenance and verification state, and links to participating records. Customer records are operational, not draft content. No copies in workspaces, preview builds or test fixtures. A pending guest claim is not an approved change to someone’s profile.
- **Plugins** own enquiries, order snapshots, appointments, mailing preferences and access checks. Render only authorised summaries on demand. Store a typed source link, not a copy of the email body or purchase. Changing the preferred address never rewrites an invoice, changes sign-in credentials or transfers subscriptions.
- **Permissions** apply separately to contact fields, tags, source links and actions. Retain origin restrictions even when a value becomes the preferred display name. Each consumer needs an explicit purpose and grant. Never expose the directory for anonymous lookups. A contact reference grants no ability to log in, see an order or send mail.

## Recognition without guessing

1. A trusted site session already bound to a contact can associate a new interaction for that member when authorised. Distinguish purchaser from gift recipient, organiser from attendee and logged-in actor from the subject of a form. Do not infer the subject from the session alone.
2. Guest submissions remain useful without an account. Record a source-scoped provisional identity where needed. A matching email, phone or name may suggest a duplicate only to an operator authorised for both sides. Never automatically combine histories, overwrite verified details or reveal a match to the visitor. Shared inboxes are normal.
3. Require evidence for each existing record being linked, such as a provider-confirmed ownership claim for that booking. Verifying a mailbox now does not prove ownership of historical orders. For manual reconciliation require separate link permission, evidence and review of the affected associations. Keep separate is a valid result. Do not transfer access rights by linking.
4. Prefer reversible links over destructive row merges. Record actor, evidence reference, source, purpose and revision. Correct a mistake by detaching the specific association, invalidate derived views and retain the original records. Recheck permissions and versions on every correction. Neither linking nor unlinking changes login ownership.

**Review refinements (Claude).** On first use, a participating member workflow can create a fresh contact for that member with no inherited history. Bind the site, member realm, issuer and subject to an existing ContactRef only after proof on both sides. Unproven claims stay separate pending review. Before a manual link show affected records and visibility, with “No login or access rights will change”. Require another eligible reviewer for disputed links involving the operator’s own record. If none is available, leave the records separate.

## Consent and lifecycle

Show authorised communication preferences by purpose, channel, address and source. An order confirmation is not marketing permission. An unsubscribe remains effective through relinking, import and restore. If consent or suppression status cannot be confirmed, do not send marketing mail. Tags are not consent. Archiving is not erasure. Route export or erasure requests to each responsible plugin, show outstanding responses and retention exceptions, and do not claim completion while a provider is missing.

## Integration contract

Use [plugin composition](03-composition.md) and the define-once registry for permitted search, read, edit, link, unlink and review actions across admin, API, MCP and developer tools. A source contributes a stable record reference, participant role and narrowly filtered summary resolver. Deduplicate by site, environment, source, record and participant slot, not email. Repeat delivery must not duplicate a link. Commit the original operation independently; if Contacts is unavailable, keep the order or enquiry and reconcile later under current authority. With Contacts disabled, do not backfill personal histories on activation without a reviewed import. No public bundle contains a contact directory.

## Evidence before shipping

Use synthetic records. Link Alex’s four confirmed interactions, replay the booking event and check one booking link. Add two customers sharing an inbox and a gift order; demonstrate no automatic merge or access transfer. Restrict a reviewer to Forms and compare UI, search, API, exports and MCP. Detach a mistaken link, preserve the invoice and unsubscribe, disable the CRM and confirm the remaining directory still works. Reject a stale link edit and verify no live contact data appears in test or preview.
