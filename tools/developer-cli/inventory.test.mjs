import test from 'node:test';
import assert from 'node:assert/strict';
import { originCommands } from '../../apps/server/src/origin/commands.ts';
import blank from '../../starter/blank/package.json' with { type: 'json' };
import { inventory } from './inventory.mjs';

test('handoffs match official command owners without opening an installation', () => {
  const operator = originCommands({ here: () => assert.fail(), tool: 'wiblet', quoted: JSON.stringify });
  assert.deepEqual(inventory.operator.toSorted(), Object.keys(operator).sort());
  assert.deepEqual(inventory.siteScripts.toSorted(), Object.keys(blank.scripts).sort());
});
