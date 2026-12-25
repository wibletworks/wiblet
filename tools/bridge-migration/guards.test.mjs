import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { assertFreshProject, assertLocalBuilder, dockerEndpoint, dockerEnvironment, helperBind, release, validateConfiguration } from './guards.mjs';

const dir = mkdtempSync(join(realpathSync(tmpdir()), 'wiblet-guard-test-')); mkdirSync(join(dir, 'projects'));
after(() => rmSync(dir, { recursive: true, force: true }));
const project = 'wb-move-0123456789abcdef0123456789abcdef-old', image = `${project}-app:before`;
const options = { project, dir, images: [image], ports: { PORT: '43210' } };
const model = () => ({ name: project, volumes: { data: { name: `${project}_data` } }, networks: {
  front: { name: `${project}_front`, driver_opts: { 'com.docker.network.bridge.enable_ip_masquerade': 'false' }, ipam: {} },
}, services: { app: { image, networks: { front: null }, ports: [{ host_ip: '127.0.0.1', published: '43210' }], volumes: [
  { type: 'volume', source: 'data', target: '/data', volume: {} },
  { type: 'bind', source: join(dir, 'projects'), target: '/app/projects', read_only: true, bind: {} },
] } } });
function rejects(change, message) { const m = model(); change(m, m.services.app); assert.throws(() => validateConfiguration(m, options), message); }

test('resolve a single local socket once and discard Docker and Compose endpoint overrides', () => {
  const inspect = context => { assert.equal(context, 'chosen'); return 'unix:///old/socket'; };
  assert.equal(dockerEndpoint({ DOCKER_CONTEXT: 'chosen' }, inspect, p => `/canonical${p}`, () => true), 'unix:///canonical/old/socket');
  const noInspect = () => assert.fail('an explicit host needs no context lookup');
  assert.equal(dockerEndpoint({ DOCKER_HOST: 'unix:///here/docker.sock' }, noInspect, p => p, () => true), 'unix:///here/docker.sock');
  assert.throws(() => dockerEndpoint({ DOCKER_HOST: 'unix:///here/docker.sock', DOCKER_CONTEXT: 'chosen' }, noInspect), /not both/);
  for (const host of ['ssh://remote', 'tcp://localhost:2375', 'unix://relative', 'unix:///socket?switch=remote']) assert.throws(() => dockerEndpoint({ DOCKER_HOST: host }, noInspect), /Unix-socket/);
  assert.throws(() => dockerEndpoint({ DOCKER_HOST: 'unix:///a-file' }, noInspect, p => p, () => false), /must be a socket/);
  assert.deepEqual(dockerEnvironment({ DOCKER_CONTEXT: 'remote', DOCKER_HOST: 'tcp://remote', BUILDX_BUILDER: 'remote', BUILDKIT_HOST: 'tcp://remote', COMPOSE_FILE: 'other', COMPOSE_PROFILES: 'stages', PORT: '43210' }), { COMPOSE_PROFILES: 'stages', PORT: '43210' });
});

test('use the pinned daemon builder, not a remote BuildKit worker', () => {
  const endpoint = 'unix:///tmp/docker.sock';
  assertLocalBuilder('Name: default\nDriver: docker\nEndpoint: default\n', endpoint);
  assertLocalBuilder(`Driver: docker\nEndpoint: ${endpoint}\n`, endpoint);
  assert.throws(() => assertLocalBuilder('Driver: remote\nEndpoint: tcp://builder\n', endpoint), /pinned Docker daemon/);
  assert.throws(() => assertLocalBuilder('Driver: docker\nEndpoint: other-context\n', endpoint), /pinned Docker daemon/);
  assert.throws(() => assertLocalBuilder('Driver: docker\nEndpoint: default\nEndpoint: other-context\n', endpoint), /pinned Docker daemon/);
});

test('accept only the expected project, image, loopback ports and declared local resources', () => {
  validateConfiguration(model(), options);
  rejects(m => { m.name = 'wiblet'; }, /unexpected Compose project/);
  rejects((_, s) => { s.image = 'wiblet-local-app'; }, /unexpected service/);
  rejects((_, s) => { s.container_name = 'wiblet'; }, /explicit container names/);
  for (const mode of ['host', 'bridge', 'service:db', 'container:installed']) rejects((_, s) => { s.network_mode = mode; }, /network_mode/);
  const isolated = model(); delete isolated.services.app.networks; isolated.services.app.network_mode = 'none'; validateConfiguration(isolated, options);
  rejects((_, s) => { s.ports[0].host_ip = '0.0.0.0'; }, /loopback ports/);
  rejects((_, s) => { s.ports[0].published = '43211'; }, /loopback ports/);
  rejects(m => { m.networks.front.external = true; }, /network must belong/);
  rejects(m => { m.networks.front.name = 'wiblet_front'; }, /network must belong/);
  rejects(m => { m.networks.front.name = `${project}_wrong`; }, /network must belong/);
  rejects(m => { m.networks.front.driver = 'macvlan'; }, /local bridge/);
  rejects(m => { m.networks.front.driver_opts = { parent: 'en0' }; }, /driver options/);
  rejects(m => { m.networks.front.ipam = { config: [{ subnet: '10.0.0.0/24' }] }; }, /default network address/);
  rejects((_, s) => { s.networks = { 'other': null }; }, /declared rehearsal networks/);
  rejects(m => { m.volumes.data.external = true; }, /volume must belong/);
  rejects(m => { m.volumes.data.name = 'wiblet_data'; }, /volume must belong/);
  rejects(m => { m.volumes.data.driver = 'nfs'; }, /local named volumes/);
  rejects(m => { m.volumes.data.driver_opts = { type: 'none', device: '/home/operator', o: 'bind' }; }, /driver mounts/);
  rejects((_, s) => { s.volumes[0].source = 'wiblet_data'; }, /declared rehearsal named volumes/);
  rejects((_, s) => { s.volumes[1].source = '/var/run/docker.sock'; }, /exported project code/);
  rejects((_, s) => { s.volumes[1].read_only = false; }, /read-only project mount/);
  rejects((_, s) => { s.volumes[1].type = 'npipe'; }, /unsupported mount kind/);
  rejects((_, s) => { s.volumes_from = ['container:operator']; }, /host\/resource access/);
  rejects((_, s) => { s.privileged = true; }, /host\/resource access/);
  rejects((_, s) => { s.use_api_socket = true; }, /host\/resource access/);
});

test('reject an archived project bind symlink that escapes the export', () => {
  const linked = join(dir, 'linked'); mkdirSync(linked); symlinkSync(join(dir, 'projects'), join(linked, 'projects'));
  const m = model(); m.services.app.volumes[1].source = join(linked, 'projects');
  assert.throws(() => validateConfiguration(m, { ...options, dir: linked }), /exported project code/);
});

test('reject pre-existing resources by project prefix or Compose label, and pre-existing image tags', () => {
  const listing = (kind, entries, labelled = false) => (...args) => args[0] === kind && (args.includes('--filter') === labelled) ? entries.join('\n') : '';
  assertFreshProject(project, [image], () => '');
  assert.throws(() => assertFreshProject(project, [image], listing('ps', [`${project}-app-1`])), /pre-existing rehearsal resource/);
  assert.throws(() => assertFreshProject(project, [image], listing('network', [`${project}_front`])), /pre-existing rehearsal resource/);
  assert.throws(() => assertFreshProject(project, [image], listing('volume', [`${project}_data`])), /pre-existing rehearsal resource/);
  assert.throws(() => assertFreshProject(project, [image], listing('volume', ['unscoped'], true)), /pre-existing rehearsal resource/);
  assert.throws(() => assertFreshProject(project, [image], listing('image', [image])), /pre-existing rehearsal image/);
  assertFreshProject(project, [image], listing('volume', ['wiblet_private']));
});

test('only mount archived helpers and the read-only trial in the expected locations', () => {
  mkdirSync(join(dir, 'apps/bridge/test'), { recursive: true });
  const trial = join(dir, 'apps/bridge/test/trial.ts');
  writeFileSync(trial, '');
  const rendered = model();
  const mount = { type: 'bind', source: trial, target: '/app/apps/bridge/test/trial.ts', read_only: true };
  rendered.services.live = { image, volumes: [mount] };
  validateConfiguration(rendered, options);
  mount.target = '/app/projects';
  assert.throws(() => validateConfiguration(rendered, options), /read-only/);
  mkdirSync(join(dir, 'tools/bridge-migration'), { recursive: true });
  symlinkSync(trial, join(dir, 'tools/bridge-migration/fixture.mjs'));
  assert.throws(() => helperBind(dir, 'fixture.mjs'));
  assert.throws(() => helperBind(dir, '../fixture.mjs'));
  assert.throws(() => assertFreshProject(project, ['untagged'], command => command === 'image' ? 'untagged:latest' : ''), /pre-existing/);
});

test('refuse cleanup of mismatched names, labels, services and drivers before deleting anything', () => {
  const labels = { 'com.docker.compose.project': project };
  const objects = {
    container: { Name: '/' + project + '-app-1', Id: 'c1', Config: { Image: image, Labels: { ...labels, 'com.docker.compose.service': 'app' } } },
    network: { Name: project + '_front', Id: 'n1', Driver: 'bridge', Labels: { ...labels, 'com.docker.compose.network': 'front' } },
    volume: { Name: project + '_data', Driver: 'local', Labels: { ...labels, 'com.docker.compose.volume': 'data' } },
  };
  const calls = [];
  const fake = data => (...args) => {
    if (args.includes('--quiet')) {
      assert.ok(args.includes('label=com.docker.compose.project=' + project));
      return 'one';
    }
    if (args[1] === 'inspect') return JSON.stringify([data[args[0]]]);
    calls.push(args);
    return '';
  };
  for (const change of [
    o => { o.container.Config.Image = 'wrong'; }, o => { o.container.Name = '/other'; },
    o => { o.volume.Name = 'wiblet_data'; }, o => { o.volume.Driver = 'nfs'; },
    o => { o.network.Labels['com.docker.compose.project'] = 'other'; },
    o => { o.volume.Labels['com.docker.compose.volume'] = 'untracked'; },
  ]) {
    const data = structuredClone(objects);
    change(data);
    assert.throws(() => release(model(), fake(data), true));
    assert.deepEqual(calls, []);
  }
  release(model(), fake(objects), true);
  assert.deepEqual(calls, [['stop', 'c1'], ['rm', 'c1'], ['network', 'rm', 'n1'], ['volume', 'rm', project + '_data']]);
});
