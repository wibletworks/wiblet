import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Candidate, Finding, Report } from '../src/release-contracts.ts';
import type { ReleaseState } from '../src/release-session.ts';
import { byWeight, describeCheck, describeRelease, foundOn, notMade, pageAt, pageWords } from '../src/release-status.ts';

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

const finding = (message: string, more: Partial<Finding> = {}): Finding => ({ kind: 'link', state: 'new', pages: [{ path: '/a', label: 'A' }], on: 1, message, ...more });
const report = (state: Report['state'], message: string, check = 'phone-controls'): Report => ({ check, version: '1', state, message, said: [] });
test('what a screen lists by itself is counted at the top and never said twice, and anything else that stops a copy is said in full', () => {
  const block = (message: string) => ({ id: message, recordId: '', fieldId: '', message });
  const c: Partial<Candidate> = { findings: [finding('A file is missing.', { stops: true }), finding('An old link.', { state: 'there' })], reports: [report('missing', 'It hasn’t come.'), report('passed', 'It passed.', 'other')], blockers: [block('A file is missing.'), block('It hasn’t come.'), block('Test site has to serve these first.')] };
  const words = (more: Partial<Candidate>, listed = true) => describeRelease({ phase: 'ready', candidate: { ...base, ...c, ...more }, fresh: true, doing: null, uncertain: null, also: null, refusal: null }, listed).detail;
  assert.equal(words({}), 'Test site has to serve these first. Listed below: 1 thing wrong with its pages and 1 report still to come.');
  assert.equal(words({}, false), 'A file is missing. It hasn’t come. Test site has to serve these first.', 'a screen without those lists says all of it');
  assert.equal(words({ reports: [report('failed', 'It failed.'), report('unstable', 'Both.', 'other'), report('missing', 'No.', 'third'), report('missing', 'Nor this.', 'fourth')], findings: [], blockers: ['It failed.', 'Both.', 'No.', 'Nor this.'].map(block) }), 'Listed below: 2 bad reports and 2 reports still to come.');
  // All of it has to fit in the room that is kept for it: six lines on the narrowest phone, of some 35 letters each.
  const first = 'Test site has to serve exactly these pages, checked, before they can go to Production. Bring them there first.';
  assert.ok(words({ findings: [1, 2].map(n => finding(`F${n}`, { stops: true })), reports: [report('failed', 'It failed.'), report('unstable', 'Both.', 'other'), report('missing', 'No.', 'third'), report('missing', 'Nor this.', 'fourth')], blockers: ['F1', 'F2', 'It failed.', 'Both.', 'No.', 'Nor this.', first].map(block) }).length <= 200);
  // Nothing that stops a copy may get lost, whatever the lists say.
  assert.equal(words({ findings: undefined as never, reports: undefined as never, blockers: [block('Only here.')] }), 'Only here.');
});

test('findings begin with what stops a copy, and name three pages at most with how many there are', () => {
  const all = [finding('fixed', { state: 'fixed' }), finding('there', { state: 'there' }), finding('new'), finding('stops', { stops: true }), finding('new too')];
  assert.deepEqual(byWeight(all).map(f => f.message), ['stops', 'new', 'new too', 'there', 'fixed']); assert.equal(all[0]!.message, 'fixed', 'and the list it was given stays');
  const pages = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `/${i}`, label: '' }));
  assert.equal(foundOn(finding('', { pages: pages(1) })), '/0'); assert.equal(foundOn(finding('', { pages: pages(3), on: 3 })), '/0, /1 and /2'); assert.equal(foundOn(finding('', { pages: pages(10), on: 300 })), '/0, /1, /2 and 297 more');
});

test('a copy that wasn’t made says which limit it met, and what to do where they can choose less', () => {
  const failed = (status: number, why?: string) => Object.assign(new Error('answered'), { status, why }), plain = { text: 'The copy wasn’t made. You can try again.' };
  for (const [why, limit] of [
    ['over-5mb', 'This request is over 5 MB.'],
    ['over-200kb', 'This request is over 200 kB.'],
    ['too-many-items', 'One list has more than 10,000 items.'],
    ['too-many-values', 'This request has more than 200,000 values, including lists and groups.'],
    [undefined, 'This request is too large.'],
  ] as const) {
    const text = `The copy wasn’t made. ${limit}`;
    assert.deepEqual(notMade(failed(413, why)), { text, quoted: true });
    assert.deepEqual(notMade(failed(413, why), true), { text: text + ' Tick fewer changes, and the rest after that.', quoted: true });
  }
  for (const late of [failed(503, 'slow'), new DOMException('', 'TimeoutError')]) assert.deepEqual(notMade(late, true), { text: 'The copy wasn’t made, because it took too long. Try again. If it stays like this: tick fewer changes, and the rest after that.', quoted: true });
  assert.equal(notMade(failed(503, 'slow')).text, 'The copy wasn’t made, because it took too long. Try again.');
  for (const other of [undefined, failed(400), failed(503, 'unavailable'), new TypeError('no answer')]) assert.deepEqual(notMade(other, true), plain);
});
