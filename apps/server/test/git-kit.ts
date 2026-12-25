import type { Ask, State } from '../src/origin/state.ts';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as web } from 'node:https';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';

// A made-up private repository, on an SSH server and a web server of this computer. Every key in it is made for the one test.

const quiet = { stdio: ['ignore', 'pipe', 'pipe'] as ['ignore', 'pipe', 'pipe'] };
export const git = (at: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=Kit', '-c', 'user.email=kit@example.test', '-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always', ...args], { cwd: at, encoding: 'utf8', ...quiet }).trim();
export const free = () => new Promise<number>(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => ok(port)); }); });
export const madeKey = (at: string, name: string, passphrase = '', kind = 'ed25519') => { const file = join(at, name); execFileSync('ssh-keygen', ['-q', '-t', kind, ...(kind === 'rsa' ? ['-b', '2048'] : []), '-N', passphrase, '-C', 'made-up', '-f', file], quiet); return { file, private: readFileSync(file, 'utf8'), public: readFileSync(`${file}.pub`, 'utf8').trim().split(' ').slice(0, 2).join(' ') }; };
export const put = (at: string, files: { [name: string]: string | Buffer | { link: string } }) => { for (const [name, what] of Object.entries(files)) { const file = join(at, name); mkdirSync(dirname(file), { recursive: true }); if (typeof what === 'object' && 'link' in what) symlinkSync(what.link, file); else writeFileSync(file, what); } };

/** A folder of its own, with one repository in it that `files` are committed to. */
export function repository(files: Parameters<typeof put>[1]) {
  const dir = mkdtempSync(join(tmpdir(), 'wiblet-git-')), work = join(dir, 'work'), bare = join(dir, 'yard.git'); chmodSync(dir, 0o755);
  mkdirSync(work); git(work, 'init', '-q'); put(work, files); git(work, 'add', '-A', '-f'); git(work, 'commit', '-qm', 'First'); git(dir, 'clone', '-q', '--bare', work, bare);
  return { dir, work, bare, push: () => { git(work, 'add', '-A', '-f'); git(work, 'commit', '-qam', 'More'); git(work, 'push', '-qf', bare, 'main'); }, done: () => rmSync(dir, { recursive: true, force: true }) };
}
export const fingerprint = (file: string) => /SHA256:(\S+)/.exec(execFileSync('ssh-keygen', ['-lf', file], { encoding: 'utf8' }))![1]!;
/** Lets in whoever has one of `keys`, to read. It writes down what it was asked. */
export async function sshServer(dir: string, keys: () => string[], listen = '127.0.0.1', /** Host keys to show, in place of one of its own. */ hosts?: string[]) {
  const port = await free(), at = mkdtempSync(join(dir, 'sshd-')), host = madeKey(at, 'host'), allowed = join(at, 'allowed'), config = join(at, 'config'), log = join(at, 'log');
  const let_in = () => writeFileSync(allowed, keys().map(k => `restrict ${k}\n`).join(''), { mode: 0o600 }); let_in();
  if (process.getuid?.() === 0 && !existsSync('/run/sshd')) mkdirSync('/run/sshd', { mode: 0o755 });
  writeFileSync(config, `Port ${port}\nListenAddress ${listen}\n${(hosts ?? [host.file]).map(file => `HostKey ${file}\n`).join('')}AuthorizedKeysFile ${allowed}\nPidFile none\nUsePAM no\nStrictModes no\nPermitRootLogin prohibit-password\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nLogLevel VERBOSE\n`);
  // From 9.8 on it stops answering an address that tried too often, and here everyone comes from the same one. An older one doesn’t know the word.
  const was = readFileSync(config, 'utf8'); writeFileSync(config, `${was}PerSourcePenalties no\n`); try { execFileSync('/usr/sbin/sshd', ['-t', '-f', config], { stdio: 'ignore' }); } catch { writeFileSync(config, was); }
  const start = () => spawn('/usr/sbin/sshd', ['-D', '-e', '-f', config], { stdio: ['ignore', 'ignore', 'pipe'] });
  const child = start(); let said = ''; child.stderr.on('data', d => { said += d; }); writeFileSync(log, '');
  for (let n = 0; !said.includes('listening') && n < 100; n++) await new Promise(ok => setTimeout(ok, 50));
  return { port, user: userInfo().username, fingerprint: fingerprint(host.file), said: () => said, letIn: let_in, stop: () => { child.kill('SIGKILL'); } };
}
/** The same repository over HTTPS, for `password` or for anyone. `answer` can take a request over. */
export async function webServer(dir: string, { open = true, answer, change = b => b }: { open?: boolean; /** What a hostile server makes of Git’s own answer. */ change?: (body: Buffer) => Buffer; answer?: (path: string) => { status: number; headers?: { [name: string]: string }; body?: string; endless?: string } | undefined } = {}) {
  const key = join(dir, 'web.key'), cert = join(dir, 'web.crt'); if (!existsSync(key)) execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-pkeyopt', 'ec_param_enc:named_curve', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,DNS:made-up.example', '-keyout', key, '-out', cert], quiet);
  const asked: string[] = [], server = web({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    asked.push(req.url!); const own = answer?.(req.url!);
    if (own) { res.writeHead(own.status, own.headers); if (own.endless === '') return res.flushHeaders(); /* And nothing more. */ if (own.endless) { const more = () => { while (!res.destroyed && res.write(own.endless!)); }; res.on('drain', more); return more(); } return res.end(own.body); }
    if (!open) { res.writeHead(401, { 'www-authenticate': 'Basic realm="made up"' }); return res.end(); }
    const [path = '', query = ''] = req.url!.split('?'), cgi = spawn('git', ['http-backend'], { stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH, GIT_PROJECT_ROOT: dir, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: path, QUERY_STRING: query, REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] ?? '', HTTP_CONTENT_ENCODING: req.headers['content-encoding'] ?? '', GIT_PROTOCOL: String(req.headers['git-protocol'] ?? ''), GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: '*' } });
    req.pipe(cgi.stdin); const parts: Buffer[] = []; cgi.stdout.on('data', p => parts.push(p)).on('end', () => {
      const all = Buffer.concat(parts), end = all.indexOf('\r\n\r\n'), headers = Object.fromEntries(all.toString('latin1', 0, end).split('\r\n').map(l => { const at = l.indexOf(':'); return [l.slice(0, at), l.slice(at + 1).trim()]; })), status = Number(headers.Status?.slice(0, 3) ?? 200); delete headers.Status;
      res.writeHead(status, headers); delete headers['Content-Length']; res.end(change(all.subarray(end + 4)));
    });
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  return { port: (server.address() as AddressInfo).port, ca: cert, asked, stop: () => { server.closeAllConnections(); server.close(); } };
}

type Meant = Extract<Ask, { address: string }>['do'];
/** An ask as a screen sends it, with the repository that it shows. */
export type Pressed = Exclude<Ask, { do: Exclude<Meant, 'connect'> }> | { do: 'make-key'; name: string } | { do: 'add-key'; name: string; key: string; passphrase: string } | { do: 'use-key'; id: string } | { do: 'fetch'; branch: string; folder?: string };
export const pressed = (what: Ask | Pressed, on: State | null): Ask => ['make-key', 'add-key', 'use-key', 'fetch'].includes(what.do) && !('address' in what) ? { address: on?.repository?.address ?? '', ...what } as Ask : what as Ask;
