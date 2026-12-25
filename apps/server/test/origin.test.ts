import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { importSite } from '../src/import.ts';
import { newClaimCode, nameOf, type Installation } from '../src/installation.ts';
import { origins, type Origins, type Who } from '../src/origin/origin.ts';
import type { Ask, State } from '../src/origin/state.ts';
import { git, madeKey, put, repository, sshServer, webServer } from './git-kit.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// Where a site comes from, from the first choice to the site in the database, with a made-up private repository on this computer.

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url)), gallery = here('../../../projects/gallery'), dir = mkdtempSync(join(tmpdir(), 'wiblet-origin-')), entry = join(dir, 'main.ts');
writeFileSync(entry, '//');
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
let n = 0; const ends: (() => Promise<unknown> | void)[] = [];
/** An installation that Ada owns, with a projects folder and secrets of its own. */
async function world(more: { projects?: string } = {}) {
  const at = join(dir, `w${++n}`), projects = more.projects ?? join(at, 'projects'); mkdirSync(projects, { recursive: true }); cpSync(gallery, join(projects, 'gallery'), { recursive: true });
  const state: Installation = await bare(), on: Running = await run(state, entry); ends.push(() => on.stop());
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  const owner = (await on.admin.query('SELECT owner FROM installation.installation')).rows[0].owner as string;
  const env = { WIBLET_SECRETS: join(at, 'secrets'), WIBLET_AGENTS: join(at, 'agents'), WIBLET_PROJECTS: projects, WIBLET_GIT_NEARBY: 'localhost', ...(ca ? { WIBLET_GIT_CA: ca } : {}) };
  const open = () => { const o = origins({ installation: nameOf(state), database: state.database, dir: join(at, 'private'), builds: join(at, 'builds'), projects, place: '/Users/ada/wiblet', env }); ends.push(() => o.end()); return o; };
  const it = open(), me: Who = { actor: owner, sure: true };
  return { at, projects, state, on, owner, it, me, open, env, ask: (what: Ask, who: Who = me) => it.ask(what, who, Infinity) as Promise<State> };
}
let repo: ReturnType<typeof repository>, ssh: Awaited<ReturnType<typeof sshServer>>, web: Awaited<ReturnType<typeof webServer>>, ca = '', allowed: string[] = [];
const address = () => `ssh://${ssh.user}@localhost:${ssh.port}${repo.bare}`;
before(async () => {
  repo = repository({ 'README.md': 'made up' }); cpSync(gallery, repo.work, { recursive: true });
  const m = JSON.parse(readFileSync(join(repo.work, 'wiblet.json'), 'utf8')); writeFileSync(join(repo.work, 'wiblet.json'), JSON.stringify({ ...m, id: 'ninefold-yard', name: 'Ninefold Yard' }, null, 2)); repo.push();
  ssh = await sshServer(repo.dir, () => allowed); web = await webServer(repo.dir); ca = web.ca;
});
after(async () => { for (const end of ends.reverse()) await end(); ssh?.stop(); web?.stop(); repo?.done(); stopDatabase(); rmSync(dir, { recursive: true, force: true }); });
const left = (at: string) => { try { return readdirSync(join(at, 'private', 'incoming')); } catch { return []; } };

test('a new site gets a folder, an ID and a repository of its own, and comes in', async () => {
  const w = await world(); let s = (await w.it.read(w.me))!;
  assert.deepEqual([s.site, s.ways, s.projects, s.keys, s.way], [null, ['new', 'git', 'folder', 'example'], [], [], undefined]);
  assert.equal((await w.ask({ do: 'new', name: ' ' })).trouble?.code, 'name');
  s = await w.ask({ do: 'new', name: 'Møller & Søn' }); assert.equal(s.trouble, undefined); assert.equal(s.way, 'new'); assert.equal(s.folder?.made, true); const folder = s.folder.path.split('/').at(-1)!; assert.equal(s.folder.path, `/Users/ada/wiblet/projects/${folder}`);
  const at = join(w.projects, folder), m = JSON.parse(readFileSync(join(at, 'wiblet.json'), 'utf8')); assert.equal(m.name, 'Møller & Søn'); assert.match(m.id, /^[a-z][a-z0-9-]+$/);
  const log = execFileSync('git', ['log', '--format=%an|%ae|%s'], { cwd: at, encoding: 'utf8' }).trim().split('\n'); assert.deepEqual(log, ['Wiblet|wiblet@localhost|Start from Wiblet’s empty site']); assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: at, encoding: 'utf8' }), '');
  assert.equal(execFileSync('git', ['remote'], { cwd: at, encoding: 'utf8' }), '');
  assert.equal((await w.ask({ do: 'new', name: 'Møller & Søn' })).trouble?.code, 'taken');
  s = await w.ask({ do: 'look' }); assert.equal(s.faults, undefined); assert.equal(s.found?.name, 'Møller & Søn'); assert.match(s.found!.first, /<html/); assert.deepEqual(s.found!.left, []);
  // Someone writes in the folder after it was shown.
  const file = join(at, 'wiblet.json'), was = readFileSync(file, 'utf8'); writeFileSync(file, was.replace('Møller & Søn', 'Other')); assert.equal((await w.ask({ do: 'bring-in', mark: s.found!.mark })).trouble?.code, 'changed'); writeFileSync(file, was);
  s = await w.ask({ do: 'look' }); s = await w.ask({ do: 'bring-in', mark: s.found!.mark }); assert.equal(s.trouble, undefined); assert.deepEqual(s.site, { name: 'Møller & Søn' });
  assert.equal((await w.ask({ do: 'example' })).trouble?.code, 'closed'); assert.equal((await w.ask({ do: 'new', name: 'More' })).trouble?.code, 'closed'); assert.ok(!existsSync(join(w.projects, 'more')));
});

test('only an owner is answered, and what reaches elsewhere asks for the password', async () => {
  const w = await world();
  assert.equal(await w.it.read({ actor: 'someone', sure: true }), null); assert.equal(await w.it.ask({ do: 'example' }, { actor: 'someone', sure: true }), null);
  const s = (await w.it.ask({ do: 'connect', address: address() }, { actor: w.owner, sure: false }))!; assert.equal(s.trouble?.code, 'ask-password'); assert.equal(s.repository, undefined); assert.equal(s.way, undefined);
  for (const login of ['authority', 'identity', 'server']) { const has = await w.on.admin.query(`SELECT r.rolname FROM pg_roles r WHERE r.rolname NOT LIKE 'pg\\_%' AND NOT r.rolsuper AND (has_table_privilege(r.oid, 'installation.git_keys', 'SELECT') OR has_table_privilege(r.oid, 'installation.origin', 'SELECT,UPDATE'))`); assert.deepEqual(has.rows, [], login); }
});

test('a private repository: the server, a key made here, and the site', async () => {
  allowed = []; ssh.letIn(); const w = await world(); let s = await w.ask({ do: 'connect', address: 'https://kit:made-up-secret@localhost/a/b' }); assert.equal(s.trouble?.code, 'address'); assert.ok(!JSON.stringify(s).includes('made-up-secret'));
  s = await w.ask({ do: 'connect', address: address() }); assert.equal(s.trouble?.code, 'unknown-server'); assert.deepEqual(s.repository!.fingerprints!.map(f => f.sha256), [ssh.fingerprint]);
  assert.equal((await w.ask({ do: 'trust', server: s.repository!.server, fingerprints: ['A'.repeat(43)] })).trouble?.code, 'changed'); assert.deepEqual((await w.it.read(w.me))!.servers, []);
  s = await w.ask({ do: 'trust', server: s.repository!.server, fingerprints: [ssh.fingerprint] }); assert.equal(s.trouble?.code, 'needs-key'); assert.equal(s.servers[0]!.by, 'Ada Example'); assert.equal(s.repository!.fingerprints, undefined);
  s = await w.ask({ do: 'make-key', name: 'Yard' }); assert.equal(s.trouble?.code, 'needs-key'); assert.equal(s.keys.length, 1); const k = s.keys[0]!; assert.match(k.public, /^ssh-ed25519 \S+ wiblet$/); assert.deepEqual([k.made, k.used, k.lastUsed, k.lost], [true, true, undefined, undefined]);
  assert.equal((await w.ask({ do: 'use-key', id: k.id })).trouble?.code, 'refused-key');
  allowed = [k.public]; ssh.letIn(); s = await w.ask({ do: 'use-key', id: k.id }); assert.equal(s.trouble, undefined); assert.deepEqual(s.repository!.branches, ['main']); assert.ok(s.keys[0]!.lastUsed);
  s = await w.ask({ do: 'fetch', branch: 'main' }); assert.equal(s.trouble, undefined); assert.equal(s.found?.name, 'Ninefold Yard'); assert.match(s.found!.commit!.id, /^[0-9a-f]{40}$/); assert.equal(left(w.at).length, 1);
  // Closed and opened again: it carries on, and what was found is looked for again.
  const later = w.open(); s = (await later.read(w.me))!; assert.equal(s.way, 'git'); assert.equal(s.repository!.branch, 'main'); assert.equal(s.found, undefined); s = (await later.ask({ do: 'look' }, w.me, Infinity))!; assert.equal(s.found?.name, 'Ninefold Yard'); await later.end();
  s = await w.ask({ do: 'bring-in', mark: s.found!.mark }); assert.equal(s.trouble, undefined); assert.deepEqual(s.site, { name: 'Ninefold Yard' }); assert.deepEqual(left(w.at), []);
  assert.equal((await w.ask({ do: 'remove-key', id: k.id })).trouble?.code, 'taken'); assert.equal((await w.it.read(w.me))!.keys.length, 1);
  // A newer commit is a plan first, and nothing is published.
  s = await w.ask({ do: 'look' }); assert.equal(s.found?.plan, ''); assert.equal(s.found.mark, '');
  const file = join(repo.work, 'wiblet.json'), was = readFileSync(file, 'utf8'); writeFileSync(file, was.replace('Ninefold Yard', 'Ninefold Yard Two')); repo.push();
  s = await w.ask({ do: 'look' }); assert.ok(s.found!.plan); assert.ok(s.found!.mark); assert.equal((await w.ask({ do: 'bring-in', mark: 'other' })).trouble?.code, 'changed'); s = await w.ask({ do: 'bring-in', mark: s.found!.mark }); assert.equal(s.trouble, undefined); assert.equal(s.site!.name, 'Ninefold Yard Two');
  writeFileSync(file, was); repo.push(); assert.equal((await w.on.admin.query('SELECT count(*)::int AS n FROM installation.sites')).rows[0].n, 1);
  // No private half anywhere in the database, and the secret is what opens it.
  const stored = (await w.on.admin.query('SELECT * FROM installation.git_keys')).rows; assert.ok(!/PRIVATE KEY(?!.*ENCRYPTED)/.test(JSON.stringify(stored)) || /b3BlbnNzaC1rZXktdjEAAAAACmFlczI1Ni/.test(JSON.stringify(stored)));
  rmSync(w.env.WIBLET_SECRETS, { recursive: true }); s = await w.ask({ do: 'look' }); assert.equal(s.trouble?.code, 'lost-key'); assert.equal(s.keys[0]!.lost, true);
});

test('a key of one’s own that has access already, with a passphrase, and one that hasn’t', async () => {
  const w = await world(), own = madeKey(repo.dir, 'own', 'made up passphrase'), other = madeKey(repo.dir, 'other'); allowed = [own.public]; ssh.letIn();
  let s = await w.ask({ do: 'connect', address: address() }); await w.ask({ do: 'trust', server: s.repository!.server, fingerprints: [ssh.fingerprint] });
  const secret = readFileSync(own.file, 'utf8'); s = await w.ask({ do: 'add-key', name: 'Mine', key: secret, passphrase: 'wrong' }); assert.equal(s.trouble?.code, 'bad-passphrase'); assert.equal(s.keys.length, 0);
  assert.equal((await w.ask({ do: 'add-key', name: 'Mine', key: 'nothing', passphrase: '' })).trouble?.code, 'bad-key'); assert.equal((await w.ask({ do: 'add-key', name: 'Mine', key: own.public, passphrase: '' })).trouble?.code, 'bad-key');
  s = await w.ask({ do: 'add-key', name: 'Other', key: readFileSync(other.file, 'utf8'), passphrase: '' }); assert.equal(s.trouble?.code, 'refused-key'); assert.equal(s.keys.length, 1);
  s = await w.ask({ do: 'add-key', name: 'Mine', key: secret, passphrase: 'made up passphrase' }); assert.equal(s.trouble, undefined); assert.deepEqual(s.repository!.branches, ['main']); assert.equal(s.keys.find(k => k.used)!.name, 'Mine');
  const all = JSON.stringify([s, (await w.on.admin.query('SELECT * FROM installation.git_keys')).rows]); for (const never of [secret.split('\n')[1]!.slice(-30), secret.split('\n')[3]!, 'made up passphrase']) assert.ok(!all.includes(never));
  // Another repository of the same server gets a key only when someone picks one, and another server none.
  const mine = s.keys.find(k => k.used)!.id; s = await w.ask({ do: 'connect', address: `ssh://${ssh.user}@localhost:${ssh.port}${repo.dir}/nothing.git` }); assert.equal(s.trouble?.code, 'needs-key', 'a key isn’t tried on another repository by itself'); assert.ok(!s.keys.some(k => k.used)); s = await w.ask({ do: 'use-key', id: mine }); assert.equal(s.trouble?.code, 'no-access');
  s = await w.ask({ do: 'connect', address: address() }); assert.equal(s.repository!.key, undefined); await w.ask({ do: 'use-key', id: mine }); s = await w.ask({ do: 'connect', address: address() }); assert.equal(s.repository!.key, mine, 'the same repository keeps its key'); assert.equal(s.trouble, undefined);
  s = await w.ask({ do: 'connect', address: `https://localhost:${web.port}/yard.git` }); assert.equal(s.trouble, undefined); assert.equal(s.repository!.key, undefined); assert.deepEqual(s.repository!.branches, ['main']);
  const gone = s.keys.find(k => k.name === 'Other')!; s = await w.ask({ do: 'remove-key', id: gone.id }); assert.deepEqual(s.keys.map(k => k.name), ['Mine']);
  s = await w.ask({ do: 'back' }); assert.equal(s.way, undefined); assert.equal(s.keys.length, 1);
});

test('skipping Git after a key was added starts a new site, and nothing of the repository comes along', async () => {
  const w = await world(), own = madeKey(repo.dir, 'skip'); allowed = [own.public]; ssh.letIn();
  const s0 = await w.ask({ do: 'connect', address: address() }); await w.ask({ do: 'trust', server: s0.repository!.server, fingerprints: [ssh.fingerprint] }); await w.ask({ do: 'add-key', name: 'Mine', key: readFileSync(own.file, 'utf8'), passphrase: '' }); await w.ask({ do: 'fetch', branch: 'main' }); assert.equal(left(w.at).length, 1);
  let s = await w.ask({ do: 'back' }); assert.deepEqual([s.found, s.trouble, left(w.at)], [undefined, undefined, []]); s = await w.ask({ do: 'new', name: 'Plain' }); s = await w.ask({ do: 'look' }); s = await w.ask({ do: 'bring-in', mark: s.found!.mark }); assert.deepEqual(s.site, { name: 'Plain' });
  assert.equal(execFileSync('git', ['remote'], { cwd: join(w.projects, 'plain'), encoding: 'utf8' }), ''); assert.ok(!existsSync(join(w.projects, 'plain', 'README.md')) || !readFileSync(join(w.projects, 'plain', 'README.md'), 'utf8').includes('made up'));
});

test('what goes wrong is said, and nothing is left behind', async () => {
  const w = await world(); let s = await w.ask({ do: 'connect', address: 'https://localhost:1/a/b.git' }); assert.equal(s.trouble?.code, 'unreachable');
  s = await w.ask({ do: 'connect', address: `https://localhost:${web.port}/none.git` }); assert.equal(s.trouble?.code, 'no-access');
  // A repository with faults: they are named by their files in it.
  const bad = repository({ 'site/wiblet.json': '{"format": 1, "id": "x-y", "name": "X", "nothing": true}', 'plain.txt': 'x', 'note': { link: '/etc/passwd' } }), server = await webServer(bad.dir); ends.push(() => { server.stop(); bad.done(); });
  const v = await (async () => { ca = server.ca; const x = await world(); ca = web.ca; return x; })();
  s = await v.ask({ do: 'connect', address: `https://localhost:${server.port}/yard.git` }); s = await v.ask({ do: 'fetch', branch: 'main' }); assert.equal(s.trouble, undefined); assert.ok(s.faults!.length); assert.ok(s.faults!.every(f => !f.file.startsWith('/') && !`${f.says}${f.fix}`.includes(dir)), JSON.stringify(s.faults)); assert.equal(s.repository!.folder, 'site');
  assert.equal((await v.ask({ do: 'bring-in', mark: '' })).trouble?.code, 'changed'); assert.equal((await v.ask({ do: 'fetch', branch: '../x' })).trouble?.code, 'changed'); assert.equal((await v.ask({ do: 'fetch', branch: 'gone' })).trouble?.code, 'no-branch');
  // Two at once, and a stop half-way.
  s = (await v.it.ask({ do: 'fetch', branch: 'main' }, v.me, 0))!; assert.equal(s.busy !== undefined || s.faults !== undefined, true); const second = (await v.it.ask({ do: 'look' }, v.me, 0))!; assert.equal(second.trouble?.code, 'busy');
  s = await v.ask({ do: 'back' }); assert.deepEqual([s.busy, s.trouble, s.way, left(v.at)], [undefined, undefined, undefined, []]);
  await w.ask({ do: 'folder', folder: '../..' }).then(x => assert.equal(x.trouble?.code, 'changed')); put(w.projects, { 'mine/wiblet.json': '{"name":"Mine"}', 'away': { link: '/etc' } }); assert.deepEqual((await w.it.read(w.me))!.projects, [{ folder: 'mine', name: 'Mine' }]);
  void git; void importSite;
});

test('a repository that doesn’t fit is told apart, and nothing of it comes in', async () => {
  const site = (more: (m: { [k: string]: unknown }) => void = () => {}, files: { [name: string]: string } = {}, at = '') => { const r = repository({ [`${at}wiblet.json`]: '{}' }), to = join(r.work, at); cpSync(gallery, to, { recursive: true }); const m = JSON.parse(readFileSync(join(gallery, 'wiblet.json'), 'utf8')); more(m); writeFileSync(join(to, 'wiblet.json'), JSON.stringify(m, null, 2)); put(to, files); r.push(); return r; };
  const code = readFileSync(join(gallery, 'template/site.ts'), 'utf8');
  const all = {
    next: repository({ 'next.config.js': '', 'app/page.tsx': '' }), other: repository({ 'README.md': 'x' }), empty: repository({ x: 'x' }), deep: site(() => {}, {}, 'sites/yard/'), npm: site(() => {}, { 'template/site.ts': `import _ from 'lodash';\nvoid _;\n${code}` }),
    node: site(() => {}, { 'template/site.ts': `import { readFileSync } from 'node:fs';\nvoid readFileSync;\n${code}` }), format: site(m => { m.format = 2; }), newer: site(m => { m.seasons = []; }, { 'package.json': '{"devDependencies":{"wiblet":"^99.1.0"}}' }), older: site(() => {}, { 'package.json': '{"devDependencies":{"wiblet":"0.0.1"}}' }), scripts: site(() => {}, { 'package.json': '{"scripts":{"preinstall":"touch /tmp/wiblet-was-run","postinstall":"touch /tmp/wiblet-was-run"}}' }),
  };
  rmSync(all.empty.bare, { recursive: true }); git(all.empty.dir, 'init', '-q', '--bare', all.empty.bare);
  const servers = Object.fromEntries(await Promise.all(Object.entries(all).map(async ([name, r]) => { const s = await webServer(r.dir); ends.push(() => { s.stop(); r.done(); }); return [name, s] as const; }))) as { [name: string]: Awaited<ReturnType<typeof webServer>> };
  const was = ca, bundle = join(dir, 'all.crt'); writeFileSync(bundle, Object.values(servers).map(s => readFileSync(s.ca, 'utf8')).join('\n')); ca = bundle; const w = await world(); ca = was;
  const look = async (name: string) => { let s = await w.ask({ do: 'connect', address: `https://localhost:${servers[name]!.port}/yard.git` }); if (s.repository?.branches) s = await w.ask({ do: 'fetch', branch: 'main' }); assert.equal((await w.on.admin.query('SELECT count(*)::int AS n FROM installation.sites')).rows[0].n, 0, name); return s; };
  let s = await look('next'); assert.equal(s.trouble?.code, 'no-site'); assert.match(`${s.trouble.says} ${s.trouble.fix}`, /^This isn’t a Wiblet site\. It looks like a Next\.js project/); assert.equal(s.faults, undefined);
  s = await look('other'); assert.equal(s.trouble?.code, 'no-site'); assert.match(s.trouble.fix!, /no wiblet\.json/); s = await look('empty'); assert.equal(s.trouble?.code, 'no-site'); assert.match(s.trouble.says, /nothing in this repository/);
  s = await look('deep'); assert.equal(s.found?.name, 'Ninefold Yard'); assert.equal(s.repository!.folder, 'sites/yard');
  s = await look('npm'); assert.match(s.faults![0]!.says, /lodash/); assert.deepEqual([s.faults![0]!.file, s.faults![0]!.line], ['template/site.ts', 1]); s = await look('node'); assert.match(s.faults![0]!.says, /node:fs/);
  s = await look('format'); assert.match(`${s.faults![0]!.says} ${s.faults![0]!.fix}`, /format 1, not 2.*bring Wiblet up to date/i); assert.equal(s.version, undefined);
  s = await look('newer'); assert.match(s.faults![0]!.says, /seasons/); assert.match(s.version!, /made with Wiblet 99\.1.*older/); s = await look('older'); assert.equal(s.faults, undefined); assert.match(s.found!.version!, /0\.0/);
  s = await look('scripts'); assert.ok(s.found); assert.ok(!existsSync('/tmp/wiblet-was-run'));
  assert.equal((await w.ask({ do: 'back' })).way, undefined); assert.deepEqual(left(w.at), []);
});
