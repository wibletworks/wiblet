import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PORTS } from '../src/checkout.ts';

test('the local example and an installation never want the same port, with Docker or with Node', () => {
  const compose = readFileSync(new URL('../../../compose.yaml', import.meta.url), 'utf8');
  assert.deepEqual([...compose.matchAll(/\$\{PORT:-(\d+)\}/g)].map(m => Number(m[1])), [PORTS.installation, PORTS.installation]);
  const defaults = [...Object.values(PORTS), ...[...compose.matchAll(/"127\.0\.0\.1:\$\{(?!PORT)\w+:-(\d+)\}/g)].map(m => Number(m[1]))];
  assert.equal(new Set(defaults).size, 4, defaults.join());
});
