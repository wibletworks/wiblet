import assert from 'node:assert/strict';
import { durableDoctor, freshPage, verifyEvidence, verifyHealth } from './issuer.mjs';
import { inventory } from '../browser/mcp-private-wire.ts';
inventory();
const pin = { test: 'a'.repeat(64), prod: 'b'.repeat(64), agent: 'agent', creator: 'creator',
  grant: 'selected', installation: 'one', workspace: 'one', site: 'lantern-walk' };
const baseline = { ...pin, client: 'registered', live: true, mfa: true, stage: 'test', refresh: 0,
  consent: 0, access: 0, calls: 0, writes: 0, operation: null };
const success = { ...baseline, consent: 1, access: 1, calls: 1, operation: 'core_diagnostics_health_v1' };
verifyEvidence(pin, baseline, false);
verifyEvidence(pin, success, true);
assert.throws(() => verifyEvidence(pin, success, false));
for (const field of Object.keys(success)) assert.throws(() => verifyEvidence(pin, { ...success, [field]: undefined }, true));
for (const patch of [{ refresh: 1 }, { creator: 'other' }, { grant: 'other' }, { stage: 'prod' },
  { calls: 2 }, { mfa: false }, { writes: 1 }, { live: false }, { prod: pin.test }]) {
  assert.throws(() => verifyEvidence(pin, { ...success, ...patch }, true));
}
const reply = { code: 0, stdout: JSON.stringify({ format: 1, ok: true, result: {
  stage: 'test', status: 'healthy', reason: 'probe_ok', checked: 10, expires: 5010,
} }) + '\n' };
verifyHealth(reply, 9, 11);
for (const now of [9, 5010]) assert.throws(() => verifyHealth(reply, 9, now));
assert.throws(() => verifyHealth({ ...reply, stdout: reply.stdout + 'extra' }, 9, 11));
const marks = [];
await assert.rejects(freshPage({ fresh() { throw Error('private'); } }, m => marks.push(m)),
  { message: 'Confined browser unavailable' });
assert.deepEqual(marks, ['browser.fresh', 'browser.fresh.failed']);
let entered = false;
assert.equal(await durableDoctor({ supervisor: {}, wire: { fresh() { entered = true; } } }), false);
assert.equal(entered, false);
console.log('Passed durable issuer guard checks without allocation or launch');
