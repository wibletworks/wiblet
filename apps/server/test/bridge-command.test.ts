import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('bridge refuses key checks before installation setup or pairing', t => {
  const dir = mkdtempSync(join(tmpdir(), 'wiblet-closed-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('../src/wiblet.ts', import.meta.url));
  function run(...args: string[]) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      env: { HOME: dir, WIBLET_PRIVATE: dir, WIBLET_LINKS: join(dir, 'links') },
      encoding: 'utf8', timeout: 15000,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.deepEqual(readdirSync(dir), []);
    return result.stderr;
  }
  for (const stage of ['dev', 'test', 'production']) {
    assert.match(run('bridge', 'key', stage), /^Say nothing, .*go-on and one of dev, test, production\. Nothing was changed\.\s*$/);
  }
  const usage = run('help').split('\n').filter(line => line.includes('wiblet bridge'));
  assert.deepEqual(usage, ['  wiblet bridge [go-on <stage>]']);
});
