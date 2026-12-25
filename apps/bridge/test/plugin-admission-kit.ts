// Temporary test-only join of two independent branches. No service or package code is loaded.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Act } from '../src/acts.ts';
import { visits, type Moment } from '../src/visits.ts';
import type { NoticeAdmission, OperationDecision, postgresOperations } from '../src/plugin-operations.ts';
import type { Attempt } from '../../../internal/bridge/visit.ts';

const revision = 'dff683a840224bffcbad4a1776c788538d495b95';
const source = (path: string) => execFileSync('git', ['--no-replace-objects', 'show', revision + ':' + path],
  { env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, cwd: fileURLToPath(new URL('../../../', import.meta.url)), encoding: 'utf8' });

export async function admissionFixture() {
  const folder = mkdtempSync(fileURLToPath(new URL('./.notice-', import.meta.url)));
  try {
    for (const path of ['apps/bridge/src/notices.ts', 'apps/bridge/src/job-store.ts', 'apps/bridge/src/jobs.ts',
      'apps/bridge/src/clock.ts', 'apps/bridge/src/folder.ts', 'internal/plugin/providers.mts',
      'internal/bridge/link.ts', 'internal/bridge/post.ts', 'internal/bridge/private.ts', 'internal/publishing/delivery.ts']) {
      const file = join(folder, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, source(path));
    }
    const { withNotice } = await import(pathToFileURL(join(folder, 'apps/bridge/src/notices.ts')).href);
    const wrap = (available: boolean): NoticeAdmission => (store, identity) => {
      const { site, stage, consumer } = identity;
      const provider = { publisher: 'sample', id: 'mail', version: '1.0.0', contract: 1, digest: 'e'.repeat(64) };
      const capability = { service: 'email.transactional', major: 1 };
      const purpose = { purpose: 'submission.notice', recipient: 'office', template: 'submission.notice.v1' };
      const registration = { site, stage, installed: true, enabled: true };
      const binding = { ...capability, site, stage, generation: 7, provider };
      const offer = { sender: 'sender', secret: 'credential' };
      const registry = {
        site, stage, generation: 7,
        registrations: [
          { ...registration, pin: consumer, uses: [{ ...capability, ...purpose }] },
          ...(available ? [{ ...registration, pin: provider, provides: [{ ...capability, ...offer }] }] : []),
        ],
        bindings: available ? [binding] : [],
        ownerGrants: available ? [{ ...binding, ...purpose, ...offer, consumer, right: 'notify' }] : [],
      };
      return withNotice(store, { ...identity, epoch: 1, registry,
        render: ({ event }: { event: string }) => JSON.stringify({ event, purpose: purpose.purpose }),
      }) as Act;
    };
    return { wrap, jobs: source('apps/bridge/recovery/jobs.sql'), notices: source('apps/bridge/recovery/notices.sql') };
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

export function intake(adapter: ReturnType<typeof postgresOperations>, visitor: OperationDecision,
  input: Pick<Attempt, 'form' | 'digest' | 'fields'>, admission: NoticeAdmission | undefined,
  inTurn: Parameters<typeof visits>[0]['inTurn'], at?: (moment: Moment) => void) {
  if (visitor.kind !== 'visitor') throw Error('Expected visitor');
  const act = adapter.visitorAct(visitor, async () => visitor, admission);
  const host = visits({
    acts: { [visitor.operation]: act }, secret: 'synthetic-attempt-key', inTurn, at,
    policyIn: async () => ({ open: { [input.form]: { to: visitor.operation } }, age: () => 0, seconds: 30 }),
  });
  return host.take({ ...input, key: visitor.key, from: null });
}
