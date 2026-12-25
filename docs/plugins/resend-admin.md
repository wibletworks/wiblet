# Preview Resend settings and activity

[Owner walkthrough](resend.md) · [Admin controls](../../apps/admin/ui-guide.md) · [Registry](provider-registry.md) · [Worker](email-dispatch.md)

From the repository root with Node 24 and the workspace dependencies installed, run

```sh
node apps/admin/browser/resend-preview.mjs
```

Open the printed `index.html` path locally. Keep its two adjacent files with it. [The builder](../../apps/admin/browser/resend-preview.mjs) copies the existing workbench document with relative assets and a deferred local bundle into a new temporary folder. There is no server to start. Delete that generated folder when finished.

[The screen](../../apps/admin/browser/resend-page.tsx) uses the host Shell, PageHead, Filters, settings, lists and Day and Ink styles. It is a host prototype separate from the installed workbench and the provider package. It does not load plugin code. The small sidebar links only the two preview screens. Append `?fixture=denied`, `?fixture=loading`, `?fixture=failed` or `?fixture=empty` to the file URL to see a simulated editor without access, a pending read, a retryable error or missing configuration. The fixture selector is no security boundary.

## Visual handoff

Claude Duet owns the final plugin admin design and shared controls. Treat the current layout as a functional prototype only. Replace the view in `resend-page.tsx` while preserving the stage choices, owner boundary, accessible action names and capture semantics above. The browser check exercises the public controls. No shared component, token, stylesheet, live route or provider package change is required by this preview.

## Contract for integration

- Authenticate the owner on the server before reading settings or activity and before each change. Resolve the paired stage independently of the browser. Never accept a role, site identity, provider grant or credential from preview state.
- Display registration and explicit selection separately for `email.transactional` major 1. Only Test has synthetic sender choices. The simulated key indicator is fixed text. No key value, suffix or credential endpoint exists here. Real presence must come from stage-scoped metadata. A masked field must never contain the original value.
- An actual selection requires a reviewed package pin, sender, verified domain, approved recipient and template, stage permission and scoped credential binding. Any change must fence the prior generation and be audited. Never infer permission from installation, select a fallback or promote notices from an earlier generation.
- Local captures hold only a synthetic sender in memory and show the fixed example subject. Example outcomes are static. There is no registry, Forms submission, dispatcher, PostgreSQL operation, credential resolver or provider call connected to this screen. Never infer acceptance or delivery from a capture. Production remains off.

## Check the local file

Set `WIBLET_PLAYWRIGHT` to the absolute path of a folder containing an installed `node_modules/playwright` with matching Chromium already available. Set `WIBLET_SHOTS` to a separate absolute output directory for PNGs.

```sh
cd apps/admin
node --import tsx --test browser/resend.check.ts
pnpm test
```

[The browser check](../../apps/admin/browser/resend.check.ts) opens the generated file offline, allows its three files, checks keyboard selection and local capture for layout shifts, exercises stage separation and sender changes, and tests the access, loading, failure, empty and 30-entry states. It checks for horizontal overflow at 1280, 640, 390 and 320 CSS pixels in both themes. The 640 width models the space at double zoom on a 1280 screen. This is not a screen reader study or a browser zoom test.
