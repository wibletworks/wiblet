// Operator only. Neither HTTP nor a client may supply a signer, a database or a witness.
import {isDeepStrictEqual as same} from 'node:util';
import {createHash} from 'node:crypto';
import {guardedVisitor} from '../../bridge/src/claimed-visitor.ts';
import {heldPlan} from '../../bridge/src/keeper-off.ts';
import type {testOwnerSigner} from './test-owner-signer.ts';
import type {beginOff} from './test-off-supervisor.ts';
import type {IntakeApproval,StageClient,Witness} from '../../../internal/plugin/stage-host.mts';
import type {PackageDecision,PackageStamp} from '../../../internal/plugin/stage-transition.mts';

type Lease=Awaited<ReturnType<Awaited<ReturnType<ReturnType<typeof testOwnerSigner>['challenge']>>['enroll']>>;
type Bound=Awaited<ReturnType<Lease['bind']>>;
type Delivered=Awaited<ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof beginOff>>['record']>>['deliver']>>;
type Args=Parameters<Delivered['startOwnerHttps']>;
type Ports=Omit<Args[1]['keeper'],'current'>;
type Opening=Omit<Parameters<Delivered['prepareIntake']>[0],'keeper'>;
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
function need(ok:unknown):asserts ok{if(!ok)throw Error('Private Test startup refused');}

// A new empty head conveys no package rights. Never upsert, restore, replace
// or infer an active selection from this record. Reconcile uncertain commits.
async function emptyHead(db:StageClient,d:PackageDecision,physical:string,fingerprint:string,
    current:()=>Promise<void>){
  let committing=false;
  try{
    await db.query('BEGIN');
    await db.query('SET LOCAL search_path=pg_catalog,pg_temp');
    await db.query("SET LOCAL lock_timeout='1s'");
    await db.query("SET LOCAL transaction_timeout='6s'");
    await db.query('SET LOCAL synchronous_commit=on');
    await current();
    const {scope,pin,receipt}=d;
    const saved=await db.query(`INSERT INTO package_trial.head(plugin,revision,stamp)
      SELECT 'forms',0,$1::jsonb FROM plugin_off.job j
        JOIN plugin_off.receipt r USING(job,request)
        JOIN plugin_off.package p ON p.job=j.job
        JOIN plugin_off.install_exchange x ON x.job=j.job AND x.claim_id IS NOT NULL
        JOIN plugin_off.install_decision a ON a.job=j.job AND NOT a.withdrawn
        JOIN plugin_off.owner_event e ON e.job=j.job AND e.action='install-off' AND e.proof=a.signature
        JOIN plugin_off.stage s ON s.singleton AND s.active AND s.owner_id=j.owner_id AND s.epoch=j.epoch
      WHERE current_database()='wiblet_test' AND inet_server_addr() IS NULL AND current_user=session_user
        AND current_setting('listen_addresses')='' AND NOT pg_is_in_recovery()
        AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
        AND plugin_off.target($2,$3,$4) AND s.stage='test' AND s.database_id=$2 AND s.epoch=$3
        AND s.site=$5 AND s.owner_id=$6 AND s.owner_spki=$7 AND s.generation=r.generation
        AND j.job=$8 AND j.request=$9 AND j.state='spent' AND r.proof=$10 AND r.generation=$11
        AND r.packages=1 AND r.generation=j.generation+1 AND p.id='forms' AND p.version=$12
        AND p.record->>'state'='off' AND p.record->>'sourcePin'=$13 AND p.record->>'digest'=$14
        AND p.record->>'publisher'=$15 AND a.fingerprint=$16 AND a.expires>extract(epoch FROM clock_timestamp())
        AND x.ask_signature IS NOT NULL AND x.answer_signature IS NOT NULL
        FOR SHARE OF j,r,p,x,a,e,s RETURNING revision`,
      [{scope,revision:0,active:null},scope.database,scope.epoch,physical,scope.site,scope.owner,
       Buffer.from(scope.ownerSpki,'base64url'),receipt.job,receipt.request,receipt.proof,receipt.generation,
       pin.version,receipt.sourcePin,pin.digest,pin.publisher,fingerprint]);
    need(saved.rowCount===1);
    await current();
    committing=true;
    need((await db.query('COMMIT')).command==='COMMIT');
  }catch(e){
    if(!committing)await db.query('ROLLBACK').catch(()=>{});
    throw e;
  }finally{db.release(true);}
}

// A receipt ID only locates evidence. The ordinary stage transition rechecks
// the committed visitor transaction and all release rows under lock.
async function submitted(ports:Ports,id:string,form:'question'|'enquiry',intake:IntakeApproval):Promise<Witness>{
  need(intake.action==='open-submissions'&&intake.expires>Date.now());
  need(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id));
  const {release:r,policy}=ports.plan();
  const digest=(form==='question'?ports.question(r.candidate):ports.enquiry?.(r.candidate))?.digest;
  need(digest);
  const db=await ports.connect();
  try{
    const read=await db.query(`SELECT f.ref,f.entry::text AS number,
        encode(sha256(convert_to(g.authority,'UTF8')),'hex') AS "authorityHash"
      FROM notice_trial.forms_received f
      JOIN form_receipts.pending q ON q.ref=f.ref AND q.receipt=f.receipt AND q.xmin=f.xmin
      JOIN live.attempts a ON a.receipt=q.receipt AND a.xmin=q.xmin AND a.form=f.form
      JOIN plugin_ops.journal j ON j.receipt=q.receipt AND j.visitor_receipt=q.receipt
        AND j.xmin=q.xmin AND j.actor='visitor' AND j.plugin='forms' AND j.ref=q.ref
      JOIN plugin_ops.grants g ON g.plugin=j.plugin AND g.authority=j.authority AND g.generation=j.generation
      JOIN form_receipts.intake i ON i.generation=j.generation AND i.plugin=j.plugin AND i.candidate=j.candidate
        AND NOT i.closed AND i.policy=$8 AND i.decision=$9::jsonb AND i.expires=$10 AND i.build=$11 AND i.nonce=$12
        AND i.expires>floor(extract(epoch FROM clock_timestamp())*1000)
      WHERE current_database()='wiblet_test' AND f.receipt=$1 AND f.form=$2 AND f.status='off' AND f.job IS NULL
        AND f.activation=$3 AND f.release=$4 AND f.definition=$5 AND j.binding=$6 AND f.consumer=$7
        AND q.state='pending' AND g.enabled AND g.expires>clock_timestamp()`,
      [id,form,r.generation,r.candidate,digest,r.binding,r.pin.digest,
       intake.policy,intake.decision,intake.expires,intake.build,intake.once]);
    need(read.rowCount===1);
    return {...read.rows[0],form,receipt:id,digest,candidate:r.candidate,schema:r.schema,
      layout:r.layout,policy,bindingHash:hash(r.binding)};
  }finally{db.release(true);}
}

export async function firstOwner(bound:Bound,delivered:Delivered,ports:Ports,
    installation:Args[0],issuer:Args[1]['issuer'],tls:Args[2],seo?:Args[1]['seo']){
  const held=heldPlan(bound.supervisor),r=held.plan.review;
  const {pin,installation:id,site,database,epoch,owner,ownerSpki}=r;
  const scope={installation:id,site,stage:'test' as const,database,epoch,owner,ownerSpki,
    publisher:pin.publisher,id:pin.id};
  const receipt=structuredClone(delivered.receipt);
  need(installation.installationId===id&&receipt.request===r.request&&receipt.sourcePin===r.sourcePin&&
    receipt.generation===r.generation);
  const off:PackageDecision={scope,pin,receipt,revision:0,active:null,action:'install-off'};
  const signal=AbortSignal.any([ports.signal,bound.supervisor.signal]);
  const check=async()=>{signal.throwIfAborted();await held.current();signal.throwIfAborted();};
  need(typeof delivered.prepareIntake==='function');
  await check();
  const prompt=await bound.review(off);
  return {message:prompt.message,async approve(proof:Buffer){
    need(same(await prompt.approve(proof),off));
    const opening=async()=>{await check();need(same(await bound.currentApproval(),off));};
    await opening();
    let witness:Witness|undefined,selected:PackageStamp|undefined,intake:IntakeApproval|undefined;
    let releasePorts=ports;
    let layout:Parameters<typeof guardedVisitor>[1]|undefined,preparing=false;
    let meter:Awaited<ReturnType<Delivered['prepareLayout']>>['measure']|undefined;
    type Writer=Awaited<ReturnType<Delivered['prepareIntake']>>['writer'];
    let writer:Writer|undefined;
    let withdrawal:PackageDecision|undefined;
    let opened:'question'|'enquiry'|undefined;
    const keeper:Args[1]['keeper']={signal,connect:()=>ports.connect(),plan:()=>releasePorts.plan(),
      question:c=>releasePorts.question(c),enquiry:c=>{need(releasePorts.enquiry);return releasePorts.enquiry(c);},
      async current(){
        await check();
        const command=await bound.currentApproval();
        if(withdrawal){
          need(same(command,withdrawal));
          return {decision:structuredClone(withdrawal),witness:null};
        }
        if(!intake){need(same(command,off));return {decision:structuredClone(off),witness:null};}
        if(!witness){need(same(command,intake));return structuredClone(intake);}
        need(same(command,intake.decision)&&intake.expires>Date.now());
        return structuredClone(selected?{stamp:selected,witness}:{decision:intake.decision,witness});
      }};
    await emptyHead(await ports.connect(),off,held.plan.systems.test,held.fingerprint,opening);
    const settings=installation.bridges?{...installation,bridges:{...installation.bridges,
      testConfirmation:{number:r.policy,signal,current:check}}}:installation;
    type Approved=Awaited<ReturnType<Awaited<ReturnType<Delivered['reviewReader']>>['approve']>>;
    let activeReader:Approved|undefined,reviewing=false;
    let readerStop=new AbortController();
    async function revokeReader(){
      readerStop.abort();
      const grant=activeReader;
      activeReader=undefined;
      await grant?.revoke();
    }
    const reader:NonNullable<Args[1]['readers']['reader']>={
      async offer(value,subject){return activeReader?.reader.offer?.(value,subject);},
      async hold(value,subject,query,use){
        const grant=activeReader;
        need(grant);
        return grant.reader.hold(value,subject,query,use);
      }
    };
    const start=()=>delivered.startOwnerHttps(settings,{keeper,issuer,...(seo?{seo}:{}),readers:{reader},async selected(value){
      await check();
      if(!selected||!witness)return;
      need(await value('SELECT installation.hold_private_test($1,$2)',[site,owner])==='t');
      return structuredClone(selected);
    }},tls);
    let app=await start();
    try{
      need(same(await app.record(off),{scope,revision:1,active:null}));
      await opening();
      return {get app(){
        const instance=app;
        return {origin:instance.origin,https:instance.https,signal:instance.signal,async stop(){try{if(app===instance)await revokeReader();}finally{await instance.stop();}},
          async startVisitor(link:string,visitors:string,vault:Parameters<Writer>[0],ports:Parameters<Writer>[1]){
            const grant=intake,form=opened,prepared=layout;
            const measure=meter,obtain=writer;
            need(obtain&&measure&&grant&&form&&prepared&&grant.action==='open-submissions');
            const current=async()=>{
              await check();
              need(app===instance&&!instance.signal.aborted&&!withdrawal&&grant===intake&&opened===form&&
                grant.expires>Date.now()&&prepared.layout===releasePorts.plan().release.layout);
            };
            await current();
            writer=undefined;
            const input=await obtain(vault,ports,prepared,instance.signal);
            await current();
            return instance.startVisitor(link,visitors,guardedVisitor(input,prepared,current,client=>measure(client,grant.expires)));
          }};
      },
      async reviewReader(location:Parameters<Delivered['reviewReader']>[1],expires:number){
        need(selected?.active&&witness&&!withdrawal&&!reviewing&&!activeReader&&intake&&expires<=intake.expires);
        reviewing=true;
        readerStop=new AbortController();
        const instance=app;
        const lifetime=AbortSignal.any([instance.signal,readerStop.signal]);
        try{
          const request=await delivered.reviewReader(keeper,location,expires,lifetime);
          return {message:request.message,cancel(){request.cancel();reviewing=false;},async approve(signature:Buffer){
            const grant=await request.approve(signature);
            if(lifetime.aborted||withdrawal||app!==instance){await grant.revoke();throw Error('Test reader expired');}
            activeReader=grant;
          }};
        }catch(error){reviewing=false;throw error;}
      },
      revokeReader,
      async prepareLayout(input:Pick<Opening,'signed'|'form'>){
        await opening();
        need(!intake&&!withdrawal&&!preparing);
        preparing=true;
        const {result:prepared,measure}=await delivered.prepareLayout({keeper,signed:input.signed,form:input.form});
        need(prepared.layout===ports.plan().release.layout);
        layout=structuredClone(prepared);
        meter=measure;
        return prepared;
      },
      async reviewWithdraw(){
        await check();
        need(!withdrawal&&(!witness||selected));
        const decision:PackageDecision={...off,action:'withdraw',revision:selected?.revision??1,active:selected?.active??null};
        const request=await bound.review(decision);
        return {message:request.message,async approve(signature:Buffer){
          need(!withdrawal&&same(await request.approve(signature),decision));
          withdrawal=decision;
          try{
            await revokeReader();
            const result=await app.record(decision);
            need(same(result,{scope,revision:decision.revision+1,active:null}));
            return result;
          }finally{await app.stop();}
        }};
      },
      async reviewClose(){
        need(!withdrawal&&!witness&&opened&&intake?.action==='open-submissions');
        const prior=intake;
        const close:IntakeApproval={...prior,action:'close-submissions'};
        const request=await bound.review(close);
        return {message:request.message,async approve(signature:Buffer){
          need(!withdrawal&&!witness&&intake===prior&&same(await request.approve(signature),close));
          intake=close;
          const result=await app.intake(close);
          need(same(result,{scope,revision:1,active:null}));
          opened=undefined;
          return {generation:prior.decision.release.generation,first:prior.first!};
        }};
      },
      async reviewIntake(input:Opening,replacement?:Ports){
        await check();
        const prior=intake;
        need(!withdrawal&&!witness&&!opened&&(!prior||prior.action==='close-submissions'&&!prior.replaces&&prior.first));
        if(prior){
          need(same(await bound.currentApproval(),prior)&&replacement&&replacement.signal===ports.signal);
          releasePorts=replacement;
        }else{need(!replacement);await opening();}
        const {form}=input;
        const first=await delivered.prepareIntake({...input,keeper});
        const candidate=structuredClone(first.command),d=candidate.decision,plan=releasePorts.plan();
        need(layout&&plan.release.layout===layout.layout&&intake===prior&&candidate.action==='open-submissions'&&same(d,{...off,revision:1,action:'switch',
          release:{generation:plan.release.generation,bundle:hash(plan.message)}}));
        const request=await bound.review(candidate);
        const reviewedPorts=releasePorts;
        need(candidate.first===hash(first.details));
        return {details:first.details,message:request.message,async approve(signature:Buffer){
          need(!withdrawal&&intake===prior&&reviewedPorts===releasePorts&&same(await request.approve(signature),candidate));
          intake=candidate;
          const result=await first.record();
          need(result.status==='intake-open'&&!result.active);
          if(prior){
            // A visitor process is single-use. Replace both listeners before
            // making the new generation available to the operator.
            await app.stop();
            await check();
            app=await start();
          }
          writer=first.writer;
          opened=form;
          return result;
        }};
      },async reviewSwitch(receiptId:string){
        need(!withdrawal&&intake&&opened&&!selected&&!witness&&same(await bound.currentApproval(),intake));
        const original=intake,form=opened,d=original.decision,evidence=await submitted(releasePorts,receiptId,form,original);
        const review=await bound.review(d);
        return {message:review.message,receiptId,async approve(signature:Buffer){
          need(!selected&&!witness&&same(await bound.currentApproval(),original)&&
            same(evidence,await submitted(releasePorts,receiptId,form,original)));
          need(same(await review.approve(signature),d));
          witness=evidence;
          const result=await app.record(d);
          need(same(result,{scope,revision:2,active:{pin,receipt,release:d.release}}));
          selected=structuredClone(result);
          return app.resumeEvidence();
        }};
      }};
    }catch(error){await app.stop();throw error;}
  }};
}
