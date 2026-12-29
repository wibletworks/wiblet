# Connecting an agent

An agent can do everything that a person can do in the admin. Both use the same operations, so neither has anything the other lacks. The agent connects over MCP.

## Connect Claude Code

With Wiblet running, open **Agents** in the admin, copy the command and run it in a terminal on the same computer. It looks like this:

```sh
claude mcp add --transport http wiblet http://localhost:4400/mcp --header "Authorization: Bearer YOUR_KEY"
```

Then ask for something, such as “Change the heading on the home page to Hello, and publish it”.

Another agent needs the same address and key. It has to support MCP over HTTP and run on the same computer.

The key can publish to the website, so treat it like a password. To replace it, delete `.wiblet/keys.json` and start Wiblet again. That also makes a new key for the website, so restart both.

## For the agent

To change a page, call these in order:

1. `list_pages` for the page’s id.
2. `get_page` for its fields, draft and `revision`.
3. `save_draft` with that `revision`, and only the fields to change.
4. `publish_page` with the `revision` that `save_draft` gave back.

| Tool | What it does | Visitors see it |
| --- | --- | --- |
| `list_pages` | Lists the pages and where each one stands | No |
| `get_page` | Gives the fields, the draft and what to fix before publishing | No |
| `save_draft` | Changes some fields of the draft | No |
| `preview_page` | Gives the draft page as HTML, drawn by the website | No |
| `publish_page` | Makes the draft live | Yes |
| `discard_draft` | Puts the draft back to what is live | No |
| `page_history` | Lists the versions that have been live | No |
| `restore_version` | Puts an earlier version in the draft | No |
| `read_guide` | Gives these guides | No |

- **Lists are replaced whole.** Send every item, including the ones you didn’t change.
- **Links** are `{ "label": "Read more", "href": "/guides" }`. The address starts with `https://`, `http://`, `/`, `#`, `mailto:` or `tel:`.
- **`changed_since`** means someone changed the draft after you read it. Call `get_page`, look at what changed, and try again with the new `revision`.
- **`invalid`** comes with `fields`, which says what is wrong and where, such as `guides.0.title`.
- **`website_off`** means the website isn’t answering. Drafts can still be saved.

To change how a page looks, or which fields it has, edit the React code in the website’s folder. [Building a website](building-a-website.md) covers that.

The admin shows who made each change. Everything done with this key shows as “Agent”.
