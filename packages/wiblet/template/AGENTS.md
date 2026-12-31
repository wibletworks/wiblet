# Working on this website

It’s built with Wiblet: React pages, whose words and pictures people edit in Wiblet’s admin. Read `README.md` for what’s in it. The guides are in `node_modules/wiblet/docs`. Read `building-a-website.md` before you add a page, a field or a collection, `plugins.md` before a form, and `writing-a-plugin.md` before a plugin.

## Code or admin

| In the code | In the admin |
| --- | --- |
| Design, layout, and which fields a page has | What the fields say |
| The template of a collection | Its entries |
| What a form asks | What visitors sent |
| The names of keys and settings | Their values |

- Anything a person may want to change gets a field, with a `label` they’d understand. `start` is only what it says until someone changes it. After that, changing `start` changes nothing.
- To change words on a page that exists, change its content in the admin or over MCP, not its `start`.
- Never put a key or a password in the code or the content. List its name in the plugin’s `settings`, or the site’s, and ask a person to set it in the admin, on this computer too. Don’t ask for the value.

## Rules that aren’t obvious

- Pages are drawn on the server and send no JavaScript, so state, effects and click handlers don’t work in them.
- Keep the names in `pages`, `collections` and `forms({ forms })` in `src/site.tsx`, and a plugin’s `name`. They tie each one to what’s saved.
- For an article or anything with headings, use `field.richText` and draw it with `<RichText content={content.body} />`. Style its parts with CSS or `components`, never with HTML in the content.
- Photos go in the media library, not in the repository. `npx wiblet media add photo.jpg --alt "What it shows"` adds one, and `npx wiblet media use <id>` names one that’s there. Then use it from `src/media.ts`, such as `<img {...media.photo} />`.
- A plugin’s `tables` only grow. Never change one that has been live, and add a new one at the end.
- `npx wiblet pull` brings the real website’s content here, if `package.json` says which Wiblet it belongs to. Nothing goes back. If it asks someone to open a link, give them the link.

## Working with the admin

- `npm run dev` starts the website and an admin of its own, only for this computer. Its MCP server is `wiblet-local`, at `http://localhost:4700/mcp`: try things there. A server called `wiblet` is the real website’s, where a change can reach visitors.
- If you’re connected to `wiblet-local`, check that `website.folder` in `list_pages` is this folder before you change any code.
- Before you change a component, call `show_work` with its file and name. `get_page` gives both for a page. Whoever is watching the page sees what you’re working on.
- Without MCP, every action is at `http://localhost:4700/api/<name>` as a POST with JSON. `using-the-api.md` says how.

Before you finish, run `npm run check` and `npm run build`, and look at the page with `npm run dev`. The build finds what the check can’t, such as a plugin that’s missing something.
