// Adapted from the recovery guard at 1882ad6b. Keep the two fixture labels distinct.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';

// Exact local PostgreSQL 17.11 build for the reviewed Apple Silicon rehearsal.
const image = 'sha256:a470461db3d4079fb4cb545328a6ef7c7d1ffc33e6981f5d3e2cfda1634d297e';
const digest = 'postgres@sha256:2d2b8998d31037bf721cfdf764d76ba74171b4fab3431b7f72c27c56ddbdf9e3';
const docker = '/Applications/OrbStack.app/Contents/MacOS/xbin/docker';
const helper = '/Applications/OrbStack.app/Contents/Frameworks/OrbStack Helper.app/Contents/MacOS/OrbStack Helper';
const label = 'org.wiblet.plugin-ops';

function guard(valid: unknown): asserts valid {
  if (!valid) throw new Error('Plugin operation fixture identity check failed');
}

export function checkLocal(env: NodeJS.ProcessEnv, socket: string, canonical: string, home: string, listener: string) {
  guard(!Object.keys(env).some(k => /^(DOCKER_|COMPOSE_|CONTAINER_HOST$|SSH_CONNECTION$|SSH_TTY$|SSH_CLIENT$|(?:ALL|HTTP|HTTPS)_PROXY$)/i.test(k)));
  guard(socket === join(home, '.orbstack/run/docker.sock') && canonical === socket && listener === helper);
}

type Run = (...args: string[]) => string;
export function localDocker(): Run {
  guard(process.platform === 'darwin' && process.arch === 'arm64');
  const { uid, homedir } = userInfo();
  const socket = join(homedir, '.orbstack/run/docker.sock');
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: homedir };
  const run = (bin: string, args: string[]) => execFileSync(bin, args, { env, encoding: 'utf8', timeout: 15_000 }).trim();
  const initial = lstatSync(socket);
  guard(initial.isSocket() && initial.uid === uid && !(initial.mode & 0o022));
  const listeners = run('/usr/sbin/lsof', ['-nP', '-Fpcn', '--', socket]).split('\n').filter(s => /^p\d+$/.test(s));
  guard(listeners.length === 1);
  const listener = run('/bin/ps', ['-p', listeners[0]!.slice(1), '-o', 'comm=']);
  checkLocal(process.env, socket, realpathSync(socket), homedir, listener);
  guard(realpathSync(docker) === docker + '-tools');
  return (...args) => {
    const current = lstatSync(socket);
    guard(realpathSync(docker) === docker + '-tools' && current.isSocket() && current.uid === uid && current.dev === initial.dev && current.ino === initial.ino &&
      current.mode === initial.mode && realpathSync(socket) === socket);
    return run(docker, ['--config', '/var/empty', '--host', 'unix://' + socket, ...args]);
  };
}

export function preflight(run: Run) {
  guard(run('info', '--format', '{{.OperatingSystem}} {{.OSType}} {{.Architecture}}') === 'OrbStack linux aarch64');
  const [id, platform, digests] = run('image', 'inspect', image, '--format',
    '{{.Id}} {{.Os}}/{{.Architecture}} {{json .RepoDigests}}').split(' ');
  const refs: unknown = JSON.parse(digests!);
  guard(id === image && platform === 'linux/arm64' && Array.isArray(refs) && refs.includes(digest));
}

function exact(value: string) {
  guard(/^[0-9a-f]{64}$/.test(value));
  return value;
}

/** Allocate only after preflight. The test registers cleanup before starting the fixture. */
export function disposable(run: Run) {
  const token = randomUUID(), name = 'plugin-ops-' + token, network = name + '-net';
  const ownership = label + '=' + token;
  let net = '', id = '', published = 0;
  function inspect(kind: 'network' | 'container', resource: string, fields: string[]) {
    const format = fields.map(field => '{{json .' + field + '}}').join('\n');
    return run(kind, 'inspect', '--format', format, exact(resource)).split('\n').map(value => JSON.parse(value));
  }
  function checkNet(attached: boolean) {
    const [found, title, labels, driver, members] = inspect('network', net, ['Id', 'Name', 'Labels', 'Driver', 'Containers']);
    guard(found === net && title === network && labels?.[label] === token && driver === 'bridge');
    const ids = Object.keys(members ?? {});
    guard(attached ? ids.length === 1 && ids[0] === id : ids.length === 0);
  }
  function checkContainer() {
    const [found, title, labels, build, mode, running, networks, ports, tmpfs] = inspect('container', id,
      ['Id', 'Name', 'Config.Labels', 'Image', 'HostConfig.NetworkMode', 'State.Running', 'NetworkSettings.Networks', 'NetworkSettings.Ports', 'HostConfig.Tmpfs']);
    guard(found === id && title === '/' + name && labels?.[label] === token && build === image && (mode === net || mode === network));
    guard(tmpfs && Object.keys(tmpfs).length === 1 && Object.hasOwn(tmpfs, '/var/lib/postgresql/data'));
    guard(typeof running === 'boolean');
    checkNet(running);
    if (!running) return null;
    guard(Object.keys(networks).length === 1 && Object.values<{ NetworkID: string }>(networks)[0]?.NetworkID === net);
    const bindings = ports?.['5432/tcp'];
    guard(Object.keys(ports).length === 1 && bindings?.length === 1 && bindings[0].HostIp === '127.0.0.1');
    const port = Number(bindings[0].HostPort);
    guard(Number.isInteger(port) && port > 0 && port <= 65535 && (!published || port === published));
    return port;
  }
  return {
    start(password: string) {
      guard(!net && !id);
      preflight(run);
      net = exact(run('network', 'create', '--driver', 'bridge', '--label', ownership, network));
      checkNet(false);
      id = exact(run('container', 'create', '--pull=never', '--platform', 'linux/arm64', '--name', name, '--label', ownership,
        '--network', net, '--publish', '127.0.0.1::5432', '--tmpfs', '/var/lib/postgresql/data',
        '--env', 'POSTGRES_PASSWORD=' + password, image));
      guard(checkContainer() === null);
      run('container', 'start', id);
      const port = checkContainer();
      guard(port !== null);
      published = port;
      return port;
    },
    verify(port: number) { guard(checkContainer() === port); },
    ready(port: number) {
      guard(checkContainer() === port);
      try { run('exec', id, 'pg_isready', '-q', '-h', '127.0.0.1', '-U', 'postgres'); return true; }
      catch { return false; }
    },
    close() {
      if (id) {
        if (checkContainer() !== null) run('container', 'stop', '--timeout', '3', id);
        guard(checkContainer() === null);
        run('container', 'rm', id);
        id = '';
      }
      if (net) {
        checkNet(false);
        run('network', 'rm', net);
        net = '';
      }
    },
  };
}
