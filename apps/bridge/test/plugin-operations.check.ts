import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { admissionFixture, intake } from './plugin-admission-kit.ts';
import { fixture } from './plugin-operations-kit.ts';
import { withStage } from './plugin-operations-stage.ts';

test('one disposable PostgreSQL stage, two writers, one receipt and one winning version', async t => {
  const admission = await admissionFixture();
  const setup = fixture(true);
  const { adapter, scope, visitor, person, send, page, digest } = setup;
  await withStage(t, setup, admission, async ({ ns, pool, approve, call, inTurn, verify }) => {
    await pool.query('INSERT INTO notice_trial.policy(site,generation,external) VALUES ($1,7,true)', [scope.site]);
    const take = (key: string, available = true, input = send, fail = false) =>
      intake(adapter, { ...visitor, key }, input, admission.wrap(available), inTurn, moment => {
        if (fail && moment === 'kept') throw Error('rollback after admission');
      });
    const key = 'winning-attempt-1';
    await assert.rejects(take(key));
    await approve(visitor);
    await approve(person);
    verify();
    await assert.rejects(take(key, true, send, true), /rollback after admission/);
    for (const name of ['live.attempts', 'plugin_ops.attempts', 'plugin_ops.records', 'plugin_ops.journal',
      'notice_trial.decisions', 'job_trial.jobs', ns + '.enquiry'])
      assert.equal((await pool.query('SELECT count(*) FROM ' + name)).rows[0].count, '0');
    const [one, two] = await Promise.all([take(key), take(key)]);
    assert.equal(one.is, 'received');
    assert.deepEqual(two, one);
    assert.equal((await take(key, true, { ...send, fields: { ...send.fields, message: 'Different' } })).is, 'other');
    assert.deepEqual((await pool.query(`SELECT a.receipt, j.generation, j.actor, j.notice, j.notice_generation FROM plugin_ops.journal j
      JOIN live.attempts a USING(receipt) JOIN plugin_ops.attempts p USING(receipt)
      JOIN notice_trial.decisions n USING(receipt) JOIN job_trial.jobs q ON q.key=j.job AND n.job=q.key
      WHERE q.state='waiting'`)).rows,
      [{ receipt: one.receipt, generation: '4', actor: 'visitor', notice: 'queued', notice_generation: '7' }]);
    const listed = await call(person, page);
    assert.equal(listed.result, 'page');
    assert.equal(listed.rows.length, 1);
    const { ref, version } = listed.rows[0]!;
    const handler = { ...person, operation: 'forms.sort' };
    await approve(handler);
    verify();
    const race = await Promise.all(['open', 'handled'].map(state => {
      const key = randomUUID();
      return call({ ...handler, changeKey: key }, { key, state, ref, version });
    }));
    assert.deepEqual(race.map(r => r.result).sort(), ['changed', 'refused']);
    const note = { ...person, operation: 'forms.note', changeKey: randomUUID() };
    await approve(note);
    assert.equal((await call(note, { key: note.changeKey, column: 'note', value: 'Follow up', ref, version: 2 })).result, 'changed');
    const exporter = { ...person, operation: 'forms.export', projection: ['more','note'],
      answers: [{ digest, column: 'more', question: 'day' }] };
    await approve(exporter);
    const projected = await call(exporter, { ...page, columns: exporter.projection });
    assert.equal(projected.result, 'page');
    assert.deepEqual(projected.rows[0]!.values, { more: [{ id: 'day', question: 'When?', value: '2028-02-29' }], note: 'Follow up' });
    const remove = { ...person, operation: 'forms.delete', changeKey: randomUUID() };
    await approve(remove);
    const input = { key: remove.changeKey, ref, version: 3 };
    const deleted = await call(remove, input);
    assert.equal(deleted.result, 'changed');
    assert.deepEqual(await call(remove, input), deleted);
    assert.deepEqual(await take(key, false), one);
    assert.deepEqual(await call(person, page), { result: 'page', rows: [] });
    assert.equal((await pool.query('SELECT count(*) FROM plugin_ops.attempts')).rows[0].count, '4');
    const absent = await take('absent-provider-1', false);
    assert.equal(absent.is, 'received');
    assert.deepEqual(await take('absent-provider-1'), absent);
    const audit = await pool.query('SELECT actor,notice,job FROM plugin_ops.journal WHERE receipt=$1', [absent.receipt]);
    assert.deepEqual(audit.rows, [{ actor: 'visitor', notice: 'unavailable', job: null }]);
    assert.equal((await pool.query('SELECT count(*) FROM job_trial.jobs')).rows[0].count, '1');
    assert.equal((await pool.query('SELECT count(*) FROM plugin_ops.journal WHERE actor<>$1 AND generation=4',
      ['visitor'])).rows[0].count, '3');
    await pool.query('UPDATE plugin_ops.grants SET enabled=false WHERE authority=$1', [adapter.authority(person)]);
    assert.equal((await call(person, page)).result, 'refused');
    await pool.query('UPDATE plugin_ops.current_release SET generation=generation+1');
    await assert.rejects(take('fresh-after-roll-1'));
  });
});
