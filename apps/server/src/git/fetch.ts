import { spawn } from 'node:child_process';
import { connect as tls } from 'node:tls';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serverOf, isAddress, urlOf, type Address } from './address.ts';
import { ask, commitOf, groups, listOf, type Left, type Listed } from './objects.ts';
import { lookUp, nearby, reach } from './reach.ts';
import { keysOf, scanned, type Shown } from './servers.ts';
import { run as answerAs, type Asked } from './wire.ts';
import type { Message } from '../room/frame.ts';

// The one program of Wiblet that asks something of the internet. It gets an address and answers with a list of files, or with why not. It never has a key: it
// is lent an agent that signs. It never makes a checkout, so nothing in a repository gets to run or to write. docs/architecture/22a-first-launch.md

export const LIMITS = { seconds: 120, quiet: 20, connect: 15, disk: 256_000_000, memory: 600_000_000, entries: 20_000, files: 2_000, bytes: 40_000_000, each: 5_000_000, branches: 500, folders: 100, answer: 50_000_000 };
export type Problem = 'address' | 'unreachable' | 'inside' | 'moved' | 'certificate' | 'unknown-server' | 'other-server' | 'locked' | 'refused-key' | 'no-access' | 'no-branch' | 'no-folder' | 'no-site' | 'empty' | 'too-large' | 'too-long' | 'busy' | 'old-git' | 'failed';
export interface Question {
  /** `look` reads which branches there are. `take` brings the files of one of them. */
  what: 'look' | 'take'; at: Address; branch?: string; folder?: string;
  /** Fingerprints that an owner said yes to. Not used for a server that Wiblet knows itself. */
  agreed?: string[];
  /** The key’s public half, and the name of the socket where its agent is. */
  key?: { public: string; agent: string };
}
export type Fetched = { problem: Problem; shown?: Shown[]; /** With `no-site`: what it looks like instead, as `kindOf` names it. */ which?: string } | { branches: string[] } | { /** Those with a `wiblet.json`, up to `LIMITS.folders`. Nothing in them was looked at. */ folders: string[] } | { commit: { id: string; at: string }; folder: string; names: string[]; left: Left[] };

/** What else a repository can be, by a file that such a project always has. Only names are looked at. The first that fits counts, so what builds on another comes before it. */
const KINDS: [string, RegExp][] = [['Next.js', /^next\.config\.\w+$/], ['Nuxt', /^nuxt\.config\.\w+$/], ['Astro', /^astro\.config\.\w+$/], ['SvelteKit', /^svelte\.config\.\w+$/], ['Gatsby', /^gatsby-config\.\w+$/], ['Remix', /^remix\.config\.\w+$/], ['Angular', /^angular\.json$/], ['Eleventy', /^(?:\.eleventy|eleventy\.config)\.\w+$/],
  ['WordPress', /^(?:wp-(?:config|config-sample|login)\.php|wp-content\/.+|theme\.json)$/], ['Laravel', /^artisan$/], ['Django', /^manage\.py$/], ['Jekyll', /^_config\.ya?ml$/], ['Hugo', /^(?:hugo\.(?:toml|ya?ml|json)|archetypes\/.+)$/], ['Vite', /^vite\.config\.\w+$/]];
/** What can be said to people. Whoever asks takes only one of these from an answer. */
export const KIND_NAMES = [...KINDS.map(([name]) => name), 'HTML'];
export const kindOf = (names: string[]): string | undefined => KINDS.find(([, is]) => names.some(name => is.test(name)))?.[0] ?? (names.includes('index.html') ? 'HTML' : undefined);

class Stop extends Error { said: Fetched; constructor(problem: Problem, more: { shown?: Shown[]; which?: string } = {}) { super(problem); this.said = { problem, ...more }; } }
const BRANCH = /^(?!.*(?:\.\.|\/\/|@\{|\.lock(?:\/|$)|\/\.|\.\/|\.$|\/$))[a-z0-9_][a-z0-9_./#+@=-]{0,199}$/i;
export const isBranch = (name: unknown): name is string => typeof name === 'string' && BRANCH.test(name);
export const isFolder = (name: unknown): name is string => typeof name === 'string' && name.length <= 500 && (name === '' || name.split('/').every(p => p !== '' && !p.startsWith('.') && !/[\p{C}\p{Zl}\p{Zp}\\:]/u.test(p)));

/** What a program printed, up to `most`. The whole group ends with it: Git starts others. */
function program(command: string, args: string[], env: NodeJS.ProcessEnv, over: AbortSignal, most: number, seconds?: number): Promise<{ code: number | null; out: Buffer; said: string }> {
  return new Promise(done => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env, cwd: '/', detached: true }), out: Buffer[] = []; let size = 0, said = ''; if (child.pid) groups.add(child.pid);
    const end = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* It has ended. */ } }, timer = seconds ? setTimeout(end, seconds * 1000) : undefined;
    if (over.aborted) end(); over.addEventListener('abort', end, { once: true });
    child.stdout.on('data', (part: Buffer) => { if ((size += part.length) > most) end(); else out.push(part); });
    child.stderr.on('data', (part: Buffer) => { if (said.length < 20_000) said += part.toString('utf8'); });
    const over_ = (code: number | null) => { clearTimeout(timer); over.removeEventListener('abort', end); end(); groups.delete(child.pid!); done({ code: size > most ? null : code, out: Buffer.concat(out), said }); };
    child.once('error', () => over_(null)).once('close', over_);
  });
}
const sizeOf = (folder: string): number => { let sum = 0; try { for (const e of readdirSync(folder, { withFileTypes: true, recursive: true })) if (e.isFile()) try { sum += statSync(join(e.parentPath, e.name)).size; } catch { /* It was there a moment ago. */ } } catch { /* The same. */ } return sum; };

/** With Docker the container has a limit. With Node this looks once a second at what every program that was started here takes, because a server can fill memory with a few kilobytes. Where that can’t be seen, a fetch ends at the first look. */
function heavier(tell: (problem: Problem) => void): () => void {
  if (process.env.WIBLET_PRIVATE) return () => {};
  let busy = false;
  const every = setInterval(() => {
    if (busy || !groups.size) return; busy = true;
    const child = spawn('ps', ['-A', '-o', 'pgid=,rss='], { stdio: ['ignore', 'pipe', 'ignore'] }); let said = '';
    child.once('error', () => tell('failed')).once('close', code => { busy = false; let sum = 0, all = 0; for (const line of said.split('\n')) { const [group, size] = line.trim().split(/\s+/).map(Number); if (size! > 0) all++; if (groups.has(group!)) sum += size!; } if (code !== 0 || !all) tell('failed'); else if (sum * 1024 > LIMITS.memory) tell('too-large'); }); child.stdout.on('data', d => { said += d; });
  }, 1000); every.unref();
  return () => clearInterval(every);
}

/** Which of our own words fit. What a server or Git says is only looked through here and never passed on. */
export function problemOf(said: string, keyed: boolean): Problem {
  const has = (re: RegExp) => re.test(said);
  return has(/SSL CA cert|certificate verify locations/i) ? 'certificate' // First, because it also speaks of access rights.
    : has(/couldn't find remote ref|Remote branch .* not found/i) ? 'no-branch'
    : has(/Host key verification failed|REMOTE HOST IDENTIFICATION/i) ? 'other-server'
      : has(/Permission denied \(|Too many authentication failures|sign_and_send_pubkey|agent refused/i) ? keyed ? 'refused-key' : 'locked'
        : has(/returned error: 30[1-8]|unable to update url base from redirection/i) ? 'moved'
          : has(/could not read Username|Authentication failed|Access denied|returned error: 40[13]|repository '.*' not found|returned error: 404/i) ? 'locked'
            : has(/Repository not found|could not be found|does not exist|not appear to be a git repository|correct access rights|not allowed|access rights/i) ? 'no-access'
              : has(/certificate|SSL|TLS/i) ? 'certificate'
                : has(/Could not resolve|Failed to connect|Couldn't connect|timed out|Connection refused|No route to host|unreachable|Connection (?:closed|reset)|Operation too slow|Empty reply/i) ? 'unreachable' : 'failed';
}

/** For curl: this name leads to this address and is never looked up again. Git takes a name with a dot after it for the same server, and curl doesn’t, so that one is there too. */
export const pinned = (host: string, port: number, ip: string): string[] => [host, `${host}.`].map(name => `${name}:${port}:${ip.includes(':') ? `[${ip}]` : ip}`);
/** Whether anything speaks there at all. Git has no limit for that part. Who it is, Git looks at. */
const speaks = (host: string, ip: string, port: number, over: AbortSignal, seconds: number) => new Promise<boolean>(done => {
  const line = tls({ host: ip, port, ...(isIP(host) ? {} : { servername: host }), rejectUnauthorized: false }), end = (yes: boolean) => { clearTimeout(timer); over.removeEventListener('abort', no); line.destroy(); done(yes); }, no = () => end(false), timer = setTimeout(no, seconds * 1000);
  over.addEventListener('abort', no, { once: true }); line.once('secureConnect', () => end(true)).on('error', error => end(!['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'ECONNRESET'].includes((error as { code?: string }).code ?? '')));
});
/** Git 2.37 was the first that listens to `http.curloptResolve`. An older one says nothing and looks the name up itself. */
export const isNewEnough = (said: string): boolean => { const [, major, minor] = /^git version (\d+)\.(\d+)/.exec(said) ?? []; return Number(major) > 2 || Number(major) === 2 && Number(minor) >= 37; };

/** Answers one question. Everything it writes is in a folder of its own, which is gone afterwards. */
export async function fetched({ said, over }: Pick<Asked, 'said' | 'over'>, { agents = process.env.WIBLET_AGENTS, allowed = nearby(), ca = process.env.WIBLET_GIT_CA, find = lookUp } = {}): Promise<Message> {
  const room = mkdtempSync(join(process.env.WIBLET_FETCH_ROOM ?? tmpdir(), 'wiblet-fetch-')), stop = new AbortController(); let why: Problem | undefined;
  const end = (problem?: Problem) => { why ??= problem; stop.abort(); }, gone = () => end();
  over.addEventListener('abort', gone, { once: true }); if (over.aborted) end();
  const late = setTimeout(() => end('too-long'), LIMITS.seconds * 1000), watch = setInterval(() => { if (sizeOf(room) > LIMITS.disk) end('too-large'); }, 250), heavy = heavier(end);
  try { return await answered(said as Question, room, stop.signal, { agents, allowed, ca, find }); }
  catch (error) { if (why) return { said: { problem: why }, bytes: [] }; if (error instanceof Stop) return { said: error.said, bytes: [] }; return { said: { problem: 'failed' }, bytes: [] }; }
  finally { clearTimeout(late); clearInterval(watch); heavy(); over.removeEventListener('abort', gone); stop.abort(); rmSync(room, { recursive: true, force: true }); }
}

async function answered(q: Question, room: string, over: AbortSignal, { agents, allowed, ca, find }: { agents: string | undefined; allowed: Set<string>; ca: string | undefined; find: typeof lookUp }): Promise<Message> {
  const { what, at, branch, folder, agreed, key } = Object(q) as Question;
  // Whoever asks has looked at these too. This program doesn’t count on it.
  if (!isAddress(at) || what === 'take' && (!isBranch(branch) || folder !== undefined && !isFolder(folder)) || what !== 'take' && what !== 'look') throw new Stop('address');
  if (key && (!/^(?:ssh|ecdsa)-[a-z0-9-]+ [A-Za-z0-9+/]+={0,2}$/.test(key.public) || !/^[0-9a-f]{16}$/.test(key.agent) || !agents)) throw new Stop('address');
  const { host, port, ssh } = at, found = await reach(host, port, allowed, find);
  if (typeof found === 'string') throw new Stop(found);
  const { ip } = found, home = join(room, 'home'), objects = join(room, 'objects'); mkdirSync(home); mkdirSync(objects);
  // Nothing of this computer’s own settings, of whoever started this, or of the repository counts.
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, XDG_CONFIG_HOME: home, TMPDIR: room, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '/bin/false', SSH_ASKPASS_REQUIRE: 'never', GIT_ALLOW_PROTOCOL: ssh ? 'ssh' : 'https', GIT_ALLOC_LIMIT: '64m', GIT_PROTOCOL_FROM_USER: '0', GIT_NO_LAZY_FETCH: '1' };
  if (ssh) {
    const known = join(room, 'known'), scan = await program('ssh-keyscan', ['-T', String(LIMITS.connect), '-p', String(port), '-t', 'ed25519,ecdsa,rsa', ip], env, over, 100_000, LIMITS.connect * 2), shown = scanned(scan.out.toString('latin1'));
    if (!shown.length) throw new Stop('unreachable');
    const server = serverOf(at), right = keysOf(server) ?? (agreed ?? []), same = shown.filter(s => right.includes(s.sha256));
    if (!same.length) throw new Stop(right.length ? 'other-server' : 'unknown-server', { shown: shown.map(({ kind, sha256 }) => ({ kind, sha256 })) });
    // Only keys that were agreed to. SSH then refuses any other server at that address by itself.
    writeFileSync(known, same.map(s => `wiblet-server ${s.line}\n`).join(''), { mode: 0o600 });
    if (/['"$`\\\s]/.test(room + (agents ?? ''))) throw new Stop('failed'); // SSH and the shell would read these as something else.
    const half = join(room, 'key.pub'); if (key) { writeFileSync(half, `${key.public}\n`); chmodSync(half, 0o600); }
    const options = { BatchMode: 'yes', Port: port, HostName: ip, HostKeyAlias: 'wiblet-server', CheckHostIP: 'no', StrictHostKeyChecking: 'yes', UserKnownHostsFile: known, GlobalKnownHostsFile: '/dev/null', UpdateHostKeys: 'no', VerifyHostKeyDNS: 'no',
      IdentitiesOnly: 'yes', IdentityFile: key ? half : 'none', IdentityAgent: key ? join(agents!, key.agent) : 'none', PreferredAuthentications: 'publickey', PasswordAuthentication: 'no', KbdInteractiveAuthentication: 'no', GSSAPIAuthentication: 'no', HostbasedAuthentication: 'no',
      ConnectTimeout: LIMITS.connect, ConnectionAttempts: 1, ServerAliveInterval: LIMITS.quiet / 2, ServerAliveCountMax: 2, ControlMaster: 'no', ControlPath: 'none', ProxyCommand: 'none', ProxyJump: 'none', PermitLocalCommand: 'no', ClearAllForwardings: 'yes', ForwardAgent: 'no', ForwardX11: 'no', LogLevel: 'ERROR' };
    // Git gives this to a shell. All of it is ours or was looked at above: numbers, addresses and folders of this program.
    env.GIT_SSH_COMMAND = ['ssh', '-F', '/dev/null', '-T', ...Object.entries(options).flatMap(([name, value]) => ['-o', `'${name}=${String(value).replaceAll('%', '%%')}'`])].join(' '); env.GIT_SSH_VARIANT = 'ssh';
  }
  const settings: { [name: string]: string } = { 'protocol.version': '2', 'credential.helper': '', 'core.hooksPath': '/dev/null', 'core.fsmonitor': 'false', 'gc.auto': '0', 'maintenance.auto': 'false', 'fetch.recurseSubmodules': 'false', 'submodule.recurse': 'false', 'fetch.uriProtocols': '', 'transfer.bundleURI': 'false', 'fetch.fsckObjects': 'false', 'core.bigFileThreshold': '1m', 'pack.threads': '1', 'index.threads': '1',
    'http.followRedirects': 'false',
    // A server can tell Git to get a part from another address, and no setting turns that off. So everything goes by way of nowhere, but for the one server that was looked at.
    'http.proxy': 'http://255.255.255.255:1', [`http.https://${host}:${port}/.proxy`]: '', 'http.lowSpeedLimit': '100', 'http.lowSpeedTime': String(LIMITS.quiet), 'http.sslVerify': 'true', ...(ca ? { 'http.sslCAInfo': ca } : {}) };
  const git = (args: string[], most = 1_000_000) => program('git', [...Object.entries(settings).flatMap(([name, value]) => ['-c', `${name}=${value}`]), ...pinned(host, port, ip).flatMap(pin => ['-c', `http.curloptResolve=${pin}`]), ...args], env, over, most);
  const version = (await program('git', ['--version'], env, over, 1000)).out.toString('latin1'); if (ssh ? !version : !isNewEnough(version)) { over.throwIfAborted(); throw new Stop('old-git'); }
  if (!ssh && !await speaks(host, ip, port, over, LIMITS.connect)) { over.throwIfAborted(); throw new Stop('unreachable'); }
  /** An address without `.git` is sent on by some hosts. That one step is tried by ourselves. */
  const asked = async (args: (url: string) => string[], most?: number): Promise<{ out: Buffer; url: string }> => {
    for (const path of ssh || at.path.endsWith('.git') ? [at.path] : [at.path, `${at.path}.git`]) {
      const url = urlOf({ ...at, path }), { code, out, said } = await git(args(url), most);
      if (code === 0) return { out, url };
      over.throwIfAborted();
      console.error('SAID', code, said);
      const problem = code === null ? 'too-large' : problemOf(said, !!key);
      if (!(problem === 'moved' && path === at.path && !path.endsWith('.git'))) throw new Stop(problem);
    }
    throw new Stop('moved');
  };

  if (what === 'look') {
    const { out } = await asked(url => ['ls-remote', '--symref', '--', url, 'HEAD', 'refs/heads/*'], 4_000_000), lines = out.toString('utf8').split('\n');
    const head = lines.flatMap(l => /^ref: refs\/heads\/(\S+)\tHEAD$/.exec(l)?.[1] ?? [])[0], all = lines.flatMap(l => /^[0-9a-f]{40,64}\trefs\/heads\/(\S+)$/.exec(l)?.[1] ?? []).filter(isBranch);
    if (!all.length) throw new Stop(out.length ? 'no-branch' : 'empty');
    return { said: { branches: [...new Set([...head && all.includes(head) ? [head] : [], ...all.sort()])].slice(0, LIMITS.branches) }, bytes: [] };
  }

  const bare = await program('git', ['init', '--quiet', '--bare', '--template=', objects], env, over, 1000);
  if (bare.code !== 0) throw new Stop('failed');
  const mine = 'refs/wiblet/in';
  await asked(url => ['-C', objects, 'fetch', '--quiet', '--depth', '1', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', '--', url, `+refs/heads/${branch}:${mine}`]);
  if (sizeOf(room) > LIMITS.disk) throw new Stop('too-large'); // It can have come between two looks.
  const own = ask(objects, env, over), commit = await own(['cat-file', 'commit', mine], 1_000_000), id = (await own(['rev-parse', '--verify', `${mine}^{commit}`], 200)).toString('latin1').trim();
  const all: Listed[] = await listOf(objects, env, over, id, LIMITS.entries).catch(error => { over.throwIfAborted(); throw error instanceof RangeError ? new Stop('too-large') : error; });
  // Where the site is, however far in. One at the top counts before any other, and a folder that was named needn’t be among those that are listed.
  const sites = all.filter(f => f.file && /(?:^|\/)wiblet\.json$/.test(f.name)).map(f => f.name.slice(0, -'wiblet.json'.length).replace(/\/$/, '')).filter(isFolder).filter(f => !/(?:^|\/)node_modules(?:\/|$)/.test(f)).sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : 1));
  if (folder !== undefined && !sites.includes(folder)) throw new Stop('no-folder');
  const one = folder ?? (sites.includes('') || sites.length === 1 ? sites[0] : undefined);
  if (one === undefined) { if (!sites.length) { const which = kindOf(all.map(f => f.name)); throw new Stop('no-site', which ? { which } : {}); } return { said: { folders: sites.slice(0, LIMITS.folders) }, bytes: [] }; }
  const { names, bytes, left } = await own.files(all.filter(f => one === '' || f.name.startsWith(`${one}/`)).map(f => ({ ...f, name: one === '' ? f.name : f.name.slice(one.length + 1) })), LIMITS).catch(error => { over.throwIfAborted(); throw error instanceof RangeError ? new Stop('too-large') : error; });
  return { said: { commit: { id, at: commitOf(commit) }, folder: one, names, left }, bytes };
}

if (import.meta.main) await answerAs(asked => fetched(asked), { most: 100_000, atOnce: 1 });
