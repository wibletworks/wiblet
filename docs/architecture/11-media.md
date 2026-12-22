# 11 · Media and asset management

G0 proposal · [Core](01-core.md) · [Components](05-components.md) · [Publishing](08-publishing.md) · [Collaboration](10-collaboration.md)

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

## Model and delivery

- **Asset:** permanent site-scoped identity and searchable catalogue metadata. A folder move or filename change does not break a link. Collections and tags organise assets without duplicating originals.
- **Revision:** immutable private original, verified type, dimensions, orientation, integrity digest, provenance, credit, usage conditions and suggested focal point. Version public metadata; live restrictions supersede history. Never infer rights from identical bytes.
- **Placement:** permanent placement ID tied to owning record, field, stable item and slot. Version its values with the owner revision. An independent mobile source gets its own slot and ID. Pin the original revision, fit, crop in orientation-corrected coordinates, breakpoint overrides, caption and contextual alternative text or explicit decorative intent. Defaults are suggestions, not an invisible live link. A replacement requires fresh framing, accessibility and rights review. Never silently stretch old coordinates onto a different picture.
- **Derivative:** an output file Wiblet generates, not another editable original. Key reuse by security domain, input digest, normalised framing, dimensions, format, quality, colour policy and processor version. Pin the resulting bytes by digest in the release. Keep private previews separate from public storage.

A coded component declares design intent: for example a wide banner in desktop layouts, portrait on mobile, full width, above the fold. Wiblet selects bounded image sizes and generates responsive markup with dimensions, source choices, suitable fallbacks and loading priority. No provider URL or Bridge declaration in the template. Do not lazy-load the primary visible image. A social card needs an absolute public link to a correctly framed file, not client-side cropping. Pin the relative asset path and digest in the portable bundle. Resolve the absolute social URL from the verified destination origin before freezing the target-specific candidate. A changed origin requires fresh review. Never embed secrets, temporary preview links or original location metadata in public output.

Start with local private storage and a separate public release directory. Optional object storage and CDN adapters must preserve the same IDs, export and recovery rules. Generate required files before activation. Show processing, ready or failed with retry; a missing required output blocks promotion, not the existing site. Static hosting gets the required public files, not the entire library. A disconnected management server must not prevent delivery. No Bridge needed for public files. Private downloads require an authorised delivery path.

## Replacement and recovery

Build a usage index from recorded references and declared template, plugin and SEO dependencies. Separate editable uses, published destinations and retained history. Respect access controls; report an unresolved dependency without leaking private titles. Unknown dynamic references are not proof of non-use. An agent can propose a scoped crop or replacement through the same operations and checks. Anchor comments to the placement and revision. A source change makes previous crop proposals stale.

When a photographer supplies a correction during review, keep the candidate intact. Offer a side-by-side contact sheet of the selected placements on the new revision. Validate current permissions and expected revisions at apply. Produce a new candidate for renewed approval. A rollback restores the old approved files only if still permitted.

Quarantine uploads before processing. Verify actual file type and bound file size, decoded pixels, execution time and memory. Isolate decoding. Strip private metadata from public derivatives after correcting orientation. Reject unsupported active content rather than serving it inline. Keep enquiry attachments outside the public media library.

Archiving is not erasure. Block routine purge while references, pending jobs, reviews, retained releases or unresolved uses exist. Require a separate authorised action with impact review. Emergency withdrawal blocks new publication and rollback to the affected revision, identifies live URLs, replaces or removes them and requests cache invalidation where supported. Report outstanding external copies. An exported ZIP or a previously downloaded image cannot be recalled by Wiblet.

**Claude review:** adopted permanent placement identity and destination-specific social URLs. Verify reorder preserves comment anchors and production HTML never references a staging hostname.

## Proof and scope

G1: use one synthetic raster image on two exhibitions. Crop one, compare both at mobile width and confirm the sibling and original are unchanged. Race two replacements of one placement; preserve both choices for review. Freeze a candidate, change the draft, then serve the frozen image with management stopped. Check alt text and keyboard access. Do not require a full media library for G1.

Later: verify all three placements including social output, source replacement during approval, failed derivative retry, restricted references, withdrawal during rollback and restoration on another host with the original provider unavailable. Treat video, audio, documents and specialist processing as later providers with explicit poster, caption, transcript, download and access requirements, not as image resizing jobs.
