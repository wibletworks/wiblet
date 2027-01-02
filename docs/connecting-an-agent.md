# Connecting an agent

An agent can do what a person can do in the admin, as far as you let it. Both use the same operations. The agent connects over MCP.

## Connect one

Keep Wiblet running, and run the agent’s command in a terminal on the same computer. If the admin is [on a server](on-a-server.md), any computer will do. **Settings**, **Agents**, **Connect an agent** in the admin has both commands, with your own address in them.

Claude Code:

```sh
claude mcp add --transport http wiblet https://admin.example.com/mcp && claude mcp login wiblet
```

Codex:

```sh
codex mcp add wiblet --url https://admin.example.com/mcp
```

For the admin [on your own computer](building-a-website.md#edit-it-in-wiblet), the address is `http://localhost:4700/mcp` and the name is `wiblet-local`. So an agent can have both, and always knows which is which. The one on your computer also tells it that nothing it does there reaches the real website.

The agent opens Wiblet in your browser. If people [sign in](signing-in.md) here, you sign in first. Then you see what the agent asks for, and choose:

- **What to call it.** Its changes show as that name. Once people sign in, they show whose it is too, such as “Codex for Sam Lee”.
- **What it can do.** It can edit and publish, edit but not publish, or only look. It doesn’t get the tools for the rest.

> **Start a new session with the agent now.** One that was already open may not have Wiblet’s tools.

Then ask it for something, such as “Change the heading on the home page to Hello, and publish it”.

Any other agent that supports MCP over HTTP works the same way, and needs the address that’s there under **Another agent**, such as `https://admin.example.com/mcp`. An agent on the web can only reach an admin on a server.

**Run the command yourself, in a terminal of your own.** Signing in needs one that you can type in, so it can stop with an error if an agent runs it for you. An agent that has to do it alone needs [a token](#use-a-token-instead).

If it says that it isn’t signed in, sign in again with `claude mcp login wiblet` or `codex mcp login wiblet`. It takes the place of the one you had by that name.

## Use a token instead

A script, or a tool that can’t open a browser, can send an access token. Under **Settings**, **Agents**, press **Connect an agent**, choose **A script** and press **Make a token**. Say what it’s for and what it can do, and copy it. Wiblet only shows it once. Send it with each request, as `Authorization: Bearer` and then the token. [Using the API](using-the-api.md) shows how a script does that.

For Claude Code, put the token in `WIBLET_TOKEN` in your terminal, then run this. If Wiblet is in there already, run `claude mcp remove wiblet` first.

```sh
claude mcp add --transport http wiblet https://admin.example.com/mcp --header "Authorization: Bearer $WIBLET_TOKEN"
```

Claude Code keeps it in its settings file, as plain text. Treat a token like a password. It works until someone removes it.

## See and remove them

The Agents screen lists every agent and token, what each can do and when it was last used. You see your own, and an owner sees everyone’s. Open one to see what it changed. **Remove**, on its page, works at once.

- When someone is removed from Wiblet, their agents and tokens stop too.
- An agent that signed in and wasn’t used for 90 days has to sign in again.
- Each website has its own list, because it has its own admin data.
- If you had an agent connected with the key from an older Wiblet, it’s in the list as “Agent” and still works. Once you’ve connected it again, remove the old one.

## What needs code

An agent can add posts and other entries over MCP. A new page, template, collection or field is React code, so it’s a change in the website’s folder. [Building a website](building-a-website.md) covers that.

## For the agent

To change a page, call these in order:

1. `list_pages` for the page’s id.
2. `get_page` for its fields, draft and `revision`.
3. `save_draft` with that `revision`, and only the fields to change.
4. `publish_page` with the `revision` that `save_draft` gave back.

The website’s name, icon, menu, footer and search settings are a page of their own with the id `_site`, and each collection’s are its id with a `_` before it, such as `_posts`. What a form says has the id `_forms.` and the form’s name. `list_pages` has all of them in `parts`. Have it ask you before it turns on `site_hidden`, because that takes the whole website out of search.

To put several changes live, or newer code with its pages, use `waiting_changes` and then `publish_changes`. A change with `needsCode` as `all` only goes live along with the code’s `build`, and Wiblet says no to it without. If the code would take addresses off the live website, it goes live only once the agent says how many with `takes_off`, and `code.takesOff` lists them. Have it ask you first.

| Tool | What it does | Visitors see it |
| --- | --- | --- |
| `list_pages` | Lists the pages and where each one stands, and the collections | No |
| `list_entries` | Lists a collection’s entries, and the deleted ones. In a nested collection each says what it’s under | No |
| `create_entry` | Adds an entry to a collection, as a draft | No |
| `save_entries` | Adds many entries at once, each with its content, as drafts. It checks them all first, and it’s safe to call again | No |
| `get_page` | Gives the fields, the draft and what to fix before publishing | No |
| `page_overview` | Gives a page in short: what it says and waits for, its search problems, and its links both ways | No |
| `save_draft` | Changes some fields of the draft | No |
| `preview_page` | Gives the draft page as HTML, drawn with the code in Wiblet if it’s on a server, and what search engines would get | No |
| `publish_page` | Makes the draft live. On a server, it’s tried out first, and refused if any page would break | Yes |
| `publish_pages` | Publishes several pages or entries, one after another | Yes |
| `waiting_changes` | Lists everything that isn’t live yet, code and content, with what differs and what needs fixing | No |
| `publish_changes` | Puts the ones you choose live at once, and the code in Wiblet too | Yes |
| `list_publishes` | Lists what went live before, with who, when, which pages and which code | No |
| `undo_publish` | Puts back what visitors saw before the last `publish_changes` | Yes |
| `take_down_page` | Removes a page or entry from the website | Yes |
| `move_entry` | Changes an entry’s address, and the old one leads to the new one | Yes |
| `place_entry` | Puts an entry of a nested collection under another one, or somewhere else in the order, in the drafts | No |
| `seo_report` | Lists what’s worth fixing on the live website, links worth adding, and what search engines get from each page | No |
| `link_words` | Makes some words in a page’s rich text a link, such as for an idea from `seo_report` | No |
| `check_site` | Checks the live website again now | No |
| `save_seo` | Changes several pages’ titles and descriptions for search, in their drafts | No |
| `ignore_problem` | Leaves a problem out of the report | No |
| `list_redirects` | Lists where old addresses lead, and what visitors didn’t find | No |
| `add_redirect` | Sends visitors on from an address that has no page | Yes |
| `change_redirect` | Changes where a redirect leads, or which address it’s for | Yes |
| `remove_redirect` | Removes a redirect | Yes |
| `choose_words` | Keeps a page’s own words, or takes the code’s new ones, in the draft | No |
| `discard_draft` | Puts the draft back to what is live | No |
| `page_history` | Lists the versions that have been live | No |
| `restore_version` | Puts an earlier version in the draft | No |
| `delete_entry` | Deletes an entry that isn’t live | No |
| `undelete_entry` | Brings a deleted entry back as a draft | No |
| `list_media` | Lists the pictures, and which pages use each one, and the ones in the website’s code | No |
| `add_media` | Adds a picture to the library | No |
| `describe_media` | Says what a picture shows on one page, in its draft | No |
| `rename_media` | Gives a picture another name in the library | No |
| `delete_media` | Deletes a picture that nothing uses | No |
| `undelete_media` | Brings a deleted picture back | No |
| `list_dashboards` | Lists the [dashboards](using-the-admin.md#build-a-dashboard) | No |
| `get_dashboard` | Gives a dashboard, with what each part of it says now | No |
| `list_data` | Lists every number, chart and list that a dashboard can show | No |
| `get_data` | Gives what one of those says now | No |
| `save_dashboard` | Makes a dashboard or changes one, while people watch | No |
| `change_dashboard` | Changes some parts of a dashboard and leaves the rest | No |
| `delete_dashboard` | Takes a dashboard away | No |
| `restore_dashboard` | Brings back a deleted dashboard, or what one was before | No |
| `read_guide` | Gives these guides as they are in your version, each with a link to the newest one on wibletworks.com | No |
| `live_content` | Gives what visitors see of every page and entry at once | No |
| `deploys` | Lists the branch’s commits, and which one is in Wiblet and which is live | No |
| `get_commit` | Gives the files that a commit changed, and what bringing it in would add, change and hide | No |
| `bring_in_commit` | Brings a commit into Wiblet, so the admin and the draft website both have it | No |
| `build_now` | Builds the repository’s newest commit again and brings it in | No |
| `put_live` | Puts one build in front of visitors, without any pages | Yes |
| `list_source` | Lists the files of the website’s own code, in the commit that the draft website or the live one runs | No |
| `read_source` | Reads one of them | No |
| `show_work` | Says which component the agent is working on, in a local preview | No |
| `try_plugin` | Uses a plugin’s tool on the draft website, to try out code that isn’t live yet. Without `tool`, it lists them | No |
| `list_plugin_settings` | Lists what each plugin needs set, where to find it and whether it’s set. What isn’t a secret says what it is, and a key never does | No |
| `change_plugin_setting` | Changes a plugin’s setting that isn’t a secret, for the draft website or the live one | Yes |
| `list_secrets` | Lists the keys and settings that the website’s own code needs, and whether each is set for the draft website and the live one. Never what a key says | No |
| `list_changes` | Lists what changed lately, or what one person or agent changed | No |
| `list_people` | Lists who can sign in, the invites and the guests | No |

The website’s [plugins](plugins.md) add their own, with the plugin’s name in front, such as `forms_list_answers`. Those work on the live website. `try_plugin` has the ones of the code in Wiblet, on [the draft website](plugins.md#try-a-plugin-before-its-live).

`deploys`, `get_commit`, `bring_in_commit`, `build_now`, `put_live`, `list_source`, `read_source` and `try_plugin` are only there on a server. On your own computer, an agent has the website’s folder. Some things stay with an owner, in the admin, so an agent has no tool for them: who can sign in, the website’s repository, whether new commits come in and go live by themselves, and telling search engines about changes. Ask the owner to do it on the **People**, **Deploy** or **SEO** screen.

> **An agent never handles a secret.** If one is missing, ask an owner to set it, on the plugin’s page under **Settings**, **Plugins**, or under **Settings**, **Secrets** for the website’s own code. Don’t ask for the value. Code that needs a new one [lists it in the site’s settings](building-a-website.md#ask-for-a-key-or-a-setting).

- **Settings are fields with a `start`.** `page_title` is what a page is called, `page_address` is where it is, `seo_hidden` keeps it out of search engines, and the others are options that the page’s code offers, such as a switch or a colour. Read them with `get_page`, change them with `save_draft` and publish them like any other field. `start` is what the code says. A setting follows the code until someone changes it, and again once you send its `start`. So don’t ask for a change in the code for one of these.
- **`newInCode` in `get_page`** lists fields that someone changed here, where the website’s code has something else to say since. Both are kept until someone chooses with `choose_words`: `ours` or `code`. It’s a person’s choice, so ask before you take the code’s words over theirs. Nothing waits for it. A field that nobody changed says what the code says, and goes along with it. [The whole rule](building-a-website.md#when-both-have-something-to-say).
- **A page with `inCode`** has its words in the website’s code. If it has a `source`, that’s the file to change in the website’s repository. Its settings and what search engines get are changed here, like any other page’s.
- **Entries work like pages.** Give an entry’s id, such as `posts/first-post`, to any tool that takes a `page`. To add one, call `create_entry`, then `save_draft` and `publish_page` with what it gives back. For many, use `save_entries` and `publish_pages`, or [a JSON file](moving-a-website.md#bring-many-entries-at-once).
- **To point at an entry**, use an id from the `choices` that `get_page` gives. An empty value means none. An entry that isn’t published can’t be shown, and `mustFixToPublish` says so.
- **`preview_page` draws one page’s draft.** Entries it shows from elsewhere are their published versions, so publish a post before you check a page that lists it.
- **To show a picture**, call `add_media` with its bytes as `data`. If the admin runs on the same computer as you, give the whole `path` of the file instead. Then save the media field as `{ "id": "…", "alt": "What it shows" }`. Publishing the page sends the picture to the website, with smaller copies for phones. A field may already have a picture from the website’s code, which you can keep or replace.
- **Lists are replaced whole.** Send every item, including the ones you didn’t change.
- **A day** is `"2026-12-30"`. **A number** is `25`, and not `"25"`. **A choice** is one of the names in the field’s `options`, such as `"small"` from `{ "small": "Small room" }`. An empty value means none, except for a choice that isn’t `optional`.
- **Links** are `{ "label": "Read more", "href": "/guides" }`. The address starts with `https://`, `http://`, `/`, `#`, `mailto:` or `tel:`.
- **To see how a page is built,** read `src/site.tsx` with `read_source`. It names the file of every page and collection. You get the code that’s in git, in the commit that the draft website runs, or the live one with `website: "live"`. Only the repository can change it, and files that may hold a password are left out.
- **Before you change the website’s code,** check that `website.folder` in `list_pages` is the folder you’re working in. Someone can have several copies of a website. It’s only there while the website runs from its code on the same computer.
- **Then call `show_work`** with the `code` that `get_page` gives, or another file and component. The person building the website sees an outline around it, with your name, in their local preview. `shown` is true once a page that’s open in a browser has drawn it. That doesn’t say that anyone is looking. If it’s false, `message` says why, and you can carry on.
- **Before you publish,** look at `unpublished` in `get_page`. It lists every field that differs from what visitors see, with both values, because publishing sends other people’s changes too.
- **People see your changes at once.** If someone has the page open, a saved draft shows up in front of them, with your name where you made the change.
- **Sections make a page without any code.** If a page has a `sections` field, `of` in `get_page` has each kind with its fields. Send the whole list in the order you want: `[{"section": "hero", "heading": "…"}, …]`. Give each one all of its kind’s fields, with an empty value for any that stay blank.
- **Rich text is Markdown.** Send all of a `richText` field, with what you’re keeping as it was. Only what’s different changes, so someone typing in another paragraph isn’t disturbed. The exception is a paragraph that you turn into something else, such as a heading or a list, or take out: what someone types in it at that moment goes too. A picture is `![what it shows](/media/its-id "words under it")`, with an id from `list_media`. A table has `|` between its cells, a line of `| - | - |` under its first row, and only words and links in it. HTML and pictures from elsewhere are refused, with what to do instead.
- **`save_draft` merges.** If someone typed after you read the page, only the words you changed are put in, and theirs stay. The draft it gives back has both, so read it before you publish.
- **To read the whole website at once,** call `live_content`. It gives what visitors see of every page and entry, and can be long.
- **`changed_since`** means the draft has changed since your `revision`. Publishing, discarding and restoring always need the newest one, and `save_draft` only refuses one that’s very old. Call `get_page`, look at what changed, and try again.
- **`invalid`** comes with `fields`, which says what is wrong and where, such as `guides.0.title`.
- **`website_off`** means the website isn’t answering. Drafts can still be saved.
- **`website_refused`** means it answered but wouldn’t do it. The message says why.
- **`database_off`** means the admin can’t reach its own database. Wait, read the page again, and then try again.
- **`not_allowed`** means whoever connected you didn’t let you do that. If you can’t publish, say what’s ready and ask them to.

The admin shows who made each change. No agent can decide who signs in, or let another agent in. People do that in the admin.
