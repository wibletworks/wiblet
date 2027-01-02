# Using the API

A script, a dashboard or another app can do what an agent can, with plain HTTP requests. The API and the agents’ tools are the same list, so each action has one name and works the same in both.

This is the admin’s API, for the people who look after the website. To let an app or another website read what’s published, use [the website’s own API](#the-websites-own-api).

## Send a request

1. In the admin, open **Settings**, **Agents**, press **Connect an agent**, choose **A script** and press **Make a token**. Say what it’s for and what it can do, and copy it.
2. Put it in `WIBLET_TOKEN` in your terminal.
3. Ask for something:

```sh
curl -X POST http://localhost:4700/api/list_pages -H "Authorization: Bearer $WIBLET_TOKEN"
```

Every action is a POST to `/api/` and its name, at the address where you open the admin. Its input goes along as JSON:

```sh
curl -X POST http://localhost:4700/api/get_page -H "Authorization: Bearer $WIBLET_TOKEN" -H "Content-Type: application/json" -d '{"page": "home"}'
```

The answer is JSON too. Before anyone has turned on [sign-in](signing-in.md), the admin on your own computer also answers without a token, if you send `Content-Type: application/json` and at least `{}`.

A token belongs to whoever made it, and what it changes shows as its name, such as “Newsletter script for Sam Lee”. Treat it like a password, and never put it in a web page. Give it only what it needs:

| It can | So it’s for |
| --- | --- |
| Look only | A dashboard, a copy of the content, visitor numbers |
| Edit, but not publish | A script that writes drafts for someone to check |
| Edit and publish | A script that changes what visitors see |

## See everything it can do

`GET /api` describes the whole API as [OpenAPI](https://www.openapis.org), which most API tools can read. With a token, it lists only what that token can do. If you’re signed in to the admin, open `/api` in the same browser.

It says what each action takes and what it gives back, so a tool can make types from it:

```sh
curl http://localhost:4700/api -H "Authorization: Bearer $WIBLET_TOKEN" -o wiblet-api.json
npx openapi-typescript wiblet-api.json -o wiblet-api.ts
```

Then TypeScript knows them all, such as `paths['/api/get_page']['post']`. What a plugin’s action gives back is up to the plugin, so that isn’t described.

[Connecting an agent](connecting-an-agent.md#for-the-agent) explains each of Wiblet’s own actions, and what goes in each kind of field.

## Change a page

Read it, save the draft, then publish it. Saving and publishing take the `revision` that you last got, so nobody’s work gets overwritten.

```ts
const wiblet = async (name: string, input: object = {}) => {
  const response = await fetch(`http://localhost:4700/api/${name}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.WIBLET_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  const answer = await response.json()
  if (!response.ok) throw new Error(answer.message)
  return answer
}

const page = await wiblet('get_page', { page: 'home' })
const saved = await wiblet('save_draft', { page: 'home', revision: page.revision, changes: { heading: 'Open late on Fridays' } })
await wiblet('publish_page', { page: 'home', revision: saved.revision })
```

A page’s settings are fields too, in the same `draft`: `page_title`, `page_address`, `seo_title`, `seo_description`, `seo_picture`, `seo_hidden`, and [the options](building-a-website.md#options) that its code offers. Each setting says in `fields` what it’s called, what it can be, and in `start` what the website’s code says. Send that back to go along with the code again:

```ts
const about = await wiblet('get_page', { page: 'about' })
await wiblet('save_draft', { page: 'about', revision: about.revision, changes: { page_address: '/about-us', band: 'ink', page_title: about.fields.page_title.start } })
```

If the website’s code has new words for a field that someone changed, `get_page` has it in `newInCode` and `waiting_changes` in `asks`. Send `choose_words` with the `page`, its `revision`, the `field`, and `keep` as `ours` or `code`. [Which ones visitors get meanwhile](building-a-website.md#when-both-have-something-to-say).

Every page has them, and every entry has its options and what search engines get.

What’s set about the whole website is one more page, with the id `_site`: `site_name`, `site_icon`, `site_titles`, `site_picture`, `site_phone`, `site_email`, `site_profiles`, `site_hidden`, and what the code has in [`shared`](building-a-website.md#what-every-page-has), such as the menu and the footer. A collection’s settings have its id with a `_` before it, such as `_posts`. `list_pages` lists them in `parts`, and `get_page`, `save_draft`, `preview_page`, `publish_page` and `page_history` take them like any page:

```ts
const site = await wiblet('get_page', { page: '_site' })
const named = await wiblet('save_draft', { page: '_site', revision: site.revision, changes: { site_name: 'Harbour Studio', footer: 'Made in Sydney.' } })
await wiblet('publish_page', { page: '_site', revision: named.revision })
```

A form’s words have the id `_forms.` and the form’s name, such as `_forms.contact`. [Its fields](plugins.md#change-what-a-form-says) are the questions, the button and the thanks.

None of these can be taken down. `add_redirect`, `change_redirect` and `remove_redirect` are the only ones here that visitors notice at once.

## Read the website’s code

On a server, a script can read the files behind the website, as they are in git. It never changes them.

```ts
const { commit, files } = await wiblet('list_source', { folder: 'src/pages' })
const home = await wiblet('read_source', { path: 'src/pages/home.tsx', website: 'live' })
```

Both say which commit they read. Leave out `website` for the draft website’s code, which is the commit that’s in Wiblet.

## Use a plugin

Each of the website’s [plugins](plugins.md) adds its own actions, with the plugin’s name in front. With the [PostHog plugin](plugins.md#posthog), this gives how one page did in the last week:

```sh
curl -X POST http://localhost:4700/api/posthog_page_visits -H "Authorization: Bearer $WIBLET_TOKEN" -d '{"path": "/hire", "days": 7}'
```

```json
{ "path": "/hire", "views": 400, "visitors": 90, "days": [{ "day": "2026-12-30", "views": 61 }], "from": [{ "source": "www.google.com", "visitors": 12 }] }
```

The website asks PostHog, and its key never leaves the website’s server. A plugin of your own gets the same: whatever you put in its [tools](writing-a-plugin.md#tools) is in the API at once.

That’s the live website’s. To [try a plugin whose code isn’t live yet](plugins.md#try-a-plugin-before-its-live), send `try_plugin` its name, the tool and what the tool takes, and the draft website answers. Without a `tool`, it lists them:

```ts
const { answer } = await wiblet('try_plugin', { plugin: 'forms', tool: 'list_answers', input: { form: 'contact' } })
```

`list_data` and `get_data` take `website: 'draft'` for the numbers and lists that a newer plugin brings.

## When something goes wrong

The answer isn’t a 200, and has a `message` that says what to do. Most also have a `code`, for your own code to look at, and `problems` when some fields are wrong.

| Status | `code` | What it means |
| --- | --- | --- |
| 400 | | The input isn’t JSON |
| 401 | `signed_out`, or none | There’s no token, or it was removed |
| 403 | `not_allowed` | The token can’t do this, or only an owner can |
| 404 | `not_found` | There’s nothing by that name or id |
| 405 | | It has to be a POST |
| 409 | `changed_since` | Someone changed the draft since your `revision`. Read it again |
| 413 | | It’s more than 28 MB. Send less at once |
| 422 | `invalid` | Something in the input needs fixing, or a plugin couldn’t do it |
| 502 | `website_off`, `website_refused` | The website isn’t answering, or wouldn’t do it |
| 503 | `database_off` | The admin can’t reach its database. Try again in a moment |

## What it can’t do

These stay with people, in the admin, whatever a token was let in for:

- reading or setting [a key](plugins.md#settings-and-secrets). `list_plugin_settings` has the ones that plugins need and `list_secrets` the ones that the website’s code needs, and both only say whether each one is set. A plugin’s settings that aren’t secret can be read there, and changed with `change_plugin_setting`
- deciding who can sign in and how, or making another token
- connecting the website’s repository, telling search engines about changes, and choosing who gets a form’s emails. Those are for an owner, so `/api` doesn’t list them

The API is part of the admin, so it’s off when the admin is off. The website itself carries on, and so does its own API.

## The website’s own API

A website can also answer other programs itself, at `/api` on its own address: with what’s published, and with what its plugins can do. It works while the admin is off. Nothing is in it until the website’s code says what, and for whom:

```tsx
export default defineSite({
  // …
  api: {
    pages: 'key',
    gear: 'anyone',
    'posthog/page_visits': 'key',
  },
})
```

Each name is `pages`, one of your [collections](building-a-website.md#collections), or a plugin’s name, a `/` and one of its [tools](writing-a-plugin.md#tools). `'anyone'` is for everyone, and other websites can ask for it in a visitor’s browser. `'key'` needs the website’s key.

**To set the key,** make up a long one, of 24 characters or more, such as with `openssl rand -hex 32`. An owner puts it in `WEBSITE_API_KEY` under **Settings**, **Secrets** in the admin, which asks for it once something in `api` says `'key'`. Never put it in a web page: a page’s own code can only use what’s for `'anyone'`.

| Ask for | And you get |
| --- | --- |
| `GET /api` | What’s here for whoever asks, as OpenAPI. It makes types [in the same way](#see-everything-it-can-do) |
| `GET /api/pages` | Every page’s title and address |
| `GET /api/pages/home` | One page with its content, and its `options` if it has any, by the name it has in `pages` in your code |
| `GET /api/gear` | A collection’s entries with their content, newest first. In a [nested one](building-a-website.md#put-entries-under-each-other) they’re in reading order, and each has the id of its `parent`. `?limit=50` gives up to that many, 100 at most. If there are more, the answer has `after`: send it back as `?after=…` |
| `GET /api/gear/shure-sm58` | One entry, by the last part of its address. If addresses are nested, by all that comes after the collection’s: `/api/gear/microphones/shure-sm58` |
| `POST /api/posthog/page_visits` | What a plugin’s tool gives, with its input as JSON |

```sh
curl "https://example.com/api/gear?limit=1"
```

```json
{
  "entries": [{
    "id": "gear/shure-sm58", "slug": "shure-sm58", "title": "Shure SM58",
    "path": "/hire/shure-sm58", "url": "https://example.com/hire/shure-sm58",
    "publishedAt": "2026-12-30T04:10:00.000Z", "firstPublishedAt": "2026-12-28T01:00:00.000Z",
    "content": { "name": "Shure SM58", "about": "A **vocal** microphone.", "photo": { "src": "https://example.com/media/…", "alt": "A microphone" } }
  }],
  "total": 24, "after": "shure-sm58"
}
```

- **It’s what visitors could see,** and no more: never a draft, who wrote something, or a secret. Rich text comes as Markdown. A link, and a picture in rich text, keeps the address it has on the website, such as `/hire`.
- **A page that’s hidden from search engines isn’t in a list,** except with the key. Whoever knows its name can still open it, as on the website.
- **A plugin’s tool needs `'key'`,** unless the plugin says that what it gives is for everyone. Wiblet’s own plugins never do, because theirs is about your visitors. A tool that’s only for owners can’t be in it at all.
- **The draft website has a key of its own.** Only someone who has opened the draft website can ask it anything.
- **When something goes wrong,** the answer has a `message`. 401 means that the key is missing or wrong, 404 that it isn’t there or isn’t in the API, and 422 that something in the input needs fixing. If a plugin’s tool fails, only whoever has the key hears why.
