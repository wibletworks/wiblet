import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDispatch } from './plugin-dispatch-stage.ts';
import { readCut, sealCut } from './plugin-dispatch-cut.ts';

test('seal the eight committed rows before any mock worker can claim the job', async t => {
  let sealed = false;
  await checkDispatch(t, 'versioned', async (turn, source) => {
    const { name, stage, epoch } = source.pins.scope;
    const rows = await turn(async db => {
      const snapshot = await readCut(db, source);
      await assert.rejects(readCut(db, { ...source, generation: source.generation + 1 }), /Unconfirmed/);
      return snapshot;
    });
    // The read transaction and table locks end before any envelope work starts.
    const result = await sealCut({ name, stage, epoch }, rows);
    assert.deepEqual(result, { sealed: 8, verifiedVisitorRows: 1, restored: false, dispatch: false });
    sealed = true;
  });
  assert.ok(sealed);
});
