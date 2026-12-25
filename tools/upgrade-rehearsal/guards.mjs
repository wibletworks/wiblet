// These guard against accidentally using another local installation, not malicious source code.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

// Keep tracked files readable and executables executable even when the operator's
// umask is deliberately restrictive. The export stays inside private scratch.
export function exportTrackedTree(repo, revision, archive, destination) {
  mkdirSync(destination, { mode: 0o700 });
  execFileSync('git', ['-C', repo, '-c', 'tar.umask=0022', 'archive', '-o', archive, revision]);
  execFileSync('tar', ['-xpf', archive, '-C', destination]);
}

// Synthetic code copies and newly created example files must remain readable
// inside the private bind mount as well. Never change any existing user file.
export function copyTrackedCode(source, destination) {
  execFileSync('cp', ['-pR', '-P', source, destination]);
}
export function writeNewCode(path, text) {
  writeFileSync(path, text, { flag: 'wx', mode: 0o644 });
  chmodSync(path, 0o644);
}

export function dockerEndpoint(env, inspect, canonical = realpathSync, isSocket = path => statSync(path).isSocket()) {
  assert.ok(!(env.DOCKER_HOST && env.DOCKER_CONTEXT), 'choose one Docker host or context, not both');
  const endpoint = env.DOCKER_HOST || inspect(env.DOCKER_CONTEXT);
  assert.ok(typeof endpoint === 'string' && /^unix:\/\/\/[^?#\n\r]+$/.test(endpoint), 'choose a local Unix-socket Docker context for this rehearsal');
  const path = canonical(endpoint.slice('unix://'.length));
  assert.ok(isAbsolute(path) && isSocket(path), 'the pinned local Docker endpoint must be a socket');
  return `unix://${path}`;
}

// No environment override may silently switch the daemon, builder or Compose file after validation.
export function dockerEnvironment(env) {
  const clean = { ...env };
  for (const key of ['WIBLET_IMAGE_PREFIX', 'WIBLET_DEV_VERSION', 'WIBLET_TEST_VERSION', 'WIBLET_PRODUCTION_VERSION']) delete clean[key];
  for (const key of ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH', 'DOCKER_BUILDKIT', 'BUILDKIT_HOST', 'BUILDX_BUILDER']) delete clean[key];
  for (const key of Object.keys(clean)) if (/^(BUILDX_|BUILDKIT_)/.test(key) || (/^COMPOSE_/.test(key) && key !== 'COMPOSE_PROFILES')) delete clean[key];
  return clean;
}
export function assertLocalBuilder(description, endpoint) {
  const driver = /^Driver:\s*(\S+)\s*$/m.exec(description)?.[1];
  const endpoints = [...description.matchAll(/^Endpoint:\s*(\S+)\s*$/gm)].map(m => m[1]);
  assert.ok(driver === 'docker' && endpoints.length === 1 && ['default', endpoint].includes(endpoints[0]), 'the default builder must be the pinned Docker daemon');
}
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
const empty = x => x === undefined || (plain(x) && Object.keys(x).length === 0);
const keyOf = x => /^[a-z0-9][a-z0-9_-]*$/.test(x);
const declared = (x, k) => plain(x) && Object.hasOwn(x, k);
const projectName = p => /^wiblet-upgrade-[0-9a-f]{10}(?:-restore)?$/.test(p);
const normalizedContainerPath = p => typeof p === 'string' && p.startsWith('/') && !p.split('/').some(segment => segment === '.' || segment === '..');
function scopedResources(resources, project, kind) {
  assert.ok(plain(resources), `declare ${kind} explicitly`);
  for (const [key, spec] of Object.entries(resources)) {
    assert.ok(keyOf(key) && plain(spec) && spec.name === `${project}_${key}` && !spec.external, `${kind} must belong only to this project`);
    const allowed = kind === 'volume' ? ['name', 'driver', 'driver_opts', 'labels', 'external'] : ['name', 'driver', 'driver_opts', 'labels', 'external', 'ipam', 'internal', 'enable_ipv6'];
    assert.ok(Object.keys(spec).every(k => allowed.includes(k)), `unsupported ${kind} property`);
    assert.ok(empty(spec.labels), `${kind} labels must be reserved for Compose`);
    if (kind === 'volume') {
      assert.ok((spec.driver === undefined || spec.driver === 'local') && empty(spec.driver_opts), 'only local named volumes without driver mounts are allowed');
    } else {
      assert.ok(spec.driver === undefined || spec.driver === 'bridge', 'only local bridge networks are allowed');
      assert.ok(empty(spec.ipam), 'only default network address allocation is allowed');
      assert.ok(empty(spec.driver_opts) || (plain(spec.driver_opts) && Object.keys(spec.driver_opts).length === 1 && spec.driver_opts['com.docker.network.bridge.enable_ip_masquerade'] === 'false'), 'unsupported bridge driver options');
    }
  }
}
export function validateConfiguration(rendered, { project, dir, images, ports }) {
  assert.ok(projectName(project) && rendered.name === project, 'unexpected Compose project');
  assert.ok(empty(rendered.configs) && empty(rendered.secrets), 'external configs and secrets are not part of this rehearsal');
  scopedResources(rendered.volumes, project, 'volume');
  scopedResources(rendered.networks, project, 'network');
  assert.ok(plain(rendered.services) && Object.keys(rendered.services).length > 0, 'declare services');
  const localProjects = realpathSync(join(dir, 'projects'));
  const knownPorts = new Set(Object.values(ports).map(Number));
  for (const [key, service] of Object.entries(rendered.services)) {
    assert.ok(keyOf(key) && plain(service) && images.includes(service.image), `unexpected service or image: ${key}`);
    assert.ok(!Object.hasOwn(service, 'container_name'), 'explicit container names may collide');
    assert.ok(service.network_mode === undefined || service.network_mode === 'none', 'unknown service network_mode');
    assert.ok(!service.privileged && !service.devices && !service.device_cgroup_rules && !service.tmpfs && !service.volumes_from && !service.use_api_socket && !service.pid && !service.ipc && !service.uts && !service.cgroup && !service.configs && !service.secrets && !service.env_file && !service.label_file && !service.links && !service.external_links, 'unsupported service host/resource access');
    assert.ok(empty(service.labels), 'service labels must be reserved for Compose');
    for (const [network, options] of Object.entries(service.networks ?? {})) assert.ok(declared(rendered.networks, network) && (options === null || empty(options)), 'service only joins declared rehearsal networks');
    for (const port of service.ports ?? []) assert.ok(port.host_ip === '127.0.0.1' && knownPorts.has(Number(port.published)), 'only this rehearsal’s loopback ports may be published');
    for (const mount of service.volumes ?? []) {
      assert.ok(normalizedContainerPath(mount.target), 'invalid container mount target');
      if (mount.type === 'bind') {
        assert.ok(typeof mount.source === 'string' && mount.source === join(dir, 'projects') && realpathSync(mount.source) === localProjects && localProjects.startsWith(`${realpathSync(dir)}/`), 'only exported project code may be mounted');
        assert.ok(mount.target === '/app/projects' && mount.read_only === true && empty(mount.bind), 'only a read-only project mount without bind options is allowed');
      } else if (mount.type === 'volume') {
        assert.ok(declared(rendered.volumes, mount.source) && empty(mount.volume), 'only declared rehearsal named volumes without mount options are allowed');
      } else assert.fail(`unsupported mount kind: ${mount.type}`);
    }
  }
}

/** Check names as well as labels, including unlabeled resources Compose might otherwise adopt. */
export function assertFreshProject(project, tags, docker) {
  assert.ok(projectName(project));
  const lines = (...args) => docker(...args).trim().split('\n').filter(Boolean);
  for (const [args, format, prefix] of [[['ps', '-a'], '{{.Names}}', `${project}-`], [['network', 'ls'], '{{.Name}}', `${project}_`], [['volume', 'ls'], '{{.Name}}', `${project}_`]]) {
    const named = lines(...args, '--format', format);
    const labelled = lines(...args, '--filter', `label=com.docker.compose.project=${project}`, '--format', format);
    assert.ok(!named.some(n => n === project || n.startsWith(prefix)) && labelled.length === 0, `pre-existing rehearsal resource in ${project}`);
  }
  const existingImages = lines('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}');
  assert.ok(!tags.some(tag => existingImages.includes(tag)), 'pre-existing rehearsal image tag');
}

/** Only the tracked default image names can acquire scratch tags. Keep each stage distinct. */
export function rehearsalImages(services, name, version) {
  assert.ok(projectName(name) && ['before', 'after'].includes(version));
  const tags = {}, overrides = {}, targets = { wiblet: new Set(), database: new Set() };
  for (const [service, { image }] of Object.entries(services)) {
    const match = /^wiblet-local-(app|database|(dev|test|production)(-db)?:v1)$/.exec(image);
    assert.ok(match, `unexpected image for ${service}`);
    const key = match[1].split(':')[0], tag = `${name}-${key}:${version}`;
    tags[key] = tag;
    overrides[service] = { image: tag };
    targets[key === 'database' || match[3] ? 'database' : 'wiblet'].add(tag);
  }
  assert.ok(tags.app && tags.database, 'expected both application and database images');
  return { tags, overrides, targets };
}
