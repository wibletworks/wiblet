# Working on this website

It’s built with Wiblet: React pages, whose words and pictures people edit in Wiblet’s admin. Read `README.md` for what’s in it. The guides are in `node_modules/wiblet/docs`. Read `building-a-website.md` before you add a page, a field or a collection, `plugins.md` before a form, and `writing-a-plugin.md` before a plugin.

## Code or admin

| In the code | In the admin |
| --- | --- |
| Design, layout, and which fields and options a page has | What they say |
| What every page has, in `shared` in `src/layout.tsx` | The menu, the words in the footer, the website’s name and its icon |
| The template of a collection | Its entries |
| Which questions a form has | How they’re worded, and what visitors sent |
| Which keys and settings there are | Their values |

- To change the words, the name or the address of a page that exists, or the menu, change it in the admin or over MCP. In the code, `start`, `title` and `path` are only what it says until someone does.
- A new page needs a link to it. Add it to `MENU` in `src/layout.tsx`, which is what the menu says until someone changes it in the admin. After that, add it in the admin on the server.
- What you write or publish in the admin on this computer never goes to the server. Only code does, when someone pushes it.
- Never put a key or a password in the code or the content. Ask a person to set it in the admin, on this computer too. Don’t ask for the value.
- `npx wiblet pull` brings the real website’s content here, if `package.json` says which Wiblet it belongs to. Nothing goes back. If it asks someone to open a link, give them the link.

## Working with the admin

- `npm run dev` starts the website and an admin of its own, only for this computer. Its MCP server is `wiblet-local`, at `http://localhost:4700/mcp`: try things there. A server called `wiblet` is the real website’s, where a change can reach visitors.
- If you’re connected to `wiblet-local`, check that `website.folder` in `list_pages` is this folder before you change any code.
- Before you change a component, call `show_work` with its file and name. `get_page` gives both for a page. Whoever is watching the page sees what you’re working on.
- Without MCP, every action is at `http://localhost:4700/api/<name>`, as a POST with JSON. `using-the-api.md` says how.

<!-- Wiblet’s rules. npx wiblet update writes this part again, so put your own above or below it. -->
<!-- The end of Wiblet’s rules -->
