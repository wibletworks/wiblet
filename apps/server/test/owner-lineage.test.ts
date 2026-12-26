import assert from 'node:assert/strict';
import test from 'node:test';
import { ownerLineage } from '../src/owner-lineage.ts';

const root = { agent: 'root', issuer: null, expires: 'never' };
const child = { agent: 'child', issuer: 'root', expires: 200 };
const row = { at: 100, owner: '9007199254740993', credentials: '2', links: [root,child] };
const read = (response: unknown) => ownerLineage(async (sql, args) => {
  assert.match(sql, /held_owner_chain.*installation.site/);
  assert.deepEqual(args, ['site','person','child']);
  return JSON.stringify(response);
}, 'site','person','child');

test('held issuer revisions stay exact and only the approved fields leave the reader', async () => {
  const found = await read({ ...row, links: [root,{ ...child, extra: 'untrusted' }] });
  assert.deepEqual(found, { at: 100, ownerEpoch: 9007199254740993n, credentialsEpoch: 2n, links: row.links });
  assert.ok(Object.isFrozen(found.links[0]));
});
test('missing authority, broken ancestry, expiry or a child exceeding its parent closes the chain', async () => {
  for (const bad of [undefined, null, { ...row, owner: null }, { ...row, credentials: '0' },
    { ...row, owner: '9223372036854775808' }, { ...row, at: 200 }, { ...row, at: -1 }])
    assert.equal(await read(bad), null);
  for (const links of [[], [root], [child], [root,root,child], [root,{ ...child, issuer: null }],
    [{ ...root, agent: 'person' },{ ...child, issuer: 'person' }],
    [{ ...root, expires: 150 },child], [{ ...root, expires: 150 },{ ...child, expires: 'never' }],
    [root,{ ...child, expires: 'forever' }]]) assert.equal(await read({ ...row, links }), null);
});
