// Private fixture IPC only. Never accept serialized input from an export file.
import { createCipheriv, createDecipheriv, createPublicKey, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { capture, preflight, recover, type Custody } from '../install/recovery.mts';
import type { Destination } from '../install/recipe.mts';

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Held');
}
function save(name: string, bytes: Buffer) {
  writeFileSync(name, bytes, { flag: 'wx', mode: 0o600 });
}
function decrypt(bytes: Buffer, key: Buffer, domain: string) {
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(domain));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]);
}
function run() {
  check(process.permission && !process.permission.has('child') && !process.permission.has('worker'));
  const { peer, authority, mode, destination: d, rows, key, custody, storageKey, pin } = deserialize(readFileSync(0));
  for (const sibling of [peer, authority]) {
    check(!process.permission.has('fs.read', sibling) && !process.permission.has('fs.write', sibling));
  }
  const publicKey = (key: Buffer) => createPublicKey({ key, type: 'spki', format: 'der' });
  d.installer = publicKey(d.installer);
  d.local.releaseKey = publicKey(d.local.releaseKey);
  d.observation.bridge = publicKey(d.observation.bridge);
  d.observation.exporter = publicKey(d.observation.exporter);
  const destination: Destination = d;
  const bytes = readFileSync('shipment');
  check(preflight(bytes, destination).stage === 'test');
  if (mode === 'capture') {
    const point = capture(bytes, destination, rows, key);
    save('backup', point.encrypted);
    return { checkpoint: point.checkpoint };
  }
  if (mode === 'probe') return { target: destination.target };
  check(destination.target.epoch === 2 && custody.newReview === destination.approved);
  const { oldWriterRevoked, oldWriterStopped, ...cut } = custody;
  check(oldWriterRevoked === true && oldWriterStopped === true && sha256(canonical(cut)) === pin &&
    canonical(cut.next) === canonical(destination.target));
  const domain = canonical({ format: 'synthetic-quarantine-1', pin, review: destination.approved,
    shipment: sha256(bytes), custody: sha256(canonical(custody)) });
  if (mode === 'restore') {
    const encrypted = readFileSync('backup');
    const report = recover(encrypted, key, bytes, destination, custody);
    check(report.knownMissing === 0 && !key.equals(storageKey));
    // Independent reconstruction is checked against the recovery report before
    // any destination bytes are written. Retain only non-erased receipt bodies.
    const point = JSON.parse(decrypt(encrypted, key, 'wiblet synthetic Test receipts 1\n').toString());
    type Row = Custody['management']['rows'][number];
    const retained = new Map<number, Row>();
    for (const row of [...custody.management.rows, ...point.rows] as Row[]) {
      if (custody.erased.includes(row.id)) continue;
      if (!retained.has(row.id) || row.effect === 'confirmed') retained.set(row.id, row);
    }
    const data = Buffer.from(canonical([...retained.values()]));
    check(sha256(data) === report.digest);
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', storageKey, nonce);
    cipher.setAAD(Buffer.from(domain));
    const sealed = Buffer.concat([nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
    save('quarantine', sealed);
    return { ...report, checkpoint: sha256(sealed) };
  }
  check(mode === 'inspect');
  const data = decrypt(readFileSync('quarantine'), storageKey, domain);
  return { digest: sha256(data), retained: JSON.parse(data.toString()).length, sends: 0, activation: false };
}
try { process.stdout.write(canonical(run())); }
catch { process.exitCode = 2; }
