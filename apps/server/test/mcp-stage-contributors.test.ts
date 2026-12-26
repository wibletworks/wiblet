import assert from 'node:assert/strict';
import test from 'node:test';
import type { Value } from '../../../internal/persistence/gateway.ts';
import { contributed } from '../src/releases/stage-contributors.ts';

test('independence groups the historical root and every generation in both directions', async () => {
  const family = ['human','parent','child','ended-sibling'];
  const value: Value = async (sql, args) => {
    assert.match(sql, /drafts.delegations d WHERE d.site=\$1/);
    assert.doesNotMatch(sql, /expires_at|site_owners/);
    assert.equal(args[0], 'example');
    const selected = JSON.parse(args[1]!);
    return JSON.stringify([...family.slice(1).map(id => [id, 'human']), ['unrelated', 'another']]
      .filter(([id]) => selected.includes(id)));
  };
  for (const reviewer of family) {
    for (const author of family) assert.ok(await contributed(value,'example',reviewer,['person',author]));
    assert.equal(await contributed(value,'example',reviewer,['another','unrelated']), false);
    assert.equal(await contributed(value,'example','unrelated',[reviewer]), false);
  }
  await assert.rejects(contributed(async () => undefined, 'example', 'human', ['parent']));
});

import {testOwnerSponsor} from '../src/releases/stage-contributors.ts';

test('only a current Full Owner chain can project the creating owner’s release grants',async()=>{
  const chain={owner:'1',credentials:'2',at:10,links:[{agent:'parent',issuer:null,expires:'never'},
    {agent:'agent',issuer:'parent',expires:20}]};
  let current:unknown=chain, preset=true;
  const value:Value=async(sql,args)=>{
    if(sql.includes('SELECT d.sponsor')){
      assert.match(sql,/r\.owner_v1/);
      assert.deepEqual(args,['agent','site']);
      return preset?'human':undefined;
    }
    assert.match(sql,/held_owner_chain/);
    assert.deepEqual(args,['site','human','agent']);
    return current?JSON.stringify(current):undefined;
  };
  assert.equal(await testOwnerSponsor(value,'site','agent'),'human');
  for (current of [null,{...chain,at:20},{...chain,links:chain.links.slice(1)},{...chain,owner:'0'}])
    assert.equal(await testOwnerSponsor(value,'site','agent'),null);
  current=chain;preset=false;
  assert.equal(await testOwnerSponsor(value,'site','agent'),null);
});
