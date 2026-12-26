# Test page for a second plugin

**Not connected yet.** The [Test slot](../../apps/server/src/template-slot.ts) and its [admin screen](../../apps/admin/connected/template-screen.tsx) can show one bounded page from an ordinary plugin such as Guestbook. No route or installation data uses them in this checkout, so the admin shows no new entry.

The host mounts one selection for one management session, with its site, installation, plugin and package digest. It then arms a single read, which lasts at most 60 seconds. The read is used up even if it fails. A changed session, an expired or withdrawn mount, or a different digest withholds the result. The [page model](../../apps/admin/src/template-page.ts) contains only the form name and state of up to 30 entries.

The screen clears its content when the tab is hidden or the mount expires. It also stops if the installation check is more than 8.5 seconds old.

Before connecting it, the server owner needs to supply the `template` menu for the current owner, serve `POST /api/plugins/template/read` with `cache-control: no-store`, and limit the request body to 512 bytes. The approval that arms a read must come from the operator and never from the browser.

Run the slot checks from the repository root with Node 24 and the server dependencies.

```sh
node --test apps/server/test/template-slot.test.ts
```

They use invented data in memory. They do not cover an installed session, a real plugin store or the screen in a browser.
