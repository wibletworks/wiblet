import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fetched, type Fetched } from '../src/git/fetch.ts';
import { answerKeys, freshKey, LIMITS, type Asking, type For, type Kept } from '../src/git/keys.ts';
import { askOf } from '../src/git/programs.ts';
import { answerAt } from '../src/git/wire.ts';
import { fingerprint, madeKey, repository, sshServer } from './git-kit.ts';

const mine: For = { installation: 'made-up', server: 'git.example.org' };
function world(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'wiblet-keys-')), places = { secrets: join(dir, 'secrets'), agents: join(dir, 'agents') }; t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ask = async (said: Asking, bytes: (string | Buffer)[] = [], over = new AbortController()) => (await answerKeys({ said, bytes: bytes.map(b => Buffer.from(b)), over: over.signal }, places)).said as Partial<Kept> & { problem?: string; agent?: string };
  const all = () => execFileSync('sh', ['-c', `cat $(find ${dir} -type f) /dev/null`]).toString('latin1');
  return { dir, places, ask, all };
}

test('a key that is made is a whole one, sealed with a secret of its own, and lent only while someone holds on', async t => {
  const w = world(t), kept = await w.ask({ what: 'make', for: mine }) as Kept, other = await w.ask({ what: 'make', for: mine }) as Kept;
  assert.match(kept.public, /^ssh-ed25519 AAAA/); assert.notEqual(kept.public, other.public); assert.deepEqual(readdirSync(w.places.secrets).sort(), [kept.id, other.id].sort()); assert.equal(statSync(join(w.places.secrets, kept.id)).mode & 0o777, 0o600);
  writeFileSync(join(w.dir, 'half.pub'), kept.public); assert.equal(fingerprint(join(w.dir, 'half.pub')), kept.fingerprint, 'as ssh-keygen has it');
  const over = new AbortController(), lent = await w.ask({ what: 'lend', for: mine, ...kept }, [], over), at = join(w.places.agents, lent.agent!), listed = () => execFileSync('ssh-add', ['-L'], { env: { ...process.env, SSH_AUTH_SOCK: at }, encoding: 'utf8' });
  assert.ok(listed().startsWith(kept.public)); assert.match(execFileSync('ps', ['-A', '-o', 'args='], { encoding: 'utf8' }).split('\n').find(l => l.includes(at))!, / -P none /, 'it loads no program of anyone’s'); over.abort(); await new Promise(ok => setTimeout(ok, 50)); assert.ok(!existsSync(at)); assert.throws(listed);
  // With another’s name on it, it doesn’t open: another installation, server, key or text.
  for (const wrong of [{ for: { ...mine, installation: 'other' } }, { for: { ...mine, server: 'evil.example.org' } }, { fingerprint: other.fingerprint }, { id: other.id }, { sealed: other.sealed }, { sealed: `${kept.sealed.slice(0, -4)}AAAA` }, { sealed: '' }]) assert.equal((await w.ask({ what: 'lend', for: mine, ...kept, ...wrong })).problem, 'lost-key', JSON.stringify(wrong).slice(0, 40));
  assert.equal((await w.ask({ what: 'lend', for: mine, ...kept, id: '../x' })).problem, 'failed');
  await w.ask({ what: 'forget', id: kept.id }); assert.equal((await w.ask({ what: 'lend', for: mine, ...kept })).problem, 'lost-key', 'a backup of the database doesn’t bring it back'); assert.deepEqual(readdirSync(w.places.agents), []);
});

test('a key of someone’s own is taken with its passphrase, in each form that OpenSSH reads, and neither is anywhere afterwards', async t => {
  const w = world(t), from = mkdtempSync(join(tmpdir(), 'wiblet-own-')); t.after(() => rmSync(from, { recursive: true, force: true }));
  const pass = 'made up & $(not run) "words"', locked = madeKey(from, 'locked', pass), rsa = madeKey(from, 'rsa', '', 'rsa'), ec = madeKey(from, 'ec', '', 'ecdsa');
  const pem = join(from, 'pem'); execFileSync('ssh-keygen', ['-q', '-t', 'rsa', '-b', '2048', '-m', 'PEM', '-N', pass, '-f', pem]);
  const add = (key: string, passphrase = '') => w.ask({ what: 'add', for: mine }, [key, passphrase]);
  for (const [key, p, half] of [[locked.private, pass, locked.public], [locked.private.replaceAll('\n', '\r\n'), pass, locked.public], [`\ufeff\n${rsa.private.trim()}`, '', rsa.public], [ec.private, '', ec.public], [readFileSync(pem, 'utf8'), pass, readFileSync(`${pem}.pub`, 'utf8').split(' ').slice(0, 2).join(' ')]]) {
    const kept = await add(key!, p) as Kept; assert.equal(kept.public, half); const over = new AbortController(), { agent } = await w.ask({ what: 'lend', for: mine, ...kept }, [], over); assert.ok(agent); over.abort();
    const all = w.all() + JSON.stringify(kept); for (const secret of [pass, locked.private.split('\n')[2]!, key!.split('\n')[2]!]) assert.ok(!all.includes(secret));
  }
  const before = readdirSync(w.places.secrets).length;
  for (const [key, p, problem] of [[locked.private, 'wrong', 'bad-passphrase'], [locked.private, '', 'bad-passphrase'], [readFileSync(pem, 'utf8'), 'wrong', 'bad-passphrase'], [locked.public, '', 'public-half'], ['PuTTY-User-Key-File-3: ssh-ed25519\nx', '', 'putty'], ['words', '', 'bad-key'], ['', '', 'bad-key'], [rsa.private.replace(/\n[^-][^]{100}/, "\nAAAA"), "", "bad-key"], ['x'.repeat(70_000), '', 'bad-key'], [`${rsa.private}${ec.private}`, '', 'bad-key']]) assert.equal((await add(key!, p)).problem, problem, `${key!.slice(0, 30)} ${p}`);
  assert.equal(readdirSync(w.places.secrets).length, before); assert.ok(!readdirSync(tmpdir()).some(n => n.startsWith('wiblet-key-')));
  assert.match(freshKey().private, /^-----BEGIN OPENSSH PRIVATE KEY-----\n/);
});

test('an agent that isn’t listening yet is waited for, and that isn’t said to be a wrong key', async t => {
  const w = world(t), own = madeKey(w.dir, 'own'), bin = join(w.dir, 'bin'), path = process.env.PATH!, real = execFileSync('sh', ['-c', 'command -v ssh-agent'], { encoding: 'utf8' }).trim(); mkdirSync(bin); t.after(() => { process.env.PATH = path; });
  const late = (seconds: number) => writeFileSync(join(bin, 'ssh-agent'), `#!/bin/sh\nfor at; do :; done\n: > "$at"\nsleep ${seconds}\nrm "$at"\nexec ${real} "$@"\n`, { mode: 0o755 }); process.env.PATH = `${bin}:${path}`;
  late(0.3); const kept = await w.ask({ what: 'add', for: mine }, [own.private, '']); assert.equal(kept.problem, undefined); assert.equal(kept.public, own.public);
  late(5); assert.equal((await w.ask({ what: 'add', for: mine }, [own.private, ''])).problem, 'failed', 'and not for ever');
});

test('a key that is slow to open leaves nothing behind when nobody waits for it any more', async t => {
  const w = world(t), slow = join(w.dir, 'slow'); execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-a', '900', '-N', 'made up', '-f', slow]);
  const agents = () => execFileSync('ps', ['-A', '-o', 'args='], { encoding: 'utf8' }).split('\n').filter(l => l.includes('wiblet-key-') || l.includes(w.dir)), before = agents().length;
  const over = new AbortController(), asked = w.ask({ what: 'add', for: mine }, [readFileSync(slow, 'utf8'), 'made up'], over); for (let n = 0; n < 100 && agents().length === before; n++) await new Promise(ok => setTimeout(ok, 20)); over.abort(); const from = Date.now();
  assert.equal((await asked).problem, 'failed'); assert.ok(Date.now() - from < 1500); assert.equal(agents().length, before); assert.ok(!readdirSync(tmpdir()).some(n => n.startsWith('wiblet-key-'))); assert.ok(!existsSync(w.places.secrets) || !readdirSync(w.places.secrets).length);
});

test('fetch gets a private repository with a lent key, each a program of its own, as Node and as Docker start them', async t => {
  const w = world(t), r = repository({ 'wiblet.json': '{}' }); t.after(r.done); let half = ''; const server = await sshServer(r.dir, () => [half].filter(Boolean)); t.after(server.stop);
  const whose = { installation: 'made-up', server: `localhost:${server.port}` }, env = { WIBLET_SECRETS: w.places.secrets, WIBLET_AGENTS: w.places.agents, WIBLET_GIT_NEARBY: 'localhost' };
  const once = async () => {
    const made = (await askOf('keys', { what: 'make', for: whose }, { env }))!, kept = made.said as Kept; made.close(); half = kept.public; server.letIn();
    const lent = (await askOf('keys', { what: 'lend', for: whose, ...kept }, { env }))!, { agent } = lent.said as { agent: string }; assert.ok(agent);
    const got = (await askOf('fetch', { what: 'take', branch: 'main', agreed: [server.fingerprint], key: { public: kept.public, agent }, at: { ssh: true, user: server.user, host: 'localhost', port: server.port, path: r.bare } }, { env }))!;
    got.close(); assert.deepEqual((got.said as Extract<Fetched, { names: string[] }>).names, ['wiblet.json'], JSON.stringify(got.said)); assert.equal(got.bytes[0]!.toString(), '{}');
    assert.deepEqual(readdirSync(w.places.agents), [agent]); lent.close(); for (let n = 0; n < 60 && readdirSync(w.places.agents).length; n++) await new Promise(ok => setTimeout(ok, 50)); assert.deepEqual(readdirSync(w.places.agents), [], 'given back');
  };
  await once();
  const at = { keys: join(w.dir, 'ask/keys.sock'), fetch: join(w.dir, 'ask/fetch.sock') }, keys = await answerAt(at.keys, a => answerKeys(a, w.places), 200_000, 4), fetch = await answerAt(at.fetch, a => fetched(a, { agents: w.places.agents, allowed: new Set(['localhost']) }), 100_000, 1);
  Object.assign(process.env, { WIBLET_KEYS: at.keys, WIBLET_FETCH: at.fetch }); t.after(async () => { delete process.env.WIBLET_KEYS; delete process.env.WIBLET_FETCH; await Promise.all([keys.stop(), fetch.stop()]); });
  await once();
  // One at a time, and the next is told so.
  const what = { what: 'look', at: { ssh: true, user: 'git', host: 'localhost', port: 1, path: 'x' } } as const, first = (await askOf('fetch', what))!, second = (await askOf('fetch', what))!; assert.deepEqual(second.said, { problem: 'busy' }); first.close(); second.close();
});

test('a key is lent for a while at the most, and never in a folder that others can reach', async t => {
  const w = world(t), kept = await w.ask({ what: 'make', for: mine }) as Kept, was = { ...LIMITS }; t.after(() => { Object.assign(LIMITS, was); }); assert.equal(LIMITS.lent, 150);
  LIMITS.lent = 2; const lent = await w.ask({ what: 'lend', for: mine, ...kept }), at = join(w.places.agents, lent.agent!); assert.ok(existsSync(at)); await new Promise(ok => setTimeout(ok, 2500)); assert.ok(!existsSync(at), 'though nobody has given it back'); Object.assign(LIMITS, was);
  chmodSync(w.places.agents, 0o755); assert.equal((await w.ask({ what: 'lend', for: mine, ...kept })).problem, 'failed'); chmodSync(w.places.agents, 0o700); const over = new AbortController(); assert.ok((await w.ask({ what: 'lend', for: mine, ...kept }, [], over)).agent); over.abort();
  // One that takes too long to open isn’t called a wrong passphrase.
  const from = mkdtempSync(join(tmpdir(), 'wiblet-own-')); t.after(() => rmSync(from, { recursive: true, force: true })); mkdirSync(join(from, 'k')); const slow = join(from, 'k', 'slow'); execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-a', '400', '-N', 'made up', '-f', slow]); LIMITS.open = .3; assert.equal((await w.ask({ what: 'add', for: mine }, [readFileSync(slow, 'utf8'), 'made up'])).problem, 'failed'); assert.deepEqual(readdirSync(w.places.secrets), [kept.id]);
});
