import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_TOOLS, testTools } from '../connected/test-tools.ts';

const forms = { revision: 'a'.repeat(64) }, seo = { revision: 'b'.repeat(64), installation: 'i-1', release: 't-3', fields: [{ path: '/', field: 'description' }] };
const all = { v: 1, actor: 'u-jo', forms, seo };

test('nothing is there without an offer, for somebody else, or from another version', () => {
  assert.deepEqual(testTools(all, 'u-jo'), { forms: forms.revision, seo });
  for (const x of [undefined, null, 'yes', [], {}, { ...all, v: 2 }, { ...all, actor: 'u-kit' }, { ...all, admin: true }]) assert.deepEqual(testTools(x, 'u-jo'), NO_TOOLS);
  assert.deepEqual(testTools({ ...all, actor: '' }, ''), NO_TOOLS);
});

test('one that isn’t as agreed isn’t there, and the other stays', () => {
  for (const x of [undefined, null, {}, { revision: 'A'.repeat(64) }, { revision: 'a' }, { ...forms, rows: 3 }]) assert.deepEqual(testTools({ ...all, forms: x }, 'u-jo'), { forms: null, seo });
  for (const x of [undefined, { ...seo, revision: '' }, { ...seo, release: 'p-3' }, { ...seo, release: 't-0' }, { ...seo, installation: 'a b' }, { ...seo, stage: 'test' }, { ...seo, fields: null },
    { ...seo, fields: [{ path: 'about', field: 'title' }] }, { ...seo, fields: [{ path: '/', field: 'canonical' }] }, { ...seo, fields: [{ path: '/', field: 'title', may: true }] },
    { ...seo, fields: Array(401).fill(seo.fields[0]) }]) assert.deepEqual(testTools({ ...all, seo: x }, 'u-jo'), { forms: forms.revision, seo: null });
  assert.deepEqual(testTools({ ...all, seo: { ...seo, fields: [] } }, 'u-jo').seo?.fields, [], 'it can only be read');
});
