# 04 · Site design and shell templates

G0 proposal · [Template contract](../architecture.md) · [Composition](03-composition.md) · [Shared components](05-components.md)

Give an editor one place to change the brand without tying the identity to a particular header. A shell is a coded layout, not a stylesheet. A site can have several shells and one shared identity. Picking no visible shell does not opt out of the brand.

| Layer | Owns | Example |
|---|---|---|
| Site design | Named colours, type roles, spacing, radii, logo references and optional base styles | Brand accent, text on accent, heading font |
| Shell template | Shared markup, regions, navigation references and scoped defaults | Main, minimal checkout, bare |
| Page template | Coded HTML, required fields, compatible shells, style consumption and exposed exceptions | Exhibition with its own palette |
| Page | Content and explicitly permitted selections; no copied defaults | One festival poster without navigation |

## Editor journey

Site design → Brand colour → pick a colour → preview affected routes → submit the candidate. No template code edit for an exposed setting. Show inherited values with source and a Reset to inherited action that removes the override rather than copying today’s value. Store an explicit override even if it happens to match the current default. Use a separate permission for global changes. Changes through API and MCP follow the same checks and review.

For a blue-to-green change, Home changes in both header and body. Exhibition retains its plum body but gets the green header. Festival has no header but inherits green. Turn inheritance off there and neither changes. A logo image is not recoloured automatically. Show affected regions, exclusions and unknown usage separately. A declared dependency indicates possible impact, not a guarantee of changed pixels. Preview representative routes and flag illegible colour pairs in every supported mode. Block known required contrast failures; surface unverified combinations for review.

## Author contract

Declare a default shell at site level. A template may choose another default and list permitted alternatives. A page can only select within that list. Validate required regions, schema, public inputs and assets before rendering. Start with a single shell and named regions, not nested layout editing. A bare route still receives the document language, canonical metadata, security and consent rules. One renderer owns the final document head.

Treat design values and styling separately. Templates may use the shared base CSS and variables, consume variables alone, or supply independent CSS. Site authors choose the default. Expose only typed settings such as colour pairs, bounded lengths and approved font assets. Global CSS, selectors and scripts stay in reviewed site code. No framework requirement.

Resolve each named value from site → shell default override → template body override → permitted page body override, last explicit value wins. Keep shell chrome outside the body scope. Resolve aliases within each scope, reject cycles and missing required values. Output CSS custom properties in scoped rules. For example, a button reads `var(--action)` mapped to the brand accent unless locally overridden. Shared plugin controls consume the same named roles through declared mappings. An isolated plugin receives only the approved values via its bridge.

Claude flagged specificity and mutable CSS. Declare a fixed layer order for managed styles, scope base selectors to participating regions and keep body selectors out of the header. Avoid unlayered global resets and important declarations in managed CSS. Layers alone cannot contain arbitrary developer CSS or stop inheritance. Keep shared rules off independent regions, explicitly establish inherited properties there and test computed styles. Do not promise isolation from trusted custom code.

## Release proof

Pin design revision, resolved values, shell and template builds, navigation, plugin mappings, compiled CSS, fonts and asset digests in the candidate. Render the same artefacts for preview and public delivery without an admin lookup or client-side theme fetch. A change to shared inputs invalidates affected candidate approvals. Never mutate a live stylesheet in place. If an unrelated page draft exists, apply the new design to the selected published content, not that draft. Test stage promotion and rollback with the CMS unavailable: old CSS bytes, logos and computed colours must return together.

The standalone gallery sketch exercises shell selection and colour inheritance only. Full CSS isolation, impact discovery, contrast validation, permissions and release behaviour remain unproven.
