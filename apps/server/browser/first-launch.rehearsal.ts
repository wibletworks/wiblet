import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { freePort } from '../src/checkout.ts';
import type { Ask, State } from '../src/origin/state.ts';
import { madeKey, pressed, repository, sshServer, type Pressed } from '../test/git-kit.ts';

/**
 * Bringing in a site with Docker, from nothing, with images built beforehand: a private repository on an SSH server of this computer, a new site, and what
 * can go wrong with the three containers that do it. It asks as the screens do. Its Compose project and its projects folder are its own, and are gone afterwards.
 */
const root = fileURLToPath(new URL('../../../', import.meta.url)), work = mkdtempSync(join(tmpdir(), 'wiblet-first-docker-')), name = `wiblet-first-${process.pid}`, HOST = 'git.ninefold.test'; chmodSync(work, 0o755);
mkdirSync(join(work, 'projects')); cpSync(join(root, 'projects/gallery'), join(work, 'projects/gallery'), { recursive: true });
const [PORT, SITE_PORT, DEV_PORT, PRODUCTION_PORT] = await Promise.all([freePort(), freePort(), freePort(), freePort()]).then(all => all.map(String));
/** Of a command that failed only the end is kept: it becomes a message, and all of it can be a whole database. */
const run = (command: string, args: string[]) => new Promise<{ code: number; text: string }>(ok => { execFile(command, args, { cwd: work, env: { ...process.env, PWD: work, PORT, SITE_PORT, DEV_PORT, PRODUCTION_PORT, COMPOSE_PROFILES: '', WIBLET_GIT_NEARBY: HOST }, timeout: 120_000, maxBuffer: 2 ** 28 }, (error, out, err) => ok({ code: error ? Number(error.code) || 1 : 0, text: error ? (out + err).slice(-2000) : out + err })); });
writeFileSync(join(work, 'more.yaml'), `services:\n  fetch: { extra_hosts: ["${HOST}:host-gateway"] }\n`); cpSync(join(root, 'compose.yaml'), join(work, 'compose.yaml'));
const compose = (...args: string[]) => run('docker', ['compose', '-p', name, '-f', 'compose.yaml', '-f', 'more.yaml', ...args]), good = async (...args: string[]) => { const r = await compose(...args); assert.equal(r.code, 0, r.text); return r.text; }, wiblet = (...args: string[]) => compose('exec', '-T', 'wiblet', 'wiblet', ...args);
const box = (service: string) => `${name}-${service}-1`, docker = async (...args: string[]) => { const r = await run('docker', args); assert.equal(r.code, 0, r.text); return r.text; };
const repo = repository({ 'README.md': 'made up' }); cpSync(join(root, 'projects/gallery'), repo.work, { recursive: true }); repo.push();
const PASS = 'made up words for a key', own = madeKey(repo.dir, 'own', PASS), wrong = madeKey(repo.dir, 'wrong'); let allowed = [own.public]; const ssh = await sshServer(repo.dir, () => allowed, '0.0.0.0');
after(async () => { await compose('--profile', '*', 'down', '--volumes'); ssh.stop(); repo.done(); rmSync(work, { recursive: true, force: true }); });

const origin = `http://127.0.0.1:${PORT}`, ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }; let cookie = '';
const http = async (path: string, body?: object) => { const r = await fetch(origin + path, { method: body ? 'POST' : 'GET', headers: { origin, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, headers: r.headers, text: await r.text() }; };
let latest: State | null = null; const answers: string[] = [], ask = async (given?: Ask | Pressed): Promise<State> => { let s: State | null = null, what: Ask | undefined = given && pressed(given, latest); do { if (answers.length) await delay(what ? 0 : 200); const r = await http('/api/source', what); what = undefined; assert.equal(r.status, 200, r.text); answers.push(r.text); s = JSON.parse(r.text) as State; } while (s.busy); return latest = s; };
const healthy = async () => { for (let i = 0; i < 160; i++) { if (/^healthy/.test(await docker('inspect', box('wiblet'), '--format', '{{.State.Health.Status}}'))) return; await delay(500); } assert.fail((await compose('logs', '--tail', '20')).text); };
const address = `ssh://${ssh.user}@${HOST}:${ssh.port}${repo.bare}`;

const claimed = async () => { cookie = ''; latest = null; const up = await compose('up', '-d', '--pull', 'never'); assert.equal(up.code, 0, up.text); await healthy();
  assert.equal((await http('/api/claim', { code: /^\S+/.exec((await wiblet('claim')).text)![0], ...ada })).status, 201); cookie = (await http('/api/auth/sign-in/email', { email: ada.email, password: ada.password })).headers.get('set-cookie')!.split(';')[0]!; };

test('from nothing: a private repository with a key of one’s own, then skipped for a new site in a folder of theirs', { timeout: 240_000 }, async () => {
  await claimed(); let s = await ask(); assert.deepEqual(s.ways, ['new', 'git', 'folder', 'example']);
  s = await ask({ do: 'connect', address: `ssh://x@${(await docker('network', 'inspect', `${name}_outside`, '--format', '{{(index .IPAM.Config 0).Gateway}}')).trim()}:${ssh.port}/x` }); assert.equal(s.trouble?.code, 'inside');
  s = await ask({ do: 'connect', address }); assert.equal(s.trouble?.code, 'unknown-server'); assert.deepEqual(s.repository!.fingerprints!.map(f => f.sha256), [ssh.fingerprint]);
  s = await ask({ do: 'trust', server: s.repository!.server, fingerprints: [ssh.fingerprint] }); assert.equal(s.trouble?.code, 'needs-key');
  assert.equal((await ask({ do: 'add-key', name: 'Wrong', key: wrong.private, passphrase: '' })).trouble?.code, 'refused-key'); assert.equal((await ask({ do: 'add-key', name: 'Mine', key: own.private, passphrase: 'no' })).trouble?.code, 'bad-passphrase');
  s = await ask({ do: 'add-key', name: 'Mine', key: own.private, passphrase: PASS }); assert.equal(s.trouble, undefined); s = await ask({ do: 'fetch', branch: 'main' }); assert.equal(s.found?.name, 'Ninefold Yard');
  await ask({ do: 'back' }); s = await ask({ do: 'new', name: 'Side Room' }); assert.equal(s.trouble, undefined); assert.equal(s.folder!.path, `${work}/projects/side-room`);
  const at = join(work, 'projects/side-room'), mine = statSync(join(work, 'projects')).uid; assert.equal(statSync(at).uid, mine, 'it belongs to whoever the projects folder does'); assert.equal(statSync(join(at, '.git/HEAD')).uid, mine);
  assert.equal(execFileSync('git', ['-c', `safe.directory=${at}`, 'log', '--format=%an'], { cwd: at, encoding: 'utf8' }), 'Wiblet\n'); s = await ask({ do: 'look' }); assert.equal(s.found?.name, 'Side Room'); assert.match(s.found!.first, /<html/); assert.equal((await ask()).site, null);
});

test('with a key made here it comes in, and each thing that can stop says so and leaves the rest', { timeout: 240_000 }, async () => {
  await ask({ do: 'connect', address }); let s = await ask({ do: 'make-key', name: 'Made' }); const made = s.keys.find(k => k.name === 'Made')!; assert.equal((await ask({ do: 'use-key', id: made.id })).trouble?.code, 'refused-key');
  allowed = [made.public]; ssh.letIn(); assert.equal((await ask({ do: 'use-key', id: made.id })).trouble, undefined); s = await ask({ do: 'fetch', branch: 'main' });
  // The program that asks is killed in the middle. Everything it was told is still there.
  const half = http('/api/source', { do: 'look' }).catch(() => {}); await delay(300); await docker('kill', box('wiblet')); await half; await docker('start', box('wiblet')); for (let i = 0; i < 100; i++) { if (await fetch(`${origin}/api/setup`).catch(() => null)) break; await delay(300); }
  s = await ask(); assert.deepEqual([s.busy, s.site, s.repository?.branch, s.found], [undefined, null, 'main', undefined]); s = await ask({ do: 'look' }); assert.equal(s.found?.name, 'Ninefold Yard');
  for (const service of ['fetch', 'keys']) { await docker('stop', '-t', '1', box(service)); s = await ask({ do: 'look' }); assert.equal(s.trouble?.code, 'unavailable', service); await docker('start', box(service)); }
  for (let i = 0; i < 40 && (s = await ask({ do: 'look' })).trouble?.code === 'unavailable'; i++) await delay(250); assert.equal(s.trouble, undefined, 'it answers again');
  await docker('network', 'disconnect', `${name}_outside`, box('fetch')); assert.equal((await ask({ do: 'look' })).trouble?.code, 'unreachable'); await docker('network', 'connect', `${name}_outside`, box('fetch')); await delay(1000);
  chmodSync(join(work, 'projects'), 0o555); const shut = await wiblet('new', 'Shut Room'); chmodSync(join(work, 'projects'), 0o755); if (process.getuid?.() !== 0) assert.match(shut.text, /can’t write in the projects folder/); assert.ok(!readdirSync(join(work, 'projects')).some(f => f.startsWith('.new-')));
  s = await ask({ do: 'look' }); s = await ask({ do: 'bring-in', mark: s.found!.mark }); assert.equal(s.trouble, undefined); assert.deepEqual(s.site, { name: 'Ninefold Yard' }); assert.match((await wiblet('pull')).text, /is here already/); assert.match((await wiblet('keys')).text, /Made, in use/);
});

test('no key or passphrase is anywhere, and each container has only what it needs', { timeout: 120_000 }, async () => {
  const lines = [own, wrong].flatMap(k => k.private.split('\n').slice(2, -2)), never = [...lines, PASS]; assert.ok(never.length > 4);
  const shown = [answers.join(), await good('logs'), await good('exec', '-T', 'db', 'pg_dumpall', '-U', 'postgres'), await docker('inspect', ...['wiblet', 'fetch', 'keys', 'make'].map(box))];
  // The databases are stopped meanwhile, and what asks them: a file of theirs can go between being found and being read.
  await good('stop', 'wiblet', 'live', 'keeper', 'db', 'bridge-db');
  for (const v of (await docker('volume', 'ls', '-q', '--filter', `label=com.docker.compose.project=${name}`)).trim().split('\n')) shown.push(await docker('run', '--rm', '-v', `${v}:/v:ro`, '--network', 'none', '--user', '0', '--entrypoint', 'sh', `${process.env.WIBLET_IMAGE_PREFIX || 'wiblet-local'}-app`, '-c', 'cat $(find /v -type f) /dev/null'));
  await good('up', '-d', '--pull', 'never'); await healthy();
  assert.ok(shown.some(s => s.includes('sealed'))); for (const s of shown) for (const x of never) assert.ok(!s.includes(x), 'a private half or a passphrase');
  const is = async (service: string) => { const [c] = JSON.parse(await docker('inspect', box(service))); return { net: c.HostConfig.NetworkMode, add: (c.HostConfig.CapAdd ?? []).map((x: string) => x.replace('CAP_', '')).sort(), shut: c.HostConfig.ReadonlyRootfs, writes: c.Mounts.filter((m: any) => m.RW).map((m: any) => m.Destination).sort(), ports: Object.keys(c.HostConfig.PortBindings ?? {}) }; };
  assert.deepEqual(await is('fetch'), { net: `${name}_outside`, add: [], shut: true, writes: ['/var/lib/wiblet-ask/fetch'], ports: [] });
  assert.deepEqual(await is('keys'), { net: 'none', add: [], shut: true, writes: ['/var/lib/wiblet-agents', '/var/lib/wiblet-ask/keys', '/var/lib/wiblet-keys'], ports: [] });
  assert.deepEqual(await is('make'), { net: 'none', add: ['SETGID', 'SETUID'], shut: true, writes: ['/app/projects', '/var/lib/wiblet-ask/make'], ports: [] }); assert.ok(!(await is('wiblet')).writes.includes('/app/projects'));
  // Its secrets are gone, as after only the database was put back.
  await docker('exec', box('keys'), 'sh', '-c', 'rm /var/lib/wiblet-keys/*'); const s = await ask({ do: 'look' }); assert.equal(s.trouble?.code, 'lost-key'); assert.ok(s.keys.find(k => k.name === 'Made')!.lost);
});

test('without the internet a new site is made, checked and brought in, though its package.json names an address', { timeout: 120_000 }, async () => {
  await good('down', '--volumes'); await claimed(); await docker('rm', '-f', box('fetch'), box('keys')); // `fetch` is the only one with a way out.
  for (const service of ['wiblet', 'make']) assert.equal((await good('exec', '-T', service, 'node', '-e', `require('net').connect(443, '1.1.1.1').on('connect', () => console.log('out')).on('error', () => console.log('shut')); setTimeout(() => { console.log('shut'); process.exit(); }, 2000)`)).trim().split('\n')[0], 'shut', service);
  let s = await ask({ do: 'new', name: 'Attic' }); assert.equal(s.trouble, undefined); const at = join(work, 'projects/attic'); assert.match(readFileSync(join(at, 'package.json'), 'utf8'), /"wiblet": "https:/); assert.ok(!existsSync(join(at, 'node_modules')));
  assert.match((await wiblet('check', 'projects/attic')).text, /Attic/); s = await ask({ do: 'look' }); assert.deepEqual([s.trouble, s.faults, s.found?.name], [undefined, undefined, 'Attic']);
  s = await ask({ do: 'bring-in', mark: s.found!.mark }); assert.deepEqual([s.trouble, s.site], [undefined, { name: 'Attic' }]); assert.match((await wiblet('pull')).text, /is here already/);
});

test('the way with Docker in docs/agents.md, with nothing but its commands: from a new site to one that may be published', { timeout: 240_000 }, async () => {
  await good('down', '--volumes'); await claimed(); const said = async (...args: string[]) => { const r = await wiblet(...args); assert.equal(r.code, 0, r.text); return r.text; };
  assert.match(await said('new', 'Point Light'), /projects\/point-light is there now/); assert.ok(existsSync(join(work, 'projects/point-light/AGENTS.md')));
  // Without an installation, as an agent does after each change.
  assert.match(await good('run', '--rm', '--no-deps', '-T', 'preview', 'wiblet', 'check', 'projects/point-light'), /Point Light is sound/);
  const line = /docker compose exec wiblet wiblet pull (\w+)\s*$/.exec(await said('pull')); assert.ok(line, 'it ends with the line that brings it in');
  assert.match(await said('pull', line[1]!), /“Point Light” is in/); assert.match(await said('pull'), /is here already/);
  assert.match(await said('publishing'), new RegExp(`http://127.0.0.1:${SITE_PORT}/`)); assert.equal((await fetch(`http://127.0.0.1:${SITE_PORT}/`)).status, 404, 'the test site runs, and waits for someone to publish');
});
