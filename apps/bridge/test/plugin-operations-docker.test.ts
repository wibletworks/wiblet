// Adapted from the recovery guard at 1882ad6b. Keep the two fixture labels distinct.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLocal, disposable } from './plugin-operations-docker.ts';

const image = 'sha256:a470461db3d4079fb4cb545328a6ef7c7d1ffc33e6981f5d3e2cfda1634d297e';
const digest = 'postgres@sha256:2d2b8998d31037bf721cfdf764d76ba74171b4fab3431b7f72c27c56ddbdf9e3';
const net = '1'.repeat(64), id = '2'.repeat(64);
const label = 'org.wiblet.plugin-ops';

test('only the canonical local socket and expected helper without overrides qualify', () => {
  const path = '/Users/example/.orbstack/run/docker.sock';
  const helper = '/Applications/OrbStack.app/Contents/Frameworks/OrbStack Helper.app/Contents/MacOS/OrbStack Helper';
  const validate = (env: NodeJS.ProcessEnv, file = path, real = path, process = helper) =>
    checkLocal(env, file, real, '/Users/example', process);
  validate({});
  for (const key of ['DOCKER_CONTEXT', 'DOCKER_HOST', 'DOCKER_TLS_VERIFY', 'DOCKER_CONFIG', 'SSH_CONNECTION', 'https_proxy']) {
    assert.throws(() => validate({ [key]: 'override' }));
  }
  assert.throws(() => validate({}, path, '/tmp/socket'));
  assert.throws(() => validate({}, '/tmp/socket', '/tmp/socket'));
  assert.throws(() => validate({}, path, path, '/usr/bin/ssh'));
});

// No Docker calls. Exercise the same guard and resource lifecycle against scripted inspect results.
function simulation() {
  const calls: string[][] = [];
  let token = '', network = '', name = '', running = false;
  const value = (args: string[], flag: string) => args[args.indexOf(flag) + 1]!;
  const fields = (...values: unknown[]) => values.map(v => JSON.stringify(v)).join('\n');
  const state = { fault: '', calls };
  const fixture = disposable((...args) => {
    calls.push(args);
    const fault = state.fault;
    const labels = { [label]: token };
    switch (args.slice(0, 2).join(' ')) {
      case 'info --format': return 'OrbStack linux aarch64';
      case 'image inspect':
        assert.equal(args[2], image);
        return [fault === 'image' ? 'postgres:17.11' : image, fault === 'platform' ? 'linux/amd64' : 'linux/arm64',
          JSON.stringify([fault === 'digest' ? 'different' : digest])].join(' ');
      case 'network create':
        network = args.at(-1)!;
        token = value(args, '--label').split('=')[1]!;
        assert.equal(network, 'plugin-ops-' + token + '-net');
        return net;
      case 'network inspect':
        assert.equal(args.at(-1), net);
        return fields(fault === 'network' ? id : net, network, fault === 'netLabel' ? {} : labels, 'bridge',
          fault === 'shared' ? { other: {} } : running ? { [id]: {} } : {});
      case 'container create':
        name = value(args, '--name');
        assert.equal(name, 'plugin-ops-' + token);
        assert.equal(value(args, '--network'), net);
        assert.equal(value(args, '--label'), label + '=' + token);
        assert.equal(value(args, '--publish'), '127.0.0.1::5432');
        assert.equal(value(args, '--tmpfs'), '/var/lib/postgresql/data');
        assert.equal(value(args, '--platform'), 'linux/arm64');
        assert.ok(args.includes('--pull=never'));
        assert.equal(args.at(-1), image);
        return id;
      case 'container inspect':
        assert.equal(args.at(-1), id);
        return fields(fault === 'container' ? net : id, '/' + name, fault === 'label' ? {} : labels, image, net, running,
          { [network]: { NetworkID: fault === 'attachment' ? id : net } },
          { '5432/tcp': [{ HostIp: fault === 'port' ? '0.0.0.0' : '127.0.0.1', HostPort: fault === 'rebound' ? '49153' : '49152' }] },
          fault === 'disk' ? {} : { '/var/lib/postgresql/data': '' });
      case 'container start': running = true; break;
      case 'container stop': running = false; break;
      case 'container rm': case 'network rm': break;
      default: assert.equal(args[0], 'exec'); assert.equal(args[1], id); return '';
    }
    assert.equal(args.at(-1), args[0] === 'network' ? net : id);
    return '';
  });
  return { fixture, state };
}

test('run and remove only the labelled fixture by immutable IDs', () => {
  const { fixture, state } = simulation();
  const port = fixture.start('synthetic');
  assert.equal(fixture.ready(port), true);
  fixture.close();
  assert.deepEqual(state.calls.filter(args => args[1] === 'rm'), [['container', 'rm', id], ['network', 'rm', net]]);
});

test('reject a changed build before creation and refuse operations and cleanup on ownership drift', () => {
  for (const fault of ['platform', 'digest', 'image']) {
    const { fixture, state } = simulation();
    state.fault = fault;
    assert.throws(() => fixture.start('synthetic'));
    assert.equal(state.calls.length, 2);
  }
  for (const fault of ['network', 'netLabel', 'shared', 'container', 'label', 'port', 'attachment', 'disk', 'rebound']) {
    const { fixture, state } = simulation();
    const port = fixture.start('synthetic');
    state.fault = fault;
    assert.throws(() => fixture.ready(port));
    assert.throws(() => fixture.close());
    assert.ok(!state.calls.some(args => args[0] === 'exec' || ['stop', 'rm'].includes(args[1]!)));
  }
});
