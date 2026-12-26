import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stepOf, type Known } from '../connected/first-launch/on-its-way.tsx';
import type { Part, Place } from '../connected/release-connection.ts';

const at = (id: string, label: string, may: Part[] = ['prepare', 'approve', 'publish']): Place => ({ id, label, url: `http://${id}.example/`, may, alone: true });
const TEST = at('test', 'Test site'), ALL = [{ ...at('dev', 'Development'), private: true }, { ...TEST, private: true }, at('production', 'Production')];
const said = (of: string, more = {}) => ({ of, lost: false, design: false, serving: 3, ...more });
const known = (more: Partial<Known> = {}): Known => ({ places: [TEST], answer: said('test'), differ: 0, ...more });

test('nothing is said to be anywhere before the server has said so', () => {
  assert.equal(stepOf({ places: undefined }).title, 'Reading what is published…');
  assert.equal(stepOf({ places: undefined, late: true }).title, 'Can’t tell what is published');
  for (const k of [known({ answer: undefined }), known({ differ: undefined }), known({ answer: said('production') })]) { const s = stepOf(k); assert.equal(s.title, 'Comparing the drafts with Test site…'); assert.equal(s.go, undefined); }
  assert.equal(stepOf(known({ answer: said('test', { lost: true }) })).title, 'Can’t compare the drafts with Test site', 'also when an earlier answer said that all was there');
});

test('the next step is the one that is left: turn publishing on, review the design, review the rest, or look at it', () => {
  assert.equal(stepOf({ places: [] }).go?.href, '#/installation');
  const design = stepOf(known({ answer: said('test', { design: true }), differ: 2 })); assert.match(design.title, /newest page design isn’t on Test site/); assert.match(design.detail, /Tick “Use the new page design”/); assert.deepEqual(design.go, { label: 'Review and publish', href: '#/changes' });
  assert.match(stepOf(known({ differ: 1 })).detail, /^1 thing in the drafts isn’t there yet/); assert.match(stepOf(known({ differ: 2 })).detail, /^2 things in the drafts aren’t/);
  assert.deepEqual(stepOf(known()).go, { label: 'Open Test site', href: 'http://test.example/', out: true });
  assert.equal(stepOf(known({ answer: said('test', { serving: 0 }) })).title, 'Nothing is on Test site yet');
});

test('an empty stage keeps the design it was set up with, so the first release is only said to take the newest when that is the one', () => {
  assert.match(stepOf(known({ answer: said('test', { serving: 0 }) })).detail, /^The first release takes the newest page design with it/);
  const late = stepOf(known({ answer: said('test', { serving: 0, design: true }) })); assert.equal(late.title, 'Nothing is on Test site yet'); assert.match(late.detail, /^Tick “Use the new page design”.*goes out with an earlier one/);
});

test('someone who may no longer compare there is told so, and doesn’t wait for ever', () => {
  const s = stepOf(known({ answer: said('test', { serving: undefined }), differ: undefined })); assert.match(s.title, /^You can’t compare the drafts with Test site any more/); assert.equal(s.go?.href, '#/releases');
});

test('with several stages it is about the one their changes go to, names the next, and never leads to publishing on Production by itself', () => {
  const s = stepOf(known({ places: ALL, answer: said('test', { design: true }) })); assert.equal(s.go?.href, '#/changes/to/test'); assert.match(s.detail, /Releases shows how Production stands beside it/);
  assert.deepEqual(stepOf(known({ places: ALL })).go, { label: 'Releases', href: '#/releases' });
  assert.match(stepOf(known({ places: ALL, last: 'dev', answer: said('dev') })).title, /^Development/);
});

test('someone who can’t prepare there is offered nothing that would be refused', () => {
  const s = stepOf({ places: [at('test', 'Test site', ['approve'])] }); assert.equal(s.title, 'Others send changes to Test site'); assert.equal(s.go?.href, '#/releases');
  assert.equal(stepOf(known({ places: [{ ...TEST, alone: undefined } as unknown as Place], differ: 1 })).go?.label, 'Review changes');
});
