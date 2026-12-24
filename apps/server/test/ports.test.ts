import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PORTS } from '../src/checkout.ts';

test('no two parts that can run side by side want the same port', () => {
  const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
  const ports = (text: string, find: RegExp) => [...text.matchAll(find)].map(m => Number(m[1])), compose = read('compose.yaml');
  assert.deepEqual(ports(compose, /\$\{PORT:-(\d+)\}/g), [PORTS.installation, PORTS.installation]);
  const [admin] = ports(read('apps/admin/example/serve.ts'), /process\.env\.PORT \?\? (\d+)/g), [guides] = ports(read('tools/docs-site/start.mts'), /process\.env\.DOCS_PORT \?\? (\d+)/g), [intake] = ports(read('apps/intake/src/serve.ts'), /process\.env\.INTAKE_PORT \?\? (\d+)/g);
  const all = [...Object.values(PORTS), ...ports(compose, /"127\.0\.0\.1:\$\{(?!PORT)\w+:-(\d+)\}/g), admin, admin! + 1, guides, intake, intake! + 1, intake! + 2];
  assert.equal(all.length, 12); assert.equal(new Set(all).size, 12, all.join());
});
