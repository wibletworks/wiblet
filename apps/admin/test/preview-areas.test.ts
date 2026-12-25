import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choiceOn, ownAreas, toFrame } from '../src/preview-areas.ts';
import { PageWriting } from '../src/page-writing.ts';
import type { ToFrame } from '../src/preview-bridge.ts';

const other = { says: 'Title of Banks', href: '#/exhibitions/banks' };
/** Two entries of one collection on one page, so both areas lead to the same field. */
const listed = [{ id: 'card:tides', fieldIds: ['title', 'opens'] }, { id: 'card:banks', fieldIds: ['title'], other }];

test('choosing another entry’s area only says whose it is', () => {
  assert.deepEqual(choiceOn(listed, 'card:banks', 'title'), { fieldIds: ['title'], part: 'title', other });
  assert.deepEqual(choiceOn(listed, 'card:tides', 'title'), { fieldIds: ['title', 'opens'], part: 'title' });
  assert.deepEqual(choiceOn(listed, 'card:tides', 'closes'), { fieldIds: ['title', 'opens'], part: null });
  assert.equal(choiceOn(listed, 'card:gone', null), null);
});

test('the frame is told which areas are another entry’s, and what to call them', () => {
  assert.deepEqual(toFrame(listed, f => f.toUpperCase()), { names: { 'card:tides': { title: 'TITLE', opens: 'OPENS' }, 'card:banks': { title: 'Title of Banks' } }, others: ['card:banks'] });
});

test('nothing typed in another entry’s area is taken for this one’s, even with the same words in the same field', () => {
  const sent: ToFrame[] = [], began: string[] = [], edits: unknown[] = [];
  const typist = new PageWriting({ long: () => [], saved: () => 'Tides', texts: () => ({ title: 'Tides' }), open: () => true, send: m => sent.push(m), onBegin: at => began.push(at.fieldId), onEnd: () => {},
    session: { edit: (...e) => { edits.push(e); }, clash: (...e) => { edits.push(e); }, compose: () => {}, leave: () => {} } });
  const typed = (n: number, occurrence: string) => typist.hear({ type: 'write', n, occurrence, part: 'title', drawn: 'Tides', text: 'Tide', from: 4, to: 4, composing: false }, ownAreas(listed));
  typed(1, 'card:banks');
  assert.deepEqual([began, edits, sent], [[], [], [{ type: 'stop', n: 1, drop: true }]]);
  typed(2, 'card:tides');
  assert.deepEqual([began, edits], [['title'], [['title', 'Tide']]]);
});
