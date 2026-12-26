# Contacts on a private test host

**Local preview, disabled by default.** The [Contacts package](../../plugins/contacts/plugin.json) supplies a directory for one installation, site, stage and plugin instance. The host gives each person an opaque reference. Two people called Alex remain separate. The operator sees only the records and activity they may open. There is no mailbox lookup, login link, automatic merge, subscription change or external delivery.

For the separate [participant review exercise](contact-obligations.md#use-the-joined-test-inbox), claim a request and obtain independent confirmation before entering its reference here. A claim alone cannot identify a person.

## Use the directory

The [operator guide](../../plugins/contacts/guides/use.md) describes the controls. The preview runs in the browser check below. There is no navigation entry in an installed Wiblet yet.

1. Check the stage. Search by display name or choose **Archived**. Results show up to 20 permitted people at a time. Use the reference underneath a name to distinguish two people.
2. Enter an invented name in **New display name** and choose **Add contact**. If the answer is lost or access becomes unavailable, stay on this page. Once access returns, choose **Retry pending change** or submit the original name unchanged. Both reuse the same request ID. **Refresh** updates the list and keeps that ID. A different change is blocked until the pending request is settled. Leaving or reloading the page loses the in-memory request. Ask an authorised operator to verify the original result before starting again. A name alone cannot identify a duplicate.
3. Open a person. Use **Save name** or, if permitted, **Save tags**. Tags are private plain text. If someone changed the record, refresh, compare and reapply only what is still needed.
4. Use a host-issued review reference to link one source participant. The reviewer must be different from the operator. If you see **No change was made**, correct the reference or ask for a new review. You can choose **Refresh** first. Enter the corrected reference and submit again. If the change is still unconfirmed, retry the original request instead. To correct a mistake, get a fresh review and detach the specific participant before linking elsewhere. The original source record stays intact. A permitted reader sees the sequence of links and detachments. The exercise supplies review references in code. There is no review issuer in the UI yet.
5. **Archive** keeps the history and removes the person from active results. It does not erase personal data. No restore or erasure workflow is enabled. Use synthetic data only.

## Integrate the host

Read the [package guide](../../plugins/contacts/guides/build.md), [contact design](../architecture/17-contacts.md) and [plugin declarations](declarations.md). Contract 1 can describe list, set and move. Its add operation accepts a visitor form. Private creation, detail, link and detach therefore use explicit host operations. Do not install a second writer for the declared table.

The [service](../../apps/server/src/contacts.ts) takes a private SQLite connection, the approved scope and package bytes, and a synchronous authority reader. Verify the entire package against an independently reviewed digest before enabling it. Only development and test scopes qualify. An upgrade changes the storage partition. Leave upgrades disabled until a reviewed migration preserves identities and history.

The host authenticates the actor and chooses the scope. Resolve the enabled state, grant expiry in epoch milliseconds, exact versioned operations, row grants and source checks afresh under the same database transaction. For an agent intersect its grant with current sponsor authority. Never take this context from a tool argument. Use a distinct actor ID for each principal. The host must remount the [admin component](../../apps/admin/src/ui/Contacts.tsx) when scope or authority changes and discard old responses. It receives only a stage, permitted operation names and an asynchronous call adapter.

The service obtains the writer lock before discovery, reads and writes, including in WAL mode. Contention and access loss return no data. Recheck rights before retrying. Never reuse a cached answer. Search filters rows before pagination. Names and state are directory-owned. Never copy a restricted source value into a directory field. Tags have their own revision. Link history never changes the public revision or ordering. The host must check each participant against the current source plugin. A source disappearing hides its activity.

A review must bind the current directory, contact reference and revision, action, actor, independent reviewer, evidence reference, expiry, source plugin and instance, record, participant slot and expected slot version. The host must verify the evidence and reviewer’s eligibility. Use a new opaque review ID for each decision. The ledger rejects duplicate review use, stale slot versions and transfers without detachment. It never returns evidence or actor IDs.

## Mount it on a Test host

**Not mounted yet.** The [signed-in route](../../apps/server/src/installed-contacts.ts) lets a person use the directory with their Workbench session. It holds that session and the current grant until the answer is delivered and on record. It gives nobody access: the host supplies an `InstalledContactsAuthority`. [Decide who may use Contacts](contacts-authority.md) has one, also unmounted. Leave the screen out of the navigation until it is accepted.

In `serve.ts`, make the handler once at startup. `testContacts` is a new optional setting with the store, scope, package and authority.

```ts
const testContacts = settings.testContacts && installedContacts(settings.testContacts);
```

Then add the route beside the one for `/api/plugins/forms/read`.

```ts
if (!settings.site && strict && route === `POST ${CONTACTS_PATH}` && testContacts) {
  const controller = new AbortController(), stop = formsDisconnect(res, controller);
  res.once('close', stop);
  try {
    jsonOnly(req);
    const headers = new Headers();
    for (const name of ['cookie', 'origin', 'authorization', 'content-type'])
      if (req.headers[name] !== undefined) headers.set(name, String(req.headers[name]));
    const request = new Request(origin + req.url, { method: 'POST', headers, signal: controller.signal });
    await testContacts(pool, identity, origin, request, await body(req, CONTACTS_LIMIT), formsDelivery(res));
    return;
  } catch {
    if (res.headersSent) { res.destroy(); return; }
    throw new Refused(403, 'denied');
  } finally { res.off('close', stop); }
}
```

The body is compact JSON of up to 8192 bytes, exactly as `JSON.stringify` writes it. The first of these asks which operations this person may use, for the screen’s `operations`. The second calls one.

```json
{"v":1,"stage":"test","tools":true}
{"v":1,"stage":"test","operation":"contacts_directory_list_v1","args":{"query":"","state":"active","offset":0}}
```

An answer is `{"v":1,"stage":"test","result":…}`. Every refusal is the same 403, without a reason. A change can be saved even though its answer was lost or refused: retry with the same request ID and arguments.

The authority must:

- find the grant from the subject it is given, in the transaction it is given, and keep it from changing until `use` resolves
- throw without calling `use` when this person has no grant
- give an access whose actor, installation, site, stage, instance and digest are those of the subject
- abort `withdrawn` as soon as the grant ends
- write the audit record without names, tags or evidence, and throw if it can’t.

Run `node --test apps/server/test/installed-contacts.test.ts`. The [six checks](../../apps/server/test/installed-contacts.test.ts) use an invented session, authority and PostgreSQL connection. The route in `serve.ts`, a real grant, a real PostgreSQL session and a browser on an installed Test host remain unchecked.

## Version 1 tools

Use the [shared inputs and results](../../internal/plugin/contact-contract.mts) and [private MCP adapter](../../apps/server/src/contacts-mcp.ts). The host exposes catalogue bindings separately for the runtime owner. The shared catalogue at f04eefe5 accepted all eight descriptors in a local compatibility check. An empty selection returned none and one approved fingerprint returned one. Each tool needs its own explicit grant. Directory read does not imply access to tags or history. Unrecognised tools and old draft keys give no access.

| Tool | Required arguments | Result |
| --- | --- | --- |
| `contacts_directory_list_v1` | query, state (active or archived), offset | Permitted rows and more |
| `contacts_directory_read_v1` | ref | Name, state, revision and permitted detail |
| `contacts_directory_create_v1` | request, name | New reference |
| `contacts_directory_edit_v1` | request, ref, revision, name | Saved reference |
| `contacts_directory_tags_v1` | request, ref, revision (tagRevision), tags | Saved reference |
| `contacts_directory_archive_v1` | request, ref, revision | Saved reference |
| `contacts_directory_link_v1` | request, ref, review | Saved reference |
| `contacts_directory_detach_v1` | request, ref, review | Saved reference |

The additional field grants `contacts_directory_read_tags_v1` and `contacts_directory_read_history_v1` are permissions only. Tag edits require the former. History also requires permission for the source. A request ID is unique to one actor and directory. Reuse it with identical arguments after a lost response. An unavailable retry does not establish whether an earlier write committed. Keep the original ID. Creation checks visibility against the newly inserted row inside the transaction. If the actor cannot see the person, creation rolls back without a receipt or reference. A changed body returns `mismatch`. Invalid inputs return `invalid`, a changed editable revision returns `stale` and denied or missing targets return `unavailable`.

For link and detach, `not-applied` confirms the request had no receipt and the service rejected the review before writing anything. The check runs under the same writer lock as the receipt lookup. Missing, expired, restricted and stale reviews give the same response. Correct the reference and use a new request ID. If a committed receipt becomes inaccessible or the host cannot check it, the result stays `unavailable`. Keep the original ID and arguments. Clients that do not recognise a result must keep the request pending.

Connect only through a private authenticated host. The offline line adapter accepts compact JSON serialised by JSON.stringify, up to 8192 bytes. Notifications cannot mutate data. For example, after initialisation, send these requests on separate lines.

```json
{"jsonrpc":"2.0","id":1,"method":"tools/list"}
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"contacts_directory_list_v1","arguments":{"query":"Alex","state":"active","offset":0}}}
```

## Reproduce and clean up

With Node 24, the locked workspace dependencies and the Chromium installation from [Contributing](../../CONTRIBUTING.md), run from the repository root.

```sh
node --test apps/server/test/contacts.test.ts
(cd apps/admin && node --import tsx --test browser/contacts.check.ts)
```

The [nine service checks](../../apps/server/test/contacts.test.ts) exercise installation off, explicit discovery, denial, isolation, restart, replay, stale edits, rollback of hidden creates, suppression of hidden data, reviewed corrections and WAL contention. The [Chromium check](../../apps/admin/browser/contacts.check.ts) uses the same service for admin actions and a separately scoped MCP session. It exercises a lost create reply followed by temporary unavailability and a successful retry with the same ID, a mistyped review followed by Refresh and a corrected link, invalid input, tags, history, archive and controls at 320 and 1200 pixels. Both commands passed locally. The checks remove private temporary stores or close an in-memory database. No live installation is used.

Before activation, register the bindings with the shared catalogue and authenticated transports, integrate native navigation and permission refresh, and supply the real review and source adapters. Test the durable application store, retention, export, erasure, consent after restore, contact-point provenance and duplicate review. The package’s 365-day retention declaration removes nobody by itself. [Its authority does, once the site has said how long](contacts-authority.md#how-long-people-are-kept). The preview alone cannot establish those guarantees.
