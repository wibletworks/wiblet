# MCP adapter

Lets an external agent see what one draft holds, and set one field of it, through [MCP](https://modelcontextprotocol.io/), over standard input and output. It is a private [G1](../../../../docs/roadmap.md) prototype for synthetic data.

An owner of the site issues a token for one agent and one draft, under [**Agents**](../../../../docs/user-guide.md#let-a-program-change-a-draft) in the Workbench. That screen also gives the settings below, with the right port. Use the same integrated checkout for both components. The server decides who is calling and what they may do. This program only carries the call.

## Connect it

1. Start the Wiblet server on the same computer, and have an owner issue a token.
2. Put the token alone in a file that only your account can read. Paste it in, then press Enter and Ctrl+D, so it isn't in a command:

   ```sh
   (umask 077 && cat > ~/wiblet-agent-token)
   ```

3. Give your MCP client the program, the server's port and the path of that file. **Copy settings** on the screen with the token copies this with the right port, and you change the two paths:

   ```json
   { "mcpServers": { "wiblet": {
     "command": "node", "args": ["/path/to/wiblet/apps/server/src/mcp/stdio.ts"],
     "env": { "WIBLET_AGENT_PORT": "4320", "WIBLET_AGENT_TOKEN_FILE": "/home/you/wiblet-agent-token" }
   } } }
   ```

The file is read once, at the start. After a new token, replace the file's contents and restart the client. Ending the agent on the server works at once, without a restart.

If a setting is missing or wrong, the tools are still listed but every call answers `authority-unavailable`. Standard error has one line, `Not connected:` and what to fix. It never quotes a setting.

- **The token goes to `http://127.0.0.1:<port>` and nowhere else.** No redirect is followed, no cookie is sent and proxy settings are ignored. It is never in an argument, a URL, a log or an answer to the agent.
- **An agent that can read your files can read the token file too.** It gets no more than the token allows, but it could then call the server without this program.
- **Whatever program has that port receives the token.** Check the port. If another program had it, end that agent and issue another token.

## Files

| File | What it does |
| --- | --- |
| `handler.ts` | `mcpHandler(setField?, readSchema?)` answers one line of the protocol. Each is a trusted function that asks the server once. Without it, every call of that tool is refused |
| `transport.ts` | `httpSetField` sends one edit to the server, and `httpReadSchema` asks what a draft holds. `readToken` reads the private file |
| `stdio.ts` | The program. It connects them if both settings are right |

## Reading what a draft holds

`core_schema_read_v1` takes `{ "draftId": "tides" }` and changes nothing:

```json
{ "status": "ok", "collection": { "id": "exhibition", "label": "Exhibition" }, "fields": [
  { "id": "title", "label": "Title", "type": "text" },
  { "id": "artist-k3f9a", "label": "Artist", "type": "choice", "choices": [ { "value": "0b1f6a52-…", "label": "Iris Calloway" } ] } ] }
```

It has only the fields the agent was lent, as the site's owner sees them in the admin, and only the artists or pictures it was lent to choose. A field an owner adds later isn't there, because nothing lends it. Nothing says that something was left out. Set `artist-k3f9a` to one of the `value`s.

Any other draft is `denied`, whether or not it exists. `invalid-proof` is as below. `unavailable` means there was no usable answer, and asking again is safe. The server's address is `POST /api/agent/schema`.

An agent can't change a site's structure. That stays in the admin, for owners.

## Setting a field

`core_entry_set_field_v1` takes exactly these five arguments, all required:

```json
{ "draftId": "tides", "operationId": "edit-85", "baseRevision": 4, "field": "title", "value": "Low water" }
```

`value` is a string, number, boolean or `null`. With an argument missing or any other, such as `actor`, `site` or a permission, the answer is `invalid-arguments` and nothing is sent. The adapter has no say in who is calling or what they may do.

**Whoever owns the site can read [what the agent did](../../README.md#who-did-what),** with each `operationId` it chose, so the tool tells it to put no words there. One with other characters still works, but is left out of what the owner reads.

**The adapter never reads or merges a draft.** The server's `setField` changes the one field and leaves the others as they are. An adapter that read a body and saved it back could overwrite someone else's edit.

Each answer has a sentence for the agent in `content`, and `status` and `operationId` in `structuredContent`:

| `status` | Meaning |
| --- | --- |
| `saved` with `revision` | The draft was saved. Nothing is published |
| `denied`, `stale`, `mismatch`, `invalid` (sometimes with `issues`), `missing` | The server's own answers |
| `invalid-proof` | The server answered `401`: the token is wrong or has ended |
| `unknown` | Any other reply, including a redirect or an offer to change protocol, or none within 20 seconds. It may or may not have been stored. Repeat exactly the same call. The adapter never repeats one by itself |
| `invalid-arguments` | Refused here. The server never saw it, so it has no record of it |

All but `saved` have `isError: true`. `denied` and `invalid-proof` also say that an earlier attempt without an answer may still have been stored.

It speaks MCP `2025-11-25`, `2025-06-18` and `2025-03-26`, and answers one message at a time, in order. A message ends only at a newline, so `stdio.ts` doesn't use `node:readline`, which also splits at two characters that JSON allows inside a string. A call sent as a notification is ignored, because its outcome could not be reported.

## Test it

`pnpm test:server` runs these with the server's own tests. On their own:

```sh
node --test --test-concurrency=1 apps/server/test/mcp/*.test.ts
```

It needs Node 24 and no packages, except for `server.test.ts`. In `handler.test.ts` and `transport.test.ts` the server is a double. They prove the protocol, what is sent and how each reply is taken, not that any access was checked.

**`server.test.ts` runs the real program against the real server and PostgreSQL,** with a token an invented owner issues. It checks:

- that what it reads of the structure is what the owner's admin has for the same fields, and that an artist it wasn't lent is neither there nor accepted
- a save as the agent that leaves every other field alone, and the same call repeated after someone else's edit
- refusal of an old revision, another field, a draft that exists but wasn't lent, an artist that wasn't lent, and an identity in the arguments
- an agent that is already connected when it is ended, when its time is up, and when its sponsor loses the field
- a database outage, then the same call saved once.

[`authority.test.ts`](../../README.md#the-same-edit-three-ways) tries the same edits through this program, over HTTP and as a person.

It needs what the server's own tests need: installed packages, Docker and the PostgreSQL image. It uses their Compose project in `.wiblet-local/test/`, a new database each run, and stops the database at the end. Run one at a time per checkout.

## Not done

- **Reading a draft's values.** The server has no address for that, so the person has to tell it the revision, and again after `stale`.
- **A real MCP client.** The tests speak the protocol themselves. No published client or its validator has been tried.
- **Windows.** The private file check needs Unix permissions.

## Protocol switch regression

The transport test sends an HTTP 101 response with real CRLF line endings. A protocol switch is not a save receipt: treat the outcome as unknown, not as permission to submit a fresh operation.
