// The installed command, in separate processes, against Wiblet's own sign-in code over real TLS and the real
// credential store. Everything is synthetic. It uses this account's home, so run it on a throwaway computer or CI.
//   node tools/cli-connect/installed.check.mjs <the installed folder>/wiblet-connect
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { certificates } from './fixtures.mjs';
import { home } from './folder.mjs';
import { callbacks, clientId, issuer, tool } from './issuer.mjs';
import { systemStore, vault } from './vault.mjs';

const command = resolve(process.argv[2]);
assert.ok(!existsSync(home()), 'This account already uses wiblet-connect. Use a throwaway one.');
const root = mkdtempSync(join(tmpdir(), 'wiblet-connect-'));
const tls = certificates(root);

let handler = () => null;
const issued = [];
const server = createServer(tls, async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const answer = await handler(new Request(origin + req.url, { method: req.method, headers: req.headers,
    ...parts.length && { body: Buffer.concat(parts) } })) ?? new Response(null, { status: 404 });
  const text = await answer.text();
  if (req.url === '/api/auth/oauth2/token' && answer.ok) issued.push(JSON.parse(text).access_token, JSON.parse(text).refresh_token);
  res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(text);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'https://localhost:' + server.address().port;

const { route, approve, live } = await issuer(origin);
handler = route;

const seen = [];
function run(args, { code = 0, accept, interrupt } = {}) {
  return new Promise((done, fail) => {
    const child = spawn(command, [...args, '--json'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', said = '', acted = false;
    child.stdout.on('data', part => { out += part; });
    child.stderr.on('data', part => {
      said += part;
      const address = /https:\S+(?=\n)/.exec(said)?.[0];
      if (!address || acted) return;
      acted = true;
      if (interrupt) child.kill('SIGINT');
      else approve(address, accept).catch(error => { child.kill(); fail(error); });
    });
    child.on('error', fail).on('close', status => {
      seen.push(out, said);
      try {
        assert.equal(status, code, args.join(' ') + ': ' + out + said);
        const answer = JSON.parse(out);
        done(answer.result ?? answer.error);
      } catch (error) { fail(error); }
    });
  });
}

const login = ['--profile', 'check', 'auth', 'login', '--no-browser'];
try {
  const profile = { origin, clientId, installation: 'local', workspace: 'main', site: 'museum', stage: 'test', ca: tls.ca };
  for (const [name, callback] of [['check', callbacks[1]], ['named', callbacks[0]]]) {
    writeFileSync(join(root, name + '.json'), JSON.stringify({ ...profile, callback }));
    await run(['profile', 'add', name, join(root, name + '.json')]);
  }
  const as = (...words) => ['--profile', 'check', ...words];
  assert.equal((await run(as('doctor'))).discovery, 'verified');
  assert.equal((await run(as('auth', 'status'))).active, false);
  await run(login, { interrupt: true, code: 5 });
  await run(login, { accept: false, code: 5 });
  assert.equal((await run(as('auth', 'status'))).active, false);
  assert.equal((await run(login, { accept: true })).active, true);
  const who = await run(as('whoami'));
  assert.deepEqual([who.active, who.configuredTarget.site], [true, 'museum']);
  assert.deepEqual((await run(as('mcp', 'list'))).tools, [tool]);
  assert.equal((await run(as('source', 'inspect'))).digest, 'a'.repeat(64));
  await run(login, { code: 3 });
  // Four processes find the sign-in about to end. One renews it for all of them.
  const key = JSON.stringify(['wiblet-dev', 1, { origin, profile: 'check', installation: 'local', workspace: 'main', site: 'museum',
    stage: 'test', clientId, registered: callbacks[1] }]);
  const kept = vault(systemStore(), home()), saved = kept.read(key), before = issued.length;
  assert.equal(kept.compareAndSwap(key, saved.revision, { ...saved.value, until: Date.now() + 5000 }), true);
  for (const answer of await Promise.all([1, 2, 3, 4].map(() => run(as('whoami'))))) assert.equal(answer.active, true);
  assert.equal(issued.length, before + 2);
  assert.equal((await run(['--profile', 'named', 'auth', 'status'])).active, false);
  assert.equal((await run(['--profile', 'named', 'auth', 'login', '--no-browser'], { accept: true })).active, true);
  assert.equal((await run(['--profile', 'named', 'auth', 'logout'])).remoteRevoked, true);
  live.delete('selected');
  await run(as('whoami'), { code: 3 });
  live.add('selected');
  await run(as('auth', 'logout'));
  assert.equal((await run(as('auth', 'status'))).active, false);
  await run(as('whoami'), { code: 3 });
  // Nothing secret was printed or left in the folder.
  const files = readdirSync(home(), { recursive: true, withFileTypes: true }).filter(e => e.isFile())
    .map(e => readFileSync(join(e.parentPath, e.name), 'latin1'));
  assert.equal(issued.length, 6);
  for (const text of [...seen, ...files]) assert.ok(!issued.some(token => !token || text.includes(token)));
  console.log('Passed: installed sign-in, reads, refusal, withdrawal and sign-out');
} finally {
  await run(['--profile', 'check', 'auth', 'logout']).catch(() => {});
  await run(['--profile', 'named', 'auth', 'logout']).catch(() => {});
  rmSync(home(), { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
  server.close();
  server.closeAllConnections();
}
