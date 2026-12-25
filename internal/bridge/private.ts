import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, linkSync, openSync, renameSync, unlinkSync, writeSync } from 'node:fs';

/** Something the operator can act on. Only these are printed whole. */
export class Stop extends Error {}
export const secret = () => randomBytes(24).toString('base64url');
/** Whole or not at all, and for this account only. `replace` must be asked for. */
export function keepPrivate(file: string, text: string, replace = false): void {
  const half = `${file}.${randomBytes(4).toString('hex')}`;
  const fd = openSync(half, 'wx', 0o600);
  try { writeSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
  if (replace) renameSync(half, file);
  else try { linkSync(half, file); } finally { unlinkSync(half); }
}
