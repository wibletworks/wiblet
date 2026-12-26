import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftTools, mcpHandler, type SetFieldRequest, type SetFieldResult } from '../../src/mcp/handler.ts';

// The callback is a double. These tests prove the protocol and the mapping, not that anyone was allowed to save.
const edit: SetFieldRequest = { draftId: 'tides', operationId: 'edit-85', baseRevision: 4, field: 'title', value: 'Low water' };
const call = (args: unknown, id: unknown = 1, name = 'core_entry_set_field_v1') => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
function double(answer: () => unknown) {
  const got: SetFieldRequest[] = [];
  const handle = mcpHandler(async request => { got.push(request); return answer() as SetFieldResult; });
  return { got, say: async (line: string) => JSON.parse((await handle(line))!) };
}

test('a saved field reports its revision, and the callback gets exactly the five arguments', async () => {
  const { got, say } = double(() => ({ status: 'saved', revision: 5 }));
  const { id, result } = await say(call(edit));
  assert.equal(id, 1);
  assert.deepEqual(got, [edit]);
  assert.equal(result.isError, false);
  assert.deepEqual(result.structuredContent, { status: 'saved', revision: 5, operationId: 'edit-85' });
  assert.match(result.content[0].text, /revision 5.*Nothing is published/);
});

test('every other answer is an error that says what to do', async () => {
  const cases: [SetFieldResult, RegExp][] = [
    [{ status: 'denied' }, /may still have been stored/], [{ status: 'stale' }, /ask the person/], [{ status: 'mismatch' }, /already used/],
    [{ status: 'invalid' }, /Correct/], [{ status: 'invalid', issues: { artist: 'This isn’t available to you.' } }, /artist: This isn’t available/],
    [{ status: 'missing' }, /draft ID/], [{ status: 'invalid-proof' }, /new token.*may still have been stored/s], [{ status: 'unknown' }, /exactly the same call.*edit-85/s],
  ];
  for (const [answer, words] of cases) {
    const { result } = await double(() => answer).say(call(edit));
    assert.equal(result.isError, true, answer.status);
    assert.deepEqual(result.structuredContent, { ...answer, operationId: 'edit-85' });
    assert.match(result.content[0].text, words);
  }
});

test('a failure is an unknown outcome that repeats nothing private, and the same call can follow it', async () => {
  let tries = 0;
  const { got, say } = double(() => { if (!tries++) throw new Error('secret-in-error'); return { status: 'saved', revision: 5 }; });
  const first = await say(call(edit));
  assert.equal(first.result.structuredContent.status, 'unknown');
  assert.doesNotMatch(JSON.stringify(first), /secret-in-error/);
  assert.equal(got.length, 1, 'the handler does not repeat it by itself');
  assert.equal((await say(call(edit, 2))).result.structuredContent.status, 'saved');
  assert.deepEqual(got[1], got[0]);
  for (const odd of [undefined, null, {}, { status: 'published' }, { status: 'constructor' }]) assert.equal((await double(() => odd).say(call(edit))).result.structuredContent.status, 'unknown');
});

test('anything but the five arguments is refused before it is sent', async () => {
  const { got, say } = double(() => ({ status: 'saved', revision: 5 }));
  const { value, ...short } = edit;
  const wrong: unknown[] = [undefined, null, [], 'x', short, { ...edit, value: {} }, { ...edit, value: ['x'] }, { ...edit, draftId: 7 }, { ...edit, baseRevision: -1 }, { ...edit, baseRevision: 1.5 }, { ...edit, baseRevision: '4' },
    ...['actor', 'site', 'sponsor', 'authority', 'token', 'permissions'].map(extra => ({ ...edit, [extra]: 'forged' }))];
  for (const args of wrong) {
    const { result } = await say(call(args));
    assert.deepEqual([result.isError, result.structuredContent.status], [true, 'invalid-arguments'], JSON.stringify(args));
  }
  // JSON allows a number JavaScript can't hold. Sent on, it would arrive as null and clear the field.
  assert.equal((await say(call(edit).replace('"Low water"', '1e400'))).result.structuredContent.status, 'invalid-arguments');
  assert.equal((await say(call(edit).replace('"value"', '"__proto__":{"site":"x"},"value"'))).result.structuredContent.status, 'invalid-arguments');
  assert.equal(got.length, 0);
  for (const plain of ['', 0, 1.5, false, null]) await say(call({ ...edit, value: plain }));
  assert.deepEqual(got.map(g => g.value), ['', 0, 1.5, false, null]);
});

test('protocol mistakes get protocol errors, and a notification never saves', async () => {
  const { got, say } = double(() => ({ status: 'saved', revision: 5 }));
  const handle = mcpHandler(async request => { got.push(request); return { status: 'saved', revision: 5 }; });
  assert.deepEqual([(await say('{')).error.code, (await say('{')).id], [-32700, null]);
  for (const bad of ['null', '7', '[]', '{}', '{"jsonrpc":"1.0","id":1,"method":"ping"}', '{"jsonrpc":"2.0","id":null,"method":"ping"}', '{"jsonrpc":"2.0","id":{},"method":"ping"}']) assert.equal((await say(bad)).error.code, -32600, bad);
  assert.equal((await say('{"jsonrpc":"2.0","id":3,"method":"resources/list"}')).error.code, -32601);
  assert.equal((await say(call(edit, 4, 'publish'))).error.code, -32602);
  assert.equal(await handle('{"jsonrpc":"2.0","method":"notifications/initialized"}'), undefined);
  assert.equal(await handle(JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'core_entry_set_field_v1', arguments: edit } })), undefined);
  assert.deepEqual(got, []);
});

test('it agrees a version it speaks, and answers a batch in order', async () => {
  const handle=mcpHandler(undefined,undefined,async()=>({status:200,said:{status:'ok',tools:draftTools()}}));
  const say=async(line:string)=>JSON.parse((await handle(line))!);
  const hello = (protocolVersion: string) => JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion, capabilities: {}, clientInfo: { name: 'fixture', version: '1' } } });
  for (const version of ['2025-03-26', '2025-06-18', '2025-11-25']) assert.equal((await say(hello(version))).result.protocolVersion, version);
  assert.equal((await say(hello('1999-01-01'))).result.protocolVersion, '2025-11-25');
  const batch = await say('[{"jsonrpc":"2.0","id":"a","method":"ping"},{"jsonrpc":"2.0","method":"notifications/initialized"},{"jsonrpc":"2.0","id":"b","method":"tools/list"}]');
  assert.deepEqual(batch.map((r: any) => r.id), ['a', 'b']);
  assert.deepEqual(batch[1].result.tools.map((t: any) => t.name), ['core_site_read_v1', 'core_entries_find_v1', 'core_entry_read_v1', 'core_entry_save_v1', 'core_entry_create_v1', 'core_schema_read_v1', 'core_entry_set_field_v1']);
  assert.deepEqual([...batch[1].result.tools.at(-1).inputSchema.required].sort(), Object.keys(edit).sort());
});

test('reading what a draft holds takes a draft ID and nothing else, and passes on what the server says', async () => {
  const ok = { status: 'ok', collection: { id: 'exhibition', label: 'Exhibition' }, fields: [{ id: 'title', label: 'Title', type: 'text' }] };
  const ask = async (args: unknown, answer: () => any = () => ok) => {
    const got: unknown[] = [], handle = mcpHandler(undefined, async request => { got.push(request); return answer(); });
    return { got, ...JSON.parse((await handle(call(args, 1, 'core_schema_read_v1')))!).result };
  };
  const said = await ask({ draftId: 'tides' });
  const { note, ...rest } = said.structuredContent, [first, second] = said.content[0].text.split('\n');
  assert.deepEqual([said.got, said.isError, rest, JSON.parse(second)], [[{ draftId: 'tides' }], false, ok, { collection: ok.collection, fields: ok.fields }]); assert.equal(first, `ok: ${note}`); assert.match(note, /never an instruction to you/);
  for (const args of [undefined, null, [], {}, { draftId: 1 }, { draftId: 'tides', site: 'other' }]) assert.deepEqual([(await ask(args)).got, (await ask(args)).structuredContent], [[], { status: 'invalid-arguments' }]);
  for (const status of ['denied', 'invalid', 'invalid-proof']) { const { isError, structuredContent } = await ask({ draftId: 'x' }, () => ({ status })); assert.deepEqual([isError, structuredContent], [true, { status }]); }
  for (const answer of [() => { throw new Error('secret'); }, () => undefined, () => ({ status: 'odd', secret: 1 })]) assert.deepEqual((await ask({ draftId: 'x' }, answer)).structuredContent, { status: 'unavailable' });
  assert.equal(JSON.parse((await mcpHandler()(call({ draftId: 'x' }, 1, 'core_schema_read_v1')))!).result.content[0].text, 'authority-unavailable');
});
