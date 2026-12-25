import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fsyncSync, fstatSync, linkSync, openSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isFrom, signed, type Pair } from '../../../internal/bridge/link.ts';
import { STAGES, type Stage } from '../src/folder.ts';
import { describeCopy, type Copy } from '../src/replay-plan.ts';

type Scope = { stage: Stage; name: string; epoch: number; generation: string };
type Admin = Scope & { key: Pair; bridge: string };
type Bridge = Scope & { key: Pair; admin: string };
type Header = { manifest: Copy['manifest']; generation: string; admin: string; parent: string | null; size: number; sha256: string };
type Offer = { text: string; signature: string };
export type Staged = Offer & { receipt: string };
export type Packet = Offer & { sealed: Buffer };

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const sourceOf = (bridge: string) => hash(bridge);
const uuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const digest = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const signature = (s: unknown) => typeof s === 'string' && /^[\w-]{86}$/.test(s) && Buffer.from(s, 'base64url').toString('base64url') === s;
const maxPacket = 20 * 1024 * 1024;
const offerText = (text: string) => 'recovery interval v1\n' + text;
const receiptText = (offer: Offer) => 'recovery staged v1\n' + offer.signature + '\n' + offer.text;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Recovery staging refused');
}

function inspect(scope: Scope, bridge: string, admin: string, offer: Offer): Header {
  check(typeof offer.text === 'string' && Buffer.byteLength(offer.text) <= 2048 && signature(offer.signature));
  check(isFrom(bridge, 'answer', offerText(offer.text), offer.signature));
  const header: Header = JSON.parse(offer.text);
  check(JSON.stringify(header) === offer.text);
  const { manifest: m, generation, parent, size, sha256 } = header;
  check(uuid(generation) && generation === scope.generation && header.admin === hash(admin) && bridge !== admin);
  check(Object.keys(header).length === 6 && Object.keys(m).length === 11 && m.format === 1);
  check(STAGES.includes(m.stage) && m.stage === scope.stage && uuid(m.name) && m.name === scope.name &&
    Number.isSafeInteger(m.epoch) && m.epoch > 0 && m.epoch === scope.epoch && m.source === sourceOf(bridge));
  check(uuid(m.mark) && digest(m.digest) && digest(sha256) && Number.isSafeInteger(size) && size > 0 && size <= maxPacket);
  check(Number.isSafeInteger(m.rows) && m.rows >= 0 && m.rows <= 10_000 &&
    Number.isSafeInteger(m.bytes) && m.bytes >= 0 && m.bytes <= 16 * 1024 * 1024);
  check(parent === null ? m.previous === null && m.prior === null :
    signature(parent) && uuid(m.previous) && m.previous !== m.mark && digest(m.prior));
  return header;
}

function verify(scope: Scope, bridge: string, admin: string, staged: Staged) {
  const header = inspect(scope, bridge, admin, staged);
  check(signature(staged.receipt) && isFrom(admin, 'ask', receiptText(staged), staged.receipt));
  return header;
}

/** Bridge side. Supply the complete trusted reader output and its already sealed representation. */
export function offerInterval(self: Bridge, copy: Copy, sealed: Buffer, previous: Staged | null): Packet {
  check(Buffer.isBuffer(sealed) && sealed.length > 0 && sealed.length <= maxPacket);
  const m = copy.manifest;
  const prior = previous && verify(self, self.key.public, self.admin, previous).manifest;
  check(m.previous === (prior?.mark ?? null) && m.prior === (prior?.digest ?? null));
  const { stage, name, epoch, mark: id } = m;
  const rebuilt = describeCopy(sourceOf(self.key.public), {
    mark: { stage, name, epoch, id }, previous: m.previous, records: copy.records, bytes: m.bytes,
  }, m.prior);
  check(rebuilt.manifest.digest === m.digest && rebuilt.manifest.rows === m.rows && m.format === 1);
  const text = JSON.stringify({ manifest: m, generation: self.generation, admin: hash(self.admin),
    parent: previous?.receipt ?? null, size: sealed.length, sha256: hash(sealed) } satisfies Header);
  const offer = { text, signature: signed(self.key, 'answer', offerText(text)), sealed };
  inspect(self, self.key.public, self.admin, offer);
  return offer;
}

/** Bridge side. Only accept the acknowledgement for this exact offer. */
export function stagedPosition(self: Bridge, offer: Packet, staged: Staged) {
  check(staged.text === offer.text && staged.signature === offer.signature);
  const header = verify(self, self.key.public, self.admin, staged);
  check(header.size === offer.sealed.length && header.sha256 === hash(offer.sealed));
  const { stage, name, epoch, mark: id, digest } = header.manifest;
  return { stage, name, epoch, id, digest };
}

function syncFolder(folder: string) {
  const fd = openSync(folder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

// A single immutable slot contains the signed receipt and the complete opaque payload.
function readSlot(file: string) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    check(stat.isFile() && !(stat.mode & 0o077) && stat.size <= maxPacket + 4096);
    const data = readFileSync(fd);
    const split = data.indexOf(10);
    check(split > 0 && split < 4096);
    const staged: Staged = JSON.parse(data.subarray(0, split).toString());
    check(Object.keys(staged).length === 3 && data.subarray(0, split).equals(Buffer.from(JSON.stringify(staged))));
    return { staged, sealed: data.subarray(split + 1) };
  } finally { closeSync(fd); }
}

// Both sides enforce identical continuity and cumulative limits, including the pending offer.
function chain() {
  const marks = new Set<string>();
  let rows = 0, bytes = 0, stored = 0;
  let last: Header['manifest'] | null = null;
  return (header: Header, tip: Staged | null) => {
    const m = header.manifest;
    check(marks.size < 128 && !marks.has(m.mark) && header.parent === (tip?.receipt ?? null) &&
      m.previous === (last?.mark ?? null) && m.prior === (last?.digest ?? null));
    marks.add(m.mark);
    rows += m.rows;
    bytes += m.bytes;
    stored += header.size;
    check(rows <= 50_000 && bytes <= 64 * 1024 * 1024 && stored <= 80 * 1024 * 1024);
    last = m;
  };
}

function scan(folder: string, peer: Admin, floor: Staged | null) {
  if (floor) verify(peer, peer.bridge, peer.key.public, floor);
  const files = readdirSync(folder).filter(file => !/^\.pending-[0-9a-f-]{36}$/.test(file)).sort();
  check(files.length <= 128);
  let found = floor === null, tip: Staged | null = null;
  const extend = chain();
  for (const [i, file] of files.entries()) {
    check(file === slot(i));
    const { staged, sealed } = readSlot(join(folder, file));
    const header = verify(peer, peer.bridge, peer.key.public, staged);
    check(sealed.length === header.size && hash(sealed) === header.sha256);
    extend(header, tip);
    if (floor?.receipt === staged.receipt) found = true;
    tip = staged;
  }
  check(found);
  return { tip, extend, index: files.length };
}

const slot = (index: number) => String(index).padStart(3, '0') + '.staged';

/** Admin side. The caller supplies a separately trusted minimum receipt, or null only at first setup. */
export function resumeStaging(folder: string, peer: Admin, floor: Staged | null) {
  const { tip } = scan(folder, peer, floor);
  syncFolder(folder);
  return tip;
}

/** Admin side. Atomic create of the next slot is the compare-and-set. No replacement or automatic reset. */
export function stageInterval(folder: string, peer: Admin, floor: Staged | null, packet: Packet): Staged {
  const header = inspect(peer, peer.bridge, peer.key.public, packet);
  check(Buffer.isBuffer(packet.sealed) && packet.sealed.length === header.size && hash(packet.sealed) === header.sha256);
  const { tip, extend, index } = scan(folder, peer, floor);
  if (tip?.signature === packet.signature && tip.text === packet.text) {
    syncFolder(folder);
    return tip;
  }
  extend(header, tip);
  const staged = { text: packet.text, signature: packet.signature, receipt: signed(peer.key, 'ask', receiptText(packet)) };
  verify(peer, peer.bridge, peer.key.public, staged);
  const pending = join(folder, '.pending-' + randomUUID());
  const fd = openSync(pending, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(staged) + '\n');
      writeFileSync(fd, packet.sealed);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    const saved = readSlot(pending);
    check(saved.staged.receipt === staged.receipt && saved.staged.text === staged.text &&
      saved.staged.signature === staged.signature && hash(saved.sealed) === header.sha256);
    linkSync(pending, join(folder, slot(index)));
    syncFolder(folder);
    return staged;
  } finally { unlinkSync(pending); }
}

// Bridge-side ledger. The transport may only supply a bounded receipt, never the expected offer or pairing.
const maxReceipt = 4096;
export function receiptBytes({ text, signature: proof, receipt }: Staged): Buffer {
  check(typeof text === 'string' && text.length <= 2048 && signature(proof) && signature(receipt));
  const data = Buffer.from(JSON.stringify({ text, signature: proof, receipt }));
  check(data.length <= maxReceipt);
  return data;
}

function decodeReceipt(self: Bridge, data: Buffer) {
  check(Buffer.isBuffer(data) && data.length > 0 && data.length <= maxReceipt);
  let staged: Staged;
  try { staged = JSON.parse(data.toString('utf8')); } catch { throw new Error('Invalid staging receipt'); }
  check(data.equals(receiptBytes(staged)));
  const header = verify(self, self.key.public, self.admin, staged);
  return { staged, header };
}

function readControl(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    check(stat.isFile() && !(stat.mode & 0o077) && stat.size > 0 && stat.size <= maxReceipt);
    const data = readFileSync(fd);
    check(data.length === stat.size);
    return data;
  } finally { closeSync(fd); }
}

function publishControl(folder: string, file: string, data: Buffer) {
  const pending = join(folder, '.pending-' + randomUUID());
  const fd = openSync(pending, 'wx', 0o600);
  try {
    try { writeFileSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
    check(readControl(pending).equals(data));
    try { linkSync(pending, join(folder, file)); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      check(readControl(join(folder, file)).equals(data));
    }
    syncFolder(folder);
  } finally { unlinkSync(pending); }
}

const control = (index: number, kind: 'offer' | 'receipt') => String(index).padStart(3, '0') + '.' + kind;
const same = (a: Offer, b: Offer) => a.signature === b.signature && a.text === b.text;

function ledger(folder: string, self: Bridge, floor: Staged | null) {
  if (floor !== null) verify(self, self.key.public, self.admin, floor);
  const files = readdirSync(folder).filter(file => !/^\.pending-[0-9a-f-]{36}$/.test(file)).sort();
  check(files.length <= 256);
  const extend = chain();
  let found = floor === null, tip: Staged | null = null, pending: Offer | null = null;
  let position: ReturnType<typeof stagedPosition> | null = null;
  for (const [offset, file] of files.entries()) {
    const data = readControl(join(folder, file));
    if (offset % 2 === 0) {
      check(file === control(offset / 2, 'offer'));
      const offer: Offer = JSON.parse(data.toString());
      check(data.equals(Buffer.from(JSON.stringify({ text: offer.text, signature: offer.signature }))));
      extend(inspect(self, self.key.public, self.admin, offer), tip);
      pending = offer;
    } else {
      check(file === control((offset - 1) / 2, 'receipt'));
      const { staged, header } = decodeReceipt(self, data);
      check(pending && same(pending, staged));
      const { stage, name, epoch, mark: id, digest } = header.manifest;
      position = { stage, name, epoch, id, digest };
      if (floor?.receipt === staged.receipt) found = true;
      tip = staged;
      pending = null;
    }
  }
  check(found);
  syncFolder(folder);
  return { position, tip, pending, extend, index: Math.floor(files.length / 2) };
}

/** Reserve one exact packet before transport. No row data, payload or private key is copied here. */
export function rememberOffer(folder: string, self: Bridge, floor: Staged | null, packet: Packet): void {
  const header = inspect(self, self.key.public, self.admin, packet);
  check(Buffer.isBuffer(packet.sealed) && packet.sealed.length === header.size && hash(packet.sealed) === header.sha256);
  const current = ledger(folder, self, floor);
  if (current.pending) {
    check(same(current.pending, packet));
    return;
  }
  current.extend(header, current.tip);
  const data = Buffer.from(JSON.stringify({ text: packet.text, signature: packet.signature }));
  publishControl(folder, control(current.index, 'offer'), data);
}

/** Verify the prefix and return only the last acknowledged position. Pending work blocks a new offer. */
export function resumeCursor(folder: string, self: Bridge, floor: Staged | null) {
  const { position, tip, pending } = ledger(folder, self, floor);
  return { position, tip, pending };
}

/** No cursor advance until the paired admin's exact receipt is durable in the next immutable slot. */
export function advanceCursor(folder: string, self: Bridge, floor: Staged | null, input: Buffer) {
  check(Buffer.isBuffer(input) && input.length <= maxReceipt);
  const data = Buffer.from(input);
  const { staged } = decodeReceipt(self, data);
  const current = ledger(folder, self, floor);
  if (current.tip?.receipt === staged.receipt) return resumeCursor(folder, self, floor);
  check(current.pending && same(current.pending, staged));
  publishControl(folder, control(current.index, 'receipt'), data);
  return resumeCursor(folder, self, staged);
}
