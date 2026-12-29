# Connecting an agent

An agent can do everything that a person can do in the admin. Both use the same operations, so neither has anything the other lacks. The agent connects over MCP.

## Connect Claude Code

With Wiblet running, open **Agents** in the admin, copy the command and run it in a terminal on the same computer. It looks like this:

```sh
claude mcp add --transport http wiblet http://localhost:4700/mcp --header "Authorization: Bearer YOUR_KEY"
```

Then ask for something, such as “Change the heading on the home page to Hello, and publish it”.

Another agent needs the same address and key. It has to support MCP over HTTP and run on the same computer.

The key can publish to the website, so treat it like a password. To replace it, delete `.wiblet/keys.json` and start Wiblet again. That also makes a new key for the website, so restart both.

## What needs code

An agent can add posts and other entries over MCP. A new page, template, collection or field is React code, so it’s a change in the website’s folder. [Building a website](building-a-website.md) covers that.

## For the agent

To change a page, call these in order:

1. `list_pages` for the page’s id.
2. `get_page` for its fields, draft and `revision`.
3. `save_draft` with that `revision`, and only the fields to change.
4. `publish_page` with the `revision` that `save_draft` gave back.

| Tool | What it does | Visitors see it |
| --- | --- | --- |
| `list_pages` | Lists the pages and where each one stands, and the collections | No |
| `list_entries` | Lists a collection’s entries, and the deleted ones | No |
| `create_entry` | Adds an entry to a collection, as a draft | No |
| `get_page` | Gives the fields, the draft and what to fix before publishing | No |
| `save_draft` | Changes some fields of the draft | No |
| `preview_page` | Gives the draft page as HTML, drawn by the website | No |
| `publish_page` | Makes the draft live | Yes |
| `take_down_page` | Removes a page or entry from the website | Yes |
| `discard_draft` | Puts the draft back to what is live | No |
| `page_history` | Lists the versions that have been live | No |
| `restore_version` | Puts an earlier version in the draft | No |
| `delete_entry` | Deletes an entry that isn’t live | No |
| `undelete_entry` | Brings a deleted entry back as a draft | No |
| `list_media` | Lists the pictures, and which pages use each one | No |
| `add_media` | Adds a picture to the library | No |
| `delete_media` | Deletes a picture that nothing uses | No |
| `undelete_media` | Brings a deleted picture back | No |
| `read_guide` | Gives these guides | No |
| `show_work` | Says which component the agent is working on, in a local preview | No |
| `list_people` | Lists who can sign in, and the invites | No |

- **A page with the state `code`** has nothing to edit here. If it has a `source`, that’s the file to change in the website’s repository. `preview_page` still works on it.
- **Entries work like pages.** Give an entry’s id, such as `posts/first-post`, to any tool that takes a `page`. To add one, call `create_entry`, then `save_draft` and `publish_page` with what it gives back.
- **To point at an entry**, use an id from the `choices` that `get_page` gives. An empty value means none. An entry that isn’t published can’t be shown, and `mustFixToPublish` says so.
- **`preview_page` draws one page’s draft.** Entries it shows from elsewhere are their published versions, so publish a post before you check a page that lists it.
- **To show a picture**, call `add_media` with the whole `path` of a file on the computer that runs the admin, or its bytes as `data`. Then save the media field as `{ "id": "…", "alt": "What it shows" }`. Publishing the page sends the picture to the website, with smaller copies for phones. A field may already have a picture from the website’s code, which you can keep or replace.
- **Lists are replaced whole.** Send every item, including the ones you didn’t change.
- **Links** are `{ "label": "Read more", "href": "/guides" }`. The address starts with `https://`, `http://`, `/`, `#`, `mailto:` or `tel:`.
- **Before you change the website’s code,** check that `website.folder` in `list_pages` is the folder you’re working in. Someone can have several copies of a website. It’s only there while the website runs from its code on the same computer.
- **Then call `show_work`** with the `code` that `get_page` gives, or another file and component. The person building the website sees an outline around it, with “Agent”, in their local preview. `shown` is true once a page that’s open in a browser has drawn it. That doesn’t say that anyone is looking. If it’s false, `message` says why, and you can carry on.
- **Before you publish,** look at `unpublished` in `get_page`. It lists every field that differs from what visitors see, with both values, because publishing sends other people’s changes too.
- **People see your changes at once.** If someone has the page open, a saved draft shows up in front of them, with “Agent” where you made the change.
- **`save_draft` merges.** If someone typed after you read the page, only the words you changed are put in, and theirs stay. The draft it gives back has both, so read it before you publish.
- **`changed_since`** means the draft has changed since your `revision`. Publishing, discarding and restoring always need the newest one, and `save_draft` only refuses one that’s very old. Call `get_page`, look at what changed, and try again.
- **`invalid`** comes with `fields`, which says what is wrong and where, such as `guides.0.title`.
- **`website_off`** means the website isn’t answering. Drafts can still be saved.
- **`website_refused`** means it answered but wouldn’t do it. The message says why.

The admin shows who made each change. Everything done with this key shows as “Agent”. It can’t decide who signs in. Only an [owner](signing-in.md) does that, in the admin.
