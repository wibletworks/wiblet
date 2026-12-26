import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { asking, newPair, type Refusal } from '../../../internal/bridge/link.ts';
import { CALL } from '../../../internal/plugin/ordinary.mts';
import { newSelf, selfFile, STAGES } from '../src/folder.ts';
import { runLive } from '../src/live.ts';

test('the running Bridge answers for ordinary plugins on Test only, and only if its host supplied them', async t => {
  for (const stage of STAGES) for (const supplied of [true, false]) {
    const at = mkdtempSync(join(tmpdir(), 'wb-mount-')), socket = join(at, 's'), admin = newPair(), self = newSelf(stage), asked: unknown[] = [];
    t.after(() => rmSync(at, { recursive: true, force: true }));
    selfFile.keep(at, { ...self, admin: admin.public });
    const live = await runLive(stage, at, socket, { tell: () => {}, ...supplied && { ordinary: { calls: { async [CALL](given: unknown) { asked.push(given); return 'here'; } } } } });
    try {
      const answer = asking(socket, { stage, epoch: 1, key: admin, bridge: self.key.public })(CALL, { do: 'list', since: 0 });
      if (stage === 'test' && supplied) { assert.equal(await answer, 'here'); assert.deepEqual(asked, [{ do: 'list', since: 0 }]); }
      else { await assert.rejects(answer, (error: Refusal) => error.refused === 'unknown'); assert.deepEqual(asked, []); }
    } finally { await live.stop(); }
  }
});
