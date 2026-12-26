# Export a Test Forms page

This candidate requires a mounted export authority. It adds no automatic download, email, upload or scheduled job. For a selected Test form you need current read and export rights. A reader or owner with only read permission cannot export. A Full Owner agent follows the same business permissions as its current creator, with the agent's own binding. Existing read grants stay unchanged.

A page contains up to ten records with opaque reference, version, form and state. Request message text only when necessary and explicitly permitted. Email fields, names, notes and additional answers are excluded. Messages can still contain personal information. Keep the JSON private and open it as data. Do not paste untrusted messages into spreadsheets as formulas.

## Admin and MCP

Use the existing same-origin admin transport with the current authenticated revision and a compact JSON request. The separate MCP operation is `plugin.forms.export` major 1 with export effect. Use the name returned by discovery. Never try to export through the MCP read tool.

```json
{"v":1,"stage":"test","action":"export","thing":"question","revision":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","offset":0,"snapshot":"","personal":false}
```

Replace the example revision with the current inventory revision. Choose question or enquiry. Subsequent explicit requests repeat the original selection and use the returned next offset and snapshot. Stop at null. The snapshot binds the actor, session or client, site, revision, form, message selection and ordered record versions. A changed mapping requires restarting. A stale, denied or oversized page yields no partial file. The limits are 1,000 mapped records, 2,048 request bytes and 131,072 response bytes. If delivery is uncertain check the access audit before repeating.

## Host wiring and verification

The [reader](../../apps/server/src/installed-forms-read.ts) needs an independent holdExport under the installed Test registry lease. The [shared projection](../../apps/server/src/forms-export.ts) consumes the complete authorized mapping in native operation order and the existing Forms export result for exportInput. Resolve the mapping under the current site, package, stage, form and creator rights before pagination. Keep those rows and the revision locked through final delivery, recheck current authority and expiry and record an access audit without payloads. Bind revision to the release and current policy. Revoke the withdrawal signal immediately on loss. Never supply a synthetic page to an installed reader.

The separate #216 registration overlay mounts [formsExportOperation](../../apps/server/src/forms-export-operation.ts) only when the trusted agent supplies exportHost(value, binding) under the current registry. The owner of the stage authority must implement that port and the admin holdExport port. Use exportBinding for resource inventory. Discovery requires live export authority and returns no rows. Bind the authenticated client, grant, sponsor, agent, current release and restrictions as checked in the adapter. Hold and audit the call through completion. Missing authority leaves the operation unavailable. The overlay adds the fixed selector /api/agent/forms/export. The physical authority implementation and browser button remain separate.

Run `node --test apps/server/test/forms-export.test.ts apps/server/test/installed-forms-read.test.ts` with Node 24. These are synthetic held-host tests. For allocated acceptance use a signed Test visitor receipt and a separate owner-approved reader. Confirm read-only denial first, then match the permitted JSON reference and version to the committed Test row. Verify message denial before explicit permission, rejection of another form, stale page and withdrawn creator, no Prod changes, and an audit without message text. Exercise both installed admin and registered MCP before reporting live support.
