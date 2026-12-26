// Unmounted. Only the private stage host owns these functions and connections.
import {firstIntent,verifyFirst,type FirstIntake} from './first-intake.mts';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { stagePackages, type PackageDecision, type PackageStamp } from './stage-transition.mts';

type Turn = NonNullable<ReturnType<Parameters<typeof stagePackages>[1]>>;
type Confirmed = NonNullable<Turn['confirmed']>;
type Anchor = { inventory: number; fingerprint: string; ask: string; answer: string };
type Pin = PackageDecision['pin'];
export type Witness = { form?:'question'|'enquiry'; receipt: string; ref: string; number: string; digest: string;
  candidate: string; schema: string; layout: string; policy: number; bindingHash: string; authorityHash: string };
export type StageClient = {
  query(sql: string, values?: unknown[]): Promise<{ rows: any[]; command: string; rowCount: number | null }>;
  release(destroy: boolean): void;
};
export type IntakeApproval = {
  first?:string;
  replaces?:{generation:number;first:string};
  action:'open-submissions'|'close-submissions'; decision:Extract<PackageDecision,{release:unknown}>;
  candidate:string; policy:number; build:string; once:string; expires:number;
};
export type Host = {
  connect(): Promise<StageClient>;
  signal: AbortSignal;
  // Independent authorization held by the trusted supervisor through COMMIT.
  current(): Promise<IntakeApproval | { decision: PackageDecision; witness: Witness | null } |
    { stamp: PackageStamp; witness: Witness } | undefined>;
  disk(pin: Pin): Promise<Pin & { state: 'off' }>;
  // Bound to stageExchange(host,connect,review,original,action), never a wire port.
  anchor(): Promise<Anchor>;
  exchange(action: { mode: 'read'; compare(data: Confirmed & {
    ask: { signature: string }; answer: { signature: string }
  }): Promise<boolean> }): Promise<boolean>;
  question(candidate: string): { digest: string };
  enquiry?(candidate: string): { digest: string };
  // From formsStart and formsStartMessage for the supervised paired link.
  plan(): { installation: string; epoch: number; policy: number; message: string;
    release: { stage: string; database: string; site: string; generation: number; pin: Pin;
      candidate: string; schema: string; layout: string; binding: string } };
};

function need(value: unknown): asserts value {
  if (!value) throw Error('Stage transition unavailable');
}
async function one(db: StageClient, sql: string, values: unknown[]) {
  const result = await db.query(sql, values);
  need(result.rowCount === 1);
  return result.rows[0];
}

async function transaction<T>(host: Host, expected: PackageStamp, write: boolean,
  body: (db: StageClient, previous: Witness | null) => Promise<T>) {
  const { scope, revision } = expected;
  const signal = host.signal;
  need(scope.stage === 'test' && !signal.aborted);
  const db = await host.connect();
  let finishing = false;
  try {
    need((await db.query('BEGIN ISOLATION LEVEL READ COMMITTED')).command === 'BEGIN');
    await db.query("SET LOCAL search_path = pg_catalog, pg_temp");
    await db.query("SET LOCAL lock_timeout = '1s'");
    await db.query("SET LOCAL statement_timeout = '3s'");
    await db.query("SET LOCAL transaction_timeout = '8s'");
    await db.query('SET LOCAL synchronous_commit = on');
    const lock = write ? 'UPDATE' : 'SHARE';
    const row = await one(db, `SELECT h.stamp,h.witness,pg_current_xact_id()::text AS xid
      FROM package_trial.head h JOIN live.bridge b ON b.name=$2 AND b.stage='test'
      WHERE current_database()='wiblet_test' AND h.plugin=$1 AND h.revision=$3
      FOR ${lock} OF h FOR SHARE OF b`, [scope.id,scope.database,revision]);
    need((row.witness === null) === (expected.active === null) && same(row.stamp,expected) && typeof row.xid === 'string' && !signal.aborted);
    const result = await body(db,row.witness);
    await one(db,'SELECT 1 WHERE pg_current_xact_id()::text=$1',[row.xid]);
    need(host.signal === signal && !signal.aborted);
    finishing = true;
    const end = write ? 'COMMIT' : 'ROLLBACK';
    need((await db.query(end)).command === end);
    need(!signal.aborted);
    return result;
  } catch {
    if (!finishing) await db.query('ROLLBACK').catch(() => {});
    throw Error(finishing && write ? 'Reconcile stage transition' : 'Stage transition unavailable');
  } finally { db.release(true); }
}

async function readExchange(host: Host, decision: PackageDecision, anchor: Anchor) {
  let projection: Confirmed | undefined;
  let count = 0;
  const success = await host.exchange({ mode: 'read', async compare(data) {
    const { stage,job,receipt,installed } = data;
    need(data.ask.signature === anchor.ask && data.answer.signature === anchor.answer);
    projection = structuredClone({ stage,job,receipt,installed });
    return ++count === 1 && job.job === decision.receipt.job;
  } });
  need(success === true && count === 1 && projection);
  return projection;
}

export function changePackage(host: Host, input: PackageDecision) {
  return transition(host,input);
}

// An explicit, independent owner turn. Never inferred from an install or read.
// This authorizes a bounded Test intake, not the reader or any provider.
export function changeIntake(host: Host, input: IntakeApproval) {
  const approval = structuredClone(input);
  return transition(host,approval.decision,approval);
}

export function provisionIntake(host:Host,request:IntakeApproval,source:FirstIntake){
  const intake=structuredClone(request);
  need(intake.action==='open-submissions');
  const first={...source,website:structuredClone(source.website),key:Uint8Array.from(source.key)};
  return transition(host,intake.decision,intake,first).finally(()=>first.key.fill(0));
}

async function transition(host: Host, input: PackageDecision, intake?: IntakeApproval, first?:FirstIntake) {
  const decision = structuredClone(input);
  const { scope,revision,active,pin,action } = decision;
  const expected = { scope,revision,active };
  const selecting = action === 'switch' || action === 'rollback';
  return transaction(host,expected,true,async (db,previous) => {
    const held = structuredClone(await host.current());
    need(held && 'decision' in held && same(held.decision,decision));
    if(intake?.action==='open-submissions')need((intake.first!==undefined)===!!first);
    if (intake) need(selecting && same(held,intake) && (intake.action==='open-submissions' || intake.action==='close-submissions'));
    else need('witness' in held && (selecting ? !!held.witness : held.witness === null));
    need(same(decision,{ ...expected,pin,action,receipt:decision.receipt,...(selecting ? { release:decision.release } : {}) }));
    if (intake?.action==='close-submissions') {
      await one(db,`UPDATE form_receipts.intake SET closed=true
        WHERE plugin=$1 AND generation=$2 AND decision->'scope'=$3::jsonb
          AND decision=$4::jsonb AND candidate=$5 AND policy=$6 AND build=$7
          AND nonce=$8 AND expires=$9 AND NOT closed RETURNING generation`,
        [scope.id,intake.decision.release.generation,scope,decision,intake.candidate,intake.policy,
          intake.build,intake.once,intake.expires]);
      need(same(await host.current(),held));
      return expected;
    }
    const anchor = action === 'withdraw' ? null : structuredClone(await host.anchor());
    const history = await db.query('SELECT revision,turn FROM package_trial.changes WHERE plugin=$1 ORDER BY revision',[scope.id]);
    need(history.rows.length === revision);
    let turn: Turn | undefined;
    const model = stagePackages(scope,() => turn,() => undefined);
    let prior: PackageStamp = { scope,revision:0,active:null };
    let installed: Confirmed | undefined;
    for (const entry of history.rows) {
      const saved: Turn = entry.turn;
      turn = saved;
      prior = model.change(saved.decision);
      need(String(prior.revision) === String(entry.revision));
      if (saved.decision.action === 'install-off' && same(saved.decision.pin,pin)) installed = saved.confirmed;
    }
    need(same(prior,expected));
    turn = { decision };
    if (action !== 'withdraw') {
      const verified = action === 'install-off' ? await readExchange(host,decision,anchor!) : installed;
      need(verified);
      turn.confirmed = verified;
      turn.disk = await host.disk(structuredClone(pin));
    }
    const next = model.change(decision);
    if (anchor) await lockOff(db,expected,decision,anchor,action === 'install-off');
    if (intake) {
      const signed=structuredClone(host.plan()), r=signed.release;
      const { candidate,policy,build,once,expires }=intake;
      need(next.active && pin.id==='forms' && pin.version==='1.1.1' && pin.publisher==='wiblet-works' &&
        pin.digest==='3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01' &&
        signed.installation===scope.installation && signed.epoch===scope.epoch && policy===signed.policy &&
        r.site===scope.site && r.stage==='test' && r.database===scope.database && same(r.pin,pin) &&
        r.generation===next.active.release.generation && r.candidate===candidate &&
        createHash('sha256').update(signed.message).digest('hex')===next.active.release.bundle &&
        /^sha256:[a-f0-9]{64}$/.test(candidate) && /^[a-f0-9]{64}$/.test(build) &&
        /^[A-Za-z0-9_-]{24}$/.test(once) && Number.isSafeInteger(expires));
      if(first){
        need(anchor&&revision===1&&active===null&&history.rows[0].turn.decision.action==='install-off');
        const digest=(first.form==='question'?host.question(candidate):host.enquiry?.(candidate))?.digest;
        need(digest);
        const {message,grant}=firstIntent(intake,signed,anchor,first.website,first.form,digest,first.key);
        verifyFirst(intake,message,first.message,first.signature);
        await first.current();
        // One replacement only. The closed snapshot and grants remain
        // immutable. Move just the disabled pointer under the OFF head lock.
        const prior=intake.replaces;
        if(prior){
          await one(db,`UPDATE plugin_ops.current_release r
            SET generation=$3,candidate=$4,schema_digest=$6,layout=$7,binding=$8,
                high_water=floor(extract(epoch FROM clock_timestamp())*1000),enabled=true
            FROM package_trial.abandoned a, live.policy y
            WHERE current_database()='wiblet_test' AND r.stage='test' AND r.site=$1 AND r.database_id=$2
              AND r.plugin='forms' AND r.package=$5 AND NOT r.enabled
              AND r.generation=$12 AND r.generation<$3 AND r.candidate<>$4
              AND a.plugin=r.plugin AND a.generation=r.generation AND a.commitment=$13
              AND a.prior - 'enabled'=to_jsonb(r) - 'enabled'
              AND (SELECT count(*) FROM package_trial.first_intake WHERE plugin=r.plugin)=1
              AND NOT EXISTS(SELECT FROM form_receipts.intake WHERE plugin=r.plugin AND NOT closed)
              AND plugin_control.hold_layout(r.plugin,$7) AND y.number=$9 AND y.open->$10::text->>'to'='forms.send'
              AND floor(extract(epoch FROM clock_timestamp())*1000)
                BETWEEN greatest(r.high_water,$11::bigint-600000) AND $11::bigint-1
            RETURNING r.generation`,[scope.site,scope.database,r.generation,candidate,pin.digest,r.schema,r.layout,
              r.binding,policy,first.form,expires,prior.generation,prior.first]);
        }else await one(db,`INSERT INTO plugin_ops.current_release
          (plugin,site,stage,database_id,generation,candidate,package,schema_digest,layout,binding,high_water,enabled)
          SELECT 'forms',$1,'test',$2,$3,$4,$5,$6,$7,$8,floor(extract(epoch FROM clock_timestamp())*1000),true
          FROM live.policy y
          WHERE current_database()='wiblet_test' AND y.number=$9 AND plugin_control.hold_layout('forms',$7)
            AND y.open->$10::text->>'to'='forms.send'
            AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN $11::bigint-600000 AND $11::bigint-1
            AND NOT EXISTS(SELECT FROM form_receipts.intake WHERE plugin='forms')
          FOR SHARE OF y RETURNING generation`,
          [scope.site,scope.database,r.generation,candidate,pin.digest,r.schema,r.layout,r.binding,policy,first.form,expires]);
        await one(db,`INSERT INTO plugin_ops.grants(plugin,generation,authority,expires,enabled)
          VALUES ('forms',$1,$2,to_timestamp($3::bigint/1000.0),true) RETURNING generation`,[r.generation,grant,expires]);
        await one(db,`INSERT INTO package_trial.first_intake(plugin,generation,approval,signature)
          VALUES ('forms',$1,$2,$3) RETURNING generation`,[r.generation,first.message,first.signature]);
      }
      await one(db,`INSERT INTO form_receipts.intake(plugin,generation,decision,candidate,policy,build,nonce,expires)
        SELECT r.plugin,r.generation,$3,$4,$5,$6,$7,$8 FROM plugin_ops.current_release r
        JOIN live.policy y ON y.number=$5 AND (y.open->'question'->>'to'='forms.send'
          OR y.open->'enquiry'->>'to'='forms.send')

        WHERE plugin_control.hold_layout(r.plugin,r.layout) AND r.plugin=$1 AND r.generation=$2 AND r.enabled AND r.package=$9 AND r.candidate=$4
          AND r.binding=$10 AND r.site=$11 AND r.database_id=$12 AND r.stage='test'
          AND r.schema_digest=$13 AND r.layout=$14
          AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN greatest(y.wall,r.high_water)
            AND least(y.wall+y.fresh*1000,$8::bigint-1)
          AND NOT EXISTS(SELECT FROM form_receipts.intake WHERE plugin=$1 AND (generation>=$2 OR NOT closed))
        FOR SHARE OF r,y RETURNING generation`,
        [pin.id,r.generation,decision,candidate,policy,build,once,expires,pin.digest,r.binding,scope.site,
          scope.database,r.schema,r.layout]);
      need(anchor && same(await host.anchor(),anchor) && same(await host.disk(pin),turn.disk) &&
        same(host.plan(),signed) && same(await host.current(),held));
      await lockOff(db,expected,decision,anchor,false);
      if(first){
        await first.current();
        need(Date.now()<expires&&same(await host.current(),held));
      }
      return expected;
    }
    need('witness' in held);
    if(action==='withdraw'&&!active&&next.revision!==revision){
      await db.query(`UPDATE form_receipts.intake SET closed=true WHERE plugin=$1
        AND decision->'receipt'=$2::jsonb AND NOT closed`,[scope.id,decision.receipt]);
    }
    if (action==='withdraw' && active) {
      await db.query('UPDATE form_receipts.intake SET closed=true WHERE plugin=$1 AND generation=$2',
        [scope.id,active.release.generation]);
    }
    const witness = selecting ? held.witness : next.active ? previous : null;
    if (selecting) {
      need(witness && next.active);
      await verifyVisitor(db,next,witness,host);
    }
    if (next.revision !== revision) {
      await one(db,'INSERT INTO package_trial.changes(plugin,revision,turn,visitor) VALUES($1,$2,$3,$4)',
        [scope.id,next.revision,turn,held.witness?.receipt ?? null]);
      await one(db,'UPDATE package_trial.head SET revision=$3,stamp=$4,witness=$5 WHERE plugin=$1 AND revision=$2',
        [scope.id,revision,next.revision,next,witness]);
    }
    if (action !== 'withdraw') {
      need(anchor && same(await host.anchor(),anchor) && same(await host.disk(structuredClone(pin)),turn.disk));
      await lockOff(db,expected,decision,anchor,action === 'install-off');
    }
    need(same(await host.current(),held));
    if (selecting && witness) await verifyVisitor(db,next,witness,host);
    return next;
  });
}

// Only read-only trusted work, under the same shared row lock through rollback.
export async function withPackageLease<T>(host: Host, input: PackageStamp,
  read: () => Promise<T>) {
  const stamp = structuredClone(input);
  return transaction(host,stamp,false,async (db,witness) => {
    const active = stamp.active;
    need(active && witness);
    const anchor = structuredClone(await host.anchor());
    const check = async () => {
      need(same(await host.anchor(),anchor));
      await lockOff(db,stamp,active,anchor,false);
      need(same(await host.current(),{stamp,witness}));
      need(same(await host.disk(structuredClone(active.pin)),{...active.pin,state:'off'}));
      await verifyVisitor(db,stamp,witness,host);
    };
    await check();
    const result = await read();
    await check();
    return result;
  });
}

// Resolve a committed Test receipt. No answers or attempt keys leave PostgreSQL.
// Resolve the declared form from the independently verified build.
async function verifyVisitor(db: StageClient, stamp: PackageStamp, w: Witness, host: Host) {
  const { scope,active } = stamp;
  const { receipt,ref,number,digest,candidate,schema,layout,policy,bindingHash,authorityHash } = w;
  need(active && scope.id === 'forms' && scope.publisher === 'wiblet-works');
  const { pin,release } = active;
  need((pin.version === '1.1.1' && pin.digest === '3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01') ||
    (pin.version === '1.1.0' && pin.digest === 'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341'));
  const form=w.form ?? 'question';
  need((form==='question' || form==='enquiry') &&
    same(w,{...(w.form===undefined?{}:{form}),receipt,ref,number,digest,candidate,schema,layout,policy,bindingHash,authorityHash}) &&
    /^sha256:[a-f0-9]{64}$/.test(candidate) && (form==='question'?host.question(candidate):host.enquiry?.(candidate))?.digest === digest &&
    Number.isSafeInteger(policy) && policy > 0 && /^[1-9][0-9]{0,18}$/.test(number));
  const signed = host.plan();
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const { binding } = signed.release;
  need(signed.installation === scope.installation && signed.epoch === scope.epoch && signed.policy === policy &&
    hash(signed.message) === release.bundle && hash(binding) === bindingHash &&
    same(signed.release,{ stage:'test',database:scope.database,site:scope.site,generation:release.generation,
      pin,candidate,schema,layout,binding }));
  await one(db,`SELECT 1 WHERE plugin_control.hold_witness(
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [scope.site,scope.database,release.generation,candidate,pin.digest,layout,schema,policy,number,receipt,ref,digest,bindingHash,authorityHash,release.bundle,active.receipt,scope,form]);
}

// The SDK read uses its own short transaction. Lock the exact observed rows
// again on this Keeper connection. The original dispatch must be fresh at
// installation. Subsequent approvals never renew or redispatch that job.
async function lockOff(db: StageClient, stamp: PackageStamp, copy: Pick<PackageDecision,'pin'|'receipt'>,
  anchor: Anchor, installing: boolean) {
  const { scope } = stamp, { pin,receipt } = copy;
  need(Number.isSafeInteger(anchor.inventory) && anchor.inventory >= receipt.generation &&
    (!installing || anchor.inventory === receipt.generation));
  await one(db,`SELECT 1 FROM plugin_off.stage s
    JOIN plugin_off.job j ON j.job=$1 AND j.epoch=s.epoch AND j.owner_id=s.owner_id
    JOIN plugin_off.receipt r ON r.job=j.job AND r.request=j.request AND r.generation=j.generation+1
    JOIN plugin_off.package p ON p.job=r.job AND p.id=$2 AND p.version=$3
    JOIN plugin_off.install_exchange x ON x.job=j.job AND x.claim_id IS NOT NULL
    JOIN plugin_off.install_decision d ON d.job=j.job AND NOT d.withdrawn
    JOIN plugin_off.owner_event e ON e.job=j.job AND e.action='install-off' AND e.proof=d.signature
    WHERE s.singleton AND s.active AND s.stage='test' AND s.db_name=current_database()
      AND s.database_id=$4 AND s.site=$5 AND s.epoch=$6 AND s.owner_id=$7 AND s.owner_spki=$8
      AND j.state='spent' AND r.request=$9 AND r.proof=$10 AND r.packages=1 AND r.generation=$11
      AND p.record->>'digest'=$12 AND p.record->>'publisher'=$13 AND p.record->>'sourcePin'=$14
      AND p.record->>'state'='off' AND s.generation=$15 AND d.fingerprint=$16
      AND x.ask_signature=$17 AND x.answer_signature=$18
      AND (NOT $19::boolean OR d.expires>extract(epoch FROM clock_timestamp()))
    FOR SHARE OF s,j,r,p,x,d,e`,
    [receipt.job,pin.id,pin.version,scope.database,scope.site,scope.epoch,scope.owner,
      Buffer.from(scope.ownerSpki,'base64url'),receipt.request,receipt.proof,receipt.generation,
      pin.digest,pin.publisher,receipt.sourcePin,anchor.inventory,anchor.fingerprint,anchor.ask,anchor.answer,installing]);
}
