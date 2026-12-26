import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes, type KeyObject } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, openSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { serialize } from 'node:v8';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { example } from '../install/example.fixture.mts';
import { encode, type Custody } from '../install/recovery.mts';
import { supervisor } from './authority.mts';

function isolated(t: TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'wiblet-drill-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const old = example(), next = example('test', true);
  const authority = join(root, 'authority');
  mkdirSync(authority, { mode: 0o700 });
  const oldHome = join(root, 'first'), newHome = join(root, 'second');
  for (const host of [old, next]) {
    const home = host === old ? oldHome : newHome;
    mkdirSync(home, { mode: 0o700 });
    writeFileSync(join(home, 'shipment'), encode(host.shipment), { mode: 0o600, flag: 'wx' });
  }
  const module = resolve('tools/deployment-export/drill/host.fixture.mts');
  function child(host: typeof old, mode: string, more = {}) {
    const cwd = host === old ? oldHome : newHome;
    const peer = host === old ? newHome : oldHome;
    const d = host.destination;
    const der = (key: KeyObject) => key.export({ type: 'spki', format: 'der' });
    const destination = { ...d, installer: der(d.installer), local: { ...d.local, releaseKey: der(d.local.releaseKey) },
      observation: { ...d.observation, bridge: der(d.observation.bridge), exporter: der(d.observation.exporter) } };
    const input = serialize({ mode, peer, authority, destination, ...more });
    const result = spawnSync(process.execPath, ['--permission', '--allow-fs-read=' + cwd, '--allow-fs-write=' + cwd,
      '--allow-fs-read=' + resolve('tools/deployment-export'), '--allow-fs-read=' + resolve('internal'),
      '--allow-fs-read=' + resolve('package.json'), module], { cwd, env: {}, input, timeout: 10000 });
    assert.ifError(result.error);
    if (result.status !== 0) {
      assert.equal(result.status, 2, result.stderr.toString());
      assert.equal(result.stdout.length, 0);
      return null;
    }
    const reply = JSON.parse(result.stdout.toString());
    if (mode === 'capture' || mode === 'restore') {
      const path = join(cwd, mode === 'capture' ? 'backup' : 'quarantine');
      const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const stat = fstatSync(fd);
        assert.ok(stat.isFile() && stat.nlink === 1 && (stat.mode & 0o777) === 0o600);
        assert.equal(sha256(readFileSync(fd)), reply.checkpoint);
        fsyncSync(fd);
      } finally { closeSync(fd); }
      const dir = openSync(cwd, constants.O_RDONLY | constants.O_DIRECTORY);
      try { fsyncSync(dir); } finally { closeSync(dir); }
    }
    return reply;
  }
  const rows = [
    { id: 1, body: 'Synthetic 001', effect: 'queued' },
    { id: 2, body: 'Synthetic 002', effect: 'attempted' },
    { id: 3, body: 'Synthetic 003', effect: 'confirmed' },
  ] satisfies Custody['management']['rows'];
  const key = randomBytes(32), storageKey = randomBytes(32);
  const { checkpoint } = child(old, 'capture', { key, rows });
  const binding = old.destination.target.binding;
  const cut = { old: old.destination.target, next: next.destination.target, oldBinding: binding,
    newReview: next.destination.approved, checkpoint, erased: [2], highWater: 4,
    management: { binding, rows: [{ ...rows[0]!, effect: 'confirmed' as const }, ...rows.slice(1),
      { id: 4, body: 'Synthetic 004', effect: 'queued' as const }] } };
  const ledger = supervisor(authority, cut.old);
  assert.deepEqual(ledger.probe(child(old, 'probe').target, 1), { admitted: 1, sends: 0 });
  ledger.close();
  copyFileSync(join(authority, 'ledger'), join(root, 'prior'));
  copyFileSync(join(oldHome, 'backup'), join(newHome, 'backup'));
  return { authority, cut, old, next, oldHome, newHome, key, storageKey, child, root };
}

test('separate processes restore a final delta and reopen encrypted quarantine without the source or backup', t => {
  const { authority, cut, old, next, oldHome, newHome, child, key, storageKey } = isolated(t);
  const db = supervisor(authority);
  assert.throws(() => db.fence(cut, 0));
  const pin = db.fence(cut, 1);
  db.close();
  const restarted = supervisor(authority);
  t.after(() => restarted.close());
  assert.throws(() => restarted.probe(child(old, 'probe').target, 2));
  assert.throws(() => restarted.probe(cut.next, 2));
  assert.throws(() => restarted.custody(pin, cut.old));
  assert.throws(() => restarted.custody(sha256('wrong'), cut.next));
  const custody = restarted.custody(pin, cut.next);
  rmSync(oldHome, { recursive: true });
  const args = { custody, pin, storageKey };
  assert.equal(child(next, 'restore', { ...args, key: randomBytes(32) }), null);
  const report = child(next, 'restore', { ...args, key });
  assert.equal(report.retained, 3);
  assert.equal(report.unresolvedEffects, 1);
  assert.equal(report.tail, 'unknown');
  assert.equal(report.suppressed, 1);
  const digest = sha256(canonical(cut.management.rows.filter(row => row.id !== 2)));
  assert.equal(report.digest, digest);
  assert.equal(child(next, 'restore', { ...args, key }), null);
  rmSync(join(newHome, 'backup'));
  assert.deepEqual(child(next, 'inspect', args), { digest, retained: 3, sends: 0, activation: false });
  assert.equal(child(next, 'inspect', { ...args, custody: { ...custody, erased: [] } }), null);
  const file = join(newHome, 'quarantine');
  const data = readFileSync(file);
  assert.ok(!data.includes('Synthetic'));
  data[15] = data[15]! ^ 1;
  writeFileSync(file, data);
  assert.equal(child(next, 'inspect', args), null);
});

test('stop marker survives a rewind of only the authority database', t => {
  const { authority, cut, child, root, old } = isolated(t);
  const db = supervisor(authority);
  const pin = db.fence(cut, 1);
  db.close();
  copyFileSync(join(root, 'prior'), join(authority, 'ledger'));
  const rewind = supervisor(authority);
  t.after(() => rewind.close());
  assert.throws(() => rewind.probe(child(old, 'probe').target, 2));
  assert.throws(() => rewind.fence(cut, 1));
  assert.throws(() => rewind.custody(pin, cut.next));
});

test('a storage fault between durable stop and cut commit leaves neither host eligible', t => {
  const { authority, cut } = isolated(t);
  const fault = new DatabaseSync(join(authority, 'ledger'));
  fault.exec("CREATE TRIGGER fail BEFORE UPDATE OF cut ON state BEGIN SELECT RAISE(ABORT, 'fault'); END");
  fault.close();
  const db = supervisor(authority);
  assert.throws(() => db.fence(cut, 1));
  db.close();
  assert.equal(readFileSync(join(authority, 'stop'), 'utf8'), sha256(canonical(cut)));
  const restored = supervisor(authority);
  t.after(() => restored.close());
  assert.throws(() => restored.probe(cut.old, 2));
  assert.throws(() => restored.probe(cut.next, 2));
  assert.throws(() => restored.custody(sha256(canonical(cut)), cut.next));
});

test('a backup-only receipt survives and a known gap cannot create a quarantine file', t => {
  const { authority, cut, next, child, key, storageKey, newHome } = isolated(t);
  cut.management.rows = cut.management.rows.slice(0, 1);
  cut.highWater = 3;
  const db = supervisor(authority);
  const pin = db.fence(cut, 1);
  const custody = db.custody(pin, cut.next);
  db.close();
  // Exercise the destination's independent gap guard even with a trusted IPC input.
  const args = { key, storageKey, pin, custody };
  assert.equal(child(next, 'restore', { ...args, pin: sha256(canonical({ ...cut, highWater: 4 })),
    custody: { ...custody, highWater: 4 } }), null);
  assert.throws(() => readFileSync(join(newHome, 'quarantine')), { code: 'ENOENT' });
  const report = child(next, 'restore', args);
  assert.equal(report.digest, sha256(canonical([cut.management.rows[0],
    { id: 3, body: 'Synthetic 003', effect: 'confirmed' }])));
  assert.equal(report.retained, 2);
});
