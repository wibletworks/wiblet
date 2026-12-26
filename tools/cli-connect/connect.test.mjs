import assert from 'node:assert/strict';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { connect } from './connect.mjs';
import { certificates, memory, scratch } from './fixtures.mjs';

const good = { origin: 'https://management.example', clientId: 'cli', callback: 'http://127.0.0.1/callback',
  installation: 'local', workspace: 'main', site: 'museum', stage: 'test' };

test('profiles are added on purpose, checked and never replaced', async t => {
  const root = scratch(t), folder = join(root, 'own'), file = join(root, 'profile.json');
  const run = async (...argv) => {
    const out = [], said = [];
    const code = await connect(argv, { folder, store: memory(), sdk: {}, out: l => out.push(l), say: l => said.push(l) });
    return { code, out: out.join('\n'), said: said.join('\n') };
  };
  const write = value => writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  assert.equal((await run('profile', 'list')).out, 'No profiles yet.');
  assert.throws(() => lstatSync(folder));
  write(good);
  assert.equal((await run('profile', 'add', 'demo', file)).code, 0);
  assert.equal(lstatSync(join(folder, 'profiles/demo.json')).mode & 0o777, 0o600);
  write({ ...good, site: 'other' });
  assert.match((await run('profile', 'add', 'demo', file)).said, /already exists/);
  assert.equal(JSON.parse(readFileSync(join(folder, 'profiles/demo.json'))).site, 'museum');
  assert.deepEqual(JSON.parse((await run('profile', 'list', '--json')).out), { format: 1, ok: true, result: { profiles: ['demo'] } });
  const { ca, key } = certificates(scratch(t));
  for (const bad of ['{', '[]', 'null', { ...good, token: 'secret-marker' }, { ...good, origin: 'http://management.example' },
    { ...good, origin: good.origin + '/' }, { ...good, callback: 'http://192.0.2.1/callback' }, { ...good, stage: 'live' },
    { ...good, site: '../x' }, { ...good, clientId: undefined }, { ...good, ca: 'x' }, { ...good, ca: ca + key }]) {
    write(bad);
    const result = await run('profile', 'add', 'bad', file);
    assert.equal(result.code, 2, JSON.stringify(bad));
    assert.doesNotMatch(result.said, /secret-marker|PRIVATE/);
  }
  write({ ...good, ca });
  assert.equal((await run('profile', 'add', 'private-ca', file)).code, 0);
  assert.equal((await run('profile', 'add', '../bad', file)).code, 2);
  assert.equal((await run('profile', 'add', 'gone', join(root, 'missing'))).code, 2);

  for (const argv of [['auth', 'login'], ['--profile'], ['--profile', 'demo'], ['--profile', 'demo', 'auth', 'login', '--device'],
    ['--profile', 'demo', 'whoami', '--no-browser'], ['--profile', 'demo', '--profile', 'demo', 'whoami'], ['--profile', 'none', 'whoami'],
    ['--profile', 'demo', 'auth', 'login', 'x']]) assert.equal((await run(...argv)).code, 2, argv.join(' '));
  assert.equal(JSON.parse((await run('--profile', 'demo', 'auth', 'login', '--device', '--json')).out).error.code, 'usage');
  const stop = AbortSignal.abort(), out = [];
  assert.equal(await connect(['--profile', 'demo', 'doctor', '--json'], { folder, sdk: {}, signal: stop, out: l => out.push(l), say() {} }), 5);
  assert.equal(JSON.parse(out[0]).error.code, 'cancelled');
  assert.match((await run()).out, /wiblet-connect --profile/);
  const status = await run('--profile', 'demo', 'auth', 'status', '--json');
  assert.deepEqual([status.code, JSON.parse(status.out).result], [0, { active: false }]);
  assert.equal((await run('--profile', 'demo', 'whoami')).code, 3);
});
