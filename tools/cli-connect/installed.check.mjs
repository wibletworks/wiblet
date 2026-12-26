// The installed command, in separate processes, against Wiblet's own sign-in code over real TLS and the real
// credential store. Everything is synthetic. It uses this account's home, so run it on a throwaway computer or CI.
//   node tools/cli-connect/installed.check.mjs <the installed folder>/wiblet-connect
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { remoteManagement } from '../../apps/server/src/mcp/oauth.ts';
import { certificates } from './fixtures.mjs';
import { home } from './folder.mjs';

const from = createRequire(new URL('../../apps/server/package.json', import.meta.url));
const load = name => import(pathToFileURL(from.resolve(name)).href);
const { betterAuth } = await load('better-auth');
const { memoryAdapter } = await load('better-auth/adapters/memory');
const command = resolve(process.argv[2]);
assert.ok(!existsSync(home()), 'This account already uses wiblet-connect. Use a throwaway one.');
const root = mkdtempSync(join(tmpdir(), 'wiblet-connect-'));
const tls = certificates(root);

let route = () => null;
const issued = [];
const server = createServer(tls, async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const answer = await route(new Request(origin + req.url, { method: req.method, headers: req.headers,
    ...parts.length && { body: Buffer.concat(parts) } })) ?? new Response(null, { status: 404 });
  const text = await answer.text();
  if (req.url === '/api/auth/oauth2/token' && answer.ok) issued.push(JSON.parse(text).access_token);
  res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(text);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'https://localhost:' + server.address().port, clientId = 'registered';

const db = Object.fromEntries(['user', 'account', 'session', 'verification', 'oauthClient', 'oauthResource', 'oauthClientResource',
  'oauthAccessToken', 'oauthRefreshToken', 'oauthConsent', 'oauthClientAssertion'].map(k => [k, []]));
const base = { database: memoryAdapter(db), baseURL: origin, basePath: '/api/auth', secret: crypto.randomUUID(),
  emailAndPassword: { enabled: true }, telemetry: { enabled: false }, logger: { disabled: true }, onAPIError: { throw: true } };
const identity = betterAuth(base);
const person = { email: 'owner@example.org', name: 'Owner', password: crypto.randomUUID() };
const owner = await identity.api.signUpEmail({ body: person });
const entered = await identity.handler(new Request(origin + '/api/auth/sign-in/email', { method: 'POST',
  headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(person) }));
const cookie = entered.headers.get('set-cookie').split(';')[0];
const callbacks = ['http://localhost/callback', 'http://127.0.0.1/callback'];
db.oauthClient.push({ id: 'row', clientId, name: 'Check', scopes: ['mcp'], redirectUris: callbacks, tokenEndpointAuthMethod: 'none',
  grantTypes: ['authorization_code'], responseTypes: ['code'], requirePKCE: true, disabled: false, createdAt: new Date(), updatedAt: new Date() });
db.oauthClientResource.push({ id: 'link', clientId, resourceId: origin + '/mcp', createdAt: new Date() });
let active = true;
const tool = 'core_project_read_v1';
route = remoteManagement(base, origin, callbacks, {
  resolve: async b => active && b.creatorId === owner.user.id && b.grantId === 'selected' && b.clientId === clientId ? 'selected' : null,
  list: async () => [{ name: tool, inputSchema: { type: 'object' } }],
  call: async () => ({ content: [], structuredContent: { status: 'ok',
    output: { status: 'ok', site: 'museum', digest: 'a'.repeat(64), base: 'b'.repeat(64) } } }),
}, undefined, undefined, async headers => {
  const found = await identity.api.getSession({ headers });
  return found ? { actor: found.user.id, id: found.session.id } : null;
});

// Stands in for the person's browser and Wiblet's approval page. The way back is a real local request.
async function approve(address, accept) {
  const page = new URL((await route(new Request(address, { headers: { cookie } }))).headers.get('location'), origin);
  assert.equal(page.pathname, '/mcp/consent');
  const decision = await route(new Request(origin + '/api/auth/oauth2/consent', { method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify({ oauth_query: page.search.slice(1), grantId: 'selected', accept }) }));
  const { url } = await decision.json();
  assert.equal(await new Promise((done, no) => request(url, { agent: false }, r => { r.resume(); done(r.statusCode); }).on('error', no).end()), 200);
}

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
  assert.equal((await run(['--profile', 'named', 'auth', 'status'])).active, false);
  assert.equal((await run(['--profile', 'named', 'auth', 'login', '--no-browser'], { accept: true })).active, true);
  await run(['--profile', 'named', 'auth', 'logout']);
  active = false;
  await run(as('whoami'), { code: 3 });
  active = true;
  await run(as('auth', 'logout'));
  assert.equal((await run(as('auth', 'status'))).active, false);
  await run(as('whoami'), { code: 3 });
  // Nothing secret was printed or left in the folder.
  const kept = readdirSync(home(), { recursive: true, withFileTypes: true }).filter(e => e.isFile())
    .map(e => readFileSync(join(e.parentPath, e.name), 'latin1'));
  assert.equal(issued.length, 2);
  for (const text of [...seen, ...kept]) assert.ok(!issued.some(token => !token || text.includes(token)));
  console.log('Passed: installed sign-in, reads, refusal, withdrawal and sign-out');
} finally {
  await run(['--profile', 'check', 'auth', 'logout']).catch(() => {});
  await run(['--profile', 'named', 'auth', 'logout']).catch(() => {});
  rmSync(home(), { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
  server.close();
  server.closeAllConnections();
}
