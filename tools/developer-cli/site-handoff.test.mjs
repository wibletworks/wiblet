import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('offline standalone site and developer tools keep their own commands', t => {
  const root = mkdtempSync(join(tmpdir(), 'wiblet-handoff-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(import.meta.dirname, '../..');
  const site = join(root, 'gallery');
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, CI: 'true',
    npm_config_cache: join(root, 'cache'), npm_config_offline: 'true',
    npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false' };
  function run(bin, args, cwd = site, status = 0) {
    const p = spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout: 60000 });
    assert.ifError(p.error);
    assert.equal(p.status, status, p.stdout + p.stderr);
    return p.stdout;
  }

  const usage = spawnSync(process.execPath, ['apps/server/src/wiblet.ts'], { cwd: repo, env, encoding: 'utf8', timeout: 20000 });
  assert.equal(usage.status, 1);
  for (const verb of ['new', 'connect', 'trust', 'forget', 'keys', 'pull']) {
    assert.ok(usage.stderr.includes('wiblet ' + verb + ' '));
  }
  const sitePack = run(process.execPath, ['tools/site-package/build.mts', root], repo).trim();
  const [tool] = JSON.parse(run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', root], import.meta.dirname));
  run(process.execPath, ['tools/site-package/copy-out.mts', site, 'file:' + sitePack], repo);
  const file = join(site, 'package.json');
  const manifest = JSON.parse(readFileSync(file));
  assert.deepEqual(manifest.scripts, { dev: 'wiblet preview', check: 'wiblet check', name: 'wiblet name' });
  manifest.devDependencies[tool.name] = 'file:../' + tool.filename;
  writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
  run('pnpm', ['install', '--offline', '--ignore-scripts', '--config.node-linker=hoisted', '--config.package-import-method=copy']);
  const cli = join(site, 'node_modules/.bin/wiblet-dev');
  const inspect = () => JSON.parse(run(cli, ['inspect', '--json'])).result;
  const before = inspect();
  assert.equal(before.idDeclared, false);
  assert.equal(before.siteAdapter, 'present');
  for (const script of ['nameScript', 'previewScript', 'checkScript']) assert.equal(before[script], true);
  for (const verb of ['init', 'check', 'preview', 'name', 'new', 'connect', 'trust', 'forget', 'keys', 'pull', 'claim', 'update', 'import']) {
    assert.equal(JSON.parse(run(cli, [verb, '--json'], site, 2)).error.code, 'usage');
  }
  assert.equal(inspect().idDeclared, false);
  run('npm', ['run', 'name', '--', 'Harbour Gallery']);
  assert.equal(JSON.parse(readFileSync(join(site, 'wiblet.json'))).id, 'harbour-gallery');
  assert.equal(inspect().idDeclared, true);
  run('npm', ['run', 'check']);
  assert.equal(JSON.parse(run(cli, ['config', 'validate', '--json'])).result.compiled, false);
  assert.deepEqual(JSON.parse(readFileSync(file)).scripts, manifest.scripts);
});
