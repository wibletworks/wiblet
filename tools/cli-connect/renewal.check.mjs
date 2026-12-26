// Renewing a sign-in, against Wiblet's own sign-in code and the real MCP client. Time is moved by editing the store.
//   node tools/cli-connect/renewal.check.mjs <the installed folder>
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { memory } from './fixtures.mjs';
import { callbacks, clientId, issuer, tool } from './issuer.mjs';

const at = path => import(pathToFileURL(join(resolve(process.argv[2]), path)).href);
const { sessionCommand } = await at('developer-cli/session.mjs');
const { reserver } = await at('cli-connect/listener.mjs');
const { vault } = await at('cli-connect/vault.mjs');
const sdk = await import(pathToFileURL(createRequire(join(resolve(process.argv[2]), 'package.json')).resolve('@modelcontextprotocol/client')).href);
const origin = 'https://management.example';

async function setup(t) {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-connect-')), store = memory(), server = await issuer(origin);
  t.after(() => rmSync(folder, { recursive: true }));
  const sent = []; // Token and revocation requests, in order
  let edit = (request, go) => go();
  const go = async request => {
    const path = new URL(request.url).pathname;
    if (!/\/(token|revoke)$/.test(path)) return edit(request, () => server.route(request));
    const form = new URLSearchParams(await request.clone().text());
    sent.push([path.split('/').at(-1), form.get('refresh_token') ?? form.get('token') ?? 'code']);
    return edit(request, () => server.route(request));
  };
  const host = (over = {}) => ({ origin, clientId, registered: callbacks[1], sdk, renew: true, profile: 'check', installation: 'local',
    workspace: 'main', site: 'museum', stage: 'test', vault: vault(store, join(folder, 'own')), exchange: go,
    reserve: reserver({ origin, present: address => server.approve(address, true, over.grant) }), ...over });
  const raw = async (words, over) => sessionCommand([...words.split(' '), '--json'], host(over));
  const run = async (words, over) => {
    const answer = await raw(words, over);
    const value = answer.result ?? answer.error.code;
    for (const [, token] of sent) if (token !== 'code') assert.ok(!JSON.stringify(answer).includes(token));
    return value;
  };
  const change = values => {
    for (const [account, text] of store.items) {
      const record = JSON.parse(Buffer.from(text, 'base64'));
      if (JSON.parse(record.value.key)[2].profile !== 'check') continue;
      store.items.set(account, Buffer.from(JSON.stringify({ ...record, value: { ...record.value, ...values } })).toString('base64'));
      return record.value;
    }
  };
  // A second connection of the same person and client. The server ends it too if a spent token is ever sent.
  const sibling = { profile: 'sibling', grant: 'other' };
  assert.equal((await run('auth login', sibling)).active, true);
  assert.equal((await run('auth login')).renews, true);
  sent.length = 0;
  t.after(async () => assert.equal((await run('whoami', sibling)).active, true, 'the other connection still works'));
  return { server, store, sent, host, run, sibling, expire: () => change({ until: Date.now() - 1 }), change, edit: f => { edit = f; } };
}
const kinds = sent => sent.map(([kind]) => kind);

test('an expired sign-in renews once and carries on', async t => {
  const c = await setup(t);
  assert.equal((await c.run('whoami')).active, true);
  assert.deepEqual(c.sent, []);
  const first = c.expire();
  assert.equal(await c.run('auth login'), 'denied');
  assert.deepEqual((await c.run('mcp list')).tools, [tool]);
  const second = c.expire();
  assert.notEqual(second.refresh, first.refresh);
  assert.equal((await c.run('auth status')).active, true);
  assert.deepEqual(c.sent, [['token', first.refresh], ['token', second.refresh]]);
});

test('eight commands at once send the token once', async t => {
  const c = await setup(t);
  c.expire();
  c.edit(async (request, go) => { if (request.url.endsWith('/token')) await new Promise(done => setTimeout(done, 300)); return go(); });
  const results = await Promise.all(Array.from({ length: 8 }, () => c.run('whoami')));
  assert.ok(results.every(r => r.active === true), JSON.stringify(results));
  assert.deepEqual(kinds(c.sent), ['token']);
});

for (const [name, lose] of [['before it arrives', () => { throw Error('lost'); }],
  ['after the server renewed', async (_, go) => { await go(); throw Error('lost'); }],
  ['as a broken page', async (_, go) => { await go(); return new Response('x'); }]])
  test('an answer lost ' + name + ' is never asked for again', async t => {
    const c = await setup(t);
    c.expire();
    c.edit((request, go) => request.url.endsWith('/token') ? lose(request, go) : go());
    assert.equal(await c.run('whoami'), 'unavailable');
    c.edit((_, go) => go());
    assert.equal(await c.run('whoami'), 'denied');
    assert.deepEqual(kinds(c.sent), ['token']);
    assert.equal((await c.run('auth login')).active, true);
  });

test('an unreachable server costs nothing', async t => {
  const c = await setup(t);
  c.expire();
  c.edit(() => { throw Error('offline'); });
  assert.equal(await c.run('whoami'), 'unavailable');
  assert.deepEqual(c.sent, []);
  c.edit((_, go) => go());
  assert.equal((await c.run('whoami')).active, true);
});

test('ended access isn’t renewed, before or during', async t => {
  const c = await setup(t);
  c.expire();
  c.server.live.delete('selected');
  assert.equal(await c.run('whoami'), 'denied');
  assert.equal((await c.run('auth status')).active, false);
  c.server.live.add('selected');
  assert.equal((await c.run('auth login')).active, true);
  c.expire();
  c.edit(async (request, go) => {
    const answer = await go();
    if (request.url.endsWith('/token')) c.server.live.delete('selected');
    return answer;
  });
  assert.equal(await c.run('whoami'), 'denied');
});

test('a process that dies holding the token leaves nothing to send', async t => {
  const c = await setup(t);
  const { refresh } = c.change({ bearer: undefined, refresh: undefined, claim: 'dead', until: Date.now() + 500 });
  assert.equal(await c.run('auth login'), 'denied');
  assert.equal((await c.run('auth status')).active, false);
  assert.equal((await c.run('auth login')).active, true);
  assert.ok(!c.sent.some(([, token]) => token === refresh));
});

test('signing out ends the sign-in at the server, also in the middle of a renewal', async t => {
  const c = await setup(t);
  const { refresh } = c.change({});
  assert.deepEqual(await c.run('auth logout'), { active: false, remoteRevoked: true });
  assert.deepEqual(c.sent, [['revoke', refresh]]);
  assert.equal((await c.run('auth login')).active, true);
  c.expire();
  c.sent.length = 0;
  let out;
  c.edit(async (request, go) => {
    const answer = await go();
    if (request.url.endsWith('/token')) out = await c.run('auth logout');
    return answer;
  });
  assert.equal(await c.run('whoami'), 'denied');
  assert.deepEqual(out, { active: false, remoteRevoked: false });
  assert.deepEqual(kinds(c.sent), ['token', 'revoke']); // The renewed token is given back, not kept
  assert.notEqual(c.sent[0][1], c.sent[1][1]);
  assert.equal((await c.run('auth status')).active, false);
});

// The write lands, then the store fails. The token is saved, so giving it back would spend it.
for (const words of ['whoami', 'auth login'])
  test('a store that fails just after saving costs no connection: ' + words, async t => {
    const c = await setup(t);
    if (words === 'whoami') c.expire(); else await c.run('auth logout');
    c.sent.length = 0;
    const { get, set } = c.store;
    let broken = false;
    c.store.set = (account, text) => { set(account, text); broken = JSON.parse(Buffer.from(text, 'base64')).value.refresh !== undefined; };
    c.store.get = account => { if (broken) { broken = false; throw Error('locked'); } return get(account); };
    assert.equal(await c.run(words), 'unavailable');
    assert.deepEqual(kinds(c.sent), ['token']);
    Object.assign(c.store, { get, set });
    c.expire();
    assert.equal((await c.run('whoami')).active, true);
    assert.equal((await c.run('auth logout')).remoteRevoked, true);
  });

test('commands that wait say the same as the one that renews', async t => {
  const c = await setup(t);
  c.expire();
  c.edit(async (request, go) => {
    if (request.url.endsWith('/token')) {
      c.server.live.delete('selected');
      await new Promise(done => setTimeout(done, 300));
    }
    return go();
  });
  assert.deepEqual(await Promise.all(['whoami', 'whoami', 'mcp list', 'auth status'].map(w => c.run(w))),
    ['denied', 'denied', 'denied', { active: false }]);
  c.change({});
  assert.deepEqual(kinds(c.sent), ['token']);
});

test('several commands clear a dead renewal together', async t => {
  const c = await setup(t);
  c.change({ bearer: undefined, refresh: undefined, claim: 'dead', until: Date.now() - 1 });
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => c.run('auth status'))), Array(3).fill({ active: false }));
});

test('renews shortly before the end, and a command already running carries on', async t => {
  const c = await setup(t);
  let hold = true;
  c.edit(async (request, go) => {
    if (hold && request.url.endsWith('/mcp') && request.headers.has('authorization')) {
      hold = false;
      c.change({ until: Date.now() + 20_000 });
      assert.equal((await c.run('whoami')).active, true);
    }
    return go();
  });
  assert.equal((await c.run('whoami')).active, true);
  assert.deepEqual(kinds(c.sent), ['token']);
});

test('a clock that was moved back renews instead of stopping', async t => {
  const c = await setup(t);
  c.change({ until: Date.now() + 3_600_000 });
  assert.equal((await c.run('whoami')).active, true);
  assert.deepEqual(kinds(c.sent), ['token']);
});

test('sign-out only says the server ended it when the server did', async t => {
  for (const lose of [() => { throw Error('lost'); }, () => new Response(null, { status: 500 })]) {
    const c = await setup(t);
    c.edit((request, go) => request.url.endsWith('/revoke') ? lose() : go());
    assert.deepEqual(await c.run('auth logout'), { active: false, remoteRevoked: false });
    c.edit((_, go) => go());
  }
});

test('a renewed or new sign-in that fails its checks is given back', async t => {
  for (const wrong of [{ expires_in: 301 }, { scope: 'mcp other' }, { token_type: 'DPoP' }]) {
    const c = await setup(t);
    c.expire();
    c.edit(async (request, go) => request.url.endsWith('/token') ? Response.json({ ...await (await go()).json(), ...wrong }) : go());
    assert.equal(await c.run('whoami'), 'unavailable');
    assert.deepEqual(kinds(c.sent), ['token', 'revoke']);
    c.edit((_, go) => go());
  }
  const c = await setup(t);
  await c.run('auth logout');
  c.sent.length = 0;
  c.edit((request, go) => request.headers.has('authorization') ? new Response(null, { status: 403 }) : go());
  assert.equal(await c.run('auth login'), 'denied');
  assert.deepEqual(kinds(c.sent), ['token', 'revoke']);
  c.edit((_, go) => go());
});

test('a host that doesn’t ask to renew gets the old behaviour', async t => {
  const c = await setup(t);
  await c.run('auth logout');
  assert.equal((await c.run('auth login', { renew: false })).renews, undefined);
  assert.equal(c.change({}).refresh, undefined);
  c.expire();
  assert.equal(await c.run('whoami', { renew: false }), 'denied');
});
