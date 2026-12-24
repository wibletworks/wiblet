import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Between, BringLine } from '../src/index.ts';
import { checkedWords, standing } from '../src/stage-status.ts';

const side = (id: string, label: string, n: number) => ({ id, label, url: '', releaseId: `${id[0]}-${n}`, generation: n });
const line = (fieldId: string | null): BringLine => ({ recordId: 'tides', recordTitle: 'Tides', fieldId, source: 'a', target: 'b', take: null });
const says = (more: Partial<Between>) => standing({ from: side('test', 'Test site', 4), to: side('production', 'Production', 11), base: [], goes: [], kept: [], choose: [], exact: false, nothing: false, drops: [], removes: [], wrong: [], ...more });
const design = (verdict: 'goes' | 'kept' | 'choose') => ({ design: { source: 'd2', target: 'd1', verdict, take: null } });

test('how one stage stands to the next is said in words for none, one and many', () => {
  assert.equal(says({ nothing: true, exact: true }), 'The same as Production.');
  assert.equal(says({ goes: [line('opens')] }), 'Test site has 1 change that Production doesn’t.');
  assert.equal(says({ goes: [line('opens'), line(null)], ...design('goes') }), 'Test site has 3 changes that Production doesn’t.', 'a whole entry and a page design are one each');
  assert.equal(says({ choose: [line('opens')] }), 'Test site has 1 change that Production doesn’t. It needs a choice.');
  assert.equal(says({ choose: [line('opens'), line('closes')] }), 'Test site has 2 changes that Production doesn’t. All of them need a choice.');
  assert.equal(says({ goes: [line('opens')], choose: [line('closes'), line('title')], kept: [line('summary')] }), 'Test site has 3 changes that Production doesn’t. 2 of them need a choice. Production has corrections of its own.');
  assert.equal(says({ goes: [line('opens')], ...design('choose') }), 'Test site has 2 changes that Production doesn’t. 1 of them needs a choice.');
  // It isn’t the same only because nothing would go.
  assert.equal(says({ nothing: true, kept: [line('opens')] }), 'Test site has nothing new for Production. Production has corrections of its own.');
  assert.equal(says({ nothing: true, ...design('kept') }), 'Test site has nothing new for Production. Production has a page design of its own.');
});

test('a check that nobody told of isn’t made up', () => {
  assert.equal(checkedWords(undefined), ''); assert.equal(new Set((['matched', 'failed', 'not-checked'] as const).map(checkedWords)).size, 3);
});
