import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { extractRevision, finalServer, saveLogs } from './startup.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const scratch = t => {
  const dir = mkdtempSync(join(tmpdir(), 'wb-startup-test-'));
  t.after(() => rmSync(dir, { recursive: true }));
  return dir;
};
const mode = path => statSync(path).mode & 0o777;

test('a temporary server answering SQL cannot pass the Compose process gate', () => {
  let pid1 = 'entrypoint', ready = true, queries = 0, answer = '1';
  const project = {
    compose(...args) {
      const shell = 'test $(cat /proc/1/comm) = postgres && pg_isready -U postgres';
      assert.ok(readFileSync(join(repo, 'compose.yaml'), 'utf8').includes(shell.replace('$(', '$$$$(')));
      assert.deepEqual(args, ['exec', '-T', 'bridge-db-production', 'sh', '-ec', shell]);
      if (pid1 !== 'postgres' || !ready) throw Error('starting');
    },
    sql(service, database, query) {
      assert.deepEqual([service, database, query], ['bridge-db-production', 'postgres', 'SELECT 1']);
      queries++;
      return answer;
    },
  };
  const check = () => finalServer(project, 'bridge-db-production');
  assert.throws(check, /starting/);
  pid1 = 'postgres'; ready = false;
  assert.throws(check, /starting/);
  assert.equal(queries, 0);
  ready = true; answer = '';
  assert.equal(check(), false);
  answer = '1';
  assert.equal(check(), true);
});

test('tracked files retain safe read and executable modes inside private roots under umask 077', t => {
  const previous = process.umask(0o077);
  try {
    const dir = scratch(t), tree = join(dir, 'export');
    extractRevision(repo, '82d39190ee118b95d6ea95c0e4f126c6cfa3e7e1', tree);
    assert.equal(mode(dir), 0o700);
    assert.equal(mode(tree), 0o700);
    assert.equal(mode(join(tree, 'projects')), 0o755);
    assert.equal(mode(join(tree, 'tools/bridge-migration/fixture.mjs')), 0o644);
    assert.equal(mode(join(tree, 'apps/server/docker/agent.sh')), 0o755);
    assert.equal(process.umask(), 0o077);
  } finally { process.umask(previous); }
});

test('logs stay private and skip unrelated or changed containers', t => {
  const dir = scratch(t), name = 'wb-move-' + 'a'.repeat(32) + '-new';
  const model = { name, services: { db: { image: 'scratch' } } };
  const ids = ['1','2','3','4'].map(x => x.repeat(64));
  const docker = (...args) => {
    if (args[0] === 'ps') {
      assert.equal(args.at(-1), 'label=com.docker.compose.project=' + name);
      return ids.join('\n');
    }
    const id = args.at(-1);
    return JSON.stringify([{ Id: id, Name: id === ids[1] ? '/other' : '/' + name + '-db-1',
      Image: id === ids[2] ? 'changed' : 'expected', Config: { Image: 'scratch', Labels: {
        'com.docker.compose.project': id === ids[3] ? 'other' : name, 'com.docker.compose.service': 'db',
      } } }]);
  };
  saveLogs(dir, model, new Map([['scratch', 'expected']]), docker, id => {
    assert.equal(id, ids[0]);
    return 'synthetic diagnostics';
  });
  const files = readdirSync(dir);
  assert.equal(files.length, 1);
  assert.equal(mode(dir), 0o700);
  assert.equal(mode(join(dir, files[0])), 0o600);
});
