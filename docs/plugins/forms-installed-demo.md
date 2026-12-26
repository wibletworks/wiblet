# Private Test Question acceptance

This supervisor fixture targets revision `6dfb8d7765925738edc1d359431ed07395a7e089` with Forms 1.1.1. Run only in an allocated disposable installation with an empty Question inbox. A Test user opens the private published page, sees the email and question privacy line, sends once and gets a receipt. A retry returns that same number. After the owner approves selection, an authenticated reader can see the new state and open that question. A received message does not imply an email was sent.

## Supervisor integration

Use the [driver](../../tools/forms-receipts/installed-demo.mjs) from the trusted supervisor process. It starts no services. Complete paired signed install-off, the held installation record and separate open-submissions decision first. Supply the exact approved visitor binding including installation and the retained compiler snapshot. Start the single visitor socket through the runtime and point private Test Pages at it. Publish the reviewed two-form build with the Question HTML from the compiler on the approved path. Keep management and Test cookies separate and in memory.

```js
const result = await installedDemo({
  pages: privatePages.origin, admin: runtime.origin, path: questionPath,
  visitorCookie, adminCookie, binding, observer, signal: runtime.signal,
  select: selectWithCurrentOwnerApproval
})
```

Both listeners must use distinct HTTP loopback ports on 127.0.0.1. Use an independent, disposable read-only Test observer in READ COMMITTED with visibility of the activation, intake, attempts, physical enquiry, journal, decision and pending event. Never add these rights to the writer or admin. The observer checks that the same transaction created the physical row, receipt, journal, OFF decision and pending event. The driver checks private access, 303, stable retry, 409 on changed input and receipt confirmation. Its callback receives the observed stage-host witness only. The host must revalidate that witness under locks, acquire the separate current owner decision and complete the runtime switch through `record`, returning the authenticated inventory revision. Abort on withdrawal. A witness confers no access.

Mount the held reader through the existing management host. The driver checks anonymous denial, menu, summary and exact selected detail through the existing read endpoint. Project pages can reuse that revision and permitted form labels through [Forms project profiles](../../apps/admin/connected/forms-project.ts) for up to eight distinct form IDs. They confer no additional rights. This driver does not render the browser or grant MCP tools.

## Limits and checks

The driver submits a valid metadata export request with read-only authority and requires 403. Use a separate export grant for a positive check. The pending event is local. The installed trigger now supports independently approved queued notices, but the selection witness still requires an OFF receipt and no job. This fixture checks the OFF journal in the winning transaction. Exercise approved generic email only on a separate later submission. Never replay these OFF receipts into a provider.

Run the following from the repository root with Node 24. The provider test uses an isolated memory recorder. These checks establish compiler, projection, transport and mock behavior only. The supervisor, physical transaction and live reader require separate allocated evidence.

```sh
node --test tools/forms-receipts/installed-demo.test.mjs tools/forms-notices/released.check.mjs internal/plugin/providers.test.mts apps/admin/test/installed-forms-reader.test.ts apps/admin/test/installed-forms-transport.test.ts
```
