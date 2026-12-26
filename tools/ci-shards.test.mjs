import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, linkSync, renameSync, symlinkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { cleanSource, inventory, partition, reserveFixtures, verify } from './ci-shards.mjs';

test('both original scripts are covered once and new matching files join the plan', () => {
  const plan = inventory();
  const required = JSON.parse(readFileSync('tools/ci-shards.json')).map(([file]) => file);
  const files = Object.values(plan).flat();
  assert.equal(new Set(files).size, files.length);
  assert.deepEqual(plan, partition(files.reverse(), required));
  assert.ok(plan.early.includes('apps/server/test/mcp/server.test.ts'));
  assert.ok(plan.late.includes('apps/server/test/project.test.ts'));
  assert.throws(() => partition(files.slice(1), files), /Missing/);
  assert.throws(() => partition([...files, files[0]], required), /Duplicate/);
  const next = 'apps/server/test/zzz.test.ts';
  assert.ok(partition([...files, next], required).late.includes(next));
});

test('Node reporter rejects empty, skipped, TODO and failed files', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-shards-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'case.mjs');
  const child = code => {
    writeFileSync(file, "import test from 'node:test';" + code);
    return spawnSync(process.execPath, ['--input-type=module', '-e',
      "import {run} from './tools/ci-shards.mjs'; run([process.argv[1]])", file], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  };
  const ok = child("test('ok', () => {})"); assert.equal(ok.status, 0, ok.stderr);
  for (const code of ['', "test.skip('skip')", "test.todo('todo')", "test('bad',()=>{throw Error()})"])
    assert.equal(child(code).status, 1);
});

test('a summary for one file cannot satisfy two entries', () => {
  const counts = { tests: 1, passed: 1, failed: 0, cancelled: 0, skipped: 0, todo: 0 };
  const total = { success: true, counts: { ...counts, tests: 2, passed: 2 } };
  assert.throws(() => verify(['/a', '/b'], { ...total, files: [['/a',1], ['/a',1]] }));
  assert.throws(() => verify(['/a', '/b'], { ...total, files: [['/a',2]] }));
});

const workflow = readFileSync('.github/workflows/checks.yml', 'utf8');
const script = workflow.split('RESULTS: ${{ toJSON(needs) }}\n        run: |\n')[1].split('\n\n')[0];
const sha = 'a'.repeat(40);
const proof = job => ({ result: 'success', outputs: { proof: [job, sha, '12', '3', 'b'.repeat(40), 'c'.repeat(64)].join('/') } });
const combine = results => spawnSync('bash', ['-c', script], { env: {
  PATH: process.env.PATH, RESULTS: JSON.stringify(results), GITHUB_SHA: sha,
  GITHUB_RUN_ID: '12', GITHUB_RUN_ATTEMPT: '3',
} }).status;

test('the required name runs even after a failed prerequisite and only accepts a complete pair', () => {
  assert.ok(workflow.includes('name: Admin and server\n    if: ${{ always() }}\n    needs: [early, late]'));
  assert.equal(workflow.match(/run: node tools\/ci-shards.mjs/g).length, 2);
  const early = proof('early'), late = proof('late');
  assert.equal(combine({ early, late }), 0);
  for (const bad of [{ early }, { late }, { early, late, extra: late }, { early, late: early },
    { early, late: { result: 'success', outputs: {} } }]) assert.notEqual(combine(bad), 0);
  for (const result of ['failure', 'skipped', 'cancelled', 'neutral'])
    assert.notEqual(combine({ early, late: { ...late, result } }), 0);
  for (const [from, to] of [[sha, 'd'.repeat(40)], ['/12/', '/13/'], ['/3/', '/2/'], ['bbbb', 'dddd'], ['cccc', 'eeee']])
    assert.notEqual(combine({ early, late: { ...late, outputs: { proof: late.outputs.proof.replace(from, to) } } }), 0);
});

test('an extra case in another file cannot offset lost coverage', () => {
  const counts = { tests: 4, passed: 4, failed: 0, cancelled: 0, skipped: 0, todo: 0 };
  const report = { success: true, counts, files: [['/a', 1], ['/b', 3]] };
  assert.throws(() => verify(['/a', '/b'], report, [['/a', 2], ['/b', 2]]), /Coverage fell/);
});

function repository(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'source-check-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' } }).trim();
  git('init', '-q');
  const file = join(cwd, 'input');
  writeFileSync(file, 'good');
  writeFileSync(join(cwd, '.gitignore'), '.env\nnode_modules/\n.wiblet-local/\n');
  git('add', 'input', '.gitignore');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Fixture');
  const sha = git('rev-parse', 'HEAD');
  return { cwd, git, file, sha };
}

test('a stationary HEAD cannot conceal worktree, index or ignored output changes', t => {
  const { cwd, git, file, sha } = repository(t);
  mkdirSync(join(cwd, 'node_modules'));
  writeFileSync(join(cwd, 'node_modules', 'dependency'), 'dependency');
  assert.equal(cleanSource(sha, cwd), git('rev-parse', 'HEAD^{tree}'));
  assert.throws(() => cleanSource('0'.repeat(40), cwd), /Wrong revision/);
  for (const path of ['untracked', '.env']) {
    writeFileSync(join(cwd, path), 'unexpected');
    assert.throws(() => cleanSource(sha, cwd), /Unexpected output/);
    rmSync(join(cwd, path));
  }
  git('update-index', '--assume-unchanged', 'input');
  writeFileSync(file, 'evil');
  assert.throws(() => cleanSource(sha, cwd), /Source changed/);
  git('update-index', '--no-assume-unchanged', 'input');
  git('add', 'input');
  writeFileSync(file, 'good');
  assert.throws(() => cleanSource(sha, cwd), /Index changed/);
});

async function generated(t) {
  const { localState, fixtureLogin } = await import('../apps/server/src/checkout.ts');
  const repo = repository(t);
  const root = join(repo.cwd, '.wiblet-local');
  const ticket = reserveFixtures(repo.cwd);
  for (const name of ['test', 'test-bridge', 'test-releases']) await localState(join(root, name));
  fixtureLogin(join(root, 'test'));
  return { ...repo, root, check: () => cleanSource(repo.sha, repo.cwd, ticket) };
}

test('real fixture writers pass only at the reserved final boundary, with tracked bytes and index intact', async t => {
  const { check, cwd, sha, git, file } = await generated(t);
  assert.equal(check(), git('rev-parse', 'HEAD^{tree}'));
  assert.throws(() => cleanSource(sha, cwd), /Unexpected output at .wiblet-local/);
  assert.throws(() => cleanSource(sha, cwd, () => {}), /Invalid fixture reservation/);
  assert.throws(() => reserveFixtures(cwd), { code: 'EEXIST' });
  chmodSync(file, 0o755);
  assert.throws(check, /mode changed/);
  chmodSync(file, 0o644);
  writeFileSync(file, 'evil');
  assert.throws(check, /Source changed/);
  git('add', 'input');
  writeFileSync(file, 'good');
  assert.throws(check, /Index changed/);
});

test('unexpected siblings are rejected without exposing names or payloads', async t => {
  const { root, check } = await generated(t);
  for (const dir of [root, join(root, 'test'), join(root, 'test-releases'), join(root, 'test-bridge')]) {
    const file = join(dir, 'private-name');
    writeFileSync(file, 'private-payload');
    assert.throws(check, e => /Unexpected output under \.wiblet-local.*name digest/.test(e.message) &&
      !e.message.includes('private'));
    rmSync(file);
  }
  const path = join(root, 'test', 'state.json');
  writeFileSync(path, 'private-payload');
  assert.throws(check, e => /Invalid fixture/.test(e.message) && !e.message.includes('private'));
});

test('fixture files must be present, private and unique, and directories must retain identity', async t => {
  const { root, check } = await generated(t);
  const file = join(root, 'test', 'state.json');
  chmodSync(file, 0o644);
  assert.throws(check, /Invalid fixture/);
  chmodSync(file, 0o600);
  rmSync(file);
  assert.throws(check, /Missing fixture/);
  const other = join(root, 'test-bridge', 'state.json');
  symlinkSync(other, file);
  assert.throws(check, /Invalid fixture/);
  rmSync(file);
  linkSync(other, file);
  assert.throws(check, /Invalid fixture/);
  rmSync(file);
  writeFileSync(file, readFileSync(other), { mode: 0o600 });
  const dir = join(root, 'test-bridge');
  const moved = join(root, 'moved');
  renameSync(dir, moved);
  mkdirSync(dir, { mode: 0o700 });
  renameSync(join(moved, 'state.json'), other);
  rmSync(moved, { recursive: true });
  assert.throws(check, /Changed fixture directory/);
});

test('a starter declaration still fails proof and unknown checkout paths stay private', t => {
  const { cwd, git, sha } = repository(t);
  const dir = join(cwd, 'starter/site');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '.gitignore'), 'wiblet-env.d.ts\n');
  git('add', 'starter/site/.gitignore');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Starter');
  const revision = git('rev-parse', 'HEAD');
  assert.notEqual(sha, revision);
  const check = () => cleanSource(revision, cwd);
  check();
  const file = join(dir, 'wiblet-env.d.ts');
  writeFileSync(file, 'private-payload');
  assert.throws(check, e => e.message.includes('starter/site (preview declaration) [file]') &&
    e.message.includes('6b3af550c9c2') && !e.message.includes('private'));
  rmSync(file);
  const name = join(dir, 'private-name\n::warning::');
  symlinkSync('private-target', name);
  assert.throws(check, e => e.message.includes('starter/site [symlink]') &&
    !/private|warning|\n/.test(e.message));
});
