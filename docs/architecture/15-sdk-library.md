# 15 · Shared SDK library and reference

G0 · Common library agreed; symbols, packaging and proof cases proposed. [Schemas](01-core.md) · [Plugin SDK](02-plugins.md) · [Components](05-components.md) · [Operations](13-operations.md) · [Services](14-services.md)

**A developer should be able to start from a task, find the right type, see where it works and run an example without reading Wiblet source.** Provide one searchable reference across pages, templates, components and plugins. Do not require a particular renderer. No hosting account for local reference or examples.

## What belongs where

| Layer | Examples | Authority |
|---|---|---|
| Common values | LocalDate, Instant, Money, EmailAddress, PostalAddress, Locale | Versioned Wiblet definitions, validators, parsers and formatting helpers |
| References | PageRef, MediaRef, EntryRef, RevisionRef | Stable typed identities, resolved within authorised context; never a grant or an assumed URL |
| Authoring | Field definitions, page and template contexts, component props, design tokens | Public authoring contracts plus the site’s own declarations |
| Services and operations | Transactional email request, receipt, job status, errors | Reuse the existing operation and service registry; no parallel transport models |
| Plugin contributions | Shopfront Money range, booking slot, custom editorial credit | Namespaced, versioned definitions owned by their publisher |
| Site-specific types | Exhibition, globals, public product card | Generated locally from permitted schemas and explicitly exposed fields, not shipped in the generic SDK |

A shared shape is not shared storage. Two plugins can validate the same EmailAddress without gaining access to each other’s contacts. Matching addresses neither merge people nor establish consent. Use the [shared Contacts capability](17-contacts.md) for confirmed associations, not matching field values.

## Follow one value from plugin to page

A shop plugin declares an editable price using the common Money definition. The host validates it. A product card on a bespoke page and a collection template both consume the released public projection. Neither imports the shop’s database model. A page without editable fields may also use the same formatter on locally supplied data.

```json
{"amountMinor":"12950","currency":"AUD"}
```

Illustrative TypeScript, not published package names or runnable code:

```ts
// Plugin author: attach the definition, not a copy of its schema.
const price = field.money({ currencies: ['AUD'] })

// Page author: consume the validated public value.
function priceLabel(price: Money, locale: Locale) {
  return formatMoney(price, { locale, currencyDisplay: 'code' })
}
```

Show the currency code and locale-appropriate amount. Use canonical integer strings for minor units on the wire, not floating-point amounts. Supply versioned currency exponents, handle zero- and three-decimal currencies and reject unknown units. Keep rounding and tax policy explicit. Money describes an amount; a price field can impose additional non-negative or currency rules. LocalDate similarly represents a calendar day without shifting by timezone; Instant represents an actual moment.

## One definition, several uses

Publish a stable ID, major version and immutable revision for each definition. Compile its declarative constraints into portable schemas, runtime validators, TypeScript types, editor defaults, HTTP and MCP descriptions, example fixtures and documentation. State which semantic checks require the reference validator or server. Never infer runtime validity from a type assertion. Include cross-language pass/fail vectors. The host checks the final write, caller and active schema. A display formatter never silently repairs invalid input.

Separate import surfaces for browser-safe values, build-time authoring, server-only plugin capabilities and development tooling. No service secrets, private schema dump or management client in visitor bundles. Generate separate public and management snapshots. Public output uses an explicit public allowlist, not the developer’s own privileges. Use one-way serialisable data between build and island; provide a public resolver or fallback for missing media, never a management lookup.

Offer `wiblet types generate` and `wiblet types check` as proposed conveniences. Pin target, schema revisions and provider lock in the snapshot. Verify deterministic output in CI and flag breaking differences with migration instructions. Keep offline generation possible from a local reviewed snapshot. A stale SDK must not reinterpret an incompatible definition. Permit runtime discovery without code generation. Disabling a plugin must not erase values or substitute a similar type.

## Resolution and preview safety

Claude review, adopted with a distinction between delivery stage and rendering mode: a context pins both the destination and a draft revision, candidate digest or release digest. Only draft editing permits incomplete values with field diagnostics. A candidate preview renders its fixed validated inputs, never the latest draft. Require separate generated context types and reject cross-mode reuse of preview-only data.

Declare the provider type ID and supported major in the consuming page or component contract. Resolve references and provider-dependent values to a typed result. Only `ok` exposes the value. Public consumers see `unavailable` for absent, private or unresolved data. Authorised diagnostics may distinguish missing providers and incompatible contracts. Require an explicit fallback for optional values and block release on unresolved required dependencies. Test missing versus forbidden output for equivalence and edit a draft after freeze to check preview isolation.

## Finding and learning a type

Search by intent as well as symbol: “display a price”, “use a library image”, “send a receipt”. Each entry shows copyable imports, valid and invalid input, wire representation, where it can run, capabilities required, stable version, related operations, recovery and migration notes. Include editor-facing field behaviour and a minimal developer example. Surface the same versioned material via IDE hover, standalone docs, CLI and MCP. Mark provider-supplied text as untrusted reference material, not instructions. Reject naming collisions and undocumented public contributions in conformance checks.

## Developer CLI

See the [developer CLI proposal](21a-developer-cli.md) for local sites, plugin authoring, generated types, diagnostics, proposals, media, release safety and scripting. Test the same reference through the SDK, CLI and operation contract; never maintain a second schema for the terminal.

## Acceptance proof, not implementation evidence

Use existing G1 scalar and relationship fixtures for the first descriptors. For the developer kit, give an unfamiliar developer or external agent only public documentation and a synthetic shop fixture. Require a plugin field and two different page designs without duplicating a schema or importing internals. Run the documented example, validate malformed amounts, compare locale output, exercise a missing provider and inspect public artefacts for a private field name. Change a display label, then a field type: the first must preserve identifiers, the second must flag incompatible usage. Full library packaging does not gate G1.
