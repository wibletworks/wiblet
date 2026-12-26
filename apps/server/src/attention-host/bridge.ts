// Private Test only. The pairing host supplies these immutable pins from a
// trusted admission mapping. No visitor field or caller-provided job selector.
import { isDeepStrictEqual } from 'node:util';
import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import { alias, observe, type Target } from '../attention/queue.ts';

export type NoticePin = {
  target: Target; name: string; epoch: string; receipt: string; ref: string;
  releaseAlias: string; bindingAlias: string;
  releaseDigest: string; bindingDigest: string; providerDigest: string; handler: 1;
  authorityEpoch: string; expires: number;
};

// The journal trigger only allows sending -> unknown or sending -> done.
// A claim, a send reservation and a bare job row are insufficient evidence.
// Keep raw job keys, actual routes, proof JSON and record contents in Bridge.
const notice = `SELECT jsonb_build_object(
    'key',encode(sha256(convert_to(j.key,'UTF8')),'hex'),
    'state',j.state,'revision',j.revision,'tries',j.tries,
    'observed',floor(extract(epoch FROM h.recorded)*1000)::bigint)::text
  FROM notice_trial.forms_received f
  JOIN notice_trial.decisions d ON d.receipt=f.receipt AND d.job=f.job AND d.status=f.status
  JOIN notice_trial.evidence e ON e.receipt=f.receipt AND e.job=f.job AND e.writer=f.writer
  JOIN plugin_ops.journal o ON o.receipt=f.receipt AND o.visitor_receipt=f.receipt
    AND o.ref=f.ref AND o.job=f.job AND o.writer=f.writer AND o.operation='forms.send'
    AND o.notice=f.status AND o.notice_generation=f.registry_generation
    AND o.generation=f.activation AND o.candidate=f.release
  JOIN job_trial.binding b ON (b.stage,b.name,b.epoch)=(f.stage,f.name,f.epoch)
  JOIN notice_trial.policy p ON (p.stage,p.name,p.epoch)=(b.stage,b.name,b.epoch)
    AND p.installation=f.installation AND p.site=f.site
  JOIN live.bridge l ON (l.name,l.stage)=(b.name,b.stage)
  JOIN job_trial.jobs j ON j.key=f.job AND j.kind='external'
  JOIN notice_trial.journal h ON h.receipt=f.receipt AND h.revision=j.revision AND h.state=j.state
  JOIN notice_trial.journal prev ON prev.receipt=h.receipt AND prev.revision=h.revision-1 AND prev.state='sending'
  JOIN notice_trial.admissions a ON a.job=j.key AND a.revision=prev.revision AND a.state='sending'
  WHERE current_database()='wiblet_test' AND f.stage='test' AND f.status='queued'
    AND f.installation=$1 AND f.site=$2 AND f.receipt=$3 AND f.ref=$4
    AND b.name=$5 AND b.epoch=$6 AND b.restored_from IS NULL
    AND encode(sha256(convert_to(f.release,'UTF8')),'hex')=$7
    AND encode(sha256(convert_to(o.binding,'UTF8')),'hex')=$8
    AND d.decision#>>'{provider,digest}'=$9 AND d.decision#>>'{provider,contract}'='1'
    AND e.proof->'decision'=d.decision AND d.decision->>'generation'=f.registry_generation::text
    AND h.state IN ('unknown','done') AND (h.state='unknown' OR EXISTS (
      SELECT FROM notice_trial.admissions c WHERE c.job=j.key AND c.revision=h.revision AND c.state='done'))
    AND h.xmin::text IS DISTINCT FROM (pg_current_xact_id_if_assigned()::xid)::text
    AND f.writer IS DISTINCT FROM pg_current_xact_id_if_assigned()
    AND h.recorded <= clock_timestamp()`;

const positive = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n)>0;
const hex = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export async function importNotice(host: Host, current: (v: Value) => Promise<NoticePin | null>, clock = Date.now) {
  try {
    return await host.transact(async value => {
      const pin = structuredClone(await current(value));
      const start = clock();
      if (!pin || pin.target.stage !== 'test' || !positive(start) || !positive(pin.expires) || pin.expires <= start ||
          ![pin.target.installation,pin.target.resource,pin.name,pin.receipt,pin.ref,pin.releaseAlias,pin.bindingAlias].every(alias) ||
          ![pin.providerDigest,pin.bindingDigest,pin.releaseDigest,pin.target.destination].every(hex) ||
          ![pin.epoch,pin.authorityEpoch].every(v => typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v)) ||
          pin.handler !== 1) return false;
      const raw = await value(notice,[pin.target.installation,pin.target.site,pin.receipt,pin.ref,pin.name,pin.epoch,
        pin.releaseDigest,pin.bindingDigest,pin.providerDigest]);
      if (!raw) return false;
      const row = JSON.parse(raw);
      if (!hex(row.key) || !positive(row.revision) || row.revision < 4 || !positive(row.tries) || row.tries > 10 ||
          !positive(row.observed) || row.observed > start || !['unknown','done'].includes(row.state)) return false;
      await observe(value,pin.target,{ stage:'test',name:pin.name,key:row.key,revision:row.revision,tries:row.tries,
        kind:'external',state:row.state },{ receipt:pin.receipt,release:pin.releaseAlias,binding:pin.bindingAlias,
        handler:pin.handler,observed:row.observed });
      const after = await current(value);
      const end = clock();
      if (!isDeepStrictEqual(pin,after) || !positive(end) || end < start || end >= pin.expires)
        throw Error('Review binding changed');
      return true;
    });
  } catch { return false; }
}
