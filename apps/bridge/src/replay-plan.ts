import { createHash } from 'node:crypto';
import { STAGES } from './folder.ts';
import type { readInterval } from './recovery.ts';

type Interval = Awaited<ReturnType<typeof readInterval>>;
type Scope = Omit<Interval['mark'], 'id'> & { source: string };
type Anchor = Scope & { base: string; head: string; digest: string };
type Manifest = Scope & {
  format: 1; previous: string | null; prior: string | null; mark: string; rows: number; bytes: number; digest: string;
};
export type Copy = { manifest: Manifest; records: string[][] };
const uuid = (s: string) => typeof s === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const hash = (s: string) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const intervalBytes = 16 * 1024 * 1024;

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Incomplete or inconsistent recovery copy');
}

function digestOf(m: Omit<Manifest, 'digest'>, records: string[][]) {
  const { format, source, stage, name, epoch, previous, prior, mark, rows, bytes } = m;
  requireValid(format === 1 && hash(source) && STAGES.includes(stage) && uuid(name) && Number.isSafeInteger(epoch) && epoch > 0);
  requireValid(uuid(mark) && (previous === null ? prior === null : uuid(previous) && previous !== mark && prior !== null && hash(prior)));
  requireValid(Array.isArray(records) && records.length === rows && rows <= 10_000);
  requireValid(Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= intervalBytes);
  const sha = createHash('sha256');
  sha.update(JSON.stringify([format, source, stage, name, epoch, previous, prior, mark, rows, bytes]) + '\n');
  let size = 0;
  for (const row of records) {
    requireValid(Array.isArray(row) && row.length === (previous === null ? 2 : 3));
    for (const field of row) {
      requireValid(typeof field === 'string' && field.length <= 262144);
      const n = Buffer.byteLength(field);
      size += n;
      requireValid(n <= 262144 && size <= bytes && Buffer.from(field).toString() === field);
    }
    // Preserve PostgreSQL's exact JSON text including large integers, whitespace and field boundaries.
    sha.update(JSON.stringify(row) + '\n');
  }
  requireValid(size === bytes);
  return sha.digest('hex');
}

/** For trusted, complete readInterval results only. The source fingerprint comes from the pairing. */
export function describeCopy(source: string, interval: Interval, prior: string | null): Copy {
  const { mark: { stage, name, epoch, id }, previous, records, bytes } = interval;
  const header = { format: 1 as const, source, stage, name, epoch, previous, prior, mark: id, rows: records.length, bytes };
  return { manifest: { ...header, digest: digestOf(header, records) }, records };
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function image(table: unknown, value: unknown) {
  requireValid(object(value));
  if (table === 'policy') {
    requireValid(Object.keys(value).length === 7 && value.single === true && Number.isInteger(value.number) &&
      Number.isInteger(value.fresh) && Number.isInteger(value.wall) && Number.isInteger(value.up) &&
      typeof value.boot === 'string' && object(value.open));
  } else {
    requireValid(table === 'attempts' && Object.keys(value).length === 8 && typeof value.receipt === 'string' &&
      uuid(value.receipt) && typeof value.rush === 'boolean' &&
      ['form', 'key', 'at', 'seal', 'sealed_by', 'act'].every(key => typeof value[key] === 'string'));
  }
}

function parse(text: string): unknown {
  try { return JSON.parse(text); } catch { throw new Error('Invalid recovery JSON'); }
}

/** Validate all intervals before returning any indexes. No writes, authorisation, dispatch or restore. */
export function planReplay(anchor: Anchor, copies: readonly Copy[]) {
  requireValid(Array.isArray(copies) && copies.length > 0 && copies.length <= 128);
  let previous: string | null = null, prior: string | null = null, bytes = 0, rows = 0;
  const marks = new Set<string>(), lines = new Set<string>(), writers = new Set<string>();
  const intervals = [];
  for (const copy of copies) {
    const { manifest: m, records }: Copy = copy;
    requireValid(Object.keys(copy).length === 2 && Object.keys(m).length === 11);
    requireValid(m.stage === anchor.stage && m.name === anchor.name && m.epoch === anchor.epoch && m.source === anchor.source);
    requireValid(m.previous === previous && m.prior === prior && !marks.has(m.mark));
    if (previous === null) requireValid(m.mark === anchor.base);
    requireValid(Number.isSafeInteger(m.rows) && Number.isSafeInteger(m.bytes));
    rows += m.rows;
    bytes += m.bytes;
    requireValid(rows <= 50_000 && bytes <= 64 * 1024 * 1024 && hash(m.digest) && digestOf(m, records) === m.digest);
    const groups = new Map<string, number[]>();
    let last = 0n;
    for (const [index, row] of records.entries()) {
      if (previous === null) {
        image(row[0], parse(row[1]!));
        continue;
      }
      const line = row[0]!, writer = row[1]!;
      requireValid(/^[1-9]\d{0,18}$/.test(line) && BigInt(line) <= 9223372036854775807n && BigInt(line) > last && !lines.has(line));
      requireValid(/^[1-9]\d{0,19}$/.test(writer) && BigInt(writer) <= 18446744073709551615n && !writers.has(writer));
      last = BigInt(line);
      lines.add(line);
      const change = parse(row[2]!);
      requireValid(object(change) && Object.keys(change).length === 4 &&
        (change.op === 'INSERT' || change.op === 'UPDATE' || change.op === 'DELETE'));
      if (change.op === 'INSERT') requireValid(change.before === null);
      else image(change.table, change.before);
      if (change.op === 'DELETE') requireValid(change.after === null);
      else image(change.table, change.after);
      const positions = groups.get(writer) ?? [];
      positions.push(index);
      groups.set(writer, positions);
    }
    // Writers may interleave. Group indexes are for verification only. Never concatenate them to infer commit order.
    for (const writer of groups.keys()) writers.add(writer);
    intervals.push({ mark: m.mark, digest: m.digest, rows: m.rows, transactions: Array.from(groups, ([writer, indexes]) => ({ writer, indexes })) });
    previous = m.mark;
    prior = m.digest;
    marks.add(m.mark);
  }
  requireValid(previous === anchor.head && prior === anchor.digest);
  return { intervals, rows, bytes, dispatch: false as const };
}
