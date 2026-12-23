# 06 · Frontends and live pages

G0 recommendation, not a framework commitment · [Delivery contract](../architecture.md) · [Site components](05-components.md) · [Automatic placement](07-bridge.md)

**Default experience: managed publishing. Proposed implementation: an integrated SDK with Astro as the first adapter to evaluate.** Give the author a normal site repository with routing, shells, component examples, preview and release bindings already wired. Keep the publishing contract framework-neutral. Use Wiblet’s existing proposed delivery boundary, not a second independent production switch. Avoid building a new web framework.

## Add a page, not a theme

In Pages, distinguish creating from a reusable template from connecting a bespoke design. Both create or update one ordinary page record. The design is code; its editable values are content. A page-specific renderer uses the same internal contract without appearing in the template picker. No block layout, mandatory theme, fork of the site or second routing system.

Example: a designer adds After Hours to an existing gallery. The page uses the site header, custom artwork and a ticketing plugin’s live availability. The designer exposes a headline, image and event reference. An editor supplies those values, sets the URL and SEO, previews the actual page and publishes in Wiblet. A later headline correction does not require an Astro build.

1. A developer, designer or authorised agent submits the page source and declared dependencies through the site’s reviewed build path. No arbitrary executable uploads in the content editor. Wiblet coordinates the build through the site’s isolated CI runner, receives an immutable artefact ID, checks compatibility and serves the private preview. The management server never executes submitted source. Self-hosting must not require a hosted build account.
2. Bind the result to a stable page ID, not a filename or slug. A suggested route never overrides an existing owner. Connect a redesign to the existing ID; show content mappings and preserve unmapped data. Do not silently replace the live binding or a colleague’s draft.
3. Preview the exact candidate. Show missing required plugins, new permissions and effects on other routes. A whole frontend build may be needed for a code change, but it must not publish unrelated drafts. If a shared change affects other pages, require review of that impact or isolate the change.
4. Publish through the ordinary release process. Restore the prior compatible design and content together without rewinding orders. A later decision to reuse the design can extract a template explicitly without moving the page or duplicating records.

Acceptance case: add After Hours without any theme, edit its title in Wiblet, rename its URL, then submit a redesign with a missing ticketing dependency. The existing public page and unrelated draft must survive. Restore the dependency and verify preview and rollback before claiming support.

### A bespoke page with one editable image

A designer writes the About page in code. The logo references the media library but stays fixed in this design. Only the team photograph can be replaced or cropped from Pages → About. The heading and paragraph stay in source. Illustrative syntax, not a framework or SDK commitment:

```jsx
<main>
  <Image asset="brand/primary-logo" alt="Hollis Yard" />
  <h1>About the gallery</h1>
  <EditableImage id="team-photo" label="Team photograph"
    default="photography/team-photo" />
  <p>Our workshop opens onto the courtyard.</p>
</main>
```

The build derives a typed image field from the declaration; no separate hand-written schema is required. Page ID plus a stable local key identifies the binding. Repeated components also need a stable instance key. Reject collisions. Do not derive identity from a label, filename or position. Expose the image picker, framing and contextual alt controls, not arbitrary markup. Require alternative text or explicit decorative intent before publishing.

The declaration supplies a default, not a command to overwrite saved content. Rebuilding preserves explicit overrides. Reset removes the override and previews the pinned default. Only a reviewed source change can pin a new default. Show affected inheriting uses before release; explicit overrides remain intact. A removed or retyped key requires explicit mapping or retirement; retain previous values and history. An `EditableText` declaration follows the same rule. Adding a declaration requires a reviewed build; changing its value does not require compiling source again.

Both images resolve into ordinary HTML at delivery or export. No visitor-side CMS lookup, Bridge or client JavaScript is necessary. See [media references and export checks](11-media.md).

## Same evening exhibition, three ways to build it

| Path | Developer owns | What visitors get | Cost and fit |
|---|---|---|---|
| Headless | Existing app, routing, rendering, preview and cache integration. Read a released projection by digest or consume an export. | The app renders exhibition HTML and subscribes to availability. No requirement to fetch the CMS per request. | Best for an existing application. The team must implement and prove preview parity, atomic release and rollback to claim managed delivery guarantees. |
| Integrated SDK | Site source and framework. Adapter maps the route to the approved projection, exposes typed fields and registers dependencies. | HTML exhibition plus an interactive seat selector and optional live feed. | Recommended. Reuse framework tools and own the integration tests. Maintain explicit adapter compatibility ranges. |
| Native | Wiblet would own routing, rendering, component conventions and upgrades. Site authors use those conventions. | Same page, with a single supported runtime. | Most control over release integrity. Building a full framework diverts effort from publishing. Keep a minimal reference renderer for correctness, not a separate authoring ecosystem. |

A one-command starter can feel native while still using the SDK. An SDK can be headless underneath. These are entry paths, not separate content models. Do not commit to maintaining three products.

## Live is not a single rendering mode

| Region | First response | After load | Failure behaviour |
|---|---|---|---|
| Title, image, advertised time, links and canonical metadata | Semantic HTML from approved release | Change on publication | Works with management stopped and JavaScript disabled |
| Gallery lightbox | Linked images | Optional local browser interaction on demand | Links still open images |
| Remaining places | Public status or “Check availability” link | Read current state on entry, then use one-way server events or bounded polling | Explicit unknown status, never stale permission to buy |
| My reservation | Generic sign-in or account link in shared HTML | Private, authenticated fragment or separate server page | No cached identity or booking details; offer retry |
| Seat choice and reservation | Link to an accessible server flow | Interactive picker submits a command | Server validates and reserves atomically; retry by key, not by guessing success |
| Private booking portal | Whole route rendered per request, private and no-store | Optional interactive app | Require authentication; never fall back to someone else’s HTML |

The gallery can publish an opening date without maintaining a stream. A reservation can change without publishing a new site. For a live cancellation that must appear immediately without JavaScript, compose it on the server into an uncached response. Keep the editorial fragment deterministic. If current status is unavailable show that explicitly. Do not put critical information only in a deferred island or freeze volatile stock in structured data.

## Authoring and operation

The component or service provider, not each page author, declares a live region’s source capability, public or private audience, initial rendering, freshness budget, fallback, permitted actions and preview fixture. Editors bind an event and see “Live from ticketing” alongside ordinary editable text. They cannot paste credentials, author arbitrary endpoints or override the ticketing ledger. An external agent can inspect the same permitted descriptors. An unbound required capability blocks activation; an optional one needs a tested fallback.

Example fixture: `gallery.remaining` uses a public read-only count for the selected event. Start from a snapshot with a sequence cursor; resume events after that cursor. Ignore older duplicates, refresh on a gap or reconnect, and resynchronise when a sleeping tab wakes. For this exercise require a fresh reading or authoritative heartbeat within 15 seconds, otherwise show “Availability unconfirmed”. Use a timer independent of the connection’s open state. Announce transitions such as sold out without reading every count aloud. Recheck at reservation even when the display is fresh. The time limit is a proposed test value, not a service guarantee.

Start with an ordinary request. Poll for infrequent changes, use server-sent events for one-way updates, and use WebSockets only where ongoing two-way interaction warrants them. A client island loads behaviour, not necessarily data. A deferred server island returns a later fragment, not a subscription. Static hosting alone needs a separate service for private reads, streams and mutations. Report unsupported requirements before deploy.

## What using Astro would mean

Astro normally prerenders at build time. For the experiment compile the site code once and use an on-demand catch-all route with a server adapter. Resolve page paths from the release, not a route list embedded at build time. Render the frozen projection using the build identified by that release. Test a new slug and copy edit with no source rebuild. A later option is to generate changed public HTML at publication using that compiled renderer. Do not assume either optimisation has been proven.

Wiblet’s delivery pointer selects the exact compatible site build, content, CSS, plugin bindings and assets together. Keep old builds usable. Do not run an independently mutable “latest Astro” app behind it. Pin fragment URLs to compatible builds and stage-scoped endpoints, recheck current authorisation and reject retired bindings safely. No credentials in markup. Approval covers the live component, its source contract and fallback, not future responses. Rollback does not rewind reservations or revive revoked grants. Preview uses clearly labelled fixtures or isolated test sources, never production writes.

G1 uses local Node for generation, not as a required public server. Check uncached static HTML with management stopped. Later cache only anonymous release output with the existing delivery key. Private responses bypass shared caches. Workers is a later adapter candidate, not a prerequisite. A cached static file cannot enforce immediate revocation by itself.

## Review and proof required

Claude preferred a native renderer to avoid a split deployment and private data leaks. Keep native control of release activation and the simple reference renderer. Do not require a native template language. Reject an adapter as the default if it cannot pass the same checks.

1. Render the same candidate privately and publicly. With JavaScript off, verify content, status, links and metadata. Change text and add a route without recompiling site source.
2. Activate A then B, restore A, then stop management and cold-load. Verify the exact template, date and CSS at each step. With management already down, existing pages must serve; an unauthorised switch must fail closed.
3. Load as two visitors, then anonymously. Verify no booking, cookie or private fragment crosses sessions. Repeat with shared caching only when enabled later.
4. Simulate a sell-out, disconnect, delayed old event, reconnect and simultaneous reservation attempts. Require stale fallback, no double booking, and no site release for the change. Confirm test cannot affect production.

These are proposed checks. No Astro integration, real-time service or edge deployment has been tested here.

Official Astro references: [islands](https://docs.astro.build/en/concepts/islands/), [deferred server islands](https://docs.astro.build/en/guides/server-islands/), [on-demand rendering](https://docs.astro.build/en/guides/on-demand-rendering/), [Cloudflare adapter](https://docs.astro.build/en/guides/integrations-guide/cloudflare/).
