import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { nameOf, newClaimCode } from '../src/installation.ts';
import { originCommands } from '../src/origin/commands.ts';
import { origins } from '../src/origin/origin.ts';
import type { State } from '../src/origin/state.ts';
import { madeKey, repository, sshServer } from './git-kit.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// The first launch as a browser and a terminal ask for it.

const gallery = fileURLToPath(new URL('../../../projects/gallery', import.meta.url)), dir = mkdtempSync(join(tmpdir(), 'wiblet-origin-start-')), entry = join(dir, 'main.ts'); writeFileSync(entry, '//');
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
let on: Running, owner: string, here: Parameters<typeof origins>[0], repo: ReturnType<typeof repository>, ssh: Awaited<ReturnType<typeof sshServer>>, own: ReturnType<typeof madeKey>, it: ReturnType<typeof origins>;
before(async () => {
  const state = await bare(), projects = join(dir, 'projects'); mkdirSync(projects); cpSync(gallery, join(projects, 'gallery'), { recursive: true });
  repo = repository({ 'README.md': 'x' }); cpSync(gallery, repo.work, { recursive: true }); repo.push(); own = madeKey(repo.dir, 'own'); ssh = await sshServer(repo.dir, () => [own.public]);
  here = { installation: nameOf(state), database: state.database, dir: join(dir, 'private'), builds: join(dir, 'builds'), projects, place: '/home/ada/wiblet', env: { WIBLET_SECRETS: join(dir, 'secrets'), WIBLET_AGENTS: join(dir, 'agents'), WIBLET_PROJECTS: projects, WIBLET_GIT_NEARBY: 'localhost' } };
  it = origins(here); on = await run(state, entry, { origins: it });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201); owner = await on.signIn(ada);
});
after(async () => { await it?.end(); await on?.stop(); ssh?.stop(); repo?.done(); stopDatabase(); rmSync(dir, { recursive: true, force: true }); });
const asked = async (body?: object, cookie: string | undefined = owner) => { const r = await on.http(body ? 'POST' : 'GET', '/api/source', { cookie, ...(body ? { body } : {}) }); return { status: r.status, state: r.json as State, text: r.text }; };
/** As a screen does: until nothing is under way. */
const settled = async (body: object) => { let r = await asked(body); for (let n = 0; r.state.busy && n < 120; n++) { await new Promise(ok => setTimeout(ok, 100)); r = await asked(); } return r.state; };
/** A command, with what it printed. `fed` is piped in. */
async function typed(name: string, ...words: string[]): Promise<string> {
  const said: string[] = [], log = console.log; console.log = (...all: unknown[]) => { said.push(all.join(' ')); };
  try { await originCommands({ here: async () => here, tool: 'wiblet', quoted: w => /^[\w./:@-]+$/.test(w) ? w : `'${w}'` })[name]!.run(...words); } catch (error) { said.push((error as Error).message); } finally { console.log = log; }
  return said.join('\n');
}

test('a browser needs a session, an owner, and the password again after ten minutes', async () => {
  assert.equal((await asked(undefined, '')).status, 401); assert.equal((await asked({ do: 'example' }, '')).status, 401); assert.equal((await asked({ do: 'anything' })).status, 400); assert.equal((await asked({ do: 'connect' })).status, 400);
  assert.equal((await on.http('POST', '/api/source', { cookie: owner, origin: 'http://elsewhere.test', body: { do: 'example' } })).status, 403);
  let s = (await asked()).state; assert.equal(s.site, null); assert.deepEqual(s.ways, ['new', 'git', 'folder', 'example']);
  await on.admin.query(`UPDATE identity.session SET "createdAt" = clock_timestamp() - interval '1 hour'`);
  s = (await asked({ do: 'connect', address: 'git@github.com:a/b.git' })).state; assert.equal(s.trouble?.code, 'ask-password'); assert.equal(s.repository, undefined);
  for (const what of [{ do: 'trust', server: 'x', fingerprints: [] }, { do: 'make-key', address: 'x', name: 'x' }, { do: 'add-key', address: 'x', name: 'x', key: 'x', passphrase: '' }, { do: 'bring-in', mark: 'x' }]) assert.equal((await asked(what)).state.trouble?.code, 'ask-password', what.do);
  s = (await asked({ do: 'password', password: 'wrong' })).state; assert.equal(s.trouble?.code, 'password'); for (let n = 0; n < 5; n++) s = (await asked({ do: 'password', password: 'wrong' })).state; assert.match(s.trouble!.fix!, /five minutes/);
  s = (await asked({ do: 'password', password: ada.password })).state; assert.equal(s.trouble?.code, 'password', 'also the right one waits');
  const again = await on.signIn(ada); owner = again; s = (await asked({ do: 'example' })).state; assert.notEqual(s.trouble?.code, 'ask-password');
  await settled({ do: 'look' }); await settled({ do: 'back' });
});

test('what a terminal begins, a browser goes on with, and no private half is in an answer', async () => {
  const address = `ssh://${ssh.user}@localhost:${ssh.port}${repo.bare}`; assert.match(await typed('pull'), /Nothing is chosen yet/); assert.match(await typed('keys'), /no keys/);
  let said = await typed('connect', address); const print = new RegExp(`trust (localhost:${ssh.port}) (\\S+)`).exec(said)!; assert.ok(print, said); assert.equal(print[2], '<fingerprint>', 'what a server shows isn’t handed over as the answer'); assert.match(said, new RegExp(`SHA256:${ssh.fingerprint.replace(/[+/]/g, '\\$&')}`));
  assert.match(await typed('trust', print[1]!, 'A'.repeat(43)), /isn’t what/); said = await typed('trust', print[1]!, `SHA256:${ssh.fingerprint}`); assert.match(said, /is trusted from now on/); assert.match(said, /keys add <name>/);
  let s = (await asked()).state; assert.equal(s.repository!.server, print[1]); assert.equal(s.servers.length, 1);
  const secret = readFileSync(own.file, 'utf8'); s = await settled({ do: 'connect', address }); assert.equal(s.trouble?.code, 'needs-key'); s = await settled({ do: 'add-key', address: s.repository!.address, name: 'Mine', key: secret, passphrase: '' }); assert.equal(s.trouble, undefined); assert.deepEqual(s.repository!.branches, ['main']);
  const all = await asked(); for (const line of secret.split('\n').slice(1, -2)) assert.ok(!all.text.includes(line));
  assert.match(await typed('keys'), /Mine, in use/); said = await typed('pull'); const mark = /pull ([0-9a-f]{48})/.exec(said)!; assert.ok(mark, said); assert.match(said, /only bring in a site that you trust/);
  assert.match(await typed('pull', '0'.repeat(12)), /isn’t for what is there now/); assert.match(await typed('pull', mark[1]!), /“Ninefold Yard” is in\. Nothing is published/); s = (await asked()).state; assert.deepEqual(s.site, { name: 'Ninefold Yard' });
  assert.match(await typed('pull'), /is here already/); assert.match(await typed('connect'), /comes from ssh:/); assert.match(await typed('keys', 'remove', 'Mine'), /comes in with this key/);
  assert.match(await typed('new', 'Side Room'), /projects\/side-room is there now/); assert.match(await typed('new', 'Side Room'), /Nothing was made/); process.exitCode = 0;
});

test('an agent that was let in gets nothing here, with its token or as a session', async () => {
  const r = await on.http('POST', '/api/agents', { cookie: owner, body: { client: 'Example agent', reach: { whole: true, saves: true, adds: true, private: true }, hours: 24 } }); assert.equal(r.status, 201, r.text); const { token } = r.json as { token: string }, authorization = `Bearer ${token}`; assert.ok(token);
  assert.equal((await on.http('POST', '/api/agent/site', { origin: null, authorization, body: {} })).status, 200, 'it works where it should');
  for (const more of [{ authorization }, { cookie: `better-auth.session_token=${token}` }]) for (const body of [undefined, { do: 'look' }, { do: 'back' }]) { const { status, text } = await on.http(body ? 'POST' : 'GET', '/api/source', { ...more, ...(body ? { body } : {}) }); assert.ok([401, 403].includes(status), `${status}`); assert.ok(!text.includes('yard')); }
  const seen = (await on.http('POST', '/api/agent/site', { origin: null, authorization, body: {} })).text; assert.ok(!seen.includes('localhost:') && !seen.includes('Mine'), 'nor where the site comes from');
});
