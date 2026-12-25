import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { request } from '../../internal/plugin/providers.mts';
import { record } from './admission.mjs';
import { cases, consumer, input, original, render, submission } from './fixtures.mjs';

function dbFor(file, stage = 'test') {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(new URL('./trial.sql', import.meta.url), 'utf8'));
  db.prepare('INSERT INTO trial_scope VALUES (1, ?, ?)').run('example', stage);
  db.close();
  return async (submission, inspect = () => {}) => {
    const db = new DatabaseSync(file);
    try {
      db.exec('BEGIN IMMEDIATE');
      const tx = { one(sql, ...args) {
        const statement = db.prepare(sql);
        const params = Object.fromEntries(args.map((v, i) => ['$' + (i + 1), v]));
        return statement.get(params);
      } };
      const outcome = await record(tx, submission);
      inspect(db);
      db.exec('COMMIT');
      return outcome;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    } finally {
      db.close();
    }
  };
}

test('all Forms availability cases survive database close and reopen between events', async () => {
  const accept = dbFor('cases.db');
  for (const row of cases) {
    const attempt = submission(row.event, row.stage, row.ready);
    attempt.enabled = row.approvedFor === row.stage;
    const result = await accept(attempt);
    assert.equal({ off: 'Alerts off', unavailable: 'Alerts unavailable', queued: 'Alert requested' }[result.status], row.status);
    assert.equal(result.intent, row.intent);
  }
  const db = new DatabaseSync('cases.db', { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT count(*) n FROM trial_entries').get().n, 4);
    const rows = db.prepare('SELECT * FROM trial_notices ORDER BY event').all();
    assert.deepEqual(rows.map(r => r.status), ['off', 'off', 'unavailable', 'queued']);
    assert.ok(rows.slice(0, 3).every(r => r.payload === null && !r.decision.includes('provider')));
    const queued = JSON.parse(rows[3].decision);
    const current = submission('D');
    assert.equal(rows[3].payload, current.render(request(current.registry, current.event, true, queued)));
    assert.equal(request(submission('D', 'test', true, 2).registry, current.event, true, queued), undefined);
    assert.equal(request(current.registry, current.event, false, queued), undefined);
  } finally { db.close(); }
});

test('missing route, revoked grant and wrong selection cannot produce a backlog', async () => {
  const accept = dbFor('route.db');
  for (const id of ['A', 'B', 'C', 'D']) {
    const first = submission(id);
    if (id === 'A') first.render = selected => render(selected, 'invalid');
    if (id === 'B') first.registry.ownerGrants = [];
    if (id === 'C') first.registry.bindings = [];
    if (id === 'D') first.registry.bindings.push(first.registry.bindings[0]);
    assert.deepEqual(await accept(first), { status: 'unavailable', intent: false });
    const replay = submission(id, 'test', true, 2);
    replay.render = () => assert.fail('never render an earlier event');
    assert.deepEqual(await accept(replay), { status: 'unavailable', intent: false });
  }
});

test('reject impersonation, cross-stage writes, altered notice and missing history without reserving IDs', async () => {
  const accept = dbFor('identity.db');
  const valid = submission('E');
  for (const bad of [{ ...valid, authenticated: false }, submission('E', 'production'),
    { ...valid, input: { ...input, to: 'visitor@example.invalid' } }, { ...valid, fresh: false }])
    await assert.rejects(accept(bad), /Inconsistent/);
  assert.equal((await accept(valid)).intent, true);
  await assert.rejects(accept({ ...valid, event: { ...valid.event, job: submission('F').event.job } }), /Inconsistent/);
  assert.equal((await accept({ ...valid, fresh: false })).intent, false);
});

test('transaction failure loses both writes and a lost reply cannot duplicate the committed request', async () => {
  const accept = dbFor('atomic.db');
  const valid = submission('G');
  await assert.rejects(accept(valid, () => { throw new Error('before commit'); }), /before commit/);
  await assert.rejects(accept({ ...valid, fresh: false }), /Inconsistent/);
  assert.equal((await accept(valid)).intent, true);
  assert.equal((await accept(valid)).intent, false);
  const db = new DatabaseSync('atomic.db', { readOnly: true });
  try { assert.equal(db.prepare('SELECT count(payload) n FROM trial_notices').get().n, 1); }
  finally { db.close(); }
});

test('unchanged Forms has no consumer role and approval cannot cross a stage or package update', async () => {
  const accept = dbFor('original.db');
  const originalEvent = submission('H');
  originalEvent.event.consumer = { ...original[0], contract: consumer.contract };
  originalEvent.registry.registrations.shift();
  originalEvent.render = () => assert.fail('original Forms has no notice role');
  assert.deepEqual(await accept(originalEvent), { status: 'unavailable', intent: false });
  await assert.rejects(accept(submission('H')), /Conflicting event/);
  assert.equal((await accept(submission('I'))).intent, true);

  for (const stage of ['production', 'dev']) {
    const other = dbFor(stage + '.db', stage);
    const entry = submission('I', stage);
    entry.registry.ownerGrants = submission('I').registry.ownerGrants;
    assert.deepEqual(await other(entry), { status: 'unavailable', intent: false });
    assert.deepEqual(await other(submission('I', stage)), { status: 'unavailable', intent: false });
  }
});

test('missing office remains unavailable after repair and restart', async () => {
  const accept = dbFor('missing.db');
  const first = submission('M');
  first.render = selected => render(selected, undefined);
  assert.deepEqual(await accept(first), { status: 'unavailable', intent: false });
  const repaired = submission('M', 'test', true, 2);
  repaired.render = () => assert.fail('a repaired mailbox must never backfill');
  assert.deepEqual(await accept(repaired, db => {
    assert.equal(db.prepare('SELECT count(payload) n FROM trial_notices').get().n, 0);
  }), { status: 'unavailable', intent: false });
  assert.equal((await accept(submission('N', 'test', true, 2))).intent, true);
});
