import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, linkSync, lstatSync, mkdtempSync, mkdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { assertFreshProject, assertLocalBuilder, copyTrackedCode, dockerEndpoint, dockerEnvironment, editExampleCode, moveExampleTree, rehearsalImages, validateConfiguration, writeNewCode } from './guards.mjs';

const dir = mkdtempSync(join(tmpdir(), 'wiblet-guard-test-')); mkdirSync(join(dir, 'projects'));
after(() => rmSync(dir, { recursive: true, force: true }));
const project = 'wiblet-upgrade-0123456789', image = `${project}-app:before`;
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

test('keep each stage image and its database in separate checked scratch tags', () => {
  const services = { app: { image: 'wiblet-local-app' }, db: { image: 'wiblet-local-database' } };
  for (const stage of ['dev', 'test', 'production']) {
    services[stage] = { image: `wiblet-local-${stage}:v1` };
    services[stage + '-db'] = { image: `wiblet-local-${stage}-db:v1` };
  }
  const { tags, overrides, targets } = rehearsalImages(services, project, 'after');
  assert.equal(new Set(Object.values(tags)).size, 8);
  for (const [key, { image }] of Object.entries(overrides)) {
    assert.ok(image.startsWith(project + '-') && image.endsWith(':after'));
    assert.ok(targets[key.endsWith('db') ? 'database' : 'wiblet'].has(image));
  }
  assert.throws(() => rehearsalImages({ ...services, extra: { image: 'wiblet-local-dev:other' } }, project, 'after'), /unexpected image/);
  assert.deepEqual(dockerEnvironment({ WIBLET_IMAGE_PREFIX: 'other', WIBLET_PRODUCTION_VERSION: 'other' }), {});
});

// The child sets only its own umask; the test does not modify the host's or
// the parent test process's settings. The synthetic repo contains no real data.
test('extract tracked code modes under a private child umask', () => {
  const repo = join(dir, 'archive-repo'), scratch = join(dir, 'archive-scratch');
  mkdirSync(repo); mkdirSync(scratch, { mode: 0o700 });
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
  git('init');
  writeFileSync(join(repo, 'package.json'), '{"name":"synthetic"}');
  writeFileSync(join(repo, 'build.sh'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(repo, 'package.json'), 0o644); chmodSync(join(repo, 'build.sh'), 0o755);
  git('add', 'package.json', 'build.sh');
  git('-c', 'user.name=Example', '-c', 'user.email=example@example.test', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Synthetic fixture');
  const destination = join(scratch, 'export'), archive = join(scratch, 'tracked.tar');
  const script = `import { copyTrackedCode, exportTrackedTree, writeNewCode } from ${JSON.stringify(new URL('./guards.mjs', import.meta.url).href)};
    exportTrackedTree(process.argv[1], 'HEAD', process.argv[2], process.argv[3]);
    copyTrackedCode(process.argv[4], process.argv[3], process.argv[3] + '-copy');
    writeNewCode(process.argv[4], process.argv[3] + '-copy/pages.ts', 'synthetic page');`;
  execFileSync('sh', ['-c', 'umask 077; exec "$@"', 'archive-test', process.execPath, '--input-type=module', '-e', script, repo, archive, destination, scratch]);
  assert.equal(statSync(scratch).mode & 0o777, 0o700);
  assert.equal(statSync(destination).mode & 0o777, 0o700);
  assert.equal(statSync(join(destination, 'package.json')).mode & 0o777, 0o644);
  assert.equal(statSync(join(destination, 'build.sh')).mode & 0o777, 0o755);
  assert.equal(readFileSync(join(destination, 'package.json'), 'utf8'), '{"name":"synthetic"}');
  const copy = destination + '-copy';
  assert.equal(statSync(copy).mode & 0o777, 0o700);
  assert.equal(statSync(join(copy, 'package.json')).mode & 0o777, 0o644);
  assert.equal(statSync(join(copy, 'build.sh')).mode & 0o777, 0o755);
  assert.equal(statSync(join(copy, 'pages.ts')).mode & 0o777, 0o644);
  assert.equal(readFileSync(join(copy, 'pages.ts'), 'utf8'), 'synthetic page');
});


test('copy and edit only ordinary approved code inside private scratch', () => {
  const scratch = join(dir, 'code-scratch'), external = join(dir, 'code-outside');
  mkdirSync(scratch, { mode: 0o700 }); mkdirSync(external);
  const helper = join(scratch, 'next/projects/quarry-steps/template'), site = join(scratch, 'next/projects/gallery/template');
  mkdirSync(helper, { recursive: true }); mkdirSync(site, { recursive: true });
  const contract = join(helper, 'contract.ts'), destination = join(site, 'contract.ts');
  const victim = join(external, 'contract.ts');
  writeFileSync(contract, 'new contract'); chmodSync(contract, 0o644); writeFileSync(victim, 'outside');
  symlinkSync(victim, destination);
  assert.throws(() => copyTrackedCode(scratch, contract, destination, true), /ordinary Gallery contract/);
  assert.equal(readFileSync(victim, 'utf8'), 'outside'); assert.equal(readlinkSync(destination), victim);
  rmSync(destination); linkSync(victim, destination);
  assert.throws(() => copyTrackedCode(scratch, contract, destination, true), /ordinary Gallery contract/);
  assert.equal(readFileSync(victim, 'utf8'), 'outside'); rmSync(destination);
  mkdirSync(destination);
  assert.throws(() => copyTrackedCode(scratch, contract, destination, true), /ordinary Gallery contract/);
  assert.ok(lstatSync(destination).isDirectory()); rmSync(destination, { recursive: true });
  writeFileSync(destination, 'old contract');
  assert.throws(() => copyTrackedCode(scratch, contract, destination), /ordinary Gallery contract/);
  copyTrackedCode(scratch, contract, destination, true);
  assert.equal(readFileSync(destination, 'utf8'), 'new contract'); assert.equal(statSync(destination).mode & 0o777, 0o644);
  const elsewhere = join(scratch, 'contract.ts'); writeFileSync(elsewhere, 'unchanged contract');
  assert.throws(() => copyTrackedCode(scratch, contract, elsewhere, true), /ordinary Gallery contract/);
  assert.equal(readFileSync(elsewhere, 'utf8'), 'unchanged contract');
  const nonContract = join(site, 'wiblet.ts'); writeFileSync(nonContract, 'unchanged');
  assert.throws(() => copyTrackedCode(scratch, contract, nonContract, true), /ordinary Gallery contract/);
  assert.equal(readFileSync(nonContract, 'utf8'), 'unchanged');
  const linkedParent = join(scratch, 'linked'); symlinkSync(external, linkedParent);
  assert.throws(() => copyTrackedCode(scratch, contract, join(linkedParent, 'contract.ts'), true), /code parent/);
  assert.throws(() => copyTrackedCode(scratch, join(linkedParent, 'contract.ts'), join(site, 'new.ts')), /code parent/);
  assert.throws(() => copyTrackedCode(scratch, contract, join(external, 'new.ts')), /escapes private scratch/);
  assert.throws(() => writeNewCode(scratch, join(linkedParent, 'pages.ts'), 'outside'), /code parent/);
  assert.throws(() => editExampleCode(scratch, join(linkedParent, 'site.ts'), () => 'outside'), /code parent/);
  const pages = join(site, 'pages.ts'), siteFile = join(site, 'site.ts');
  symlinkSync(victim, pages); symlinkSync(victim, siteFile);
  assert.throws(() => writeNewCode(scratch, pages, 'outside'), /EEXIST/);
  assert.throws(() => editExampleCode(scratch, siteFile, () => 'outside'), /ordinary example/);
  assert.equal(readFileSync(victim, 'utf8'), 'outside');
  rmSync(siteFile); writeFileSync(siteFile, 'old site'); chmodSync(siteFile, 0o640);
  editExampleCode(scratch, siteFile, source => source + ' updated');
  assert.equal(readFileSync(siteFile, 'utf8'), 'old site updated'); assert.equal(statSync(siteFile).mode & 0o777, 0o640);
  // A physical copy can preserve an actual source symlink without opening its target.
  const link = join(helper, 'linked.ts'), copied = join(site, 'linked.ts'); symlinkSync(victim, link);
  copyTrackedCode(scratch, link, copied); assert.equal(readlinkSync(copied), victim);
  const gallery = join(site, 'gallery'), moved = join(scratch, 'target-gallery'); mkdirSync(gallery);
  assert.throws(() => moveExampleTree(scratch, join(linkedParent, 'gallery'), moved), /code parent/);
  mkdirSync(moved); assert.throws(() => moveExampleTree(scratch, gallery, moved), /absent saved/);
  rmSync(moved, { recursive: true }); moveExampleTree(scratch, gallery, moved); assert.ok(lstatSync(moved).isDirectory());
});
