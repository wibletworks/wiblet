# MCP adapter

Lets an external agent set one field of one draft through [MCP](https://modelcontextprotocol.io/), over standard input and output. It is a private [G1](../../../../docs/roadmap.md) prototype for synthetic data.

**It is not connected to a server yet, so every call answers `authority-unavailable`.**

| File | What it does |
| --- | --- |
| `handler.ts` | `mcpHandler(setField?)` answers one line of the protocol. `setField` is a trusted function that sends one edit. Without it, every call is refused |
| `stdio.ts` | The program. It passes no `setField` |

## The tool

`core_entry_set_field_v1` takes exactly these five arguments, all required:

```json
{ "draftId": "tides", "operationId": "edit-85", "baseRevision": 4, "field": "title", "value": "Low water" }
```

`value` is a string, number, boolean or `null`. With an argument missing or any other, such as `actor`, `site` or a permission, the answer is `invalid-arguments` and nothing is sent. The adapter has no say in who is calling or what they may do.

**The adapter never reads or merges a draft.** The server's `setField` changes the one field and leaves the others as they are. An adapter that read a body and saved it back could overwrite someone else's edit.

Each answer has a sentence for the agent in `content`, and `status` and `operationId` in `structuredContent`:

| `status` | Meaning |
| --- | --- |
| `saved` with `revision` | The draft was saved. Nothing is published |
| `denied`, `stale`, `mismatch`, `invalid` (sometimes with `issues`), `missing` | The server's own answers |
| `invalid-proof` | The credential was not accepted |
| `unknown` | It may or may not have been stored. Repeat exactly the same call. The adapter never repeats one by itself |
| `invalid-arguments` | Refused here. The server never saw it, so it has no record of it |

All but `saved` have `isError: true`. `denied` and `invalid-proof` also say that an earlier attempt without an answer may still have been stored.

It speaks MCP `2025-11-25`, `2025-06-18` and `2025-03-26`, and answers one message at a time, in order. A call sent as a notification is ignored, because its outcome could not be reported.

## Test it

```sh
node --test apps/server/test/mcp/*.test.ts
```

It needs Node 24 and no packages. In `handler.test.ts` the server is a double, so those tests prove the protocol and the wording, not that any access was checked.
