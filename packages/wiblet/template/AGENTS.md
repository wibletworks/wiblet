# Working on this website

- It’s built with Wiblet: React pages, whose words and pictures people edit in Wiblet’s admin. Read `node_modules/wiblet/docs/building-a-website.md` before you add a page, a field or a collection.
- Design and layout go in the code. Anything a person may want to change gets a field, with a `label` they’d understand.
- Keep the names in `pages` and `collections` in `src/site.tsx`. They tie each page to what was published.
- Pages are drawn on the server and send no JavaScript, so state, effects and click handlers don’t work in them.
- `npx wiblet pull` brings the real website’s content here, if `package.json` says which Wiblet it belongs to. Nothing goes back. If it asks someone to open a link, give them the link.
- If you’re connected to the `wiblet` MCP server, check that `website.folder` in `list_pages` is this folder before you change any code.
- Before you change a component, call `show_work` with its file and name. `get_page` gives both for a page. Whoever is watching the page sees what you’re working on.
- Before you finish, run `npm run check` and look at the page with `npm run dev`.
