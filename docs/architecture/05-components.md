# 05 · A component library for each site

G0 design proposal · [Shells and site design](04-site-design.md) · [Frontends and live pages](06-rendering.md) · [Plugin composition](03-composition.md)

**Each site owns its components.** Templates and shells import the same local source. A registry distributes starting points. Wiblet catalogues the result of a reviewed build, not the latest registry listing. No hosted registry, React, Tailwind or component metadata required to serve ordinary HTML.

## What the React author can use today

[Declare a shared frame and its placements](../../apps/server/src/react/README.md#a-shared-frame-on-two-cards) with `componentDesign`. Site colours and widths use existing Design fields. A body placement can expose a width as a page option. The author wires each placement to its component and supplies the fixed defaults. The compiler checks declarations and renders the selected values in preview and public HTML. Native disclosures work without client code. [Aliases and the local component report](../../apps/server/src/react/README.md#follow-a-setting-across-components) let developers trace design dependencies and see which placements the compiler encountered on sample routes. It also follows imports from each of the site’s files to every file that uses it, and names those it can’t follow. The report is advisory. An owner reads the same declarations under [Settings → Components](../../apps/admin/README.md#components), with the pages that each placement is on now. An agent’s [read of the same](../../apps/server/src/mcp/README.md#components-not-connected), limited to what it was let in for, is written and tested but not connected to an address or MCP. The screen has names, not drawings: previews of each variant with synthetic fixtures, components that carry media, registry integration and client islands remain separate work.

## One card, two templates

A gallery designer starts with a Card and Button, then builds `ArtworkCard` with an image, artist credit and exhibition link. Home uses the featured variant. The exhibition archive uses a compact grid. Both pass different records into the same component. Neither duplicates the component or the artwork record.

| Change | Where to make it | Scope |
|---|---|---|
| Change the frame width from 2 to 6 px | Site design → Artwork → Frame width | Every inheriting card, including cards in shells |
| Keep the featured image frameless | Home’s featured placement → Frame width → 0 | Only this declared placement, not every card on Home |
| Correct an artist credit | Edit the shared artwork record | Every reference to that record in the candidate |
| Move all credits below the image | Change ArtworkCard source and review a site build | Every importing template, not other sites |
| Change the archive grid | Edit the archive template | Layout changes without editing the card |

The same button can carry different labels. To reuse the exact same announcement everywhere, bind a shared content record. Do not store editorial text in a design variable.

## Developer-declared globals

A site developer declares named groups and typed values. The platform generates controls, API fields, validation and agent-readable descriptions from one schema. This illustrative build fragment is Wiblet metadata, not a shadcn manifest.

```json
{
  "globals": [{"id":"gallery.frameWidth","group":"Artwork","label":"Frame width","type":"integer","unit":"px","min":0,"max":12,"default":2,"css":"--gallery-frame-width"}],
  "component": {"id":"gallery.artworkCard","variants":["featured","compact"],"inputs":{"artwork":"ref:artwork"},"uses":["gallery.frameWidth"]},
  "placements": [
    {"id":"home.feature","component":"gallery.artworkCard","variant":"featured","editable":["gallery.frameWidth"]},
    {"id":"archive.grid","component":"gallery.artworkCard","variant":"compact","editable":[]}
  ]
}
```

Separate schema in Git from editable values in the revision history. Group and label are presentation, not identity. Reject duplicate IDs, colliding CSS names, missing references and invalid values. Renaming a label preserves data. Changing type or removing a used setting needs a migration or an explicit blocking diagnostic. Keep old builds and values together for rollback.

Resolve each region separately. Shell chrome follows site → shell → placement. Page body follows site → shell → template → page → placement. An authorised placement override comes last, scoped to its own wrapper. Zero is a value. Reset removes the override. For a repeating grid the placement affects the entire grid, not each record independently. Emit validated units once. A component can use `border-width: var(--gallery-frame-width, 2px)` with a solid border. Independent templates can decline shared styles. A component that explicitly requests a variable still gets it on its own wrapper, not on unrelated siblings. Generate the fallback from the schema default. For complete independence use a variant with no such dependency or explicitly bind a local value.

## What the library shows

Site design → Components → Artwork card. Show both variants with synthetic fixtures, inherited settings and sources, declared editable controls, usage by shell and template, affected routes, keyboard behaviour and source revision. Include missing image, long credit and narrow screen examples. Preview trusted site output on an isolated preview origin, never mount imported code inside the privileged admin. This is a reference and preview, not a drag-and-drop canvas.

The site build supplies placement IDs and dependency edges. Expand transitive dependencies such as Button → ArtworkCard → Home. Mark dynamic or undocumented imports as unknown and widen review rather than claiming no impact. Ordinary local helpers need no registration. Only explicitly exposed choices become editable. Agents can discover the same permitted metadata over API and MCP; changing code still goes through site review.

## Bring in code, not a runtime dependency

Use the [shadcn registry](https://ui.shadcn.com/docs/registry) and [item format](https://ui.shadcn.com/docs/registry/registry-item-json) where compatible. Distribution works across frameworks; a React component still needs a React-compatible site. A plain HTML site can use its own partials with the same optional metadata. Prefer a local library over a shared mandatory UI package so one site can diverge safely. Avoid building a second installer.

Review incoming source, dependencies, CSS, licence and file conflicts in a branch. Map imported colour roles to site variables without replacing site globals. Record provenance, source digests and lockfile. Upgrades compare upstream, original and local changes; never overwrite customisations silently. Pin the resulting site build and CSS in the release. The registry is not consulted at render time. Plugin services, permissions and live data still use plugin contracts; installing a visual component confers no capabilities.

**Claude review:** adopted separate chrome and body resolution and local variable delivery for components on independent pages. Check both in preview and delivery.

## Proof before adoption

Use two coded templates and one local card. Change the global to 6, override Home with 0, change the global again and reset Home. Reject 13 and an archive override via both UI and API. Confirm that a second site remains unchanged. Preview the credit in both layouts, test the link by keyboard, and simulate an upstream edit to a locally modified button. Require review on conflict. Disconnect the registry and restore the original release. These are proposed checks, not a shipped feature.
