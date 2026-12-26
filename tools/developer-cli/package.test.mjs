import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import metadata from './package.json' with { type: 'json' };

test('offline archives, clean npm consumer and separate launcher', t => {
  const root = mkdtempSync(join(tmpdir(), 'cli test ü-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const site = join(root, 'site');
  mkdirSync(site);
  const global = join(root, 'prefix');
  const env = { PATH: process.env.PATH, HOME: root, CI: 'true', WIBLET_TOKEN: 'never-print-me',
    npm_config_cache: join(root, 'cache'), npm_config_offline: 'true', npm_config_ignore_scripts: 'true',
    npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false' };

  function exec(bin, args, status = 0, cwd = site) {
    const p = spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout: 20000 });
    assert.ifError(p.error);
    assert.equal(p.status, status, p.stdout + p.stderr);
    assert.doesNotMatch(p.stdout + p.stderr, /never-print-me/);
    return p;
  }
  function pack() {
    const [report] = JSON.parse(exec('npm', ['pack', '--json', '--pack-destination', site], 0, import.meta.dirname).stdout);
    assert.deepEqual(report.files.map(f => f.path).sort(), ['LICENSE', 'README.md', 'cli.mjs', 'install.py', 'inventory.mjs', 'launch.mjs', 'main.mjs', 'package.json', 'preflight.mjs', 'session.mjs', 'starter.mjs']);
    return report;
  }
  const first = pack();
  assert.equal(pack().integrity, first.integrity);
  const manifest = { private: true, devDependencies: { [metadata.name]: 'file:' + first.filename },
    scripts: { postinstall: 'exit 90', 'wiblet:dev': 'wiblet-dev' } };
  const write = (file, value) => writeFileSync(join(site, file), value);
  write('package.json', JSON.stringify(manifest));
  exec('npm', ['install', '--package-lock-only']);
  exec('npm', ['ci']);
  exec('npm', ['install', '--global', '--prefix', global, './' + first.filename]);
  const cli = join(site, 'node_modules/.bin/wiblet-dev');
  const launcher = join(global, 'bin/wiblet-dev-launch');
  function json(bin, args, status = 0) {
    const p = exec(bin, [...args, '--json'], status);
    assert.equal(p.stderr, '');
    assert.equal(p.stdout.trim().split('\n').length, 1);
    const response = JSON.parse(p.stdout);
    assert.equal(response.format, 1);
    assert.equal(response.ok, status === 0);
    assert.deepEqual(Object.keys(response), ['format', 'ok', status ? 'error' : 'result']);
    return response.error ?? response.result;
  }

  assert.equal(exec(cli, []).stdout, exec(cli, ['--help']).stdout);
  const help = json(cli, ['help']).help;
  const inventory = json(cli, ['commands']);
  assert.deepEqual(json(launcher, ['commands']), inventory);
  const installed = join(site, 'node_modules', metadata.name);
  assert.deepEqual(readFileSync(join(installed, 'LICENSE')), readFileSync(join(import.meta.dirname, '../../LICENSE')));
  const installedManifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'));
  assert.equal(installedManifest.private, true);
  assert.equal(installedManifest.license, 'AGPL-3.0-only');
  for (const kind of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies']) {
    assert.equal(installedManifest[kind], undefined);
  }
  const viaScript = exec('npm', ['run', '--silent', 'wiblet:dev', '--', 'commands', '--json']);
  assert.deepEqual(JSON.parse(viaScript.stdout), { format: 1, ok: true, result: inventory });
  for (const command of [['auth', 'login'], ['bridge', 'pair'], ['publish']]) {
    const refusal = exec('npm', ['run', '--silent', 'wiblet:dev', '--', ...command, '--json'], 2);
    assert.equal(JSON.parse(refusal.stdout).error.code, 'usage');
  }
  for (const syntax of inventory.local) assert.ok(help.includes(syntax));
  for (const [topic, held] of Object.entries(inventory.held)) {
    assert.ok(json(cli, ['help', topic]).help.includes(held));
  }
  assert.deepEqual(json(cli, ['auth', 'status']), {
    client: 'offline', signInSupported: false, identity: 'unchecked', grants: 'unchecked',
  });
  for (const syntax of inventory.hosted) {
    assert.ok(help.includes(syntax));
    assert.equal(json(cli, syntax.split(' ').slice(0, -1), 2).code, 'host_required');
  }
  assert.equal(json(cli, ['remote', 'auth', 'login', '--token', 'never-print-me'], 2).code, 'usage');
  assert.equal(json(cli, ['remote', 'doctor', '--origin', 'never-print-me'], 2).code, 'usage');
  assert.equal(json(cli, ['source', 'status'], 2).code, 'missing_config');
  for (const args of [['auth', 'login'], ['auth', 'status', '--token', 'never-print-me'],
    ['help', 'constructor'], ['source', 'pull'], ['core'], ['plugin', 'submit'], ['export'], ['bridge', 'pair']]) {
    assert.equal(json(cli, args, 2).code, 'usage');
  }
  exec(cli, ['export', 'fixture'], 2);
  assert.equal(exec(cli, ['--version']).stdout.trim(), metadata.version);
  assert.equal(json(launcher, ['--version']).version, metadata.version);
  for (const args of [['--json'], ['doctor', '--yes'], ['deploy'], ['never-print-me'], ['--jsonl']]) {
    assert.equal(json(cli, args, 2).code, 'usage');
  }
  for (const shell of ['bash', 'zsh', 'fish', 'powershell']) {
    const args = ['completion', shell];
    const { script } = json(cli, args);
    assert.deepEqual(json(launcher, args), { shell, script });
    assert.equal(exec(cli, args).stdout, script + '\n');
    for (const token of ['wiblet-dev', 'wiblet-dev-launch', 'doctor', 'inspect', 'completion', '--version', '--help', '--json']) {
      assert.ok(script.includes(token));
    }
    assert.doesNotMatch(script, /deploy|publish|node_modules|process.env/);
  }
  for (const args of [['completion'], ['completion', 'never-print-me'], ['completion', 'constructor'],
    ['completion', 'bash', 'extra'], ['completion', 'fish', '--json']]) {
    assert.equal(json(cli, args, 2).code, 'usage');
  }
  assert.equal(exec(cli, ['never-print-me'], 2).stdout, '');
  assert.equal(json(cli, ['doctor'], 2).code, 'missing_config');
  const config = join(site, 'wiblet.json');
  for (const text of ['{', ' '.repeat(1048577), Buffer.from([255])]) {
    write('wiblet.json', text);
    assert.equal(json(cli, ['doctor'], 2).code, 'invalid_config');
  }
  for (const text of ['null', '{"format":2,"template":"a"}', '{"format":1,"template":" "}']) {
    write('wiblet.json', text);
    assert.equal(json(cli, ['doctor'], 2).code, 'invalid_header');
  }
  rmSync(config);
  symlinkSync('package.json', config);
  assert.equal(json(cli, ['doctor'], 2).code, 'invalid_config');
  rmSync(config);
  write('trap.mjs', 'throw Error("never-print-me")');
  const text = '{"format":1,"template":"trap.mjs","token":"never-print-me"}';
  write('wiblet.json', text);
  const before = readdirSync(site);
  const expected = { nodeMajor: 24, configFormat: 1, templateDeclared: true };
  for (const bin of [cli, launcher]) assert.deepEqual(json(bin, ['doctor']), expected);
  assert.deepEqual(readdirSync(site), before);
  assert.equal(readFileSync(config, 'utf8'), text);
  assert.equal(json(cli, ['--version']).version, metadata.version);
  for (const folder of ['starter/site', 'projects/gallery']) {
    assert.match(exec(cli, ['doctor'], 0, join(import.meta.dirname, '../..', folder)).stdout, /header OK/);
  }
  // The merged site package owns preview, check and ID assignment.
  const blank = '{"format":1,"id":"","name":"My site","template":"template/site.tsx"}';
  write('wiblet.json', blank);
  const starter = { ...manifest, scripts: { name: 'wiblet name', dev: 'wiblet preview', check: 'wiblet check' },
    devDependencies: { ...manifest.devDependencies, wiblet: 'file:never-print-me.tgz' } };
  write('package.json', JSON.stringify(starter));
  const summary = { ...expected, idDeclared: false, siteDependency: true,
    nameScript: true, previewScript: true, checkScript: true, siteAdapter: 'absent' };
  for (const bin of [cli, launcher]) assert.deepEqual(json(bin, ['inspect']), summary);
  assert.match(exec(cli, ['inspect']).stdout, /may assign an ID/);
  assert.equal(readFileSync(config, 'utf8'), blank);
  for (const syntax of inventory.hosted) {
    assert.equal(json(launcher, syntax.split(' ').slice(0, -1), 2).code, 'host_required');
  }
  assert.equal(json(cli, ['source', 'status'], 1).code, 'config_id');
  mkdirSync(join(site, '.git'));
  write('.git/config', 'never-print-me');
  write('wiblet.json', JSON.stringify({ format: 1, id: 'sample', name: 'Sample', template: 'trap.mjs' }));
  for (const bin of [cli, launcher]) {
    assert.deepEqual(json(bin, ['source', 'status']), {
      project: { ...summary, idDeclared: true }, config: json(cli, ['config', 'validate']),
      repository: 'unchecked', remoteAccess: 'unchecked', sourceFreshness: 'unchecked',
    });
    assert.match(exec(bin, ['source', 'status']).stdout, /remote access and source freshness unchecked/);
  }
  assert.equal(readFileSync(join(site, '.git/config'), 'utf8'), 'never-print-me');
  write('wiblet.json', blank);
  const folder = join(site, 'node_modules/wiblet');
  mkdirSync(folder);
  mkdirSync(join(folder, 'lib'));
  write('node_modules/wiblet/package.json', JSON.stringify({ name: 'wiblet', bin: { wiblet: 'lib/start.js' } }));
  write('node_modules/wiblet/lib/start.js', 'throw Error("never-print-me")');
  assert.deepEqual(json(launcher, ['inspect']), { ...summary, siteAdapter: 'present' });
  write('package.json', JSON.stringify({ ...starter, scripts: { dev: 'wiblet preview && never-print-me' } }));
  assert.equal(json(cli, ['inspect']).previewScript, false);
  write('node_modules/wiblet/package.json', '{"name":"wiblet","bin":{"wiblet":"../never-print-me"}}');
  assert.equal(json(cli, ['inspect']).siteAdapter, 'unrecognized');
  rmSync(folder, { recursive: true });
  symlinkSync(root, folder);
  assert.equal(json(cli, ['inspect'], 2).code, 'invalid_site_package');
  rmSync(folder);
  write('package.json', '{');
  assert.equal(json(cli, ['inspect'], 2).code, 'invalid_site_package');
  write('package.json', JSON.stringify(manifest));
  for (const folder of ['starter/site', 'projects/gallery']) {
    const result = exec(cli, ['inspect', '--json'], 0, join(import.meta.dirname, '../..', folder));
    assert.deepEqual(JSON.parse(result.stdout).result, { ...summary, idDeclared: true,
      siteDependency: false, nameScript: false, previewScript: false, checkScript: false });
  }
  const lock = JSON.parse(readFileSync(join(site, 'package-lock.json')));
  const entry = lock.packages['node_modules/' + metadata.name];
  assert.equal(entry.integrity, first.integrity);
  for (const patch of [{ version: '0.0.10' }, { resolved: 'file:another.tgz' }, { integrity: '' }]) {
    lock.packages['node_modules/' + metadata.name] = { ...entry, ...patch };
    write('package-lock.json', JSON.stringify(lock));
    assert.equal(json(launcher, ['doctor'], 2).code, 'pin_mismatch');
  }
  lock.packages['node_modules/' + metadata.name] = entry;
  write('package-lock.json', JSON.stringify(lock));
  assert.deepEqual(json(launcher, ['doctor']), expected);
  write('package.json', '{}');
  assert.equal(json(launcher, ['doctor'], 2).code, 'pin_mismatch');
  write('package.json', JSON.stringify(manifest));
  const sessionPath = 'node_modules/' + metadata.name + '/session.mjs';
  const sessionBytes = readFileSync(join(site, sessionPath));
  write(sessionPath, 'throw Error("never-print-me")');
  assert.equal(json(launcher, ['commands'], 2).code, 'pin_mismatch');
  write(sessionPath, sessionBytes);
  const inventoryPath = 'node_modules/' + metadata.name + '/inventory.mjs';
  const original = readFileSync(join(site, inventoryPath));
  write(inventoryPath, 'throw Error("never-print-me")');
  assert.equal(json(launcher, ['commands'], 2).code, 'pin_mismatch');
  write(inventoryPath, original);
  write('node_modules/' + metadata.name + '/main.mjs', 'throw Error("never-print-me")');
  assert.equal(json(launcher, ['doctor'], 2).code, 'pin_mismatch');
});
