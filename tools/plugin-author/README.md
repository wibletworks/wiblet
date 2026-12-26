# wiblet-plugin 0.1.0

Make, check, preview and keep your own Wiblet plugin on your own computer. You need Node 24. The package is private, reaches no network and enables nothing.

```sh
npx --no-install wiblet-plugin new guest-notes --publisher sample
npx --no-install wiblet-plugin check guest-notes
npx --no-install wiblet-plugin preview guest-notes
npx --no-install wiblet-plugin keep guest-notes
```

`check --json` gives the same answer for a script or an agent, and any refusal ends with status 1. `kit/README.md` describes the plugin kit that decides what is right.

The repository's `docs/plugins/author-tool.md` has every file, the rules for pages, what each refusal means and the limits.
