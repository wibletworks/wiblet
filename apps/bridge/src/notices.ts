// Synthetic transaction exercise. No live registrations, provider imports, key access or transport.
import { randomUUID } from 'node:crypto';
import { decide, notice, request, type DispatchRequest, type Pin, type Registry } from '../../../internal/plugin/providers.mts';
import type { Outbox } from './notice-dispatch.ts';
import type { Act } from './acts.ts';
import type { Stage } from './folder.ts';
import { enqueueExternalIn } from './job-store.ts';

type Context = Readonly<{
  site: string; stage: Stage; name: string; epoch: number;
  consumer: Pin;
  // Opt-in for the mock only. A ticket failure must roll back the original operation.
  reserve?: (client: Parameters<Act['run']>[0], outbox: Outbox) => Promise<void>;
  // Trusted host snapshot for the generation locked below. Never from a visitor.
  registry: Registry;
  render: (selected: DispatchRequest) => string | undefined;
}>;

// Only a synchronous, side-effect-free preparation step may fail independently of storage.
function prepare(render: Context['render'], selected: DispatchRequest) {
  try { return render(selected); } catch { return undefined; }
}

/** Wrap only an eligible host operation. visits() invokes run only for the winning receipt. */
export function withNotice(act: Act, context: Context): Act {
  const { site, stage, name, epoch, consumer, registry, render } = context;
  return {
    check: (fields, form) => act.check(fields, form),
    async run(client, attempt, taken) {
      const { rows: [policy] } = await client.query(`SELECT p.generation, p.external
        FROM notice_trial.policy p CROSS JOIN (job_trial.binding b JOIN live.bridge l USING (stage,name))
        WHERE p.site=$1 AND b.stage=$2 AND b.name=$3 AND b.epoch=$4 AND b.restored_from IS NULL
        FOR SHARE OF p,b,l`, [site, stage, name, epoch]);
      if (!policy || !Number.isSafeInteger(epoch) || registry.site !== site || registry.stage !== stage)
        throw new Error('Notice scope mismatch');
      await act.run(client, attempt, taken);

      const event = { site, stage, consumer, event: taken.receipt, job: randomUUID() };
      const enabled = policy.external === true && !taken.rush;
      const current = registry.generation === Number(policy.generation);
      const { decision } = decide(registry, event, enabled, notice, 'new');
      const selected = current && request(registry, event, enabled, decision);
      const payload = selected ? prepare(render, selected) : undefined;
      const queued = typeof payload === 'string' && payload.length > 0 &&
        Buffer.byteLength(payload) <= 65536 && !payload.includes('\0') && Buffer.from(payload).toString() === payload;
      if (queued) {
        await enqueueExternalIn(client, { stage, name, epoch },
          { key: event.job, request: payload, scheduled: Date.parse(taken.at) });
      }
      // Retain only the original outcome for suppressed events. No later grant can promote one.
      const stored = queued ? decision : { event: event.event, status: enabled ? 'unavailable' : 'off' };
      await client.query(`INSERT INTO notice_trial.decisions(receipt,status,job,decision)
        VALUES ($1,$2,$3,$4)`, [taken.receipt, stored.status, queued ? event.job : null, stored]);
      if (queued && context.reserve) {
        await context.reserve(client, { source: { site, stage, database: name, epoch },
          event, decision, created: Date.parse(taken.at), payload });
      }
    },
  };
}
