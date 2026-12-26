import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_TOOLS, testTools } from '../connected/test-tools.ts';

const forms = { revision: 'a'.repeat(64) }, all = { v: 1, actor: 'u-jo', forms };

test('nothing is there without an offer, for somebody else, or from another version', () => {
  assert.deepEqual(testTools(all, 'u-jo'), { forms: forms.revision });
  for (const x of [undefined, null, 'yes', [], {}, { ...all, v: 2 }, { ...all, actor: 'u-kit' }, { ...all, admin: true }]) assert.deepEqual(testTools(x, 'u-jo'), NO_TOOLS);
  assert.deepEqual(testTools({ ...all, actor: '' }, ''), NO_TOOLS);
});

test('a revision that isn’t one offers nothing', () => {
  for (const x of [undefined, null, {}, { revision: 'A'.repeat(64) }, { revision: 'a' }, { ...forms, rows: 3 }]) assert.deepEqual(testTools({ ...all, forms: x }, 'u-jo'), NO_TOOLS);
});
