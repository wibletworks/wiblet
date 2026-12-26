import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { inspectProjectPlugins, readProjectPluginLock } from '../../../internal/plugin/project-lock.mts';
import { requestAcquisition, type Inputs } from '../../../tools/plugin-sdk/acquisition.mts';
import { prepareAnalyticsOff } from '../src/analytics-off.ts';

const root = mkdtempSync(join(tmpdir(), 'analytics-acquisition-'));
after(() => rmSync(root, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(new URL('../../../tools/plugin-sdk/build.mjs', import.meta.url)), join(root, 'kit')],
  { env: { ...process.env, PATH: fileURLToPath(new URL('../node_modules/.bin/', import.meta.url)) + ':' + process.env.PATH } });
const kit: typeof import('../../../tools/plugin-sdk/index.mjs') = await import(pathToFileURL(join(root, 'kit/index.mjs')).href);

function setup() {
  const files = new Map(['plugin.json', 'setup.md', 'use.md'].map(path => [path,
    readFileSync(new URL('../../../plugins/posthog/package/' + path, import.meta.url))]));
  const { lock } = kit.planProject([files], []);
  const entry = lock.plugins[0]!;
  const database = '00000000-0000-4000-8000-000000000001', site = 'studio';
  const installation = '00000000-0000-4000-8000-000000000002';
  const sourcePin = 'c'.repeat(64);
  const input: Inputs = { manifest: JSON.stringify(lock), scope: { site, database, epoch: 1, generation: 0, stage: 'test' },
    captures: [{ id: entry.id, origin: 'source', sourcePin, source: entry.source, files }], inventory: [], configuredGit: [] };
  const plan = requestAcquisition({ readProjectPluginLock, inspectProjectPlugins, planProject: kit.planProject,
    isAddress: () => false }, input, new Map());
  assert.ok(plan.status === 'pending-owner');
  const request = plan.identity;
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const controller = new AbortController();
  const state = { epoch: '1:1', generation: 0, pending: '', target: true, sourcePin, abortOnInsert: false,
    spentProof: '', commitLost: false, commits: 0, rollbacks: 0, opens: 0, receipts: 0 };
  // Only database I/O is doubled. Fail on every unexpected statement.
  const drafts = { async connect() { return {
    on() {}, off() {}, release() {},
    async query(q: string | { text: string; values: string[] }) {
      if (typeof q === 'string') {
        assert.match(q, /^(BEGIN ISOLATION LEVEL READ COMMITTED|COMMIT)$/);
        return { command: q };
      }
      const answer = (v: string) => ({ rows: [[v]] });
      if (q.text.includes('pg_advisory_xact_lock')) return answer('');
      if (q.text.includes('hold_session') || q.text.includes('hold_agent_session')) return answer('t');
      if (q.text.includes('hold_credential_owner')) return answer(state.epoch);
      if (q.text.includes('installation.site()')) return answer(site);
      if (q.text.includes('installation.plugin_intent')) {
        assert.deepEqual(q.values.slice(0, 4), ['session', 'owner', site, 'test']);
        if (q.values[4] === 'status') return answer(state.pending || 'empty');
        assert.deepEqual(q.values.slice(4), ['intent', request]);
        state.pending = request;
        return answer('recorded');
      }
      if (q.text.includes('installation.off_pending')) {
        assert.equal(q.values[3], state.pending);
        return answer(installation);
      }
      throw Error(q.text);
    },
  }; } } as unknown as Pool;
  const source: Parameters<typeof prepareAnalyticsOff>[0] = {
    owner: { session: { id: 'session', actor: 'owner', name: 'Test' }, drafts, epoch: '1:1' },
    kit, input, request, signal: controller.signal,
    paired: () => ({ owner: 'owner', publicKey, installation, name: database, site, epoch: 1,
      system: '7000000000000000002', stage: 'test', ready: true }),
    async open(role) {
      assert.equal(role, 'off_writer');
      state.opens++;
      let generation = 0;
      return { release() {}, async query(sql, values = []) {
        const result = (row?: Record<string, unknown>) =>
          ({ rows: row ? [row] : [], rowCount: 1, command: sql.split(' ')[0]! });
        if (sql.includes('plugin_off.target')) {
          assert.deepEqual(values, [database, 1, '7000000000000000002']);
          return result({ ok: state.target });
        }
        if (/^(BEGIN |SET LOCAL )/.test(sql)) return result();
        if (sql.includes('plugin_off.test_fence')) return result({ generation, seconds: 100 });
        if (sql.startsWith('SELECT record FROM plugin_off.package')) return result();
        if (sql.startsWith('SELECT source_pins')) return result({ source_pins: { [entry.id]: state.sourcePin } });
        if (sql.includes('plugin_off.reserve_test')) {
          assert.deepEqual(values.slice(7), [request, 100, 400]);
          if (state.spentProof) generation = 1;
          return result({ accepted: true });
        }
        if (sql.includes('FOR UPDATE OF s,j')) return result({ owner_id: 'owner',
          owner_spki: publicKey.export({ type: 'spki', format: 'der' }), generation,
          source_pins: { [entry.id]: state.sourcePin }, issued: 100, expires: 400, state: state.spentProof ? 'spent' : 'pending-owner', seconds: 100 });
        if (sql.startsWith('SELECT 1 FROM plugin_off.receipt')) {
          assert.deepEqual([values[1], values[3]], [request, 1]);
          return { ...result(), rowCount: values[2] === state.spentProof ? 1 : 0 };
        }
        if (sql.startsWith('INSERT INTO plugin_off.package')) {
          assert.deepEqual(values[1], { id: entry.id, publisher: entry.publisher, version: entry.version,
            digest: entry.digest, source: entry.source, sourcePin, state: 'off' });
          if (state.abortOnInsert) controller.abort();
          return result();
        }
        if (sql.startsWith('INSERT INTO plugin_off.receipt')) { state.receipts++; return result(); }
        if (sql.startsWith('UPDATE plugin_off.stage')) { generation++; return result(); }
        if (sql.startsWith('UPDATE plugin_off.job')) return result();
        if (sql === 'ROLLBACK') { state.rollbacks++; return result(); }
        if (sql === 'COMMIT') {
          state.commits++;
          state.generation = generation;
          if (state.commitLost) throw Error('Lost acknowledgement');
          return result();
        }
        throw Error(sql);
      } };
    },
  };
  return { source, state, approve: (message: Buffer) => sign(null, message, privateKey).toString('hex') };
}

test('authenticated Test offer reaches the ordinary writer once with no activation or grants', async () => {
  const { source, state, approve } = setup();
  const pending = await prepareAnalyticsOff(source);
  const signature = approve(pending.message);
  assert.deepEqual(await pending.record(signature), { status: 'recorded', generation: 1,
    activation: false, grants: false, provider: false });
  await assert.rejects(pending.record(signature));
  assert.equal(state.commits, 1);
  assert.equal(state.receipts, 1);
});

test('wrong owner epoch, target, stage, source or signature never commits', async () => {
  for (const change of ['owner', 'target', 'stage', 'source', 'signature', 'revoked']) {
    const { source, state, approve } = setup();
    if (change === 'owner') state.epoch = '1:2';
    if (change === 'target') state.target = false;
    if (change === 'stage') source.input.scope.stage = 'production';
    if (change === 'source') state.sourcePin = 'd'.repeat(64);
    await assert.rejects(async () => {
      const pending = await prepareAnalyticsOff(source);
      if (change === 'revoked') state.epoch = '2:1';
      await pending.record(change === 'signature' ? '0'.repeat(128) : approve(pending.message));
    });
    assert.equal(state.commits, 0, change);
  }
});

test('lost pairing rolls back and lost commit acknowledgement requires reconciliation', async () => {
  for (const lost of [false, true]) {
    const { source, state, approve } = setup();
    const pending = await prepareAnalyticsOff(source);
    state.abortOnInsert = !lost;
    state.commitLost = lost;
    const signature = approve(pending.message);
    await assert.rejects(pending.record(signature), lost ? /outcome unknown/ : /unavailable/);
    await assert.rejects(pending.record(signature));
    assert.equal(state.generation, Number(lost));
    assert.equal(state.rollbacks, lost ? 1 : 2);
  }
});

test('a previously spent job requires the exact proof and never inserts a second receipt', async () => {
  for (const exact of [true, false]) {
    const { source, state, approve } = setup();
    const pending = await prepareAnalyticsOff(source);
    const signature = approve(pending.message);
    const key = source.paired().publicKey.export({ type: 'spki', format: 'der' });
    state.spentProof = exact ? createHash('sha256').update(key).update(signature).digest('hex') : '0'.repeat(64);
    if (exact) assert.equal((await pending.record(signature)).status, 'recorded');
    else await assert.rejects(pending.record(signature));
    assert.equal(state.receipts, 0);
    assert.equal(state.commits, Number(exact));
  }
});
