import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, type TestContext } from 'node:test';
import { readAddress, serverOf, shown, urlOf, type Address } from '../src/git/address.ts';
import { fetched, isNewEnough, kindOf, LIMITS, pinned, problemOf, type Fetched, type Question } from '../src/git/fetch.ts';
import { isName } from '../src/git/objects.ts';
import { isBeside, isPublic, lookUp, reach } from '../src/git/reach.ts';
import { askOf, BOUNDS } from '../src/git/programs.ts';
import { deployKeysAt, keysOf, overSsh } from '../src/git/servers.ts';
import { answerAt } from '../src/git/wire.ts';
import { fingerprint, git, madeKey, put, repository, sshServer, webServer } from './git-kit.ts';

/** Of this file alone, so that nothing else’s is counted. */
const room = mkdtempSync(join(tmpdir(), 'wiblet-rooms-')); process.env.WIBLET_FETCH_ROOM = room; after(() => rmSync(room, { recursive: true, force: true }));
const SITE = { 'wiblet.json': '{"format":1}', 'template/site.ts': 'export const pages = 1;', 'pictures/é.svg': '<svg/>', '.github/x.yml': 'no', 'node_modules/a/index.js': 'no' };
type Said = Extract<Fetched, { commit: object }>;
const ask = async (q: Question, more: { agents?: string; allowed?: Set<string>; ca?: string; find?: typeof lookUp } = {}) => { const { said, bytes } = await fetched({ said: q, over: new AbortController().signal }, more); return { ...said as Partial<Said> & { problem?: string; shown?: { sha256: string }[]; branches?: string[]; folders?: string[] }, bytes }; };
/** An agent as `keys` opens one, with this key in it. */
async function agent(t: TestContext, dir: string, file: string) { const agents = join(dir, 'agents'); mkdirSync(agents, { recursive: true }); const name = 'ab'.repeat(8), at = join(agents, name), child = spawn('ssh-agent', ['-D', '-a', at], { stdio: 'ignore' }); t.after(() => { child.kill(); }); for (let n = 0; n < 100 && !readdirSync(agents).includes(name); n++) await new Promise(ok => setTimeout(ok, 20)); execFileSync('ssh-add', ['-q', file], { env: { ...process.env, SSH_AUTH_SOCK: at }, stdio: 'ignore' }); return { agents, name }; }

test('an address is taken apart, and nothing else than one is', () => {
  const same = (typed: string, host: string, path: string, more: Partial<Address> = {}) => { const a = readAddress(typed) as Address; assert.deepEqual([a.host, a.path], [host, path], typed); assert.deepEqual({ ...a, ...more }, a); return a; };
  const hub = same('git@github.com:ninefold/yard.git', 'github.com', 'ninefold/yard.git', { ssh: true, user: 'git', port: 22 });
  assert.equal(shown(hub), 'git@github.com:ninefold/yard.git'); assert.equal(urlOf(hub), 'git@github.com:ninefold/yard.git'); assert.equal(serverOf(hub), 'github.com');
  same(' https://GitHub.com/ninefold/yard/ ', 'github.com', 'ninefold/yard', { ssh: false, user: '', port: 443 }); same('ssh://git@github.com/ninefold/yard.git', 'github.com', 'ninefold/yard.git');
  const own = same('ssh://git@git.example.org:2222/ninefold/yard.git', 'git.example.org', '/ninefold/yard.git', { port: 2222 });
  assert.equal(urlOf(own), 'git@git.example.org:/ninefold/yard.git'); assert.equal(shown(own), 'ssh://git@git.example.org:2222/ninefold/yard.git'); assert.deepEqual(readAddress(shown(own)), own); assert.equal(serverOf(own), 'git.example.org:2222');
  assert.deepEqual(overSsh(readAddress('https://github.com/ninefold/yard') as Address), hub); assert.equal(deployKeysAt(hub), 'https://github.com/ninefold/yard/settings/keys');
  for (const [typed, why] of [['https://kit:secret@github.com/a/b', 'password'], ['https://token@github.com/a/b', 'password'], ['ssh://git:x@github.com/a/b', 'password'], ['http://github.com/a/b', 'kind'], ['file:///etc/passwd', 'form'], ['git://github.com/a/b', 'kind'], ['ext::sh -c id', 'form'], ['ext::sh', 'form'],
    ['-oProxyCommand=id:a/b', 'form'], ['git@-oProxyCommand=id:a', 'form'], ['-x@github.com:a/b', 'form'], ['git@github.com:-a/b', 'form'], ['git@github.com:a/../b', 'form'], ['git@github.com:a b', 'form'], ["git@github.com:a'b", 'form'], ['git@github.com:a/$(id)', 'form'], ['git@github.com:a\nb', 'form'],
    ['https://github.com./a', 'form'], ['https://gıthub.com/a', 'form'], ['https://github.com:99999/a', 'form'], ['https://[::1]/a', 'form'], ['https://github.com/a?b=c', 'form'], ['https://github.com/a%2f..', 'form'], ['/etc/passwd', 'form'], ['..', 'form'], ['', 'form'], ['https://github.com/', 'form']]) assert.equal(readAddress(typed!), why, typed);
});

test('only what the public can reach is reached, unless whoever runs this computer named it', async () => {
  for (const ip of ['140.82.121.4', '1.1.1.1', '2606:50c0:8000::153']) assert.ok(isPublic(ip), ip);
  for (const ip of ['127.0.0.1', '168.63.129.16', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1', '::1', '::', '::ffff:10.0.0.1', '::ffff:1.1.1.1', '64:ff9b::a00:1', '2002:a00:1::', '2001:0:1::', '2001:db8::1', 'fe80::1', 'fc00::1', 'fd00:ec2::254', 'ff02::1', 'nonsense']) assert.ok(!isPublic(ip), ip);
  assert.equal(await reach('localhost', 22, new Set()), 'inside'); assert.equal(await reach('127.0.0.1', 22, new Set()), 'inside'); assert.equal(await reach('localhost', 22, new Set(['localhost:23'])), 'inside'); assert.deepEqual(await reach('localhost', 22, new Set(['localhost:22'])), { ip: '127.0.0.1' }); assert.equal(await reach('nowhere.invalid', 22, new Set()), 'unreachable');
});

test('a name is looked up once, however a server spells it, and a neighbour isn’t the public', () => {
  assert.deepEqual(pinned('git.example.org', 443, '1.1.1.1'), ['git.example.org:443:1.1.1.1', 'git.example.org.:443:1.1.1.1']); assert.ok(pinned('a.example', 443, '2606::1').every(p => p.endsWith(':[2606::1]')));
  assert.deepEqual(['git version 2.43.0', 'git version 2.37.1 (Apple Git-137.1)', 'git version 3.0.0', 'git version 2.36.9', 'git version 1.99', ''].map(isNewEnough), [true, true, true, false, false, false]);
  const own = ['2001:db9:1:2::5/64', '8.8.4.4/32', 'fe80::1/64']; assert.deepEqual(['2001:db9:1:2::77', '8.8.4.4', '2001:db9:1:3::77', '8.8.8.8'].map(ip => isBeside(ip, own)), [true, true, false, false]);
});

test('a private repository opens to its key alone, at the server that was agreed to', async t => {
  const r = repository(SITE); t.after(r.done);
  const right = madeKey(r.dir, 'right'), wrong = madeKey(r.dir, 'wrong'), server = await sshServer(r.dir, () => [right.public]); t.after(server.stop);
  const at: Address = { ssh: true, user: server.user, host: 'localhost', port: server.port, path: r.bare }, allowed = new Set(['localhost']), agreed = [server.fingerprint], look: Question = { what: 'look', at, agreed };
  // Its server first: unknown, then another than the one agreed to.
  const first = await ask({ what: 'look', at }, { allowed }); assert.equal(first.problem, 'unknown-server'); assert.deepEqual(first.shown!.map(s => s.sha256), agreed);
  assert.equal((await ask({ ...look, agreed: ['A'.repeat(43)] }, { allowed })).problem, 'other-server'); assert.equal((await ask(look)).problem, 'inside', 'nobody named it');
  assert.equal((await ask(look, { allowed })).problem, 'locked');
  const good = await agent(t, r.dir, right.file), key = { public: right.public, agent: good.name }, has = { allowed, agents: good.agents };
  assert.equal((await ask({ ...look, key: { ...key, public: wrong.public } }, has)).problem, 'refused-key', 'the agent has another');
  { const raw = await ask({ ...look, key }, has); console.log('TRIAL', JSON.stringify(raw), server.said().slice(-3000)); console.log('AGENTS', JSON.stringify(has.agents), execFileSync('ls', ['-la', has.agents!], { encoding: 'utf8' })); }
  assert.deepEqual((await ask({ ...look, key }, has)).branches, ['main']);
  assert.equal((await ask({ ...look, key, at: { ...at, path: `${r.dir}/none.git` } }, has)).problem, 'no-access');
  assert.equal((await ask({ what: 'take', at, agreed, key, branch: 'other' }, has)).problem, 'no-branch');
  const got = await ask({ what: 'take', at, agreed, key, branch: 'main' }, has); assert.equal(got.problem, undefined);
  assert.deepEqual(got.names!.map((n, i) => [n, got.bytes[i]!.toString()]), [['pictures/é.svg', '<svg/>'], ['template/site.ts', SITE['template/site.ts']], ['wiblet.json', SITE['wiblet.json']]]);
  assert.equal(got.commit!.id, git(r.work, 'rev-parse', 'HEAD')); assert.equal(Date.parse(got.commit!.at) / 1000, Number(git(r.work, 'log', '-1', '--format=%ct'))); assert.equal(got.folder, '');
  assert.ok(!readdirSync(room).length, 'nothing stays');
});

test('a public one over HTTPS, and what its server can answer instead', async t => {
  const r = repository(SITE); t.after(r.done); git(r.work, 'checkout', '-qb', 'a/new-look'); git(r.work, 'push', '-q', r.bare, 'a/new-look');
  const run = async (answer?: Parameters<typeof webServer>[1]) => { const s = await webServer(r.dir, answer); t.after(s.stop); return { s, at: { ssh: false, user: '', host: 'localhost', port: s.port, path: 'yard.git' } as Address, more: { allowed: new Set(['localhost']), ca: s.ca } }; };
  const open = await run(); assert.deepEqual((await ask({ what: 'look', at: open.at }, open.more)).branches, ['main', 'a/new-look']);
  assert.deepEqual((await ask({ what: 'take', at: open.at, branch: 'a/new-look' }, open.more)).names, ['pictures/é.svg', 'template/site.ts', 'wiblet.json']);
  assert.equal((await ask({ what: 'look', at: open.at }, { allowed: new Set(['localhost']) })).problem, 'certificate');
  const shut = await run({ open: false }); assert.equal((await ask({ what: 'look', at: shut.at }, shut.more)).problem, 'locked');
  // Sent on to somewhere else: nobody goes there.
  const away = await run({ answer: () => ({ status: 302, headers: { location: `https://localhost:${open.s.port}/yard.git/info/refs?service=git-upload-pack` } }) }), before = open.s.asked.length;
  assert.equal((await ask({ what: 'look', at: away.at }, away.more)).problem, 'moved'); assert.equal(open.s.asked.length, before);
  // Only its own name with .git at the end is tried.
  const short = await run({ answer: path => path.startsWith('/yard/') ? { status: 301, headers: { location: 'https://elsewhere.invalid/' } } : undefined }); assert.deepEqual((await ask({ what: 'look', at: { ...short.at, path: 'yard' } }, short.more)).branches, ['main', 'a/new-look']);
});

test('a server can’t have Git ask another one, or fill memory with an endless list', async t => {
  const r = repository(SITE); t.after(r.done); const other = await webServer(r.dir); t.after(other.stop);
  const line = (text: string) => (text.length + 4).toString(16).padStart(4, '0') + text, mark = Buffer.from(line('packfile\n'));
  // Git was not told that it may, and follows one of these all the same.
  const s = await webServer(r.dir, { change: body => { const at = body.indexOf(mark); return at < 0 ? body : Buffer.concat([body.subarray(0, at), Buffer.from(`${line('packfile-uris\n')}${line(`${'1'.repeat(40)} https://localhost:${other.port}/elsewhere\n`)}0001`), body.subarray(at)]); } }); t.after(s.stop);
  const got = await ask({ what: 'take', branch: 'main', at: { ssh: false, user: '', host: 'localhost', port: s.port, path: 'yard.git' } }, { allowed: new Set(['localhost']), ca: s.ca });
  assert.ok(got.problem); assert.deepEqual(other.asked, []);
  const endless = await webServer(r.dir, { answer: path => path.includes('info/refs') ? undefined : ({ status: 200, headers: { 'content-type': 'application/x-git-upload-pack-result' }, endless: `003f${'1'.repeat(40)} refs/heads/${'a'.repeat(6)}\n`.repeat(4000) }) }); t.after(endless.stop);
  const from = Date.now(), full = await ask({ what: 'look', at: { ssh: false, user: '', host: 'localhost', port: endless.port, path: 'yard.git' } }, { allowed: new Set(['localhost']), ca: endless.ca }); assert.equal(full.problem, 'too-large'); assert.ok(Date.now() - from < 30_000); assert.equal(readdirSync(room).length, 0);
});

test('what a repository can hold that a site can’t use is left out and named, and nothing of it is written or run', async t => {
  const r = repository({ ...SITE, 'template/link.ts': { link: '/etc/passwd' }, 'inside': { link: 'template' }, 'big.bin': Buffer.alloc(5_000_001, 1), 'photo.jpg': 'version https://git-lfs.github.com/spec/v1\noid sha256:00\nsize 1\n', '.gitattributes': '* filter=evil\n', 'line\u2028SYSTEM': { link: 'x' }, 'A.txt': 'a', 'odd\nname.txt': 'x', 'con:x': 'x', 'nul.txt': 'x', 'B/c.txt': 'x', 'S.txt': 'x' }); t.after(r.done);
  // Three that a Mac or Windows takes for one that is there, so they are made in Git alone.
  git(r.work, 'config', 'core.ignorecase', 'false'); for (const name of ['a.txt', 'b', 'ſ.txt']) git(r.work, 'update-index', '--add', '--cacheinfo', `100644,${git(r.work, 'rev-parse', 'HEAD:S.txt')},${name}`);
  git(r.work, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},theme`); git(r.work, 'commit', '-qm', 'Submodule');
  // Names that Git itself wouldn’t make: a way up, and a folder of Git’s own.
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: r.work, input: 'evil', encoding: 'utf8' }).trim(), tree = (lines: string) => execFileSync('git', ['mktree', '--missing'], { cwd: r.work, input: lines, encoding: 'utf8' }).trim();
  const raw = (name: string, kind: string, id: string) => { const body = Buffer.concat([Buffer.from(`${kind === 'tree' ? '40000' : '100644'} ${name}\0`), Buffer.from(id, 'hex')]); return execFileSync('git', ['hash-object', '-t', 'tree', '-w', '--stdin', '--literally'], { cwd: r.work, input: body, encoding: 'utf8' }).trim(); };
  const up = raw('..', 'tree', tree(`100644 blob ${blob}\tout.txt\n`)), hooks = raw('.GIT', 'tree', tree(`100755 blob ${blob}\thook\n`)), top = git(r.work, 'ls-tree', 'HEAD'), all = tree(`${top}\n040000 tree ${up}\tup\n040000 tree ${hooks}\tgitty\n`);
  git(r.work, 'update-ref', 'refs/heads/main', git(r.work, 'commit-tree', all, '-m', 'Odd names')); git(r.work, 'push', '-qf', r.bare, 'main');
  const s = await webServer(r.dir); t.after(s.stop);
  const got = await ask({ what: 'take', branch: 'main', at: { ssh: false, user: '', host: 'localhost', port: s.port, path: 'yard.git' } }, { allowed: new Set(['localhost']), ca: s.ca });
  assert.deepEqual(got.names, ['A.txt', 'B/c.txt', 'S.txt', 'pictures/é.svg', 'template/site.ts', 'wiblet.json']);
  assert.deepEqual(Object.fromEntries(got.left!.map(l => [l.name, l.why])), { 'a.txt': 'name', 'b': 'name', 'nul.txt': 'name', 'ſ.txt': 'name', 'big.bin': 'large', 'con:x': 'name', inside: 'link', 'line·SYSTEM': 'link', 'odd·name.txt': 'name', 'photo.jpg': 'lfs', 'template/link.ts': 'link', theme: 'submodule', 'up/../out.txt': 'name' });
  for (const name of ['nul .txt', 'COM¹.txt', 'conin$', '../x', 'a/../b', '/x', 'a//b', '.git/config', 'a/.GIT/x', 'git~1/x', 'a\\b', 'a:b', 'a.', 'a ', 'x\u202ey', 'x\u2028y', 'x\u2029y', 'x'.repeat(251), './a']) assert.ok(!isName(name), name);
});

test('one site in a folder is found, several are asked about, and too much is refused before it is read', async t => {
  const r = repository({ 'README.md': 'x', 'sites/yard/wiblet.json': '{}', 'sites/yard/a.ts': '1', 'sites/node_modules/x/wiblet.json': '{}', '.old/wiblet.json': '{}', '-x/readme.md': 'x' }); t.after(r.done);
  const s = await webServer(r.dir); t.after(s.stop); const at: Address = { ssh: false, user: '', host: 'localhost', port: s.port, path: 'yard.git' }, more = { allowed: new Set(['localhost']), ca: s.ca }, take = (folder?: string) => ask({ what: 'take', at, branch: 'main', ...(folder === undefined ? {} : { folder }) }, more);
  const one = await take(); assert.equal(one.folder, 'sites/yard'); assert.deepEqual(one.names, ['a.ts', 'wiblet.json']);
  put(r.work, { 'sites/other/wiblet.json': '{}' }); r.push(); assert.deepEqual((await take()).folders, ['sites/other', 'sites/yard']); assert.deepEqual((await take('sites/other')).names, ['wiblet.json']); assert.equal((await take('sites')).problem, 'no-folder'); assert.equal((await take('../x')).problem, 'address');
  // However far in, the nearest first. One that is named needn’t be among those that are listed.
  const deep = 'a/b/c/d/e/f/g'; put(r.work, { [`${deep}/wiblet.json`]: '{}', ...Object.fromEntries(Array.from({ length: LIMITS.folders }, (_, n) => [`more/${n}/wiblet.json`, '{}'])) }); r.push();
  const many = (await take()).folders!; assert.equal(many.length, LIMITS.folders); assert.ok(!many.includes(deep)); assert.equal((await take(deep)).folder, deep);
  put(r.work, { 'wiblet.json': '{}', [`${'z/'.repeat(39)}ok.txt`]: 'x', [`${'z/'.repeat(40)}deep.txt`]: 'x', [`${'b'.repeat(199)}😀`]: { link: 'x' } }); r.push(); const top = await take(); assert.equal(top.folder, '', 'the top comes first');
  assert.ok(top.names!.some(n => n.endsWith('ok.txt'))); assert.deepEqual(top.left!.map(l => [l.why, Buffer.from(l.name).toString() === l.name]), [['link', true], ['name', true]]);
  put(r.work, Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`many/${i}.txt`, 'x']))); r.push(); assert.equal((await take()).problem, 'too-large');
  const none = repository({ 'README.md': 'x' }); t.after(none.done); const other = await webServer(none.dir); t.after(other.stop); assert.equal((await ask({ what: 'take', at: { ...at, port: other.port }, branch: 'main' }, { ...more, ca: other.ca })).problem, 'no-site');
});

test('a repository that isn’t a site is said to be another thing, and an empty one to be empty', async t => {
  const at = async (r: ReturnType<typeof repository>) => { const s = await webServer(r.dir); t.after(() => { s.stop(); r.done(); }); return { at: { ssh: false, user: '', host: 'localhost', port: s.port, path: 'yard.git' }, more: { allowed: new Set(['localhost']), ca: s.ca } }; };
  const next = await at(repository({ 'next.config.mjs': 'x', 'package.json': '{}', 'app/page.tsx': 'x' })); const said = await ask({ what: 'take', branch: 'main', at: next.at }, next.more) as { problem?: string; which?: string }; assert.deepEqual([said.problem, said.which], ['no-site', 'Next.js']);
  const r = repository({ a: 'x' }); rmSync(r.bare, { recursive: true }); git(r.dir, 'init', '-q', '--bare', r.bare); const none = await at(r); assert.equal((await ask({ what: 'look', at: none.at }, none.more)).problem, 'empty');
  for (const [names, is] of [[['README.md', 'src/next.config.js'], undefined], [['astro.config.ts', 'vite.config.ts'], 'Astro'], [['wp-content/themes/x/style.css'], 'WordPress'], [['index.html', 'style.css'], 'HTML'], [[], undefined]] as const) assert.equal(kindOf([...names]), is);
});

test('a server that says nothing, and someone who leaves, end it', async t => {
  const silent = createServer(() => {}); await new Promise<void>(ok => silent.listen(0, '127.0.0.1', ok)); t.after(() => { silent.close(); });
  const over = new AbortController(), at: Address = { ssh: false, user: '', host: 'localhost', port: (silent.address() as { port: number }).port, path: 'a.git' }, from = Date.now();
  setTimeout(() => over.abort(), 500); const { said } = await fetched({ said: { what: 'look', at }, over: over.signal }, { allowed: new Set(['localhost']) }); assert.ok(said); assert.ok(Date.now() - from < 3000);
  // Git itself would wait for as long as the whole fetch may take.
  const { connect } = LIMITS; LIMITS.connect = 1; t.after(() => { LIMITS.connect = connect; }); const since = Date.now(); assert.equal((await ask({ what: 'look', at }, { allowed: new Set(['localhost']) })).problem, 'unreachable'); assert.ok(Date.now() - since < 4000);
  assert.ok(!readdirSync(room).length);
});

test('where nobody can see how much memory Git takes, a fetch ends', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wiblet-no-ps-')), was = process.env.PATH, r = repository(SITE), slow = await webServer(r.dir, { answer: () => ({ status: 200, endless: '' }) }); t.after(() => { process.env.PATH = was; slow.stop(); r.done(); rmSync(dir, { recursive: true, force: true }); });
  writeFileSync(join(dir, 'ps'), '#!/bin/sh\nexit 1\n', { mode: 0o755 }); process.env.PATH = `${dir}:${was}`; const from = Date.now();
  assert.equal((await ask({ what: 'look', at: { ssh: false, user: '', host: 'localhost', port: slow.port, path: 'x.git' } }, { allowed: new Set(['localhost']), ca: slow.ca })).problem, 'failed'); assert.ok(Date.now() - from < 5000);
});

test('servers that Wiblet knows are known by what they publish, and nobody can say otherwise', () => { for (const s of ['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org']) assert.equal(keysOf(s)!.length, 3); for (const s of ['github.com:443', 'constructor', 'git.example.org']) assert.equal(keysOf(s), undefined); });

test('an ordinary site of several megabytes arrives whole, from a program and from a container’s socket', async t => {
  const pictures = Object.fromEntries(Array.from({ length: 4 }, (_, n) => [`pictures/${n}.jpg`, randomBytes(3_000_000)])), r = repository({ 'wiblet.json': '{}', ...pictures }); t.after(r.done); const web = await webServer(r.dir); t.after(web.stop);
  const at: Address = { ssh: false, user: '', host: 'localhost', port: web.port, path: 'yard.git' }, env = { WIBLET_GIT_NEARBY: 'localhost', WIBLET_GIT_CA: web.ca };
  const whole = async () => { const got = (await askOf('fetch', { what: 'take', at, branch: 'main' }, { env }))!; got.close(); const { names } = got.said as Said; assert.ok(names, JSON.stringify(got.said)); for (const [name, bytes] of Object.entries(pictures)) assert.ok(got.bytes[names.indexOf(name)]!.equals(bytes), name); };
  await whole();
  const socket = join(r.dir, 'fetch.sock'), { stop } = await answerAt(socket, a => fetched(a, { allowed: new Set(['localhost']), ca: web.ca }), 100_000, 1); process.env.WIBLET_FETCH = socket; try { await whole(); } finally { delete process.env.WIBLET_FETCH; await stop(); }
  // Whoever asks waits longer, and takes more, than the program allows itself. Names are 500 characters at the most.
  assert.ok(BOUNDS.fetch.seconds > LIMITS.seconds); assert.ok(BOUNDS.fetch.most >= LIMITS.bytes + LIMITS.files * 500 * 4 + 1_000_000);
});

test('a file for the certificate that can’t be read is said to be that', () => {
  assert.equal(problemOf('fatal: unable to access \'https://git.example/a.git/\': Problem with the SSL CA cert (path? access rights?)', false), 'certificate'); assert.equal(problemOf('fatal: error setting certificate verify locations: CAfile: /x', false), 'certificate');
});

test('a server that changes places between two questions, or shows a key that nobody agreed to, gets nothing', async t => {
  const r = repository(SITE); t.after(r.done); const right = madeKey(r.dir, 'right'), a = await sshServer(r.dir, () => [right.public]), b = await sshServer(r.dir, () => [right.public]), key = await agent(t, r.dir, right.file); t.after(a.stop); t.after(b.stop);
  // The first three ask for its keys, one for each kind. Then another server answers at the same place.
  let calls = 0, turn = 3, to = [a.port, b.port]; const front = createServer(line => { const on = connect(to[++calls <= turn ? 0 : 1]!, '127.0.0.1'); line.pipe(on).pipe(line); line.on('error', () => on.destroy()); on.on('error', () => line.destroy()); }); await new Promise<void>(ok => front.listen(0, '127.0.0.1', ok)); t.after(() => { front.close(); });
  const q: Question = { what: 'take', branch: 'main', agreed: [a.fingerprint], key: { public: right.public, agent: key.name }, at: { ssh: true, user: a.user, host: 'localhost', port: (front.address() as AddressInfo).port, path: r.bare } }, has = { allowed: new Set(['localhost']), agents: key.agents };
  const got = await ask(q, has); assert.ok(calls > 3); assert.equal(got.problem, 'other-server'); assert.equal(got.names, undefined); assert.doesNotMatch(b.said(), /Accepted publickey/); calls = 0; turn = Infinity; assert.ok((await ask(q, has)).names, 'the same one opens');
  // A server with two keys, of which someone compared one. Whoever has only the other one is not that server.
  const ed = madeKey(r.dir, 'host-ed'), rsa = madeKey(r.dir, 'host-rsa', '', 'rsa'), both = await sshServer(r.dir, () => [right.public], '127.0.0.1', [ed.file, rsa.file]), half = await sshServer(r.dir, () => [right.public], '127.0.0.1', [rsa.file]); t.after(both.stop); t.after(half.stop); to = [both.port, half.port]; calls = 0; turn = 3;
  assert.equal((await ask({ ...q, agreed: [fingerprint(ed.file)] }, has)).problem, 'other-server'); assert.ok(calls > 3); assert.doesNotMatch(half.said(), /Accepted publickey/);
});

test('a name is looked up once, and every address that it leads to counts', async t => {
  const r = repository(SITE); t.after(r.done); const web = await webServer(r.dir), right = madeKey(r.dir, 'right'), ssh = await sshServer(r.dir, () => [right.public]), key = await agent(t, r.dir, right.file); t.after(web.stop); t.after(ssh.stop);
  // Nobody but us knows this name, so a second question about it would find nothing.
  let asked = 0; const find = async () => { asked++; return ['127.0.0.1']; }, more = { allowed: new Set(['made-up.example']), ca: web.ca, agents: key.agents, find };
  const { problem, branches } = await ask({ what: 'look', at: { ssh: false, user: '', host: 'made-up.example', port: web.port, path: 'yard.git' } }, more); assert.deepEqual({ problem, branches }, { problem: undefined, branches: ['main'] });
  assert.deepEqual((await ask({ what: 'look', agreed: [ssh.fingerprint], key: { public: right.public, agent: key.name }, at: { ssh: true, user: ssh.user, host: 'made-up.example', port: ssh.port, path: r.bare } }, more)).branches, ['main']); assert.equal(asked, 2);
  const to = (...ips: string[]) => reach('made-up.example', 443, new Set(), async () => ips); assert.deepEqual(await to('1.1.1.1', '2606:4700::1111'), { ip: '1.1.1.1' }); assert.equal(await to('1.1.1.1', '10.0.0.1'), 'inside'); assert.equal(await to('1.1.1.1', '::1'), 'inside'); assert.equal(await to(), 'unreachable');
});

test('nothing of this computer’s own settings counts', async t => {
  const r = repository(SITE), web = await webServer(r.dir), home = mkdtempSync(join(tmpdir(), 'wiblet-home-')), was = { ...process.env }; t.after(() => { for (const name of Object.keys(process.env)) if (!(name in was)) delete process.env[name]; Object.assign(process.env, was); web.stop(); r.done(); rmSync(home, { recursive: true, force: true }); });
  writeFileSync(join(home, '.gitconfig'), `[url "https://elsewhere.invalid/"]\n\tinsteadOf = https://localhost:${web.port}/\n`);
  Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: home, GIT_CONFIG_GLOBAL: join(home, '.gitconfig'), GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'url.https://elsewhere.invalid/.insteadOf', GIT_CONFIG_VALUE_0: `https://localhost:${web.port}/`, GIT_DIR: home, https_proxy: 'http://127.0.0.1:1' });
  assert.deepEqual((await ask({ what: 'take', branch: 'main', at: { ssh: false, user: '', host: 'localhost', port: web.port, path: 'yard.git' } }, { allowed: new Set(['localhost']), ca: web.ca })).folder, '');
});

test('each limit ends a fetch with its own word, and nothing stays', async t => {
  const r = repository({ ...SITE, 'a.bin': randomBytes(400_000), 'b.bin': randomBytes(400_000) }), web = await webServer(r.dir), slow = await webServer(r.dir, { answer: () => ({ status: 200, endless: '' }) }), was = { ...LIMITS }; t.after(() => { Object.assign(LIMITS, was); web.stop(); slow.stop(); r.done(); });
  const more = { allowed: new Set(['localhost']), ca: web.ca }, at = (port: number): Address => ({ ssh: false, user: '', host: 'localhost', port, path: 'yard.git' });
  const under = async (limits: Partial<typeof LIMITS>, port = web.port) => { Object.assign(LIMITS, was, limits); return (await ask({ what: 'take', branch: 'main', at: at(port) }, more)).problem; };
  assert.equal(await under({}), undefined); assert.equal(await under({ disk: 300_000 }), 'too-large'); assert.equal(await under({ entries: 4 }), 'too-large'); assert.equal(await under({ bytes: 500_000 }), 'too-large'); assert.equal(await under({ files: 2 }), 'too-large');
  assert.equal(await under({ seconds: 1 }, slow.port), 'too-long'); const from = Date.now(); assert.equal(await under({ quiet: 1 }, slow.port), 'unreachable'); assert.ok(Date.now() - from < 10_000); assert.equal(readdirSync(room).length, 0);
});

test('a Git that is too old, or none, isn’t used for an address that starts with https://, and a part that isn’t one is refused here too', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wiblet-old-git-')), was = process.env.PATH, r = repository(SITE), web = await webServer(r.dir), more = { allowed: new Set(['localhost']), ca: web.ca }; t.after(() => { process.env.PATH = was; web.stop(); r.done(); rmSync(dir, { recursive: true, force: true }); });
  const at: Address = { ssh: false, user: '', host: 'localhost', port: web.port, path: 'yard.git' }, take: Question = { what: 'take', branch: 'main', at };
  for (const odd of [{ branch: '-x' }, { branch: 'a..b' }, { folder: '../x' }, { folder: 'a\u2028b' }, { at: { ...at, host: '-oProxyCommand=id' } }, { at: { ...at, path: '-x' } }, { key: { public: 'x', agent: 'ab'.repeat(8) } }, { key: { public: 'ssh-ed25519 AAAA', agent: '../x' } }]) assert.equal((await ask({ ...take, ...odd }, { ...more, agents: dir })).problem, 'address', JSON.stringify(odd));
  assert.equal((await ask({ ...take, folder: '-x' }, more)).problem, 'no-folder', 'no part of what Git is told'); writeFileSync(join(dir, 'git'), '#!/bin/sh\necho git version 2.36.9\n', { mode: 0o755 }); process.env.PATH = `${dir}:${was}`; assert.equal((await ask(take, more)).problem, 'old-git'); writeFileSync(join(dir, 'git'), '#!/bin/sh\nexit 127\n'); assert.equal((await ask(take, more)).problem, 'old-git');
  const ssh = await sshServer(r.dir, () => []); t.after(ssh.stop); assert.equal((await ask({ what: 'look', agreed: [ssh.fingerprint], at: { ssh: true, user: ssh.user, host: 'localhost', port: ssh.port, path: r.bare } }, more)).problem, 'old-git', 'none at all is of no use over SSH either');
});
