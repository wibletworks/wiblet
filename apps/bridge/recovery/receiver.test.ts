import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { newPair } from '../../../internal/bridge/link.ts';
import { describeCopy } from '../src/replay-plan.ts';
import { offerInterval, resumeStaging, sourceOf, stagedPosition, stageInterval, type Staged } from './receiver.ts';

function setup(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'recovery-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const scope = { stage: 'test' as const, epoch: 1, name: randomUUID(), generation: randomUUID() };
  const bridge = newPair(), admin = newPair();
  const self = { ...scope, key: bridge, admin: admin.public };
  const peer = { ...scope, key: admin, bridge: bridge.public };
  function next(previous: Staged | null) {
    const parent = previous && JSON.parse(previous.text).manifest;
    const copy = describeCopy(sourceOf(bridge.public), {
      mark: { stage: scope.stage, epoch: scope.epoch, name: scope.name, id: randomUUID() },
      previous: parent?.mark ?? null, records: [], bytes: 0,
    }, parent?.digest ?? null);
    return offerInterval(self, copy, Buffer.from([0, 10, 255, 1]), previous);
  }
  return { folder, scope, self, peer, next };
}

test('restart reads durable full and delta, and an identical retry returns the original signed receipt', t => {
  const { folder, self, peer, next } = setup(t);
  const packet = next(null);
  const first = stageInterval(folder, peer, null, packet);
  assert.deepEqual(resumeStaging(folder, structuredClone(peer), first), first);
  assert.deepEqual(stageInterval(folder, peer, null, packet), first);
  const delta = next(first);
  const second = stageInterval(folder, peer, first, delta);
  assert.deepEqual(resumeStaging(folder, peer, first), second);
  assert.equal(stagedPosition(self, delta, second).id, JSON.parse(delta.text).manifest.mark);
  assert.throws(() => stagedPosition(self, packet, second));
  assert.throws(() => stageInterval(folder, peer, first, packet));
  assert.throws(() => stageInterval(folder, peer, first, next(first)));
  assert.deepEqual(readdirSync(folder).sort(), ['000.staged', '001.staged']);
});

test('reject wrong pairing, source, scope, altered contents and forged receipt', t => {
  const { folder, self, peer, next } = setup(t);
  const packet = next(null);
  for (const wrong of [{ stage: 'dev' as const }, { name: randomUUID() }, { generation: randomUUID() },
    { epoch: 2 }, { bridge: newPair().public }, { key: newPair() }]) {
    assert.throws(() => stageInterval(folder, { ...peer, ...wrong }, null, packet));
  }
  assert.throws(() => stageInterval(folder, peer, null, { ...packet, sealed: Buffer.alloc(4) }));
  assert.throws(() => stageInterval(folder, peer, null, { ...packet, text: packet.text + ' ' }));
  assert.deepEqual(readdirSync(folder), []);
  const first = stageInterval(folder, peer, null, packet);
  assert.throws(() => stagedPosition(self, packet, { ...first, receipt: packet.signature }));
  assert.throws(() => resumeStaging(folder, { ...peer, epoch: 2 }, null));
});

test('pending writes are invisible, incomplete or missing committed slots stop progress', t => {
  const { folder, peer, next } = setup(t);
  const first = stageInterval(folder, peer, null, next(null));
  writeFileSync(join(folder, '.pending-' + randomUUID()), 'interrupted');
  assert.deepEqual(resumeStaging(folder, peer, first), first);
  const second = stageInterval(folder, peer, first, next(first));
  const file = join(folder, '001.staged');
  const data = readFileSync(file);
  truncateSync(file, data.length - 1);
  assert.throws(() => resumeStaging(folder, peer, first));
  assert.throws(() => stageInterval(folder, peer, first, next(first)));
  unlinkSync(file);
  assert.throws(() => resumeStaging(folder, peer, second));
  writeFileSync(file, data, { mode: 0o600 });
  unlinkSync(join(folder, '000.staged'));
  assert.throws(() => resumeStaging(folder, peer, null));
});

test('independent processes cannot publish different successors in the same slot', async t => {
  const { folder, peer, next } = setup(t);
  const floor = stageInterval(folder, peer, null, next(null));
  const program = `
    import { readFileSync } from 'node:fs';
    import { resumeStaging, stageInterval } from '${new URL('./receiver.ts', import.meta.url).href}';
    const { folder, peer, floor, packet } = JSON.parse(readFileSync(0, 'utf8'));
    if (packet) {
      packet.sealed = Buffer.from(packet.sealed.data);
      try { stageInterval(folder, peer, floor, packet); }
      catch { process.exitCode = 2; }
    } else process.stdout.write(JSON.stringify(resumeStaging(folder, peer, floor)));
  `;
  function child(packet?: ReturnType<typeof next>) {
    return new Promise<{ code: number | null; text: string }>((resolve, reject) => {
      const worker = spawn(process.execPath, ['--input-type=module', '-e', program], { timeout: 10_000 });
      worker.on('error', reject);
      let text = '';
      worker.stdout.on('data', chunk => { text += chunk; });
      worker.on('close', code => resolve({ code, text }));
      worker.stdin.end(JSON.stringify({ folder, peer, floor, packet }));
    });
  }
  const contenders = [next(floor), next(floor)];
  const results = await Promise.all(contenders.map(child));
  assert.deepEqual(results.map(r => r.code).sort(), [0, 2]);
  const restarted = await child();
  assert.equal(restarted.code, 0);
  const tip = JSON.parse(restarted.text);
  assert.equal(tip.signature, contenders[results.findIndex(r => r.code === 0)]!.signature);
  assert.deepEqual(tip, resumeStaging(folder, peer, floor));
});
