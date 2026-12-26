import { spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonical, sha256 } from '../publishing/delivery.ts';
import { checkPersonalPlan } from './personal-plan.ts';
import { type personalRegistry, type Proposal } from './personal-review.ts';

export type Rehearsal = { format: 1; canPair: false } & (
  | { ok: false; error: 'denied' | 'workspace_failed' }
  | { ok: true; state: 'removed'; environment: string; runtime: string; volume: string; credentials: string; receipt: string }
);

// Fixed synthetic worker. No site code, caller-supplied paths, host settings or addresses.
const worker = `
  const fs = require('node:fs');
  const crypto = require('node:crypto');
  const { receipt, credentials, volume } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const key = fs.readFileSync(credentials + '/exercise');
  const tag = crypto.createHmac('sha256', key).update(receipt).digest('hex');
  fs.writeFileSync(volume + '/preview', tag, { flag: 'wx', mode: 0o600 });
`;

/** Local exercise only. The host supplies the current registry and an independent freshness check.
 * A successful exercise is never a credential or pairing approval. */
export async function rehearsePersonal(proposal: Proposal, statusWire: string, registry: ReturnType<typeof personalRegistry>,
  current: (receipt: string) => Promise<boolean>, clock = Date.now): Promise<Rehearsal> {
  const denied = { format: 1, canPair: false, ok: false, error: 'denied' } as const;
  const { request, owner, expiresAt } = proposal;
  let high = clock();
  if (!Number.isSafeInteger(high) || high < 0) return denied;
  const plan = checkPersonalPlan({ format: 1, request, review: { request, decision: 'approved', owner, expiresAt } }, high);
  if (!plan.ok) return denied;
  const receipt = sha256(canonical(proposal));
  // End each asynchronous check with a synchronous status read in this continuation.
  // No clock, await or caller-controlled callback follows the final registry verdict.
  const approved = () => {
    try {
      if (typeof statusWire !== 'string' || statusWire.length > 8192 || JSON.parse(statusWire).action !== 'status') return false;
      const sample = clock();
      if (!Number.isSafeInteger(sample) || sample < 0) return false;
      high = Math.max(high, sample);
      if (high >= expiresAt) return false;
      const status = registry.human(statusWire);
      return status.ok && status.state === 'approved' && status.receipt === receipt && status.expiresAt === expiresAt;
    } catch { return false; }
  };
  const fresh = async () => {
    try { return approved() && await current(receipt) === true; }
    catch { return false; }
  };
  if (!await fresh() || !approved()) return denied;
  const { runtime, volume, credentials, environment } = plan;
  try {
    const root = mkdtempSync(join(realpathSync(tmpdir()), 'personal-dev-'));
    try {
      const cwd = join(root, runtime);
      for (const folder of [cwd, join(cwd, volume), join(cwd, credentials)]) mkdirSync(folder, { mode: 0o700 });
      const key = randomBytes(32);
      writeFileSync(join(cwd, credentials, 'exercise'), key, { flag: 'wx', mode: 0o600 });
      const child = spawnSync(process.execPath, ['--permission', '--allow-fs-read=' + join(cwd, credentials),
        '--allow-fs-write=' + join(cwd, volume), '-e', worker], {
        cwd, env: {}, input: JSON.stringify({ receipt, credentials, volume }), timeout: 5000, maxBuffer: 4096,
      });
      if (child.status !== 0 || child.stdout.length || child.stderr.length ||
        readFileSync(join(cwd, volume, 'preview'), 'utf8') !== createHmac('sha256', key).update(receipt).digest('hex')) {
        throw new Error('Worker failed');
      }
    } finally { rmSync(root, { recursive: true }); }
  } catch { return { ...denied, error: 'workspace_failed' }; }
  if (!await fresh() || !approved()) return denied;
  return { format: 1, ok: true, canPair: false, state: 'removed', environment, runtime, volume, credentials, receipt };
}
