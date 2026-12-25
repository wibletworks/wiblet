// One reserved project is intentional. Both bootstraps must see the same synthetic disks.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertFreshProject, rehearsalImages, validateConfiguration } from './guards.mjs';

export function prepareProject({ docker, work, project, ports }) {
  const built = new Map();
  function configuration(version) {
    const dir = join(work, version);
    const common = ['compose', '--env-file', '/dev/null', '-p', project, '--profile', 'stages'];
    const render = (...files) => JSON.parse(docker(...common, ...files.flatMap(path => ['-f', path]), 'config', '--format', 'json'));
    const file = join(dir, 'compose.yaml');
    const { tags, targets, overrides } = rehearsalImages(render(file).services, project, version);
    const override = join(work, version + '-images.json');
    writeFileSync(override, JSON.stringify({ services: overrides }), { flag: 'wx', mode: 0o400 });
    const model = render(file, override), json = JSON.stringify(model);
    const validate = m => validateConfiguration(m, { project, dir, ports, images: Object.values(tags) });
    validate(model);
    const frozen = join(work, version + '.json');
    writeFileSync(frozen, json, { flag: 'wx', mode: 0o400 });
    const loaded = render(frozen);
    validate(loaded);
    assert.deepEqual(loaded, model, 'Changed Compose model');
    function compose(...args) {
      assert.equal(readFileSync(frozen, 'utf8') === json, true, 'Modified rehearsal model');
      assert.ok(Object.values(tags).every(tag => built.has(tag)));
      if (['up', 'run', 'start'].includes(args[0])) {
        for (const tag of Object.values(tags)) assert.equal(imageId(tag), built.get(tag), 'Changed rehearsal image');
      }
      return docker(...common, '-f', frozen, ...args);
    }
    return { dir, model, compose, targets, tags };
  }
  const before = configuration('before'), after = configuration('after');
  const tags = [...Object.values(before.tags), ...Object.values(after.tags)];
  const imageId = tag => docker('image', 'inspect', '--format', '{{.Id}}', tag);
  const build = () => {
    for (const { targets, dir } of [before, after]) {
      for (const [target, images] of Object.entries(targets)) {
        docker('build', '--builder', 'default', '--target', target, ...[...images].flatMap(tag => ['-t', tag]), dir);
        for (const tag of images) built.set(tag, imageId(tag));
      }
    }
    assertFreshProject(project, [], docker);
  };
  const cleanup = () => {
    release([before.model, after.model], docker);
    for (const [tag, original] of built) {
      assert.equal(imageId(tag), original, 'Refusing to remove a changed image tag');
      docker('image', 'rm', tag);
    }
    assertFreshProject(project, tags, docker);
  };
  // No cleanup handle exists until both frozen models and all names have passed.
  assertFreshProject(project, tags, docker);
  return { old: before.compose, current: after.compose, build, cleanup };
}
// Only release objects with both the exact model name and the matching Compose labels.
// Enumerate and validate the complete set before stopping even the first container.
export function release(models, docker) {
  const project = models[0].name;
  assert.ok(/^wiblet-upgrade-[0-9a-f]{10}$/.test(project) && models.every(m => m.name === project));
  const owned = (type, ...args) => {
    const ids = docker(...args, '--filter', 'label=com.docker.compose.project=' + project, '--quiet').trim().split('\n').filter(Boolean);
    if (!ids.length) return [];
    const items = JSON.parse(docker(type, 'inspect', ...ids));
    assert.equal(items.length, ids.length);
    return items.map(item => {
      const labels = item.Config?.Labels ?? item.Labels;
      assert.equal(labels['com.docker.compose.project'], project);
      if (type === 'container') {
        const service = labels['com.docker.compose.service'];
        assert.ok(models.some(m => Object.hasOwn(m.services, service)) && item.Name.startsWith('/' + project + '-' + service + '-'));
        assert.ok(models.some(m => m.services[service]?.image === item.Config.Image));
        return item.Id;
      }
      const key = labels['com.docker.compose.' + type];
      const specs = models.map(m => m[type + 's']).find(map => Object.hasOwn(map, key));
      assert.ok(specs && item.Name === project + '_' + key && item.Name === specs[key].name);
      assert.equal(item.Driver, type === 'network' ? 'bridge' : 'local');
      return type === 'network' ? item.Id : item.Name;
    });
  };
  const containers = owned('container', 'ps', '-a');
  const networks = owned('network', 'network', 'ls');
  const disks = owned('volume', 'volume', 'ls');
  if (containers.length) {
    docker('stop', ...containers);
    docker('rm', ...containers);
  }
  if (networks.length) docker('network', 'rm', ...networks);
  if (disks.length) docker('volume', 'rm', ...disks);
}
