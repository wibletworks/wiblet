import test from 'node:test';
import assert from 'node:assert/strict';
import { callbackGuard, ephemeralVault } from './host.mjs';

test('ephemeral revisions isolate profiles and discard unrelated fields', () => {
  const vault = ephemeralVault();
  const data = { key:'one', bearer:'synthetic', until:Date.now()+60000, refresh_token:'discard' };
  assert.equal(vault.compareAndSwap('one',null,data),true);
  const saved = vault.read('one');
  assert.equal(vault.read('two'),null);
  assert.equal(saved.value.refresh_token,undefined);
  assert.throws(() => { saved.value.bearer = 'changed'; });
  assert.equal(vault.compareAndSwap('one',null,data),false);
  assert.equal(vault.compareAndSwap('one',saved.revision,null),true);
  assert.equal(vault.compareAndSwap('one',null,data),true);
  assert.equal(vault.compareAndSwap('one',saved.revision,null),false);
  assert.throws(() => vault.compareAndSwap('two',null,data));
  vault.close();
  assert.throws(() => vault.read('one'));
});

test('accept exactly one matching callback from literal loopback before deadline', () => {
  const origin = 'https://installation.example';
  for (const host of ['localhost','127.0.0.1','[::1]']) {
    const callback = 'http://' + host + ':50000/callback';
    const auth = origin + '/api/auth/oauth2/authorize?' + new URLSearchParams({
      redirect_uri:callback, state:'sample', resource:origin+'/mcp', code_challenge_method:'S256' });
    const input = { method:'GET', peer:host === '[::1]' ? '::1' : '127.0.0.1', hosts:[host+':50000'],
      path:'/callback?code=synthetic&state=sample&iss='+encodeURIComponent(origin+'/api/auth') };
    let time = 0;
    const accept = callbackGuard(auth,origin,callback,()=>time);
    for (const patch of [{ method:'POST' }, { peer:'192.0.2.1' }, { hosts:['other:50000'] },
      { hosts:input.hosts.concat(input.hosts) }, { path:input.path+'&state=sample' },
      { path:input.path.replace('sample','other') }, { path:input.path.replace('installation','other') },
      { path:'/x/..'+input.path }, { path:input.path+'#fragment' }]) assert.equal(accept({...input,...patch}),null);
    assert.equal(accept(input),new URL(callback).origin+input.path);
    assert.equal(accept(input),null);
    const slow = callbackGuard(auth,origin,callback,()=>time);
    time = 300000;
    assert.equal(slow(input),null);
  }
});
