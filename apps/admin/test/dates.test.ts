import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addMonths, formatDate, monthGrid, parseDate } from '../src/dates.ts';

const near = { near: '2027-02-05' };
const ok = (iso: string) => ({ ok: true, iso });

test('reads the ways people type a date', () => {
  for (const typed of ['12 feb', '12 February', 'feb 12', '12/2/27', '12/2/2027', '12-2-2027', '12.2.27',
    '2027-02-12', 'Fri 12 Feb 2027', 'friday, 12th february 2027', ' 12  FEB 2027 ']) {
    assert.deepEqual(parseDate(typed, near), ok('2027-02-12'), typed);
  }
});

test('a missing year stays closest to the date being corrected', () => {
  assert.deepEqual(parseDate('28 dec', { near: '2027-01-03' }), ok('2026-12-28'));
  assert.deepEqual(parseDate('3 jan', { near: '2026-12-28' }), ok('2027-01-03'));
});

test('29 February without a year finds the nearest leap year only when one is adjacent', () => {
  assert.deepEqual(parseDate('29 feb', { near: '2027-12-01' }), ok('2028-02-29'));
  assert.equal(parseDate('29 feb', { near: '2026-06-01' }).ok, false);
});

test('day and month order is a site choice', () => {
  assert.deepEqual(parseDate('2/12/27', { ...near, order: 'mdy' }), ok('2027-02-12'));
});

test('refuses rather than guesses', () => {
  const reason = (typed: string) => {
    const r = parseDate(typed, near);
    assert.equal(r.ok, false, typed);
    return r.ok ? '' : r.reason;
  };
  assert.match(reason('31 feb'), /no 31 February/i);
  assert.match(reason('mon 12 feb 2027'), /12 Feb 2027 is a Friday/);
  assert.match(reason('soon'), /12 Feb/);
  assert.match(reason('12'), /12 Feb/);
  assert.match(reason('12 feb 2027 extra'), /12 Feb/);
  assert.match(reason('12/13/27'), /month/i);
  assert.match(reason(''), /12 Feb/);
});

test('shows the weekday so a wrong date is noticeable', () => {
  assert.equal(formatDate('2027-02-12'), 'Fri 12 Feb 2027');
  assert.equal(formatDate('not a date'), 'not a date');
});

test('calendar arithmetic does not depend on the computer’s time zone', () => {
  assert.equal(addDays('2027-03-28', 1), '2027-03-29');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2027-01-31', -2), '2026-11-30');
});

test('a month grid starts on Monday and fills whole weeks', () => {
  const weeks = monthGrid('2027-02-12');
  assert.equal(weeks[0]![0], '2027-02-01');
  assert.equal(weeks.length, 4);
  assert.equal(monthGrid('2027-05-20')[0]![0], '2027-04-26');
  assert.ok(monthGrid('2027-05-20').every(w => w.length === 7));
});
