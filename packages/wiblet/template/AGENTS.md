# Working on this website

- It’s built with Wiblet: React pages, whose words and pictures people edit in Wiblet’s admin. Read `node_modules/wiblet/docs/building-a-website.md` before you add a page, a field or a collection.
- Design and layout go in the code. Anything a person may want to change gets a field, with a `label` they’d understand.
- Keep the names in `pages` and `collections` in `src/site.tsx`. They tie each page to what was published.
- Pages are drawn on the server and send no JavaScript, so state, effects and click handlers don’t work in them.
- Before you change a component, call `show_work` on the `wiblet` MCP server with its file and name, if you’re connected. Whoever is watching the page sees what you’re working on.
- Before you finish, run `npm run check` and look at the page with `npm run dev`.
