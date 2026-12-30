# Using the API

A script, a dashboard or another app can do what an agent can, with plain HTTP requests. The API and the agents’ tools are the same list, so each action has one name and works the same in both.

## Send a request

1. In the admin, open **Agents** and press **Make a token**. Say what it’s for and what it can do, and copy it.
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

## Read the website’s code

On a server, a script can read the files behind the website, as they are in git. It never changes them.

```ts
const { commit, files } = await wiblet('list_source', { folder: 'src/pages' })
const home = await wiblet('read_source', { path: 'src/pages/home.tsx', website: 'live' })
```

Both say which commit they read. Leave out `website` for the draft website’s code, which is the newest that builds.

## Use a plugin

Each of the website’s [plugins](plugins.md) adds its own actions, with the plugin’s name in front. With the [PostHog plugin](plugins.md#posthog), this gives how one page did in the last week:

```sh
curl -X POST http://localhost:4700/api/posthog_page_visits -H "Authorization: Bearer $WIBLET_TOKEN" -d '{"path": "/hire", "days": 7}'
```

```json
{ "path": "/hire", "views": 400, "visitors": 90, "days": [{ "day": "2026-12-30", "views": 61 }], "from": [{ "source": "www.google.com", "visitors": 12 }] }
```

The website asks PostHog, and its key never leaves the website’s server. A plugin of your own gets the same: whatever you put in its [tools](writing-a-plugin.md#tools) is in the API at once.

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

- reading or setting [a secret](plugins.md#settings-and-secrets). `list_secrets` lists them, and only says whether each one is set
- deciding who can sign in and how, or making another token
- connecting the website’s repository, telling search engines about changes, and choosing who gets a form’s emails. Those are for an owner, so `/api` doesn’t list them

The API is part of the admin, so it’s off when the admin is off. The website itself carries on.
