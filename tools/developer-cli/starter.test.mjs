import assert from 'node:assert/strict';
import { spawnSync, execFile } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const revision = '4b0f4ad2e7e6d0ce64f923a21082278e8563aa08';

test('installed CLI creates the exact local blank starter and checks without executing it', async t => {
  const root = mkdtempSync(join(tmpdir(), 'starter smoke ü-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: root, GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1',
    npm_config_cache: join(root, 'cache'), npm_config_offline: 'true', npm_config_ignore_scripts: 'true',
    npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false' };
  function run(bin, args, status = 0, cwd = root) {
    const p = spawnSync(bin, args, { cwd, env, timeout: 20000 });
    assert.ifError(p.error);
    assert.equal(p.status, status, String(p.stdout) + String(p.stderr));
    assert.equal(p.stderr.length, 0, String(p.stderr));
    return p.stdout;
  }

  // Only the test harness needs the local Git object. Never run checkout filters.
  const tree = revision + ':starter/blank';
  const git = (...args) => run('git', args, 0, import.meta.dirname);
  const names = String(git('ls-tree', '--full-tree', '-r', '--name-only', tree)).trim().split('\n');
  assert.equal(names.length, 20);
  assert.equal(String(git('rev-parse', tree)).trim(), 'd6381bc7e62e74ab65ae59d73dda0ae9ef283120');
  const { FILES, copyOut } = await import('../site-package/copy-out.mts');
  assert.deepEqual([...FILES].sort(), names);
  copyOut(join(root, 'official'));
  const original = new Map();
  for (const name of names) {
    const file = join(root, 'blank', name);
    mkdirSync(dirname(file), { recursive: true });
    const content = git('cat-file', 'blob', tree + '/' + name);
    assert.deepEqual(readFileSync(join(root, 'official', name)), content);
    original.set(name, content);
    writeFileSync(file, content);
  }

  const [pkg] = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', root], 0, import.meta.dirname));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ private: true, devDependencies: { [pkg.name]: 'file:' + pkg.filename } }));
  run('npm', ['install', '--package-lock-only']);
  run('npm', ['ci']);
  const cli = join(root, 'node_modules/.bin/wiblet-dev');
  const prefix = join(root, 'prefix');
  run('npm', ['install', '--global', '--prefix', prefix, './' + pkg.filename]);
  const launcher = join(prefix, 'bin/wiblet-dev-launch');
  function command(args, status = 0) {
    const out = String(run(cli, [...args, '--json'], status));
    assert.doesNotMatch(out, /never-print-me/);
    const body = JSON.parse(out);
    assert.equal(body.format, 1);
    assert.equal(body.ok, status === 0);
    return body.result ?? body.error;
  }
  const init = ['starter', 'copy', 'gallery', '--from', 'blank'];
  const check = ['starter', 'verify', 'gallery'];
  const gallery = join(root, 'gallery');
  const baseline = { revision, files: names };
  assert.deepEqual(command(['starter', 'verify', 'official']), baseline);
  for (const args of [['starter'], ['starter', 'unknown', 'gallery'], ['check', 'gallery'], ['init'], ['starter', 'copy', 'gallery'], ['check'], ['starter', 'verify', '.'], ['starter', 'verify', '--yes'],
    ['starter', 'copy', '../escape', '--from', 'blank'], ['starter', 'copy', 'gallery', '--from', '/tmp'],
    ['starter', 'copy', 'nested/path', '--from', 'blank'], [...init, '--force']]) {
    assert.equal(command(args, 2).code, 'usage');
  }
  assert.equal(command(check, 2).code, 'invalid_target');
  assert.deepEqual(command([...init, '--dry-run']), { ...baseline, created: false });
  assert.ok(!readdirSync(root).includes('gallery'));
  for (const platform of ['win32', 'linux']) {
    const mock = "Object.defineProperty(process, 'platform', {value: process.argv[1]}); process.argv.splice(1, 1); await import('wiblet-dev-rehearsal/cli.mjs');";
    const output = run(process.execPath, ['--input-type=module', '-e', mock, platform, 'cli', ...init, '--json'], 2);
    assert.equal(JSON.parse(output).error.code, 'install_unavailable');
    assert.ok(!readdirSync(root).includes('gallery'));
  }
  if (process.platform !== 'darwin') {
    assert.equal(command(init, 2).code, 'install_unavailable');
    return;
  }
  assert.deepEqual(command(init), { ...baseline, created: true });
  assert.deepEqual(command(check), baseline);
  assert.deepEqual(JSON.parse(run(launcher, [...check, '--json'])).result, baseline);
  assert.equal(JSON.parse(run(launcher, ['starter', 'copy', 'another', '--from', 'blank', '--json'])).result.created, true);
  assert.deepEqual(command(['starter', 'verify', 'another']), baseline);
  assert.match(String(run(cli, check)), /20 files/);
  assert.equal(command(init, 2).code, 'target_exists');
  const race = await Promise.all(Array.from({ length: 4 }, () => new Promise(resolve => {
    execFile(cli, ['starter', 'copy', 'race', '--from', 'blank', '--json'], { cwd: root, env, timeout: 20000 },
      (error, stdout, stderr) => resolve({ status: error?.code ?? 0, stdout, stderr }));
  })));
  assert.deepEqual(race.map(p => p.status).sort(), [0, 2, 2, 2]);
  for (const p of race) {
    assert.equal(p.stderr, '');
    const response = JSON.parse(p.stdout);
    if (p.status) assert.equal(response.error.code, 'target_exists');
    else assert.deepEqual(response.result, { ...baseline, created: true });
  }
  assert.deepEqual(command(['starter', 'verify', 'race']), baseline);
  mkdirSync(join(root, 'empty'));
  assert.equal(command(['starter', 'copy', 'empty', '--from', 'blank'], 2).code, 'target_exists');
  symlinkSync(gallery, join(root, 'linked'));
  assert.equal(command(['starter', 'copy', 'linked', '--from', 'blank'], 2).code, 'target_exists');
  assert.equal(command(['starter', 'verify', 'linked'], 2).code, 'invalid_target');
  assert.equal(command(['starter', 'copy', 'copy', '--from', 'linked'], 2).code, 'invalid_target');
  for (const [name, bytes] of original) assert.deepEqual(readFileSync(join(gallery, name)), bytes);

  const file = join(gallery, 'package.json');
  writeFileSync(file, '{"scripts":{"preinstall":"never-print-me"}}');
  assert.equal(command(check, 1).code, 'starter_drift');
  assert.equal(command(['starter', 'copy', 'copy', '--from', 'gallery'], 1).code, 'starter_drift');
  assert.ok(!readdirSync(root).includes('copy'));
  assert.match(String(readFileSync(file)), /never-print-me/);
  rmSync(file);
  assert.equal(command(check, 1).code, 'starter_drift');
  linkSync(join(root, 'blank/package.json'), file);
  assert.equal(command(check, 1).code, 'starter_drift');
  rmSync(file);
  writeFileSync(file, original.get('package.json'));
  writeFileSync(join(gallery, 'never-print-me'), 'private');
  assert.equal(command(check, 1).code, 'starter_drift');
  rmSync(join(gallery, 'never-print-me'));
  rmSync(join(gallery, 'template'), { recursive: true });
  symlinkSync(join(root, 'blank/template'), join(gallery, 'template'));
  assert.equal(command(check, 1).code, 'starter_drift');
});
