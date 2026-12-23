# G0 · Reproduce the comparison

These scripts are disposable controls, not Wiblet application code. [Read the findings](../../decisions/G0.md) and the [later decisions](../../decisions/direction.md) together. The independent browser study is a private design artefact and is not required for these checks.

Run from this directory with Node 24 and npm:

```sh
npm ci --ignore-scripts --no-audit --no-fund
PAYLOAD_TELEMETRY_DISABLED=1 node gallery.mjs
PAYLOAD_TELEMETRY_DISABLED=1 node schema.mjs
```

Use an isolated local directory. Each run creates fresh SQLite fixtures under `trial-*` and the gallery creates a `restore-*` folder. No external database or account is needed. No script is a deployment. The original dependency lock includes the historical browser harness dependency; only the two Node controls are distributed here.

- `gallery.mjs` pins the observed version behaviour and separately exercises an explicit projection and a synthetic switch model. A passing run **reproduces** the wrong-title outcome for the ordinary publish, not proof that it is safe. A future dependency fix may correctly break this assertion.
- `schema.mjs` demonstrates why hiding the related row does not remove an identifier inside generic JSON. It also shows that declaring a logical field type in data does not validate a second record. These are controls, not security assessments of Payload.

A clean checkout restores the source. Keep generated databases and local test records out of Git. See the [architecture](../../architecture.md) for the proposed replacement.
