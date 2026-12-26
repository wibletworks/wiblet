import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, cpSync, rmSync, writeFileSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

test('cold offline author project consumes only the packed public interface', t => {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-author-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const author = join(dir, 'author');
  mkdirSync(author);
  const run = (cwd, command, ...args) => execFileSync(command, args, {
    cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir,
      npm_config_cache: join(cwd, 'cache'), npm_config_offline: 'true',
      npm_config_update_notifier: 'false', npm_config_ignore_scripts: 'true', npm_config_audit: 'false', npm_config_fund: 'false' },
  });
  run(dir, process.execPath, fileURLToPath(new URL('build.mjs', import.meta.url)), 'kit');
  const [pack] = JSON.parse(run(dir, 'npm', 'pack', './kit', '--json'));
  assert.deepEqual(pack.files.map(x => x.path).sort(), ['LICENSE', 'README.md', 'package.json',
    'declarations.mjs', 'validate.mjs', 'index.mjs', 'index.d.mts', 'inputs.mjs', 'plan.mjs',
    'stage.mjs', 'registration.mjs', 'plugin-pages.js', 'project/review.mjs', 'project/views.json', 'example.mjs', 'template/admin.json', 'template/plugin.json',
    'template/guides/use.md', 'template/guides/build.md'].sort());
  const archive = join(dir, pack.filename);
  t.diagnostic(createHash('sha256').update(readFileSync(archive)).digest('hex'));
  writeFileSync(join(author, 'package.json'), '{"private":true,"type":"module"}');
  run(author, 'npm', 'install', '--offline', '--ignore-scripts', archive);
  const kit = join(author, 'node_modules/@wiblet/plugin-kit');
  assert.ok(lstatSync(kit).isDirectory());
  cpSync(join(kit, 'template'), join(author, 'guestbook'), { recursive: true });
  cpSync(join(kit, 'example.mjs'), join(author, 'example.mjs'));
  run(author, process.execPath, 'example.mjs');
  cpSync(new URL('consumer.mts', import.meta.url), join(author, 'consumer.mts'));
  run(author, 'tsc', '--strict', '--module', 'nodenext', '--target', 'es2022', '--noEmit', 'consumer.mts');
  run(author, process.execPath, 'consumer.mts');
  cpSync(join(kit, 'project'), join(author, 'project'), { recursive: true });
  const preview = JSON.parse(run(author, process.execPath, 'project/review.mjs'));
  assert.deepEqual(preview.reference.map(row => row.operations.map(op => [op.name, op.right, op.exported])), [
    [['guestbook.browse', 'read', true], ['guestbook.mark', 'handle', false]],
    [['guestbook.browse', 'read', true]],
  ]);
  assert.equal(preview.extension.pages[0].id, 'site.guestbook.queue');
  assert.equal(preview.guides.length, 2);
  assert.deepEqual(preview.mcp.tools, []);
  assert.equal(preview.state, 'off');
});
