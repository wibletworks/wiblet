# 07 · Bridge and automatic placement

G0 proposal · [Live pages](06-rendering.md) · [Publishing](08-publishing.md) · [Plugin contracts](02-plugins.md)

**Product requirement:** a page or template author never has to name a Bridge, construct its URL, choose a runtime or write deployment glue to use a supported feature. Moving the same site between compatible targets must not change page source. This applies equally to one-off designs, shells and components written by people or external agents.

## Ownership and stages

The Wiblet installation owns the Bridge. Design for one site per installation first. A site that needs runtime services gets one logical Bridge by default, not a new Bridge for every stage or deployment. Static-only sites need not run one. Co-location, a separate server or multiple replicas do not change ownership. No shared Bridge across unrelated installations.

Configure the connection once at installation level. Give each stage its own verified routing, credentials, permissions, receipts, retry keys, queues and external destinations. Resolve stage from a trusted host or route binding, never a client-supplied stage field. Unknown bindings fail closed. Test uses a sandbox inbox with live side effects off by default. Promote code and configuration definitions, never test receipts, secrets or active connections. A restored clone must pair separately before external delivery.

Acceptance check: submit the same form and request key in test and production on one Bridge. Expect distinct receipts, no cross-stage reads and no real delivery from test. Redeploying either frontend must preserve both inboxes. Verify a second installation cannot claim the existing pairing.

## What the designer writes

Illustrative syntax, not a framework decision:

```jsx
<SiteShell>
  <Heading>{page.title}</Heading>
  <EnquiryForm form={page.enquiry} />
</SiteShell>
```

For fully custom markup, the forms package can expose a form binding instead of a visual component. It supplies a native POST action, method and any required public fields. The designer controls the markup. Neither path needs a live admin lookup, client JavaScript or an API key. A static form must never embed a secret or a shared per-submission retry key.

| Author or operator | Responsibility |
|---|---|
| Page author | Select a component or documented operation, supply typed data and design its states. No infrastructure annotations. |
| Feature author | Own schemas, allowed execution environments, required permissions, fallback and failure semantics once. Standard SDK helpers supply defaults. Custom privileged logic still needs an explicit service boundary, not a location. |
| Wiblet | Resolve dependencies, check the target, bind endpoints, generate assets, verify the deployment and report failures. |
| Site operator | Choose an authorised hosting profile and approve new costs, data destinations, secrets or permissions. No per-page routing decisions. |

## How a deployment is resolved

1. Build a dependency graph from registered component imports, SDK bindings, installed background services and validated content references. Include indirect usage such as Contact → Footer → EnquiryForm → forms.accept.v1. A site-wide analytics service need not appear in a page. Plain content has no Bridge requirement. Inspect emitted POST forms, including submit-button overrides. Flag unbound writes: require a managed binding or a verified, explicitly approved external destination. Never hijack legitimate third-party forms. Arbitrary runtime-generated requests are outside automatic discovery.
2. Resolve against the exact site, stage, build and configuration. Dynamic choices must come from a bounded registry; include every reachable option or fail with a useful diagnostic. Re-evaluate on content-only changes. Never infer safe server placement from a function name or move arbitrary JavaScript. Private imports in browser bundles are errors.
3. Reuse an approved compatible provider. Prefer the configured same-origin route; for a file-only host, generate the configured absolute HTTPS action instead. A static host does not magically proxy a relative path. Changed bindings may regenerate HTML without changing page source. Use a host routing adapter or server-rendered output if bindings cannot be emitted safely.
4. Validate destination, allowed origins, form schema, service version, grants and persistence before switching. Bind only the required public operations. No general proxy to management. Never auto-create a paid service, widen permissions or silently send data elsewhere. If required support is missing, keep the current release live.
5. Stage services before pages. Verify a synthetic non-delivering receipt through a separate test binding, then check the actual production route and configuration without submitting a real enquiry. Activate only when compatible. Retain old bindings across rollback and cached pages for a bounded drain window; current revocation always wins. An expired contract returns a clear reload message, never reinterprets data under the new schema.

## One source, different targets

| Profile | Generated behaviour | If unavailable |
|---|---|---|
| Local development or private preview | Same form, local synthetic receipt inbox, external sends disabled | Show a diagnostic. Never fall back to production. |
| Single server | Same-origin action handled by a co-located intake service with its own durable storage | Fail closed if storage is unavailable. |
| Static files + separate Bridge | Native form submits directly to the approved intake host or routed same-origin path | Existing HTML stays readable. No false success. |
| Static files only, no endpoint | Pure content remains exportable; a required form blocks a functional release | “Contact → Enquiry form needs a submission destination. Connect one in Hosting.” |
| Headless frontend | Published operation descriptors and SDK bindings available | The external integrator owns custom routing outside managed delivery. |

For native cross-origin forms use HTTPS, allow the target in the site’s form-action policy and restrict return locations to configured destinations. An enhanced fetch path needs explicit CORS; CORS is not authentication. Apply server validation, body limits, rate limits and abuse controls. Use CSRF protection for authenticated writes. No personal details in URLs, telemetry or static bundles.

## The Bridge is a receipt boundary, not a proxy

Accept against the pinned form revision and current policy. Apply [disconnected intake limits](23-security.md): no new disconnected writes by default, only explicitly eligible low-risk forms under unexpired authority. Preserve committed receipts. Persist the receipt and an outbox record atomically before confirming. Return a receipt, not “email delivered”. For retries with a unique attempt key scope it to site, stage and form, compare payloads and return the original receipt for the same request. Enhanced forms generate a key per attempt and retain it across uncertain retries. Plain cached HTML cannot guarantee exactly-once submission: use a server-issued confirmation step if necessary, otherwise flag possible duplicates instead of discarding valid repeats. For native success use a 303 to a release-bound confirmation page. Supply default branded success and error states with optional design overrides. For validation failures render a no-store response with escaped safe fields and a retry action at intake, or use progressive enhancement in place. A static redirect alone cannot restore fields. A network outage before intake responds cannot guarantee recovery without enhancement. Preview each state with and without scripts.

The private admin can pull pending records over an outbound authenticated connection, deduplicate by receipt ID, commit locally and then acknowledge. Retry lost acknowledgements. Downstream email and analytics have independent delivery records and permissions. The Bridge needs bounded retention, encryption, queue health and explicit backpressure before accepting more data. A site rollback never rewinds the receipt store.

**Claude review:** adopted output checks for unbound forms and explicit native response handling. Default response states belong to the integration, not the page author.

## Scope and proof

Start with forms, not a universal edge runtime. Static plus Bridge is a candidate deployment profile, not a mandatory dependency or a replacement for the Node reference renderer. Keep the delivery contract independent of Astro and Cloudflare. The first managed profile must work self-hosted. No plugin runtime in G1.

Proposed G3 check: use the exact same page source on both server and file-only hosts. Verify generated actions, native submission with scripts disabled, local preview isolation, indirect component discovery, a newly enabled form on a content-only edit, missing destination and safe rollback. Stop management, accept an enquiry, restart intake, reconnect management and lose one acknowledgement. Require one durable inbox record for that receipt. Disable intake storage and prove no success message. No real customer data or external sends.
