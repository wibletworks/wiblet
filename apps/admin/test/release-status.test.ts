import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Candidate } from '../src/release-contracts.ts';
import type { ReleaseState } from '../src/release-session.ts';
import { describeCheck, describeRelease, pageAt, pageWords } from '../src/release-status.ts';

const on = (generation: number) => ({ releaseId: `t-${generation}`, generation });
const base: Candidate = {
  id: 'c-1', digest: 'sha256:0', destination: { id: 'test', label: 'Test site', url: '' }, base: on(1), preparedBy: 'Jo', preparedAt: '', note: '',
  included: [], leftOut: [], pages: [], policyVersion: 'p1', approval: null, blockers: [], activation: null, serving: on(1), may: { approve: true, publish: true },
};
const activation = (state: 'not-checked' | 'matched' | 'failed') => ({ operationId: 'o', releaseId: 't-2', generation: 2, by: 'Kit', at: '', check: { state, pages: [{ path: '/a', result: state === 'matched' ? 'matched' as const : 'different' as const }] } });
const say = (c: Partial<Candidate>, s: Partial<ReleaseState> = {}) => describeRelease({ phase: 'ready', candidate: { ...base, ...c }, fresh: true, doing: null, uncertain: null, refusal: null, ...s });
const approval = { by: 'Kit', at: '' };

test('each stage has its own words', () => {
  assert.equal(say({}).short, 'Waiting for approval');
  assert.equal(say({ approval }).short, 'Approved, not published');
  assert.equal(say({ approval, activation: activation('not-checked'), serving: on(2) }).short, 'Published, not checked yet');
  assert.equal(say({ approval, activation: activation('matched'), serving: on(2) }).short, 'Published and checked');
  assert.match(say({ blockers: [{ id: 'b', recordId: '', fieldId: '', message: 'Wait.' }] }).short, /Blocked/);
});

test('success is only claimed after the pages matched', () => {
  const all = [say({}), say({ approval }), say({ approval, activation: activation('not-checked'), serving: on(2) }), say({ approval, activation: activation('failed'), serving: on(2) }),
    say({ approval }, { uncertain: { what: 'publish', operationId: 'o' } }), say({ approval }, { doing: 'publish' }), say({ approval, activation: activation('matched'), serving: on(3) }), say({ approval, activation: activation('matched'), serving: null })];
  for (const d of all) { assert.notEqual(d.tone, 'ok', d.short); assert.doesNotMatch(d.short, /^Published and checked/); }
});

test('a failed check says the switch did happen', () => {
  const d = say({ approval, activation: activation('failed'), serving: on(2) });
  assert.match(d.detail, /Test site serves t-2/);
  assert.match(d.detail, /\/a/);
});

test('a page that didn’t answer isn’t called wrong', () => {
  const failed = (pages: { path: string; result: 'matched' | 'different' | 'unreachable' }[]) => say({ approval, serving: on(2), activation: { ...activation('failed'), check: { state: 'failed', pages } } });
  const silent = failed([{ path: '/a', result: 'matched' }, { path: '/b', result: 'unreachable' }]);
  assert.equal(silent.short, 'Published, but a page didn’t answer');
  assert.match(silent.detail, /\/b didn’t answer/);
  assert.doesNotMatch(silent.detail, /what was approved/);
  const both = failed([{ path: '/a', result: 'different' }, { path: '/b', result: 'unreachable' }]);
  assert.match(both.detail, /\/a isn’t what was approved/); assert.match(both.detail, /\/b didn’t answer/);
  assert.equal(failed([]).short, 'Published, but the check failed');
  assert.doesNotMatch(failed([]).detail, / {2}|aren’t/);
});

test('a page that still gives an earlier release is named with it, and isn’t called wrong', () => {
  const check = { state: 'failed' as const, pages: [{ path: '/a', result: 'matched' as const }, { path: '/a', result: 'earlier' as const, release: 't-1', front: 'http://127.0.0.1:4400' }] };
  const late = say({ approval, serving: on(2), activation: { ...activation('failed'), check } });
  assert.deepEqual([late.tone, late.short, describeCheck(check, [{ path: '/a', label: 'A' }])], ['stop', 'Published, but a page is still the earlier one', 'Some pages are still from an earlier release']);
  assert.match(late.detail, /Test site serves t-2\. http:\/\/127\.0\.0\.1:4400\/a still gives t-1\. The switch did happen/);
  assert.doesNotMatch(late.detail, /what was approved|every visitor/i);
  assert.deepEqual([pageWords(pageAt(check, '/a')!), pageAt(check, '/b')], ['Still t-1', undefined]);
  const many = say({ approval, serving: on(2), activation: { ...activation('failed'), check: { state: 'failed', pages: Array.from({ length: 9 }, (_, n) => ({ path: `/${n}`, result: 'earlier' as const, release: 't-1' })) } } });
  assert.match(many.detail, /t-2\. \/0, \/1, \/2 and 6 more still give t-1\. The/);
});

test('the record of a check says only what it found', () => {
  const found = (state: 'not-checked' | 'matched' | 'failed', ...results: ('matched' | 'different' | 'unreachable')[]) => describeCheck({ state, pages: results.map(result => ({ path: '/a', result })) }, []);
  assert.equal(found('not-checked'), 'Not yet');
  assert.equal(found('matched', 'matched'), 'Every page matches this copy');
  assert.equal(found('failed', 'matched', 'different', 'unreachable'), 'Not everything matches');
  assert.equal(found('failed', 'matched', 'unreachable'), 'Not every page answered');
  assert.equal(found('failed'), 'The check failed');
});

test('a check that says matched is believed only if its own pages agree and none is missing', () => {
  type Result = 'matched' | 'different' | 'unreachable';
  const expected = [{ path: '/a', label: 'A' }, { path: '/b', label: 'B' }];
  const checked = (results: { [path: string]: Result }, pages = expected) => {
    const check = { state: 'matched' as const, pages: Object.entries(results).map(([path, result]) => ({ path, result })) };
    return { ...say({ approval, pages, serving: on(2), activation: { ...activation('matched'), check } }), line: describeCheck(check, pages) };
  };
  for (const [results, short, line] of [
    [{ '/a': 'matched', '/b': 'different' }, 'Published, but a page doesn’t match', 'Not everything matches'],
    [{ '/a': 'matched', '/b': 'unreachable' }, 'Published, but a page didn’t answer', 'Not every page answered'],
    [{ '/a': 'matched' }, 'Published, but not fully checked', 'Not every page was checked'],
    [{}, 'Published, but not fully checked', 'Not every page was checked'],
    [{ '/a': 'matched', '/b': 'skipped' as Result }, 'Published, but not fully checked', 'Not every page was checked'],
  ] as [{ [path: string]: Result }, string, string][]) {
    const d = checked(results), why = JSON.stringify(results);
    assert.deepEqual([d.tone, d.short, d.line], ['stop', short, line], why);
    assert.doesNotMatch(d.detail, /pages match/, why);
  }
  assert.match(checked({ '/a': 'matched' }).detail, /\/b wasn’t confirmed/);
  const none = checked({}, []);
  assert.deepEqual([none.tone, none.short, none.line], ['busy', 'Published, with no page to check', 'No page to check'], 'neither a success nor a fault that checking again could clear');
  assert.deepEqual([checked({ '/a': 'matched', '/b': 'matched', '/c': 'matched' }).tone, checked({ '/a': 'matched', '/b': 'matched' }).line], ['ok', 'Every page matches this copy']);
});

test('an unknown publish claims neither success nor failure', () => {
  const d = say({ approval }, { uncertain: { what: 'publish', operationId: 'o' } });
  assert.match(d.detail, /may or may not/);
});

test('without the copy on screen it never says nothing happened', () => {
  const gone = (phase: ReleaseState['phase'], uncertain: ReleaseState['uncertain'] = null) => describeRelease({ phase, candidate: null, fresh: false, doing: null, uncertain, refusal: null });
  assert.doesNotMatch(gone('unavailable').detail, /nothing/i);
  for (const phase of ['loading', 'unavailable', 'missing', 'denied'] as const) assert.match(gone(phase, { what: 'publish', operationId: 'o' }).detail, /may or may not/, phase);
  assert.doesNotMatch(gone('loading', { what: 'publish', operationId: 'o' }).detail, /can’t open/i, 'still trying');
  assert.equal(gone('denied', { what: 'publish', operationId: 'o' }).short, 'No access');
});

test('an outdated or replaced copy says what is served now', () => {
  assert.match(say({ approval, serving: on(5) }).detail, /t-5/);
  const replaced = say({ approval, activation: activation('failed'), serving: on(5) });
  assert.equal(replaced.short, 'Replaced by a later release');
  assert.match(replaced.detail, /Nothing needs doing/);
});

test('a screen that couldn’t refresh says it may be old', () => assert.match(say({ approval }, { fresh: false }).short, /out of date/));
