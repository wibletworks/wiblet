# 11 · Media and asset management

G0 proposal · [Core](01-core.md) · [Components](05-components.md) · [Publishing](08-publishing.md) · [Collaboration](10-collaboration.md)

**Built so far:** [adding pictures, their words, and replacing one](../user-guide.md#pictures). It is smaller than this page in three ways. The browser makes a copy of at most 1 MB and **nothing keeps the original**. There are no revisions: a better version is another picture. Pictures are kept in PostgreSQL, not in files.

**One original, independent uses.** Upload an exhibition photograph once. A designer frames the room for Home, an editor crops a portrait card around the artist, and a social preview keeps the sign visible. Changing the card must not change the banner, social image or a release already in review.

## What an editor sees

Pick an image from a field without leaving the draft. Search by name, credit, tags or usage. Preview it inside the actual component at mobile and desktop widths. Start with a suggested focal point. Offer Fit, Fill, reposition, numeric controls, reset and a keyboard alternative to dragging. Show when a crop cuts off the subject or a source lacks resolution; do not invent pixels. Allow an explicitly different mobile image when a crop cannot work.

| Action | Changes | Does not change |
|---|---|---|
| Adjust this use | Framing, alternative text or caption on one occurrence | Other uses, underlying file |
| Replace here | This occurrence references a different image | Other uses of either image |
| Add revision | New immutable original available to choose | Existing references, including drafts |
| Update selected uses | Reviewed changeset for chosen references in this workspace | Other workspaces and already frozen candidates |
| Archive | Hide from new picks | Existing references and retained releases |

Default to **this use**. If the field itself belongs to a shared record, distinguish editing the record from an override on one placement. Show the actual affected routes. If no local override exists, offer the broader edit for review or cancel. Never pretend the change is local. For repeated items identify the stable item, not its position in a list.

## Media from custom code

A page can have **zero editable fields** and still use the library. Keep three decisions independent: who owns the file, which revision this use references, and whether an editor may change that use. [The About page example](06-rendering.md) mixes a fixed logo and an editable photograph.

| Authoring path (illustrative) | Resolution | Who changes this use? |
|---|---|---|
| `<Image asset="ast_8fj29dk" alt="Gallery entrance" />` | Permanent managed ID; record the exact revision and generated files | Source author unless explicitly exposed |
| `<Image asset="brand/primary-logo" alt="Hollis Yard" />` or `media.brand.primaryLogo` | Named alias or generated typed reference to the same managed ID | Same as direct ID |
| `<img src={media.url("brand/primary-logo")} alt="Hollis Yard" />` or `url("wiblet:art/pattern")` in CSS | Supported build adapter records a dependency and emits a normal URL | Source author; CSS backgrounds are decorative, not a substitute for accessible content |
| `import pattern from "./assets/noise.png"` | Source asset bundled with the site build; optional read-only library index | Reviewed source change, not a library overwrite |

A managed reference is a dependency, not an editable field. Pin its resolved original revision when first bound. Adding a library revision never silently retargets an existing use, even on unrelated builds. For a fixed reference, changing the binding requires source review. Where an editable placement is exposed, an authorised editor can choose a replacement without changing the original or sibling uses. Keep source assets in the project archive and include the required public output with the deployment.

Resolve aliases through a site-scoped mapping independent of folders and filenames. Preserve old aliases or require an explicit migration; never recycle a bound alias for another asset. Generate typed names from that mapping. Reject collisions, inaccessible assets and unresolved required references before activation. External agents discover permitted IDs and aliases via the same library operations as people, never via storage credentials.

The adapter records each managed use, including CSS and raw markup helpers, in the release dependency graph. Resolve known references when preparing the release; never expose custom URL schemes in public output. For dynamic selection declare a bounded set of possible references. An arbitrary hardcoded URL is not a tracked binding. Report unknown coverage rather than claiming full usage tracking. Never expose a private original to make a static export work.

## Model and delivery

- **Asset:** permanent site-scoped identity and searchable catalogue metadata. A folder move or filename change does not break a link. Collections and tags organise assets without duplicating originals.
- **Revision:** immutable private original, verified type, dimensions, orientation, integrity digest, provenance, credit, usage conditions and suggested focal point. Version public metadata; live restrictions supersede history. Never infer rights from identical bytes.
- **Placement:** permanent placement ID tied to owning record, field, stable item and slot. Version its values with the owner revision. An independent mobile source gets its own slot and ID. Pin the original revision, fit, crop in orientation-corrected coordinates, breakpoint overrides, caption and contextual alternative text or explicit decorative intent. Defaults are suggestions, not an invisible live link. A replacement requires fresh framing, accessibility and rights review. Never silently stretch old coordinates onto a different picture.
- **Derivative:** an output file Wiblet generates, not another editable original. Key reuse by security domain, input digest, normalised framing, dimensions, format, quality, colour policy and processor version. Pin the resulting bytes by digest in the release. Keep private previews separate from public storage.

A coded component declares design intent: for example a wide banner in desktop layouts, portrait on mobile, full width, above the fold. Wiblet selects bounded image sizes and generates responsive markup with dimensions, source choices, suitable fallbacks and loading priority. No provider URL or Bridge declaration in the template. Do not lazy-load the primary visible image. A social card needs an absolute public link to a correctly framed file, not client-side cropping. Pin the relative asset path and digest in the portable bundle. Resolve the absolute social URL from the verified destination origin before freezing the target-specific candidate. A changed origin requires fresh review. Never embed secrets, temporary preview links or original location metadata in public output.

Use the private local filesystem by default for originals, revisions and generated variants. Support S3-compatible storage as a first-class alternative. Copy and verify every retained version before switching adapters in either direction. Keep object locations behind stable Wiblet IDs. Only approved public renditions go to a separate release directory or delivery origin. Storage and CDN adapters must preserve the same IDs, export and recovery rules. Generate required files before activation. Show processing, ready or failed with retry; a missing required output blocks promotion, not the existing site. Static hosting gets the required public files, not the entire library. A disconnected management server must not prevent delivery. No Bridge needed for public files. Private downloads require an authorised delivery path.

## Replacement and recovery

Build a usage index from recorded references and declared template, plugin and SEO dependencies. Separate editable uses, published destinations and retained history. Respect access controls; report an unresolved dependency without leaking private titles. Unknown dynamic references are not proof of non-use. An agent can propose a scoped crop or replacement through the same operations and checks. Anchor comments to the placement and revision. A source change makes previous crop proposals stale.

When a photographer supplies a correction during review, keep the candidate intact. Offer a side-by-side contact sheet of the selected placements on the new revision. Validate current permissions and expected revisions at apply. Produce a new candidate for renewed approval. A rollback restores the old approved files only if still permitted.

Quarantine uploads before processing. Verify actual file type and bound file size, decoded pixels, execution time and memory. Isolate decoding. Strip private metadata from public derivatives after correcting orientation. Reject unsupported active content rather than serving it inline. Keep enquiry attachments outside the public media library.

Archiving is not erasure. Block routine purge while references, pending jobs, reviews, retained releases or unresolved uses exist. Require a separate authorised action with impact review. Emergency withdrawal blocks new publication and rollback to the affected revision, identifies live URLs, replaces or removes them and requests cache invalidation where supported. Report outstanding external copies. An exported ZIP or a previously downloaded image cannot be recalled by Wiblet.

**Claude review:** adopted permanent placement identity and destination-specific social URLs. Verify reorder preserves comment anchors and production HTML never references a staging hostname.

## Proof and scope

G1: use one synthetic raster image on two exhibitions. Crop one, compare both at mobile width and confirm the sibling and original are unchanged. Race two replacements of one placement; preserve both choices for review. Freeze a candidate, change the draft, then serve the frozen image with management stopped. Check alt text and keyboard access. Do not require a full media library for G1.

Custom-page checks: export a page with no CMS body fields, inspect the HTML and CSS for unresolved references and load it with scripts off and management unreachable. Move a library folder and verify the fixed logo is unchanged. Expose only the team photo, replace it, rebuild and verify the override survives. Reset it and verify the pinned default returns. Reject an undeclared logo edit via API or MCP. Break a required alias and verify the previous release stays live.

Later: verify all three placements including social output, source replacement during approval, failed derivative retry, restricted references, withdrawal during rollback and restoration on another host with the original provider unavailable. Treat video, audio, documents and specialist processing as later providers with explicit poster, caption, transcript, download and access requirements, not as image resizing jobs.
