/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { findCommands, ReleaseCommands } from '../connected/release-commands.tsx';

const version = 'a'.repeat(64), name = 'core_test_release_history_v1';
const item = { name, kind:'read', description:'test — Read release history.' };
const result = { status:'ready', stage:'test', workspace:'main', version, results:[item] };

test('Test task search renders a labelled, keyboard-accessible form without automatic requests', () => {
  const html = renderToStaticMarkup(<ReleaseCommands line={{ request: async () => assert.fail() }} />);
  assert.match(html, /<summary>Find a Test release task/);
  assert.match(html, /<form role="search"/);
  assert.match(html, /<input type="search" class="wb-search" aria-label="Release task"/);
  assert.match(html, /role="status"/);
  assert.doesNotMatch(html, /core_test_release_|secret|history_v1/);
});

test('send only the query or selection to the signed-in route and discard mismatched answers', async () => {
  const selection = { open:name, version };
  const ok = await findCommands({ async request(path, body) {
    assert.equal(path, '/api/release/commands');
    assert.deepEqual(body, selection);
    return result;
  } }, selection);
  assert.deepEqual(ok, { version, results:[item] });
  for (const change of [{version:'b'.repeat(64)}, {stage:'production'}, {workspace:'other'},
    {results:[]}, {results:[item,item]}, {results:[{...item,name:'core_test_release_approve_v1'}]}])
    assert.equal(await findCommands({ request:async () => ({ ...result, ...change }) }, selection), null);
  assert.deepEqual(await findCommands({ request:async () => ({ ...result, results:[] }) }, {query:'absent'}),
    { version, results:[] });
  assert.equal(await findCommands({ request:async () => { throw Error('private error'); } }, {query:''}), null);
});
