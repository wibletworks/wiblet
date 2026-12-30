# Working on this website

- It’s built with Wiblet: React pages, whose words and pictures people edit in Wiblet’s admin. Read `node_modules/wiblet/docs/building-a-website.md` before you add a page, a field or a collection.
- Design and layout go in the code. Anything a person may want to change gets a field, with a `label` they’d understand.
- For an article or anything with headings, use `field.richText` and draw it with `<RichText content={content.body} />`. Style its parts with CSS or `components`, never with HTML in the content.
- Keep the names in `pages` and `collections` in `src/site.tsx`. They tie each page to what was published.
- Pages are drawn on the server and send no JavaScript, so state, effects and click handlers don’t work in them.
- `npx wiblet pull` brings the real website’s content here, if `package.json` says which Wiblet it belongs to. Nothing goes back. If it asks someone to open a link, give them the link.
- Photos go in Wiblet’s media library, not in the repository. `npx wiblet media add photo.jpg --alt "What it shows"` adds one, and `npx wiblet media use <id>` names one that’s there. Then use it from `src/media.ts`, such as `<img {...media.photo} />`.
- `npm run dev` starts the website and an admin of its own, only for this computer. Its MCP server is `wiblet-local`, at `http://localhost:4700/mcp`: try things there. A server called `wiblet` is the real website’s, where a change can reach visitors.
- If you’re connected to `wiblet-local`, check that `website.folder` in `list_pages` is this folder before you change any code.
- Before you change a component, call `show_work` with its file and name. `get_page` gives both for a page. Whoever is watching the page sees what you’re working on.
- For a form, use the Forms plugin: `node_modules/wiblet/docs/plugins.md`. To write a plugin, start from the example in `node_modules/wiblet/docs/writing-a-plugin.md`. Never put a key or a password in the code or the content: list its name in the site’s `settings`, and an owner sets it in the admin. On this computer, it goes in `.env`, which only `npm run dev` reads. `npm start` doesn’t.
- Before you finish, run `npm run check` and look at the page with `npm run dev`.
