import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Pool } from 'pg';
import type { OperationDecision } from '../src/plugin-operations.ts';
import { fixture, wire } from './plugin-operations-kit.ts';

function driver(options: { stale?: boolean; revoked?: boolean; lost?: boolean; replay?: boolean; noRole?: boolean; wrongRole?: boolean } = {}) {
  const f = fixture();
  const log: { sql: string; args: unknown[] }[] = [];
  let discarded = false;
  const ref = randomUUID(), number = '9007199254740993';
  let locks = 0;
  let saved: Record<string, unknown> | undefined;
  const db = {
    release(drop: boolean) { discarded = drop; },
    async query(sql: string, args: unknown[] = []) {
      log.push({ sql, args });
      const records = (...rows: unknown[]) => ({ rows, rowCount: rows.length });
      if (sql.includes('FOR UPDATE OF r')) {
        if (++locks === 2 && options.revoked) return records();
        return records({ now_ms: String(Date.now()), high_water: '0' });
      }
      if (sql.startsWith('SELECT proof')) return saved && options.replay ? records(saved) : records();
      if (sql.startsWith('INSERT INTO plugin_ops.attempts'))
        saved = { proof: args[2], issued: args[3], receipt: args[4], result: args[5] };
      if (sql.startsWith('SELECT count')) return records({ total: '0' });
      if (sql.startsWith('SELECT number,ref')) return records({ number, ref, digest: f.digest });
      if (sql.startsWith('SELECT number FROM')) return sql.includes('FOR UPDATE') ? records({ number }) : records();
      if (sql.startsWith('SELECT _number')) return records({ _number: number, _version: '3', state: 'open', message: 'Hello',
        more: [{ id: 'day', question: 'When?', value: '2028-02-29' }, { id: 'private', question: 'Private', value: 'Hidden' }] });
      if (sql.includes('FROM pg_roles') && options.wrongRole) return records();
      if (sql.startsWith('SET LOCAL ROLE') && options.noRole) throw Error('cannot assume');
      if (sql.includes('RETURNING _number')) return records({ _number: number });
      if (sql.includes('SET "state"') && options.stale) return records();
      if (sql === 'COMMIT' && options.lost) throw Error('unknown');
      return { command: sql, rowCount: 1, rows: [] };
    },
  };
  const pool = { connect: async () => db } as unknown as Pool;
  const call = (d: OperationDecision, input: unknown, review = async () => d) =>
    f.adapter.invoke(pool, review, wire(d, input));
  return { ...f, call, log, ref, number, discarded: () => discarded };
}

test('only the derived reader may query the exact host projection and mapped bigint IDs', async () => {
  const f = driver();
  const reply = await f.call(f.person, f.page);
  assert.deepEqual(reply, { result: 'page', rows: [{ ref: f.ref, version: 3, values: { state: 'open', message: 'Hello' } }] });
  assert.equal(f.log.filter(q => q.sql.includes('FOR UPDATE OF r FOR SHARE')).length, 2);
  const query = f.log.findIndex(q => q.sql.startsWith('SELECT _number'));
  assert.equal(f.log[query-2]!.sql, 'SET LOCAL ROLE "' + f.adapter.namespace + '_read"');
  assert.equal(f.log[query+1]!.sql, 'SET LOCAL ROLE NONE');
  assert.deepEqual(f.log[query]!.args[0], [f.number]);
  assert.equal(f.log.at(-1)!.sql, 'COMMIT');
  for (const columns of [['message'], ['state', 'note'], ['state', 'unknown']])
    assert.equal((await f.call(f.person, { ...f.page, columns })).result, 'refused');
  assert.equal(f.log.filter(q => q.sql.startsWith('SELECT _number')).length, 1);
});

test('an insert binds values, maps the physical identity and replays the identical receipt', async () => {
  const f = driver({ replay: true });
  const first = await f.call(f.visitor, f.send);
  assert.equal(first.result, 'added');
  assert.deepEqual(await f.call(f.visitor, f.send), first);
  assert.equal((await f.call(f.visitor, { ...f.send, fields: { ...f.send.fields, message: 'Changed' } })).result, 'refused');
  const inserts = f.log.filter(q => q.sql.includes('RETURNING _number'));
  assert.equal(inserts.length, 1);
  assert.ok(inserts[0]!.args.includes(f.send.fields.message));
  assert.ok(f.log.every(q => !q.sql.includes('Hidden') && !q.sql.includes(f.send.fields.message)));
  assert.equal(f.log.find(q => q.sql.includes('INSERT INTO plugin_ops.records'))!.args[2], f.number);
});

test('stale row, revoked authority, changed grant, wrong stage and unavailable role roll back', async () => {
  for (const options of [{ stale: true }, { revoked: true }, { noRole: true }, { wrongRole: true }]) {
    const f = driver(options);
    const changeKey = 'change-attempt-1';
    const d = { ...f.person, operation: 'forms.sort', changeKey };
    const input = { ref: f.ref, version: 3, state: 'handled', key: changeKey };
    assert.equal((await f.call(d, input)).result, 'refused');
    assert.equal(f.log.at(-1)!.sql, 'ROLLBACK');
    if (!options.noRole && !options.wrongRole) {
      const update = f.log.find(q => q.sql.includes('SET "state"'))!;
      assert.match(update.sql, /WHERE _number=\$1 AND _version=\$2/);
      assert.deepEqual(update.args, [f.number, 3, 'handled']);
    } else assert.ok(!f.log.some(q => q.sql.includes('SET "state"')));
  }
  const f = driver();
  let calls = 0;
  assert.equal((await f.call(f.person, f.page, async () => ++calls === 1 ? f.person : { ...f.person, enabled: false })).result, 'refused');
  for (const patch of [{ stage: 'dev' }, { generation: 5 }, { database: randomUUID() }])
    assert.equal((await f.call({ ...f.person, ...patch }, f.page)).result, 'refused');
  assert.ok(f.log.every(q => q.sql !== 'COMMIT'));
});

test('a lost commit response discards the client and returns no success or data', async () => {
  const f = driver({ lost: true });
  assert.deepEqual(await f.call(f.visitor, f.send), { result: 'unknown' });
  assert.equal(f.discarded(), true);
});


test('answer grants match form digest, column and question before a page leaves the adapter', async () => {
  const f = driver();
  const d = { ...f.person, operation: 'forms.export', projection: ['more'] };
  const page = { ...f.page, columns: ['more'] };
  for (const digest of [f.digest, '0'.repeat(64)]) {
    const result = await f.call({ ...d, answers: [{ digest, column: 'more', question: 'day' }] }, page);
    assert.equal(result.result, 'page');
    assert.deepEqual(result.rows[0]!.values.more, digest === f.digest
      ? [{ id: 'day', question: 'When?', value: '2028-02-29' }] : []);
  }
  assert.notEqual(f.adapter.authority(d), f.adapter.authority({ ...d, actor: 'other' } as OperationDecision));
});

test('a note and deletion bind the old version, with the opaque mapping removed only on deletion', async () => {
  const f = driver();
  const key = 'change-attempt-1';
  const note = { ...f.person, operation: 'forms.note', changeKey: key };
  assert.equal((await f.call(note, { ref: f.ref, version: 3, key, column: 'note', value: 'Called' })).result, 'changed');
  assert.deepEqual(f.log.find(q => q.sql.includes('SET "note"'))!.args, [f.number, 3, 'Called']);
  assert.ok(!f.log.some(q => q.sql.includes('DELETE FROM plugin_ops.records')));
  const remove = { ...f.person, operation: 'forms.delete', changeKey: key + 'b' };
  assert.equal((await f.call(remove, { ref: f.ref, version: 4, key: key + 'b' })).result, 'changed');
  assert.deepEqual(f.log.find(q => q.sql.startsWith('DELETE FROM "p_'))!.args, [f.number, 4]);
  assert.deepEqual(f.log.find(q => q.sql.includes('DELETE FROM plugin_ops.records'))!.args, ['forms', 'enquiry', f.ref]);
  const journal = f.log.filter(q => q.sql.includes('INSERT INTO plugin_ops.journal')).map(q => q.args);
  assert.deepEqual(journal.map(row => [row[4], row[8], row[9], row[10], row[11]]),
    [[4, 'forms.note', f.ref, 3, 'off'], [4, 'forms.delete', f.ref, 4, 'off']]);
  assert.match(String(journal[0]![7]), /^[a-f0-9]{64}$/);
  assert.equal(journal[0]![7], journal[1]![7]);
  assert.doesNotMatch(JSON.stringify(journal), /reader|Called/);
});
