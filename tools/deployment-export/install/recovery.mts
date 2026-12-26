import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { inspect } from '../archive.mts';
import { verifyImport, type Destination, type Shipment } from './recipe.mts';

const hash = (input: unknown) => sha256(canonical(input));
const domain = Buffer.from('wiblet synthetic Test receipts 1\n');
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Recovery held');
}
function exact(value: object, fields: string) {
  check(canonical(Object.keys(value).sort()) === canonical(fields.split(' ').sort()));
}
function parse(data: Buffer, limit: number) {
  check(Buffer.isBuffer(data) && data.length <= limit);
  const value = JSON.parse(data.toString());
  check(Buffer.from(canonical(value)).equals(data));
  return value;
}

// File bytes only. No output path, extraction, shell, Git or network authority.
export function encode(shipment: Shipment) {
  exact(shipment, 'archive envelope recipe');
  const { archive, envelope, recipe } = shipment;
  for (const b of [archive, envelope, recipe]) check(Buffer.isBuffer(b));
  check(archive.length <= 8 * 1024 ** 2 && envelope.length <= 8192 && recipe.length <= 8192);
  return Buffer.from(canonical({ format: 'wiblet.private-shipment.1', archive: archive.toString('base64'),
    envelope: envelope.toString('base64'), recipe: recipe.toString('base64') }));
}
function open(bytes: Buffer, d: Destination) {
  const wire = parse(bytes, 12 * 1024 ** 2);
  function read(value: unknown) {
    check(typeof value === 'string');
    return Buffer.from(value, 'base64');
  }
  const shipment = { archive: read(wire.archive), recipe: read(wire.recipe), envelope: read(wire.envelope) };
  check(encode(shipment).equals(bytes));
  const status = verifyImport(shipment, d);
  const { manifest } = inspect(shipment.archive, d.local.releasePlan, d.local.releaseKey);
  const { target, delivery, contract, plugins, runtime } = manifest;
  const { site, stage, release, candidate, epoch } = target;
  const { pair, volumes } = d.host[stage];
  const identities = [pair.database, pair.managementSigning, pair.bridgeSigning, pair.clientCertificate,
    pair.serverCertificate, pair.sealing, ...Object.values(volumes)].sort();
  const content = hash({ installation: pair.installation, site, stage, release, candidate, delivery,
    contract, plugins, lock: runtime.lock, platform: runtime.platform, source: d.source });
  return { status, content, epoch, identities, target, runtime, ownerDecision: pair.ownerDecision,
    graph: hash(d.local.runtime), storage: hash({ pair, volumes }) };
}
export function preflight(bytes: Buffer, d: Destination) {
  try { return open(bytes, d).status; } catch { throw Error('Import held'); }
}

type Receipt = { id: number; body: string; effect: 'queued' | 'attempted' | 'confirmed' };
function validate(rows: Receipt[]) {
  check(Array.isArray(rows) && rows.length <= 1024);
  rows.forEach((r, i) => {
    exact(r, 'id body effect');
    check(r.id === i + 1 && typeof r.body === 'string' && /^Synthetic [0-9]{3,4}$/.test(r.body) &&
      ['queued', 'attempted', 'confirmed'].includes(r.effect));
  });
}
function validateKey(key: Buffer) {
  check(Buffer.isBuffer(key) && key.length === 32);
}

// The caller retains a separate trusted checkpoint and unlock key. This only
// captures a synthetic contiguous Bridge receipt journal, never a live database.
export function capture(bytes: Buffer, d: Destination, rows: Receipt[], key: Buffer) {
  try {
    const current = open(bytes, d);
    check(current.target.stage === 'test');
    validate(rows);
    validateKey(key);
    const point = { current, cut: rows.length, rows };
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(domain);
    const encrypted = Buffer.concat([nonce, cipher.update(canonical(point)), cipher.final(), cipher.getAuthTag()]);
    return { encrypted, checkpoint: sha256(encrypted) };
  } catch { throw Error('Capture held'); }
}

export interface Custody {
  checkpoint: string;
  oldBinding: string;
  newReview: string;
  oldWriterRevoked: true;
  oldWriterStopped: true;
  management: { binding: string; rows: Receipt[] };
  highWater: number | null;
  erased: number[];
}
export function recover(encrypted: Buffer, key: Buffer, bytes: Buffer, d: Destination, custody: Custody) {
  try {
    validateKey(key);
    check(Buffer.isBuffer(encrypted) && encrypted.length > 28 && encrypted.length <= 256 * 1024 &&
      sha256(encrypted) === custody.checkpoint && custody.oldWriterRevoked === true && custody.oldWriterStopped === true);
    const decipher = createDecipheriv('aes-256-gcm', key, encrypted.subarray(0, 12));
    decipher.setAAD(domain);
    decipher.setAuthTag(encrypted.subarray(-16));
    const point = parse(Buffer.concat([decipher.update(encrypted.subarray(12, -16)), decipher.final()]), 256 * 1024);
    const next = open(bytes, d);
    const old = point.current;
    check(next.target.stage === 'test' && next.status.review === custody.newReview &&
      old.target.binding === custody.oldBinding && old.content === next.content &&
      old.graph === next.graph && hash(old.runtime) === hash(next.runtime) &&
      old.ownerDecision !== next.ownerDecision && old.epoch + 1 === next.epoch &&
      old.identities.every((pin: string) => Object.values(d.host).every(({ pair, volumes }) =>
        ![...Object.values(pair), ...Object.values(volumes)].includes(pin))));
    validate(point.rows);
    check(custody.management.binding === custody.oldBinding);
    validate(custody.management.rows);
    check(point.cut === point.rows.length);
    const restored = new Map<number, Receipt>();
    for (const r of [...custody.management.rows, ...point.rows] as Receipt[]) {
      const prior = restored.get(r.id);
      check(!prior || prior.body === r.body);
      // Never downgrade provider confirmation or enqueue a historical effect.
      if (!prior || r.effect === 'confirmed') restored.set(r.id, r);
    }
    const { highWater, erased } = custody;
    const through = restored.size;
    check(highWater === null || (Number.isSafeInteger(highWater) && highWater >= through));
    check(Array.isArray(erased) && erased.length <= 1024);
    for (const id of erased) {
      check(Number.isSafeInteger(id) && id > 0);
      restored.delete(id);
    }
    const rows = [...restored.values()];
    return { state: 'quarantined', bridgeCut: point.cut, managementCut: custody.management.rows.length,
      retained: rows.length, suppressed: through - rows.length, digest: hash(rows),
      unresolvedEffects: rows.filter(row => row.effect !== 'confirmed').length,
      knownMissing: highWater === null ? null : highWater - through, tail: 'unknown',
      sends: 0, intake: false, activation: false, execute: false } as const;
  } catch { throw Error('Recovery held'); }
}

// Only a Bridge image change can reach trial review in this profile.
export function compare(current: Buffer, installed: Destination, proposed: Buffer, candidate: Destination) {
  try {
    const a = open(current, installed), b = open(proposed, candidate);
    const other = (d: Destination) => {
      const { live, ...images } = d.local.runtime.images;
      return hash({ ...d.local.runtime, images });
    };
    check(a.storage === b.storage && a.content === b.content && other(installed) === other(candidate) &&
      a.runtime.live !== b.runtime.live && hash({ ...a.runtime, live: b.runtime.live }) === hash(b.runtime));
    return { state: 'trial-required', current: sha256(current), proposed: sha256(proposed),
      compatibility: 'unknown', rollbackAfterWrites: 'unknown', activation: false, execute: false } as const;
  } catch { throw Error('Upgrade held'); }
}
