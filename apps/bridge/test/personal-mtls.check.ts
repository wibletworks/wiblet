// Manual, separately allocated. No test discovery, installation, provider or container.
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { decisionBytes, personalHost } from '../../../internal/bridge/personal-host.ts';
import { fingerprint, reviewWire, scopeOf, type Proposal } from '../../../internal/bridge/personal-review.ts';
import { mountPersonalControl, personalDispatch } from '../../../internal/bridge/personal-transport.ts';
import type { PersonalDriver } from '../../../internal/bridge/personal-lifecycle.ts';

type Side = 'management' | 'device';

const host = '127.0.0.1';
const binary = '/usr/bin/openssl';
const pin = '62533f2899b7a79e5768dbfe28dc76d7518279945632db955416e32733f8db45';

function certificate(dir: string, side: Side) {
  const stat = lstatSync(binary);
  assert.ok(stat.isFile() && stat.uid === 0 && !(stat.mode & 0o022) && realpathSync(binary) === binary);
  assert.equal(createHash('sha256').update(readFileSync(binary)).digest('hex'), pin);
  const config = join(dir, side + '.conf'), path = join(dir, side + '.key');
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const key = pair.privateKey.export({ format: 'pem', type: 'pkcs8' });
  writeFileSync(config, '[req]\nprompt=no\ndistinguished_name=subject\nx509_extensions=ext\n[subject]\nCN=127.0.0.1\nOU=' + side + '\n[ext]\n' +
    'subjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=' +
    (side === 'management' ? 'serverAuth' : 'clientAuth') + '\n', { mode: 0o600, flag: 'wx' });
  writeFileSync(path, key, { mode: 0o600, flag: 'wx' });
  try {
    const cert = execFileSync(binary, ['req','-new','-x509','-sha256','-days','1','-config',config,'-key',path],
      { cwd: dir, env: { PATH: '/bin', HOME: dir, OPENSSL_CONF: config }, timeout: 4000,
        maxBuffer: 8192, stdio: ['ignore','pipe','ignore'] });
    const leaf = new X509Certificate(cert);
    assert.ok(!leaf.ca && leaf.checkIP(host) && leaf.checkPrivateKey(pair.privateKey));
    return { cert, key: Buffer.from(key), digest: fingerprint(leaf.publicKey) };
  } finally { unlinkSync(path); unlinkSync(config); }
}
const env = { PATH: '/usr/bin:/bin', HOME: process.env.HOME!, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' };
const git = (...args: string[]) => execFileSync('/usr/bin/git', ['--no-replace-objects', ...args],
  { env, timeout: 5000, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }).trim();
const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const signer = 'G SHA256:eck7qOgpYDXzMUz0rMjpdbmWAFLsoXb7WFQgshasXGk';
function guard() {
  assert.equal(process.platform, 'darwin');
  assert.equal(process.arch, 'arm64');
  assert.ok(process.getuid!() > 0 && process.getuid!() === process.geteuid!());
  assert.deepEqual(process.execArgv, []);
  assert.ok(Object.keys(process.env).every(k => ['HOME','PATH','__CF_USER_TEXT_ENCODING'].includes(k)));
  assert.equal(hash(process.execPath), '0d78c9bca217f53c2dc21a067246ee4a81c1f4fa111ee64d572b45fa1ff39189');
  assert.equal(hash(binary), pin);
  const [, , mode, tree, allocation] = process.argv;
  assert.ok(tree && /^[0-9a-f]{40}$/.test(tree));
  assert.equal(process.cwd(), git('rev-parse','--show-toplevel'));
  assert.equal(git('ls-files','--others','--exclude-standard'), '');
  git('diff','--exit-code','--cached',tree,'--');
  git('diff','--exit-code',tree,'--');
  if (mode === '--check' && process.argv.length === 4) return;
  assert.ok(mode === '--allocated-personal-mtls' && allocation && /^[0-9a-f]{40}$/.test(allocation) && process.argv.length === 5);
  const head = git('rev-parse','HEAD');
  assert.equal(git('status','--porcelain','--untracked-files=all'), '');
  assert.equal(git('log','-1','--format=%T %G? %GF',head), tree + ' ' + signer);
  assert.equal(git('log','-1','--format=%P %T %G? %GF',allocation), head + ' ' + tree + ' ' + signer);
  const body = git('log','-1','--format=%B',allocation);
  const [,, ,from,until] = body.split(' ');
  const start = Number(from), end = Number(until);
  assert.equal(body, ['personal-mtls-v1',head,tree,start,end].join(' '));
  assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end) && end - start <= 600);
  const check = () => assert.ok(start * 1000 <= Date.now() && Date.now() + 45_000 < end * 1000);
  check();
  mkdirSync('/private/tmp/wiblet-personal-used-' + allocation, { mode: 0o700 });
  return check;
}

const worker = `
  const http = require('node:http');
  const page = require('node:fs').readFileSync('index.html');
  const site = http.createServer((request,response) => {
    if (request.method !== 'GET' || request.url !== '/') response.writeHead(404).end();
    else response.writeHead(200, {'Content-Type':'text/plain'}).end(page);
  });
  process.on('disconnect', () => process.exit(1));
  process.on('message', m => { if (m === 'stop') site.close(() => process.exit(0)); });
  setTimeout(() => process.exit(2), 20000).unref();
  site.listen(0,'127.0.0.1', () => process.send(site.address().port));
`;
async function until(test: () => boolean) {
  for (let n = 0; n < 100; n++) { if (test()) return; await delay(40); }
  throw Error('Private session did not settle');
}
async function exercise(root: string, check: () => void) {
  const page = 'Synthetic private preview', project = sha256('fixture'), site = 'gallery';
  const files = { 'index.html': sha256(page) }, digest = sha256(JSON.stringify([project, files]));
  const dist = join(root, 'dist');
  mkdirSync(dist, { mode: 0o700 });
  writeFileSync(join(root, 'template.tsx'), '');
  writeFileSync(join(root, 'wiblet.json'), JSON.stringify({ format: 1, id: site, name: 'Private', template: 'template.tsx' }));
  writeFileSync(join(dist, 'index.html'), page);
  writeFileSync(join(dist, 'wiblet-build.json'), JSON.stringify({
    format: 1, kind: 'fixture', publishable: false, site, project, digest, files }, null, 2) + '\n');
  const plan = JSON.parse(execFileSync(process.execPath, [join(process.cwd(), 'tools/developer-cli/cli.mjs'), 'bridge', 'plan', '--json'],
    { cwd: root, timeout: 5000, encoding: 'utf8', env: { HOME: root }, stdio: ['ignore','pipe','ignore'] })).result;
  assert.equal(plan.buildSha256, digest);
  check();
  const server = certificate(root, 'management'), client = certificate(root, 'device');
  const pair = () => generateKeyPairSync('ed25519');
  const owner = pair(), developer = pair(), device = pair(), management = pair();
  const environment = 'dev-7f32';
  const proposal: Proposal = { format: 1, owner: 'lake', ownerSha256: fingerprint(owner.publicKey),
    developerSha256: fingerprint(developer.publicKey), expiresAt: Date.now() + 60000,
    request: { installation: 'studio', site, stage: 'dev', environment, epoch: 1, developer: 'river',
      deviceSha256: fingerprint(device.publicKey), buildSha256: digest, capability: 'preview-synthetic',
      privateBridgeOrigin: 'https://10.0.0.1' } };
  const registry = personalHost({ scope: scopeOf(proposal.request), owner: proposal.owner, ownerKey: owner.publicKey,
    developerKey: developer.publicKey, deviceKey: device.publicKey, deadline: proposal.expiresAt },
    randomBytes(32).toString('hex'), { management: server.digest, bridge: client.digest });
  const pending = registry.request(reviewWire('request', proposal, developer.privateKey, device.privateKey));
  assert.ok(pending.ok);
  const { manifest } = pending;
  const proof = (role: 'owner' | 'developer' | 'device') => sign(null, decisionBytes(role, manifest),
    { owner, developer, device }[role].privateKey).toString('base64url');
  const approved = registry.approve(reviewWire('approve', proposal, owner.privateKey),
    canonical({ step: 'owner', signature: proof('owner') }));
  assert.ok(approved.ok);
  const { decision } = approved;
  const current = () => {
    const result = registry.confirm(reviewWire('status', proposal, developer.privateKey, device.privateKey),
      canonical({ step: 'developer', signature: proof('developer'), deviceSignature: proof('device') }));
    return result.ok ? result.decision : null;
  };
  const endpoint = { current, manifest, decision };
  check();
  const mount = await mountPersonalControl({ ...endpoint, cert: server.cert, key: server.key, peer: client.cert,
    identity: { privateKey: management.privateKey, peerKey: device.publicKey, managementKey: management.publicKey } });
  let child: ChildProcess | undefined, opened = 0, closed = 0, paired = 0;
  const driver: PersonalDriver = {
    admitted: target => target.decision === current() && target.stage === 'dev' && target.effects === 'capture',
    async pair(target) {
      const path = join(root, target.volume);
      mkdirSync(path, { mode: 0o700 });
      const identity = randomBytes(32).toString('hex');
      writeFileSync(join(path, 'identity'), identity, { flag: 'wx', mode: 0o600 });
      paired++;
      return identity;
    },
    async open(target, database, live) {
      check();
      assert.ok(live() && !child && mount.connected());
      assert.equal(readFileSync(join(root, target.volume, 'identity'), 'utf8'), database);
      const processHandle = child = spawn(process.execPath, ['--permission','--allow-fs-read=' + dist,'-e',worker],
        { cwd: dist, env: {}, stdio: ['ignore','ignore','ignore','ipc'] });
      const exited = once(processHandle, 'exit');
      const [port] = await once(processHandle, 'message', { signal: AbortSignal.timeout(4000) });
      assert.ok(Number.isInteger(port) && port > 1023 && port <= 65535);
      opened++;
      return { port, database, async healthy() {
        const response = await fetch('http://127.0.0.1:' + port, { redirect: 'error', signal: AbortSignal.timeout(2000) });
        return response.ok && await response.text() === page && live();
      }, async close() {
        processHandle.send('stop');
        assert.deepEqual(await exited, [0, null]);
        child = undefined;
        closed++;
      } };
    },
  };
  try {
    const dispatch = personalDispatch({ ...endpoint, cert: client.cert, key: client.key, peer: server.cert,
      identity: { privateKey: device.privateKey, peerKey: management.publicKey, managementKey: management.publicKey } },
      proposal, driver, mount);
    const args = (action: string) => ['--target', decision, action, ...action === 'start' ? ['--bridge'] : [],
      '--stage', 'dev', '--environment', environment];
    assert.equal((await dispatch(args('start').map(s => s === 'dev' ? 'production' : s), plan)).ok, false);
    assert.equal((await dispatch(args('start').map(s => s === decision ? '0'.repeat(64) : s), plan)).ok, false);
    assert.equal((await dispatch(args('start'), { ...plan, buildSha256: 'a'.repeat(64) })).ok, false);
    assert.ok(!mount.connected() && !paired);
    const running = await dispatch(args('start'), plan);
    assert.ok(running.ok && running.state === 'running' && mount.connected());
    assert.deepEqual(await dispatch(args('status')), running);
    assert.ok((await dispatch(args('stop'))).ok);
    await until(() => !mount.connected() && closed === 1);
    const again = await dispatch(args('reconnect'), plan);
    assert.ok(again.ok && again.state === 'running' && mount.connected());
    assert.ok(registry.withdraw(reviewWire('revoke', proposal, owner.privateKey)).ok);
    await until(() => closed === 2 && !mount.connected());
    assert.equal((await dispatch(args('reconnect'), plan)).ok, false);
    assert.deepEqual([paired, opened, closed], [1, 2, 2]);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
    }
    await mount.close();
  }
}

const check = guard();
if (check) {
  const root = mkdtempSync('/private/tmp/wiblet-personal-mtls-');
  const info = lstatSync(root);
  assert.ok(realpathSync(root) === root && info.uid === process.getuid!() && (info.mode & 0o777) === 0o700);
  const timeout = setTimeout(() => process.exit(2), 40000);
  try { await exercise(root, check); }
  finally {
    clearTimeout(timeout);
    assert.equal(lstatSync(root).ino, info.ino);
    rmSync(root, { recursive: true });
  }
  console.log('Personal Dev loopback mTLS, preview, reconnect, withdrawal and cleanup passed.');
} else console.log('Offline source check only. No certificates, listeners or workers started.');
