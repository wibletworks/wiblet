import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { storeJob } from '../src/job-store.ts';

const endpoint = process.env.DOCKER_HOST || execFileSync('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim();
assert.match(endpoint, /^unix:\/\/\//, 'Use a local Docker socket');
const docker = (...args: string[]) => execFileSync('docker', ['--host', endpoint, ...args], { encoding: 'utf8', timeout: 30_000 }).trim();
const sql = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');

test('a stage persists one intent and holds interrupted work', async t => {
  const password = randomUUID(), source = { stage: 'test' as const, name: randomUUID(), epoch: 1 };
  const id = docker('run', '--rm', '--detach', '--pull=never', '--name', 'job-check-' + source.name,
    '--publish', '127.0.0.1::5432', '--env', 'POSTGRES_PASSWORD=' + password, 'postgres:17.11');
  t.after(() => { docker('stop', '--timeout', '3', id); });
  const port = Number(docker('port', id, '5432/tcp').split(':').at(-1));
  assert.ok(Number.isInteger(port) && port > 0);
  const address = { host: '127.0.0.1', port, database: 'postgres', user: 'postgres', password };
  for (let i = 0; i < 60; i++) {
    try { docker('exec', id, 'pg_isready', '-q', '-h', '127.0.0.1', '-U', 'postgres'); break; }
    catch (error) { if (i === 59) throw error; await delay(250); }
  }
  const db = new Client(address);
  await db.connect();
  try {
    await db.query(sql('../src/live.sql'));
    await db.query('INSERT INTO live.bridge(stage,name) VALUES ($1,$2)', [source.stage, source.name]);
    await db.query(sql('../recovery/jobs.sql'));
    await db.query('INSERT INTO job_trial.binding(stage,name,epoch) VALUES ($1,$2,1)', [source.stage, source.name]);
    await db.query("INSERT INTO live.policy VALUES(true,1,20,100000,50000,'boot','{}')");
    const at = (ms: number) => () => ({ wall: 100000 + ms, up: 50000 + ms, boot: 'boot' });
    const run = (command: Parameters<typeof storeJob>[2], clock = at(0)) => storeJob(address, source, command, clock);
    const definition = { key: 'sample', kind: 'external', scheduled: 100000, request: 'sample:recipient-one' } as const;
    const enqueue = { ...definition, role: 'worker', action: 'enqueue' } as const;
    const worker = { role: 'worker', key: definition.key } as const;
    const claim = { ...worker, revision: 1, action: 'tick' } as const;
    const send = { ...worker, revision: 2, action: 'recordSend', policy: 1, request: definition.request } as const;
    for (const wrong of [{ ...source, stage: 'production' as const }, { ...source, name: randomUUID() }, { ...source, epoch: 2 }]) {
      await assert.rejects(storeJob(address, wrong, enqueue, at(0)), /identity or epoch/);
    }
    assert.equal((await run(enqueue))?.state, 'waiting');
    assert.equal(await run(enqueue), null);
    await assert.rejects(run({ ...enqueue, request: '例'.repeat(22000) }), /Invalid job request/);
    await db.query('CREATE ROLE trial_live; GRANT USAGE ON SCHEMA live TO trial_live; SET ROLE trial_live');
    await assert.rejects(db.query('SELECT * FROM job_trial.jobs'), /permission denied/);
    await db.query('RESET ROLE');
    await assert.rejects(run({ ...enqueue, request: 'different' }), /Conflicting/);
    await assert.rejects(db.query("UPDATE job_trial.jobs SET request='different', revision=revision+1"), /Invalid job update/);
    await assert.rejects(db.query("UPDATE job_trial.jobs SET revision=revision+2"), /Invalid job update/);
    await assert.rejects(db.query("UPDATE job_trial.jobs SET revision=revision+1,state='sending'"), /check constraint/);
    await assert.rejects(run(claim, () => ({ ...at(0)(), boot: '' })), /Invalid worker clock/);
    const claims = await Promise.all([run(claim), run(claim)]);
    assert.equal(claims.filter(row => row?.state === 'claimed').length, 1);
    await assert.rejects(run({ ...send, policy: 2 }), /Missing current policy/);
    await assert.rejects(run({ ...send, request: 'different' }), /Wrong send intent/);
    await assert.rejects(run(send, at(20000)), /Expired policy/);
    await db.query('UPDATE live.policy SET number=2, fresh=60');
    const renewed = { ...send, policy: 2 };
    let reads = 0;
    await assert.rejects(run(renewed, () => at(reads++ ? 30000 : 0)()), /Expired policy or claim/);
    assert.equal((await db.query('SELECT * FROM job_trial.intents')).rowCount, 0);
    const intents = await Promise.all([run(renewed), run(renewed)]);
    assert.equal(intents.filter(row => row?.state === 'sending').length, 1);
    assert.equal((await db.query('SELECT * FROM job_trial.intents')).rowCount, 1);
    await assert.rejects(db.query('DELETE FROM job_trial.intents'), /Immutable/);
    const held = await run({ ...claim, revision: 3 }, at(30000));
    assert.equal(held?.state, 'unknown');
    assert.equal(await run({ ...claim, revision: 4 }, at(60000)), null);
    const owner = { key: worker.key, role: 'owner', revision: 4, fenced: true, action: 'ownerConfirmed' } as const;
    await assert.rejects(run({ ...owner, fenced: false as true }), /Owner resolution refused/);
    await assert.rejects(run({ ...owner, role: 'worker' as 'owner' }), /Owner resolution refused/);
    const decisions = await Promise.all([run(owner), run({ ...owner, action: 'ownerVerifiedAbsent' })]);
    assert.equal(decisions.filter(Boolean).length, 1);
    assert.equal(await run(owner), null);

    // A committed expired claim changes the row, but must never create an intent.
    await run({ ...enqueue, key: 'late' });
    await run({ ...claim, key: 'late' });
    assert.equal((await run({ ...renewed, key: 'late' }, at(30000)))?.state, 'waiting');
    assert.equal((await db.query('SELECT * FROM job_trial.intents')).rowCount, 1);
    assert.equal(await run({ ...claim, key: 'late', revision: 3 }, at(30999)), null);
    assert.equal((await run({ ...claim, key: 'late', revision: 3 }, at(31000)))?.tries, 2);
    assert.equal(await run({ ...renewed, key: 'late' }), null);

    await db.query('CREATE DATABASE restored');
    const fresh = { ...source, name: randomUUID(), epoch: 2 }, destination = { ...address, database: 'restored' };
    const restored = new Client(destination);
    await restored.connect();
    try {
      await restored.query(sql('../src/live.sql'));
      await restored.query('INSERT INTO live.bridge(stage,name) VALUES ($1,$2)', [fresh.stage, fresh.name]);
      await restored.query(sql('../recovery/jobs.sql'));
      await restored.query('INSERT INTO job_trial.binding(stage,name,epoch,restored_from) VALUES ($1,$2,2,$3)',
        [fresh.stage, fresh.name, source.name]);
      const restore = { ...definition, action: 'restore', role: 'restore', original: claims.find(Boolean)! } as const;
      const copy = await storeJob(destination, fresh, restore, at(0));
      assert.equal(copy?.state, 'unknown');
      assert.equal(copy?.name, fresh.name);
      await assert.rejects(storeJob(destination, fresh, restore, at(0)), /Duplicate restored/);
      await assert.rejects(storeJob(destination, source, owner, at(0)), /identity or epoch/);
      await assert.rejects(storeJob(destination, fresh, { ...claim, revision: 3 }, at(0)), /closed/);
      assert.equal((await restored.query('SELECT * FROM job_trial.intents')).rowCount, 0);
    } finally { await restored.end(); }
  } finally { await db.end(); }
});
