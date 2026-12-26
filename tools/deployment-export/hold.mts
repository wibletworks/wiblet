import { closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonical } from '../../internal/publishing/delivery.ts';
import { observe, type Evidence, type Observation } from './envelope.mts';

// Caller owns a new, private directory under a trusted parent. Never derive
// its path from an envelope. A partial write leaves a closed, occupied slot.
function location(directory: string) {
  const info = lstatSync(directory);
  if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077)) throw new Error('Private directory required');
  return join(directory, 'held.json');
}

export function recordHold(directory: string, evidence: Evidence, observation: Observation) {
  const bytes = Buffer.from(canonical(observe(evidence, observation)));
  const file = location(directory);
  const fd = openSync(file, 'wx', 0o600);
  try {
    writeFileSync(fd, bytes);
    fsyncSync(fd);
  } finally { closeSync(fd); }
  const parent = openSync(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try { fsyncSync(parent); } finally { closeSync(parent); }
}

export function readHold(directory: string, evidence: Evidence, observation: Observation) {
  const status = observe(evidence, observation);
  const expected = Buffer.from(canonical(status));
  const fd = openSync(location(directory), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || info.uid !== process.getuid?.() || (info.mode & 0o077) ||
      info.size !== expected.length || !expected.equals(readFileSync(fd))) throw new Error('Hold record mismatch');
    return status;
  } finally { closeSync(fd); }
}
