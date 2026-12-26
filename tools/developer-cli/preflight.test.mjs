import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from '../../apps/server/src/project.ts';

test('offline installed CLI preflights real clean fixture builds and rejects drift', async t => {
  const root = mkdtempSync(join(tmpdir(), 'site workflow ü-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: root, CI: 'true', WIBLET_TOKEN: 'never-print-me',
    npm_config_cache: join(root, 'cache'), npm_config_offline: 'true', npm_config_ignore_scripts: 'true',
    npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false' };
  const run = (bin, args, cwd, status = 0) => {
    const p = spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout: 20000 });
    assert.ifError(p.error);
    assert.equal(p.status, status, p.stdout + p.stderr);
    assert.equal(p.stderr, '');
    assert.doesNotMatch(p.stdout, /never-print-me/);
    return p.stdout;
  };
  const [pkg] = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', root], import.meta.dirname));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ private: true, devDependencies: { [pkg.name]: 'file:' + pkg.filename } }));
  run('npm', ['install', '--package-lock-only'], root);
  run('npm', ['ci'], root);
  const cli = join(root, 'node_modules/.bin/wiblet-dev');
  function json(site, command, status = 0) {
    const body = JSON.parse(run(cli, [...command.split(' '), '--json'], site, status));
    assert.equal(body.format, 1);
    assert.equal(body.ok, status === 0);
    return body.result ?? body.error;
  }
  for (const project of ['projects/gallery', 'starter/site', 'projects/quarry-steps']) {
    const site = join(root, project);
    cpSync(join(import.meta.dirname, '../..', project), site, { recursive: true,
      filter: file => !/(^|\/)(node_modules|dist|\.git)$/.test(file) });
    const manifest = join(site, 'wiblet.json');
    const config = JSON.parse(readFileSync(manifest, 'utf8'));
    config.name = 'Edited fixture';
    const save = value => writeFileSync(manifest, JSON.stringify(value));
    save(config);
    assert.equal(json(site, 'config validate').fields, config.schema.fields.length);
    assert.equal(json(site, 'bridge doctor', 1).code, 'fixture_invalid');
    const output = join(site, 'dist');
    const built = await build(site, output);
    const second = await build(site, join(root, 'repeat', project));
    assert.equal(second.digest, built.digest);
    const report = json(site, 'build verify');
    const packed = json(site, 'export fixture');
    assert.deepEqual(packed, json(site, 'export fixture'));
    const buildRecord = JSON.parse(readFileSync(join(output, 'wiblet-build.json')));
    assert.deepEqual(packed, { ...report, encoding: 'base64',
      files: ['wiblet-build.json', ...Object.keys(buildRecord.files)].map(path =>
        ({ path, base64: readFileSync(join(output, path)).toString('base64') })) });
    assert.deepEqual(report, { kind: 'fixture', publishable: false, sourceFreshness: 'unchecked', pages: built.files.length, buildSha256: built.digest });
    assert.deepEqual(json(site, 'bridge doctor'), { ...report, stage: 'dev', capability: 'preview-synthetic', canPair: false, connected: false });
    const plan = json(site, 'bridge plan');
    assert.equal(plan.transport, 'private-mtls');
    assert.equal(plan.preview, '127.0.0.1');
    assert.equal(plan.canPair, false);
    assert.ok(plan.requires.includes('owner-review'));
    assert.equal(plan.buildSha256, built.digest);
    assert.match(run(cli, ['bridge', 'plan'], site), /no pairing authority/);
    assert.equal(json(site, 'bridge plan --stage live', 2).code, 'usage');
    assert.equal(json(site, 'export deployment', 2).code, 'usage');
    assert.equal(readFileSync(manifest, 'utf8'), JSON.stringify(config));
    if (project !== 'projects/gallery') continue;
    for (const [patch, code] of [
      [{ id: '' }, 'config_id'], [{ name: 'x\ny' }, 'config_name'],
      [{ template: '../never-print-me' }, 'config_template'], [{ fixtures: 'missing' }, 'config_fixtures'],
      [{ extra: true }, 'config_shape'], [{ schema: { ...config.schema, fields: [...config.schema.fields, config.schema.fields[0]] } }, 'config_schema'],
    ]) {
      save({ ...config, ...patch });
      assert.equal(json(site, 'config validate', 1).code, code);
    }
    save({ format: 1, id: config.id, name: config.name, template: config.template });
    assert.equal(json(site, 'config validate').fields, 0);
    writeFileSync(manifest, '{"id":"duplicate",' + JSON.stringify(config).slice(1));
    assert.equal(json(site, 'config validate', 1).code, 'config_shape');
    save(config);
    const record = join(output, 'wiblet-build.json');
    const clean = readFileSync(record, 'utf8');
    for (const patch of [{ site: 'wrong' }, { kind: 'release' }, { publishable: true }, { digest: '0'.repeat(64) }]) {
      writeFileSync(record, JSON.stringify({ ...JSON.parse(clean), ...patch }, null, 2) + '\n');
      assert.equal(json(site, 'bridge plan', 1).code, 'fixture_invalid');
    }
    writeFileSync(record, clean);
    const extra = join(output, 'never-print-me');
    writeFileSync(extra, 'private');
    assert.equal(json(site, 'export fixture', 1).code, 'fixture_invalid');
    assert.equal(json(site, 'build verify', 1).code, 'fixture_invalid');
    rmSync(extra);
    const page = join(output, 'index.html');
    writeFileSync(page, 'never-print-me');
    assert.equal(json(site, 'bridge plan', 1).code, 'fixture_invalid');
    rmSync(page);
    symlinkSync(join(second.out, 'index.html'), page);
    assert.equal(json(site, 'export fixture', 1).code, 'fixture_invalid');
    assert.equal(json(site, 'build verify', 1).code, 'fixture_invalid');
    if (project === 'projects/gallery') {
      // A valid build can exceed the export budget. Never emit a partial payload.
      rmSync(output, { recursive: true });
      mkdirSync(output);
      const hash = bytes => createHash('sha256').update(bytes).digest('hex');
      const data = Buffer.alloc(1024 * 1024, 65);
      const files = {};
      for (const dir of ['a/', 'b/', 'c/', '']) {
        if (dir) mkdirSync(join(output, dir));
        const path = dir + 'index.html';
        writeFileSync(join(output, path), data);
        files[path] = hash(data);
      }
      const digest = hash(JSON.stringify([buildRecord.project, files]));
      writeFileSync(record, JSON.stringify({ ...buildRecord, digest, files }, null, 2) + '\n');
      assert.equal(json(site, 'build verify').buildSha256, digest);
      assert.equal(json(site, 'export fixture', 1).code, 'fixture_invalid');
    }
    rmSync(join(site, config.template));
    symlinkSync(manifest, join(site, config.template));
    assert.equal(json(site, 'config validate', 1).code, 'config_template');
  }
});
