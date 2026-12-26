// Host-only Test recorder. Each phase takes a new transaction and re-reads authority.
import { isDeepStrictEqual as same } from 'node:util';
import { ageOf, type Clock } from '../../apps/bridge/src/clock.ts';
import { advance, tick, type Job } from '../../apps/bridge/src/jobs.ts';
import type { TestCapture } from './form-notice-worker.mts';
import { stageProvider } from './provider-stage.mts';

type Stage = Parameters<typeof stageProvider>;
type Pending = Parameters<ReturnType<typeof stageProvider>['pendingIn']>;
type Unit = { db: Stage[0]; authorize: Stage[2]; value: Pending[0]; target: Pending[1]; current(): Promise<boolean> };
const recorder = Object.freeze({publisher:'example',id:'recorder',version:'1.0.0',contract:1,
  digest:'1ab3aa564963a402a63dbaa44ab97bf915ffa1e296f40ec84a03e7c1cb29e7b9'});
type Host = { capture?: TestCapture; transport: 'test-recorder'; clock: Clock; transact<T>(key: string, use: (unit: Unit) => Promise<T>): Promise<T> };

// Run between storeFormsReceiptIn and the operation journal insert on the winning client.
export async function noticeLinkIn(db: Stage[0], saved: {receipt:string;ref:string;status:string}) {
  const {receipt,ref,status}=saved;
  const {rows}=await db.query(`SELECT f.job,f.registry_generation FROM notice_trial.forms_received f
    JOIN notice_trial.decisions d ON d.receipt=f.receipt AND d.status=f.status AND d.job IS NOT DISTINCT FROM f.job
    JOIN notice_trial.journal h ON h.receipt=f.receipt AND h.revision=CASE WHEN f.job IS NULL THEN 0 ELSE 1 END
      AND h.state=CASE WHEN f.job IS NULL THEN f.status ELSE 'waiting' END
    WHERE f.receipt=$1 AND f.ref=$2 AND f.status=$3 AND f.stage='test' AND current_database()='wiblet_test'
      AND f.writer=pg_current_xact_id() AND f.xmin=f.writer::xid AND d.xmin=f.xmin AND h.xmin=f.xmin`,
    [receipt,ref,status]);
  const [row]=rows;
  if (rows.length===1 && row) {
    const generation=Number(row.registry_generation);
    if (status==='queued' && typeof row.job==='string' && row.job && Number.isSafeInteger(generation) && generation>0)
      return {job:row.job as string,noticeGeneration:generation};
    if (row.job===null && (status==='off' || status==='unavailable')) return {job:null,noticeGeneration:null};
  }
  throw Error('Missing transaction-local notice');
}

export function providerRecorder(input: Stage[1], host: Host) {
  const scope = structuredClone(input), { source } = scope;
  async function step(expected: Job, reservation: boolean) {
    const { key,revision } = expected;
    return host.transact(key,async ({ db,authorize,value,target,current }) => {
      const api = stageProvider(db,scope,authorize);
      const { rows } = await db.query(`SELECT j.revision,j.tries,j.state,j.wall,j.up,j.boot,
          l.wall AS published,l.up AS uptime,l.boot AS startup,l.fresh
        FROM job_trial.jobs j JOIN notice_trial.evidence e ON e.job=j.key
        JOIN notice_trial.journal h ON h.receipt=e.receipt AND h.revision=j.revision AND h.state=j.state
        JOIN notice_trial.forms_received f ON f.job=j.key AND f.receipt=e.receipt AND f.writer=e.writer
          AND f.status='queued' AND f.installation=$4 AND f.site=$5 AND f.name=$6 AND f.epoch=$7 AND f.stage='test'
        JOIN plugin_ops.journal o ON o.receipt=f.receipt AND o.job=f.job AND o.ref=f.ref AND o.writer=f.writer
          AND o.notice=f.status AND o.notice_generation=f.registry_generation AND o.generation=f.activation
          AND o.candidate=f.release AND o.operation='forms.send' AND o.visitor_receipt=f.receipt
        JOIN live.policy l ON l.number=f.policy
        CROSS JOIN notice_trial.policy p
        JOIN job_trial.binding b ON (b.stage,b.name,b.epoch)=(p.stage,p.name,p.epoch)
        JOIN live.bridge a ON (a.stage,a.name)=(b.stage,b.name)
        WHERE j.key=$1 AND j.revision=$2 AND j.state=$3 AND j.kind='external'
          AND p.installation=$4 AND p.site=$5 AND p.name=$6 AND p.epoch=$7
          AND p.stage='test' AND b.restored_from IS NULL AND current_database()='wiblet_test'
          AND (j.state='claimed' OR EXISTS (SELECT FROM job_trial.intents i WHERE i.key=j.key
            AND i.revision=j.revision AND i.epoch=b.epoch AND i.policy=(e.proof#>>'{booking,policy}')::bigint))
        FOR UPDATE OF j FOR SHARE OF p,b,a,l`,
        [key,revision,expected.state,scope.installation,scope.site,source.name,source.epoch]);
      const [row] = rows;
      if (!row || rows.length !== 1 || row.state!==expected.state || row.revision==null) return;
      const since = { wall:Number(row.wall),up:Number(row.up),boot:row.boot };
      const published = { wall:Number(row.published),up:Number(row.uptime),boot:row.startup };
      if (!same(expected,{stage:'test',name:source.name,key,revision:Number(row.revision),tries:row.tries,
        kind:'external',state:row.state,since})) return;
      const active = await db.query(`SELECT 1 FROM notice_trial.forms_received f
        JOIN plugin_ops.current_release r ON r.plugin='forms' AND r.site=f.site AND r.stage=f.stage
          AND r.database_id=f.name AND r.generation=f.activation AND r.candidate=f.release AND r.package=f.consumer
        JOIN form_receipts.intake i ON i.plugin=r.plugin AND i.generation=f.activation AND i.candidate=f.release
          AND i.policy=f.policy AND i.decision#>>'{scope,installation}'=f.installation::text
          AND i.decision#>>'{scope,epoch}'=f.epoch::text
        WHERE f.job=$1 AND r.enabled AND NOT i.closed AND f.registry_generation=$2
          AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN r.high_water AND least(i.expires,f.expires)-1
        FOR SHARE OF r,i`,[key,target.booking.generation]);
      const proof = active.rows.length===1 ? await api.pendingIn(value,target,key) : undefined;
      const valid = async () => {
        if (!proof || await current()!==true) return false;
        const now = host.clock();
        return typeof now.boot==='string' && !!now.boot && now.wall < proof.expires && ageOf(published,now) < Number(row.fresh)*1000 &&
          tick(source,[expected],now,false)[0] === expected;
      };
      let ready = await valid();
      if (proof && ready) {
        const {decision,route}=proof.job;
        const capture=host.capture;
        // Only the exact inert fixture may complete without an adapter.
        if (!same(decision.provider,recorder)) {
          if (!capture || !same(capture.provider,decision.provider)) ready=false;
          else if (!reservation) {
            const prepared=capture.prepare(structuredClone(decision),route);
            // No await between final authority check and synchronous recorder start.
            ready=!!prepared && same(proof,await api.pendingIn(value,target,key)) &&
              await valid() && prepared.start()==='accepted';
          }
        }
      }
      if (reservation && !ready) return;
      const next = advance(expected,expected,reservation ? 'recordSend' : ready ? 'confirmed' : 'uncertain',host.clock());
      if (!next || reservation && next.state !== 'sending') return;
      if (next.state==='sending' || next.state==='done') {
        const marker = await db.query(`INSERT INTO notice_trial.admissions(job,revision,state)
          VALUES($1,$2,$3) RETURNING job`,[key,next.revision,next.state]);
        if (marker.rows.length!==1 || !same(proof,await api.pendingIn(value,target,key)) || !await valid()) throw Error('Missing admission');
      }
      const result = await db.query(`UPDATE job_trial.jobs SET revision=revision+1,state=$3,
        wall=CASE WHEN $3='sending' THEN wall END, up=CASE WHEN $3='sending' THEN up END,
        boot=CASE WHEN $3='sending' THEN boot END WHERE key=$1 AND revision=$2 AND state=$4 RETURNING revision`,
        [key,revision,next.state,expected.state]);
      if (result.rows.length !== 1 || Number(result.rows[0]!.revision)!==next.revision) throw Error('Lost lease');
      if (next.state==='sending') {
        const intent = await db.query(`INSERT INTO job_trial.intents(key,revision,epoch,policy)
          VALUES($1,$2,$3,$4) RETURNING key`,[key,next.revision,source.epoch,target.booking.policy]);
        if (intent.rows.length!==1) throw Error('Missing reservation');
      }
      if (next.state!=='unknown' && !await valid()) throw Error('Review changed');
      return next;
    });
  }

  return async (claim: Job) => {
    const job = structuredClone(claim);
    if (host.transport!=='test-recorder' || job.state!=='claimed' || job.kind!=='external' || job.stage!=='test' || job.name!==source.name ||
      source.stage!=='test' || !job.since.boot || !Number.isSafeInteger(job.revision)) return 'held';
    try {
      const sending = await step(job,true);
      if (!sending) return 'held';
      return (await step(sending,false))?.state==='done' ? 'recorded' : 'unknown';
    } catch { return 'unknown'; } // Includes a lost commit response. Never run a second reservation here.
  };
}
