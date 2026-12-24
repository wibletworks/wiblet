import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Phase, SessionState } from '../src/draft-session.ts';
import { describeDraft } from '../src/status.ts';

const state = (phase: Phase, more: Partial<SessionState> = {}): SessionState => ({
  phase, body: {}, saved: {}, unsure: {}, revision: 7, unsaved: phase === 'saved' ? [] : ['opens'], conflicts: {}, issues: {}, changedBy: {}, arrivals: {}, undo: {}, typed: {}, readOnly: [], withdrawn: [], kept: true, lostCopy: false, uncleared: false, ...more,
});
const phases: Phase[] = ['loading', 'unavailable', 'missing', 'denied', 'read-only', 'saved', 'waiting', 'saving', 'unconfirmed', 'rejected', 'conflict', 'held'];

test('only an acknowledged draft is called saved', () => {
  for (const phase of phases) {
    const { short } = describeDraft(state(phase));
    assert.equal(/^Saved/.test(short), phase === 'saved', `${phase}: ${short}`);
  }
  assert.equal(describeDraft(state('saved')).short, 'Saved to draft');
});

test('no draft state mentions live, published or visitors as if a save had reached them', () => {
  for (const phase of phases) {
    const d = describeDraft(state(phase));
    assert.doesNotMatch(`${d.short} ${d.detail}`, /\b(live|published|visitors)\b/i, phase);
  }
});

test('an unanswered save says the outcome is unknown and offers to ask again', () => {
  const d = describeDraft(state('unconfirmed'));
  assert.match(d.detail, /may or may not/);
  assert.equal(d.retry, 'Try now');
});

test('warns when a copy could not be removed after access ended', () => {
  assert.match(describeDraft(state('denied', { uncleared: true })).detail, /copy may still be in this browser/i);
});

test('says plainly when this device could not keep a copy', () => {
  assert.match(describeDraft(state('unconfirmed', { kept: false })).detail, /only on this screen/i);
  assert.doesNotMatch(describeDraft(state('unconfirmed')).detail, /only on this screen/i);
});

test('two values are said to be kept only when this browser holds a copy of yours', () => {
  assert.match(describeDraft(state('conflict', { kept: true })).detail, /Both values are kept until you choose\./);
  const lost = describeDraft(state('conflict', { kept: false })).detail;
  assert.doesNotMatch(lost, /Both values are kept/); assert.match(lost, /Yours is only on this screen, so stay here until you choose\./);
});
