import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepareProject, release } from './transition-project.mjs';

const project = 'wiblet-upgrade-0123456789';
function scratch(t) {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'transition-test-')));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  for (const phase of ['before', 'after']) mkdirSync(join(work, phase, 'projects'), { recursive: true });
  return work;
}
test('reject caller arguments and host overrides before contacting Docker', t => {
  const work = scratch(t), sentinel = join(work, 'called');
  writeFileSync(join(work, 'docker'), '#!/bin/sh\ntouch "$SENTINEL"\nexit 1\n', { mode: 0o700 });
  for (const args of [['--project', 'real'], []]) {
    const result = spawnSync('tools/test-stage-transition.sh', args, { encoding: 'utf8',
      env: { PATH: work + ':' + process.env.PATH, SENTINEL: sentinel, DOCKER_HOST: 'tcp://remote' } });
    assert.match(result.stderr, args.length ? /takes no arguments/ : /without a host override/);
    assert.equal(existsSync(sentinel), false);
  }
});
const model = () => ({ name: project, services: { app: { image: 'wiblet-local-app' }, db: { image: 'wiblet-local-database' },
  dev: { image: 'wiblet-local-dev:v1' } }, networks: { front: { name: project + '_front' } }, volumes: { data: { name: project + '_data' } } });
for (const fault of ['volume', 'tag', 'label', 'frozen']) {
  test('refuse before any Docker mutation on ' + fault + ' conflict', t => {
    const work = scratch(t), mutations = [];
    const docker = (...args) => {
      if (args.includes('config')) {
        const file = args[args.lastIndexOf('-f') + 1];
        if (file.endsWith('.yaml')) return JSON.stringify(model());
        const data = JSON.parse(readFileSync(file));
        if (file.endsWith('-images.json')) {
          const config = { ...model(), services: data.services };
          if (fault === 'volume' && file.endsWith('after-images.json')) config.volumes.data.name = 'wiblet_data';
          return JSON.stringify(config);
        }
        if (fault === 'frozen') data.services.app.container_name = 'wiblet';
        return JSON.stringify(data);
      }
      if (!args.includes('--format')) mutations.push(args);
      if (fault === 'tag' && args[0] === 'image') return project + '-dev:after';
      if (fault === 'label' && args.includes('--filter')) return 'unexpected';
      return '';
    };
    assert.throws(() => prepareProject({ work, docker, project, ports: {} }), /volume must belong|pre-existing rehearsal|explicit container/);
    assert.deepEqual(mutations, []);
  });
}

test('cleanup checks the label and exact volume name before removing a resource', () => {
  const calls = [], labels = { 'com.docker.compose.project': project, 'com.docker.compose.volume': 'data' };
  const volume = { Name: 'wiblet_data', Driver: 'local', Labels: labels };
  const docker = (...args) => {
    if (args.includes('--quiet')) return args[0] === 'volume' ? volume.Name : '';
    if (args[1] === 'inspect') return JSON.stringify([volume]);
    calls.push(args);
  };
  assert.throws(() => release([model()], docker));
  volume.Name = project + '_data';
  labels['com.docker.compose.project'] = 'other';
  assert.throws(() => release([model()], docker));
  assert.deepEqual(calls, []);
  labels['com.docker.compose.project'] = project;
  release([model()], docker);
  assert.deepEqual(calls, [['volume', 'rm', project + '_data']]);
});
