# Working on Wiblet

- Keep it small. Build the next piece in [SPEC.md](SPEC.md) and nothing after it. No planning documents, approval steps or code for later.
- Everything the admin can do is an operation in `apps/admin/src/operations.ts`. The screens, the MCP server and the HTTP API all run those, so an agent or a script gets a feature when a person does. A plugin’s `tools` join them by themselves. After you change what one gives back, run `node apps/admin/answers.ts`, which describes that for the API.
- Publishing goes one way. The website never calls the admin, and has to work when the admin is off.
- A live website changes only when someone publishes to it, deploys it or changes its secrets. The website’s side (`packages/wiblet`, `sites`) never imports from `apps`. If what the two say to each other changes, raise `BRIDGE_VERSION`.
- `packages/wiblet`, `sites` and `docs` are MIT, because they end up inside other people’s websites. Everything else is AGPL, so don’t copy code from `apps` into them.
- A feature ships with its docs, in the same change. `docs` describes what works now, for people using the admin, developers and agents. It’s the copy that comes with each version. The docs website has the same guides as entries in Wiblet: a new one also goes in `sites/docs/guides.ts`, and `npm run guides` there writes the file that brings them in.
- Write for the person using it. An error says what happened and what to do. Empty screens say what goes there.
- `sites/docs` is a website like any other. If Wiblet has a fault or lacks something while you work on that website, open an issue, as [the rules for a website](docs/build-it-for-wiblet.md#when-wiblet-itself-is-in-the-way) say. Don’t patch Wiblet along the way, or write a plugin to get round it.
- Add a dependency only when writing it yourself would be worse.
- Pictures and files are called “media”.
- If you’re connected to Wiblet’s MCP server, call `show_work` before you change a component in `sites/docs`, so whoever is watching the page sees where you’re working.

Before you finish: `npm run typecheck`, `npm test`, then `npm run dev` and use what you changed.
