# Limits

What is refused for its size, number or age, and where you meet it. [What a site’s files take](project-files.md) has the kinds and shapes.

## Pictures and files

The bundler checks the size before reading each file, including the template named in `wiblet.json`. Naming a picture or font there keeps its 1 MB limit.

| What | Limit |
| --- | --- |
| A picture in a project, in a file of content or imported by the code | 1 MB, which is 1,000,000 bytes |
| All pictures that `wiblet.json` names, together | 40 MB. One that is named several times counts each time |
| `wiblet.json` itself | 1 MB |
| Mistakes that a check lists at once | 100 |
| A font imported by the code | 1 MB |
| Any other file imported by the code, such as code, a style sheet, JSON or text | 5 MB |
| A picture that someone adds under **Media** | PNG, JPEG or WebP. The browser makes it at most 2400 pixels long and 1 MB first, so the original can be larger |
| Its name and its credit | 200 characters each |
| Its suggested description | 500 characters |

## Words and entries

| What | Limit |
| --- | --- |
| A label, help or name in a project’s files | One line of 200 characters |
| The title of a new entry | One line of 200 characters |
| What an owner calls a collection or a field in the admin | 60 characters, and 300 for its help |
| An entry in a file of content | 150,000 bytes, with everything in it |
| One change that someone saves | 200,000 bytes, with the whole entry |
| The address of a page | 200 characters |
| A menu | 50 items, each with a name of 200 characters and an address of 1,000 |

There is no limit to the number of entries. [Publishing](#publishing) sets one.

## Publishing

| What | Limit |
| --- | --- |
| Changes in one copy | 10,000 fields and 5,000,000 bytes for [a freeze with Content-Length and permission to prepare](../../internal/publishing/README.md#over-http). Other release requests allow 200,000 bytes. Each request allows 200,000 JSON values, including lists and objects. A text can be as long as one that is saved. An [import](../import.md) of several hundred entries goes out at once, and the time below is what stops a larger one |
| Making a copy | 7 seconds, of which drawing every page of the site may take 6.5, with 384 MB of memory. That is enough for about 800 pages, and less with a slow template |
| A note for the reviewer | 5,000 characters |
| A whole copy, opened in a window of its own, with Node | An hour. [A request](../../internal/publishing/README.md#a-copy-for-a-limited-time) can ask for up to 24 |
| A visit to a private stage | 15 minutes, then open the link again |

## People

| What | Limit |
| --- | --- |
| A password | 16 to 128 characters |
| Being signed in | 12 hours, then sign in again |
| Trying to sign in | 3 tries in 10 seconds, then wait a moment |
| A code from `wiblet claim` | 15 minutes, five wrong tries, one use |
| An invitation, or a new sign-in link | 7 days, one use |

## A site from Git

| What | Limit |
| --- | --- |
| Files of the site | 2,000, with 40 MB in all |
| One of them | 5 MB. A larger one is left out, and named |
| Files in the whole repository | 20,000 |
| Folders with a `wiblet.json` that are listed | 100, the nearest first. `wiblet connect` takes any other |
| Reaching the server | 15 seconds. Over SSH it is asked twice, first for its keys |
| Getting the files | Two minutes, and 256 MB once they are unpacked |
| Checking them | Three minutes, and 320 MB of memory |
| The name of a new site, or of a key | One line of 100 characters |
| Your password, once more | When you last gave it over ten minutes ago. After five wrong tries, wait five minutes |

## Agents

| What | Limit |
| --- | --- |
| How long an owner lets one in | 1 hour to 30 days at a time. **More time** starts it again |
| New entries | 100 in 24 hours, for each agent |
| Single entries it may be given | 500. Give it a whole part for more |
| A list of entries | 50 at a time |
| Requests that wait | 20 for each agent. It does one at a time, and the server does two for all agents |

## Visitor forms in the Bridge rehearsal

The [test form](../../apps/bridge/README.md#taking-something-once) still accepts submissions after sixty in a minute. It marks the later ones for review. The threshold is approximate because submissions arriving together can only count those already saved. Visitor forms are still in testing.

## One of each

- **One site** for each installation, and it can’t be removed or replaced by another.
- **One computer.** Nothing answers any other, and there is no HTTPS, mail or hosting.
- **No backup command.** [What to keep](../setup.md#if-a-volume-is-missing).
