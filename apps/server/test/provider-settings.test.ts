import assert from 'node:assert/strict';
import test from 'node:test';
import { settingsKit } from './provider-settings-kit.ts';

test('session-held settings distinguish configuration, selection and withdrawal without enabling delivery', async () => {
  const { human, state, audit } = settingsKit();
  const initial = await human('status');
  assert.equal(initial.selected, false);
  assert.equal(initial.configured, false);
  const input = { stage: 'test', expected: initial.revision };
  await assert.rejects(human('select', input));
  const configured = await human('configure', input);
  assert.equal(configured.configured, true);
  assert.equal(configured.selected, false);
  await assert.rejects(human('select', input));
  const selected = await human('select', { ...input, expected: configured.revision });
  assert.equal(selected.selected, true);
  assert.deepEqual(await human('status'), selected);
  state.ready = false;
  const off = await human('withdraw', { ...input, expected: selected.revision });
  assert.equal(off.configured || off.selected, false);
  assert.equal(off.delivery, 'off');
  assert.notEqual(off.revision, initial.revision);
  assert.ok(audit.every(a => a.actor === 'owner' && a.grant === null));
  assert.doesNotMatch(JSON.stringify(off), /address|secret|credential|https|mail-key/);
});

test('wrong origin, bearer, missing rights, drift and altered input have no effect', async () => {
  const { state, human, policy } = settingsKit();
  for (const headers of [{ origin: 'https://else.invalid' }, { authorization: 'refused' }])
    await assert.rejects(human('status', undefined, headers));
  for (const bad of [{ stage: 'production' }, { stage: 'test', owner: true }, { stage: 'test', key: 'refused' }])
    await assert.rejects(human('status', bad));
  for (const field of ['session', 'owner', 'device', 'drift'] as const) {
    state[field] = !state[field];
    await assert.rejects(human('status'));
    state[field] = !state[field];
  }
  const { revision } = await human('status');
  state.profile = 'a'.repeat(64);
  await assert.rejects(human('configure', { stage: 'test', expected: revision }));
  assert.equal(policy().generation, 1);
});

test('audit failure, device withdrawal and authority loss during mutation roll back the enclosing session', async () => {
  for (const failure of ['audit', 'owner', 'device', 'session', 'withdrawn'] as const) {
    const { human, state, policy, audit } = settingsKit();
    const { revision } = await human('status');
    state.onWrite = () => { if (failure === 'withdrawn') state.authority.abort(); else state[failure] = false; };
    await assert.rejects(human('configure', { stage: 'test', expected: revision }));
    assert.equal(state.commits, 1);
    assert.equal(policy().generation, 1);
    assert.equal(audit.length, 1);
  }
});

test('a changed profile or package between the write and its confirmation rolls back the audit too', async () => {
  for (const change of ['profile', 'package']) {
    const { human, state, policy, audit } = settingsKit();
    const { revision } = await human('status');
    state.onWrite = () => { if (change === 'profile') state.profile = 'b'.repeat(64); else state.drift = true; };
    await assert.rejects(human('configure', { stage: 'test', expected: revision }));
    assert.equal(policy().generation, 1);
    assert.equal(audit.length, 1);
    assert.equal(state.commits, 1);
  }
});
