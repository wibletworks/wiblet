import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { sealCut } from './plugin-dispatch-cut.ts';

test('owner verifies the visitor subset only and retains a sealed opaque outbox', async () => {
  const identity = { stage: 'test' as const, name: randomUUID(), epoch: 1 };
  const visit = JSON.stringify({ form: 'question', key: randomUUID(), receipt: randomUUID(), at: new Date().toISOString(),
    seal: 'a'.repeat(64), sealed_by: 'b'.repeat(16), act: 'forms.send', rush: false });
  const rows = [visit, ...Array(7).fill('{"synthetic":true}')];
  await assert.rejects(sealCut(identity, rows.slice(1)), /Unconfirmed/);
  assert.deepEqual(await sealCut(identity, rows), { sealed: 8, verifiedVisitorRows: 1, restored: false, dispatch: false });
});
