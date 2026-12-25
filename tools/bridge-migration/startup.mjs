import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function extractRevision(repo, commit, dir) {
  assert.match(commit, /^[a-f0-9]{40}$/);
  mkdirSync(dir, { mode: 0o700 });
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  const input = execFileSync('git', ['-c', 'tar.umask=0022', 'archive', '--format=tar', commit],
    { cwd: repo, env, maxBuffer: 128 * 1024 * 1024 });
  execFileSync('tar', ['-xpf', '-', '-C', dir], { env, input });
}

// The temporary postmaster also answers SQL over the Unix socket during initdb.
export function finalServer(project, service) {
  project.compose('exec', '-T', service, 'sh', '-ec',
    'test $(cat /proc/1/comm) = postgres && pg_isready -U postgres');
  return project.sql(service, 'postgres', 'SELECT 1') === '1';
}

export function saveLogs(dir, model, built, docker, logs) {
  const name = model.name;
  assert.match(name, /^wb-move-[0-9a-f]{32}-(old|new)$/);
  const ids = docker('ps', '-aq', '--no-trunc', '--filter', 'label=com.docker.compose.project=' + name).split('\n').filter(Boolean);
  for (const id of ids) {
    assert.match(id, /^[a-f0-9]{64}$/);
    const [item] = JSON.parse(docker('container', 'inspect', id));
    const labels = item.Config.Labels, service = labels['com.docker.compose.service'];
    if (item.Id !== id || labels['com.docker.compose.project'] !== name || !Object.hasOwn(model.services, service) ||
        !item.Name.startsWith('/' + name + '-' + service + '-') || item.Config.Image !== model.services[service].image ||
        built.get(item.Config.Image) !== item.Image) continue;
    writeFileSync(join(dir, name + '-' + service + '-' + id + '.log'), logs(id), { mode: 0o600, flag: 'wx' });
  }
}
