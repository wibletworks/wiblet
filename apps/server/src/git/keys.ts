import { spawn, type ChildProcess } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keepPrivate } from '../../../../internal/bridge/private.ts';
import type { Message } from '../room/frame.ts';
import { run as answerAs, type Asked } from './wire.ts';

// The one program that can open a key, and it has no use for a network. A key is sealed with a secret of its own that stays here, and the sealed text goes to the admin,
// so neither place opens it alone. To use one, it comes back with its sealed text and is lent: an SSH agent that signs, for as long as whoever asked holds the
// line. No key is ever written to a file. docs/architecture/22a-first-launch.md

/** A key belongs to one installation and one server. Both are sealed with it, so that a sealed text can’t be used for another. */
export interface For { installation: string; server: string }
export type Asking = { what: 'make'; for: For } | { what: 'add'; for: For } /* The key and its passphrase come as bytes. */ | { what: 'lend'; for: For; id: string; fingerprint: string; sealed: string } | { what: 'forget'; id: string };
export type KeyProblem = 'bad-key' | 'bad-passphrase' | 'putty' | 'public-half' | 'key-kind' | 'lost-key' | 'busy' | 'failed';
export type Kept = { id: string; public: string; fingerprint: string; sealed: string };
export type KeySaid = { problem: KeyProblem } | Kept | { agent: string } | { forgotten: true };

const ID = /^[0-9a-f]{32}$/, LONGEST = 65_536;
/** How many seconds a key is lent for at the most, and may take to open. */
export const LIMITS = { lent: 150, open: 20 };
class Stop extends Error { problem: KeyProblem; constructor(problem: KeyProblem) { super(problem); this.problem = problem; } }
const no = (problem: KeyProblem): never => { throw new Stop(problem); };
export const fingerprintOf = (half: string) => createHash('sha256').update(Buffer.from(half.split(' ')[1] ?? '', 'base64')).digest('base64').replace(/=+$/, '');

const text = (value: string | Uint8Array) => { const body = Buffer.from(value), size = Buffer.alloc(4); size.writeUInt32BE(body.length); return Buffer.concat([size, body]); };
/** A new key, in the form that OpenSSH reads. */
export function freshKey(): { private: string; public: string } {
  const { privateKey } = generateKeyPairSync('ed25519'), jwk = privateKey.export({ format: 'jwk' }), half = Buffer.from(jwk.x!, 'base64url'), seed = Buffer.from(jwk.d!, 'base64url'), kind = 'ssh-ed25519', blob = Buffer.concat([text(kind), text(half)]), check = randomBytes(4);
  const inner = Buffer.concat([check, check, text(kind), text(half), text(Buffer.concat([seed, half])), text('wiblet')]), pad = Buffer.from(Array.from({ length: (8 - inner.length % 8) % 8 }, (_, i) => i + 1)), one = Buffer.alloc(4); one.writeUInt32BE(1);
  const whole = Buffer.concat([Buffer.from('openssh-key-v1\0'), text('none'), text('none'), text(''), one, text(blob), text(Buffer.concat([inner, pad]))]).toString('base64');
  return { private: `-----BEGIN OPENSSH PRIVATE KEY-----\n${whole.replace(/.{70}(?=.)/g, '$&\n')}\n-----END OPENSSH PRIVATE KEY-----\n`, public: `${kind} ${blob.toString('base64')}` };
}
/** What someone pasted, as a file would have it, or why it can’t be one. */
export function readKey(given: string): string {
  const said = given.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trim();
  if (/^PuTTY-User-Key-File/.test(said)) no('putty');
  if (/^(?:ssh|ecdsa|sk)-\S+ [A-Za-z0-9+/]/.test(said) || /^---- BEGIN SSH2 PUBLIC KEY|^-----BEGIN (?:RSA )?PUBLIC KEY/.test(said)) no('public-half');
  if (!/^-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----\n[^]+\n-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----$/.test(said)) no('bad-key');
  if (said.match(/-----BEGIN /g)!.length > 1) no('bad-key'); // Only the first would be used, and all of them kept.
  return `${said}\n`;
}

/** Whether it needs a passphrase. The newer form says it in its first bytes. */
const isLocked = (key: string) => { const first = Buffer.from(key.split('\n').slice(1, 3).join(''), 'base64'); return /ENCRYPTED/.test(key) || first.toString('latin1', 0, 15) === 'openssh-key-v1\0' && !first.subarray(15, 23).equals(text('none')); };

const seal = (secret: Buffer, about: string, body: string): string => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', secret, iv).setAAD(Buffer.from(about)); return `1.${Buffer.concat([iv, c.update(body, 'utf8'), c.final(), c.getAuthTag()]).toString('base64url')}`; };
const unseal = (secret: Buffer, about: string, sealed: string): string => { const all = Buffer.from(sealed.replace(/^1\./, ''), 'base64url'), d = createDecipheriv('aes-256-gcm', secret, all.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(about)).setAuthTag(all.subarray(-16)); return Buffer.concat([d.update(all.subarray(12, -16)), d.final()]).toString('utf8'); };
const about = (id: string, { installation, server }: For, fingerprint: string) => JSON.stringify(['wiblet key', 1, id, installation, server, fingerprint]);
const isFor = (f: unknown): f is For => { const { installation, server } = Object(f) as Partial<For>; return typeof installation === 'string' && installation.length < 100 && typeof server === 'string' && !!server && server.length < 300; };

const env = (more: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({ PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: '/nonexistent', LC_ALL: 'C', ...more });
const printed = (command: string, args: string[], input: string, more: NodeJS.ProcessEnv, over: AbortSignal, seconds = LIMITS.open) => new Promise<{ code: number | null; out: string; said: string }>(done => {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env: env(more), cwd: '/', detached: true }); let out = '', said = '';
  const end = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* It has ended. */ } }, timer = setTimeout(end, seconds * 1000), ended = () => { clearTimeout(timer); over.removeEventListener('abort', end); };
  if (over.aborted) end(); over.addEventListener('abort', end, { once: true });
  child.stdout.on('data', d => { if (out.length < 100_000) out += d; }); child.stderr.on('data', d => { if (said.length < 100_000) said += d; }); child.stdin.on('error', () => {}); child.stdin.end(input);
  child.once('error', () => { ended(); done({ code: null, out, said }); }).once('close', code => { ended(); done({ code, out, said }); });
});
/** An agent with this one key in it. It signs, and never gives the key out. A key can be slow to open, so this ends at once when nobody waits for it any more. */
async function agent(at: string, key: string, passphrase: string, over: AbortSignal): Promise<{ child: ChildProcess; public: string }> {
  const child = spawn('ssh-agent', ['-D', '-P', 'none', '-a', at], { stdio: 'ignore', env: env(), cwd: '/' }); let gone = false; child.once('error', () => { gone = true; }).once('exit', () => { gone = true; });
  try {
    for (let n = 0; !existsSync(at); n++) { if (gone || over.aborted || n > 200) no('failed'); await new Promise(ok => setTimeout(ok, 10)); }
    const has = { SSH_AUTH_SOCK: at }, add = () => printed('ssh-add', ['-q', '-t', String(LIMITS.lent), '-'], key, { ...has, SSH_ASKPASS: fileURLToPath(new URL('./askpass.sh', import.meta.url)), SSH_ASKPASS_REQUIRE: 'force', DISPLAY: ':0', WIBLET_PASSPHRASE: passphrase }, over); let added = await add();
    // With 2 it says that no agent answers. The socket is there a moment before one listens at it.
    for (let n = 0; added.code === 2 && n < 50 && !gone && !over.aborted; n++) { await new Promise(ok => setTimeout(ok, 20)); added = await add(); }
    if (over.aborted || added.code === null || added.code === 2) no('failed'); // Nobody waits any more, it took too long, or there is no agent. None of it says anything about the passphrase.
    // It says nothing about a passphrase that it stopped asking for.
    if (added.code !== 0) no(isLocked(key) && !/invalid format/i.test(added.said) ? 'bad-passphrase' : 'bad-key');
    const [kind = '', blob = ''] = (await printed('ssh-add', ['-L'], '', has, over)).out.split('\n')[0]!.split(' ');
    // One that needs a device to be touched, or a certificate, can’t be used from here.
    if (!/^(?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521))$/.test(kind)) no('key-kind');
    return { child, public: `${kind} ${blob}` };
  } catch (error) { child.kill('SIGKILL'); rmSync(at, { force: true }); throw error; }
}

export interface Places { /** The secrets, one for each key. */ secrets: string; /** Where an agent is lent. `fetch` reaches this one too. */ agents: string }
export async function answerKeys({ said, bytes, over }: Asked, { secrets, agents }: Places): Promise<Message> {
  const asked = Object(said) as Asking, answer = (value: KeySaid): Message => ({ said: value, bytes: [] });
  const keep = (whose: For, key: string, passphrase: string, half: string): Kept => {
    const id = randomBytes(16).toString('hex'), secret = randomBytes(32), fingerprint = fingerprintOf(half);
    mkdirSync(secrets, { recursive: true, mode: 0o700 }); chmodSync(secrets, 0o700); keepPrivate(join(secrets, id), secret.toString('base64url'));
    // Nobody would ever ask for it.
    if (over.aborted) { rmSync(join(secrets, id), { force: true }); no('failed'); }
    return { id, public: half, fingerprint, sealed: seal(secret, about(id, whose, fingerprint), JSON.stringify([key, passphrase])) };
  };
  try {
    if (asked.what === 'forget') { if (!ID.test(asked.id)) no('failed'); rmSync(join(secrets, asked.id), { force: true }); return answer({ forgotten: true }); }
    if (!isFor(asked.for)) return answer({ problem: 'failed' });
    if (asked.what === 'make') { const key = freshKey(); return answer(keep(asked.for, key.private, '', key.public)); }
    if (asked.what === 'add') {
      const [given = Buffer.alloc(0), pass = Buffer.alloc(0)] = bytes; if (given.length > LONGEST || pass.length > 1024 || pass.includes(0) || pass.includes(10)) no(given.length > LONGEST ? 'bad-key' : 'bad-passphrase');
      const key = readKey(given.toString('utf8')), room = mkdtempSync(join(tmpdir(), 'wiblet-key-'));
      try { const { child, public: half } = await agent(join(room, 'agent'), key, pass.toString('utf8'), over); child.kill('SIGKILL'); return answer(keep(asked.for, key, pass.toString('utf8'), half)); } finally { rmSync(room, { recursive: true, force: true }); }
    }
    if (asked.what !== 'lend' || !ID.test(asked.id) || typeof asked.sealed !== 'string' || typeof asked.fingerprint !== 'string') no('failed');
    const { id, fingerprint, sealed } = asked as Extract<Asking, { what: 'lend' }>, file = join(secrets, id);
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) no('lost-key');
    let opened: [string, string]; try { opened = JSON.parse(unseal(Buffer.from(readFileSync(file, 'utf8'), 'base64url'), about(id, asked.for, fingerprint), sealed)) as [string, string]; } catch { return answer({ problem: 'lost-key' }); }
    const name = randomBytes(8).toString('hex'), at = join(agents, name); // Short: on a Mac a socket’s whole path has 103 characters at the most.
    mkdirSync(agents, { recursive: true, mode: 0o700 });
    // It can be in a folder that everyone on this computer shares, and someone else could have made it first.
    const room = lstatSync(agents); if (!room.isDirectory() || process.getuid && room.uid !== process.getuid() || room.mode & 0o077) no('failed');
    const { child, public: half } = await agent(at, ...opened, over), end = () => { clearTimeout(timer); child.kill('SIGKILL'); rmSync(at, { force: true }); }, timer = setTimeout(end, LIMITS.lent * 1000);
    if (over.aborted || fingerprintOf(half) !== fingerprint) { end(); return answer({ problem: 'failed' }); }
    over.addEventListener('abort', end, { once: true });
    return answer({ agent: name });
  } catch (error) { if (error instanceof Stop) return answer({ problem: error.problem }); return answer({ problem: 'failed' }); }
}

if (import.meta.main) {
  const places: Places = { secrets: process.env.WIBLET_SECRETS ?? '', agents: process.env.WIBLET_AGENTS ?? '' };
  if (!places.secrets || !places.agents) throw new Error('WIBLET_SECRETS and WIBLET_AGENTS say where');
  await answerAs(asked => answerKeys(asked, places), { most: 200_000, atOnce: 4 });
}
