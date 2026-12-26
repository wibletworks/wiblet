// Private management supervisor only. No private signing key, arbitrary signing
// callback, request-supplied session, pool, pairing or untrusted transport.
import {createHash,createPublicKey,randomUUID,verify,type KeyObject} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as same} from 'node:util';
import type {Pool,PoolClient} from 'pg';
import {resumeReview,checkHistory,resumeStage,type ResumePorts} from './test-owner-resume.ts';
import {startResumed} from './test-owner-https.ts';
import {ordinarySigner,type OrdinaryPairing} from './ordinary-signer.ts';
import {strictIdentity} from './strict-identity.ts';
import {consumeAuthenticator} from './authenticator.ts';
import {PEOPLE_TURN} from './database.ts';
import type {Session} from './identity.ts';
import {heldPlan,testPlanMessage,type TestPlan,type Supervisor} from '../../bridge/src/keeper-off.ts';
import type {PackageDecision} from '../../../internal/plugin/stage-transition.mts';
import type {IntakeApproval} from '../../../internal/plugin/stage-host.mts';

type Scope={installation:string;site:string;stage:'test';management:string};
type Binding=Scope & {actor:string;sessionHash:string;epoch:string;lease:string;spki:string;expires:number};
type Setup={writer:Pool;identity:Pool;origin:string;secret:string;scope:Scope;operatorFingerprint:string};
type Pairing=Pick<Supervisor,'current'|'signal'>;
type Command=PackageDecision|IntakeApproval;
// The existing open-submissions decision can include the initial release.
// Keep its proof private and tied to this exact, live supervisor.
const opening=new WeakMap<Supervisor,{message:string;signature:string}>();
export function firstProof(supervisor:Supervisor){
  supervisor.signal.throwIfAborted();
  const proof=opening.get(supervisor);
  need(proof);
  return {...proof};
}
const digest=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');
function need(v:unknown):asserts v {if(!v)throw Error('Test owner approval unavailable');}
function verified(key:KeyObject,bytes:Buffer,signature:Buffer){
  need(Buffer.isBuffer(signature)&&signature.length===64&&verify(null,bytes,key,signature));
}
export function oneProof(key:KeyObject,message:Buffer,deadline:number){
  const original=Buffer.from(message);
  let spent=false;
  return (proof:Buffer)=>{
    need(!spent&&Date.now()<deadline);spent=true;
    const signature=Buffer.from(proof);
    verified(key,original,signature);
    return signature;
  };
}
export function operatorKey(spki:string,confirmedFingerprint:string){
  need(typeof spki==='string'&&spki.length===59);
  const der=Buffer.from(spki,'base64url');
  const key=createPublicKey({key:der,type:'spki',format:'der'});
  need(key.asymmetricKeyType==='ed25519'&&key.export({type:'spki',format:'der'}).toString('base64url')===spki&&
    digest(der)===confirmedFingerprint);
  return key;
}
export function enrollmentMessage(b:Binding,deadline:number){
  need(b.stage==='test'&&b.installation&&b.site&&b.actor&&b.lease&&/^[1-9][0-9]*:[1-9][0-9]*$/.test(b.epoch));
  return Buffer.from(JSON.stringify(['wiblet-owner-enrol/v1',b.installation,b.site,b.stage,b.management,
    b.actor,b.sessionHash,b.epoch,b.lease,b.spki,b.expires,deadline]));
}
export function matchPlan(b:Binding,plan:TestPlan){
  const r=plan.review;
  need(b.stage==='test'&&r.site===b.site&&r.installation===b.installation&&r.owner===b.actor&&
    r.ownerSpki===b.spki&&r.admin!==b.spki&&r.bridge!==b.spki&&
    plan.systems.management===b.management&&r.expires*1000<=b.expires);
  return testPlanMessage(plan);
}
export function decisionMessage(plan:TestPlan,lease:string,command:Command,deadline:number){
  const r=plan.review, intake='decision' in command, d=intake?command.decision:command;
  need((intake?(command.action==='open-submissions'||command.action==='close-submissions')&&d.action==='switch':
    d.action==='install-off'||d.action==='switch'||d.action==='withdraw')&&same(d.pin,r.pin)&&
    same(d.scope,{installation:r.installation,site:r.site,stage:'test',database:r.database,epoch:r.epoch,
      owner:r.owner,ownerSpki:r.ownerSpki,publisher:r.pin.publisher,id:r.pin.id})&&
    d.receipt.request===r.request&&d.receipt.generation===r.generation&&d.receipt.sourcePin===r.sourcePin);
  return Buffer.from(JSON.stringify(['wiblet-owner-decision/v1',lease,digest(testPlanMessage(plan)),
    command.action,deadline,command]));
}

// The signed command always names the real action. Purpose slots retain
// both attempts without allowing a second decision for the same step.
export function decisionSlot(installed:PackageDecision|undefined,intake:IntakeApproval|undefined,command:Command){
  if(command.action==='install-off'){
    need(!installed&&!intake);
    return command.action;
  }
  const decision='decision' in command?command.decision:command;
  need(installed&&same(installed.receipt,decision.receipt)&&same(installed.scope,decision.scope)&&
    same(installed.pin,decision.pin));
  if(command.action==='withdraw')return 'withdraw';
  if(command.action==='close-submissions'){
    need(intake?.action==='open-submissions'&&same({...intake,action:'close-submissions'},command));
    return intake.replaces?'retry-close':'close-submissions';
  }
  if(command.action==='open-submissions'){
    if(!intake){need(!command.replaces);return 'open-submissions';}
    need(intake.action==='close-submissions'&&!intake.replaces&&intake.first&&command.first&&
      command.first!==intake.first&&command.candidate!==intake.candidate&&
      command.decision.release.generation>intake.decision.release.generation&&
      same(command.replaces,{generation:intake.decision.release.generation,first:intake.first}));
    return 'retry-open';
  }
  need(command.action==='switch'&&intake?.action==='open-submissions'&&same(intake.decision,command));
  return intake.replaces?'retry-switch':'switch';
}

const resumes=new WeakMap<object,{review:ReturnType<typeof resumeReview>;stage:ReturnType<typeof resumeStage>;
  controller:AbortController;signal:AbortSignal;secret:string}>();
// No serializable ticket or operator-supplied HTTP handler.
export function takeResume(ticket:object){
  const state=resumes.get(ticket);
  need(state&&resumes.delete(ticket));
  state.signal.throwIfAborted();
  return state;
}

export function testOwnerSigner(input:Setup){
  const {writer,identity,secret,origin,operatorFingerprint}=input;
  const {installation:id,site,stage,management}=input.scope;
  const scope={installation:id,site,stage,management};
  need(scope.stage==='test'&&/^[1-9][0-9]{18}$/.test(scope.management));
  let auth:ReturnType<typeof strictIdentity>|undefined;
  const controllers=new Map<string,AbortController>();
  async function login(headers:Headers){
    const h=new Headers(headers);
    need(!h.has('authorization')&&h.get('origin')===origin);
    auth??=strictIdentity(identity,origin,secret);
    const session=await auth.current(h);
    need(session?.actor&&session.id);
    return session;
  }
  async function installation(db:PoolClient){
    const target=await db.query(`SELECT current_database() AS db,pg_postmaster_start_time() AS started
      FROM installation.installation i WHERE i.single AND i.id::text=$1 AND installation.site()=$2
      AND (pg_control_system()).system_identifier::text=$3 AND current_user='postgres'
      AND session_user=current_user AND inet_server_addr() IS NULL AND current_setting('listen_addresses')=''
      AND NOT pg_is_in_recovery()`,[scope.installation,scope.site,scope.management]);
    const login=await identity.query(`SELECT current_database() AS db,pg_postmaster_start_time() AS started
      WHERE session_user='wiblet_identity' AND current_user=session_user AND current_schema()='identity'
      AND inet_server_addr() IS NULL`);
    need(target.rowCount===1&&login.rowCount===1&&same(target.rows,login.rows));
  }
  async function transaction<T>(session:Session,expected:string|undefined,write:boolean,
      use:(db:PoolClient,epoch:string)=>Promise<T>){
    const db=await writer.connect();
    try{
      await db.query("BEGIN; SET LOCAL search_path=pg_catalog; SET LOCAL lock_timeout='2s'; SET LOCAL transaction_timeout='6s'");
      await installation(db);
      if(write)await db.query(PEOPLE_TURN);
      const check=async()=>{
        const result=await db.query(`SELECT drafts.hold_credential_owner($1,$2) AS epoch
          WHERE identity.hold_agent_session($3,$2) IS TRUE
          AND NOT EXISTS(SELECT FROM drafts.delegations WHERE actor=$2)
          AND EXISTS(SELECT FROM releases.destinations WHERE site=$1 AND id='test')
          AND installation.knows_of($1,'test',$2) IS TRUE`,[scope.site,session.actor,session.id]);
        const epoch:string=result.rows[0]?.epoch;
        need(epoch&&/^[1-9][0-9]*:[1-9][0-9]*$/.test(epoch)&&(!expected||expected===epoch));
        return epoch;
      };
      const epoch=await check(), answer=await use(db,epoch);
      need(await check()===epoch);
      need((await db.query('COMMIT')).command==='COMMIT');
      return answer;
    }finally{db.release(true);}
  }
  return {
    async migrate(){
      const db=await writer.connect();
      try{await installation(db);await db.query(readFileSync(new URL('./test-owner-signer.sql',import.meta.url),'utf8'));}
      finally{db.release(true);}
    },
    async migrateResume(){
      const db=await writer.connect();
      try{await installation(db);await db.query(readFileSync(new URL('./test-owner-resume.sql',import.meta.url),'utf8'));}
      finally{db.release(true);}
    },
    async revoke(headers:Headers,lease:string){
      const session=await login(headers);
      need(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(lease));
      await transaction(session,undefined,true,async db=>{
        need((await db.query(`UPDATE installation.test_owner_signers SET stopped=clock_timestamp(),stopped_by=$2
          WHERE lease=$1 AND installation=$3 AND site=$4 AND stage='test' AND stopped IS NULL`,
          [lease,session.actor,scope.installation,scope.site])).rowCount===1);
      });
      controllers.get(lease)?.abort();
    },
    async challenge(headers:Headers,spki:string){
      const key=operatorKey(spki,operatorFingerprint), session=await login(headers);
      const b=await transaction(session,undefined,true,async(_,epoch)=>({...scope,actor:session.actor,
        sessionHash:digest(session.id),epoch,lease:randomUUID(),spki,expires:Date.now()+600_000}));
      const deadline=Date.now()+90_000, message=enrollmentMessage(b,deadline);
      const consume=oneProof(key,message,deadline);
      return {message:Buffer.from(message),async enroll(h:Headers,code:string,proof:Buffer){
        const signature=consume(proof);
        const now=await login(h);
        need(session.id===now.id&&session.actor===now.actor);
        need(await consumeAuthenticator(identity,secret,session.actor,code));
        await transaction(session,b.epoch,true,async db=>{
          need(Date.now()<deadline&&(await db.query(`INSERT INTO installation.test_owner_signers
            (lease,installation,site,stage,actor,session_hash,epoch,spki,challenge,proof,expires)
            SELECT $1,$2,$3,'test',$4,$5,$6,$7,$8,$9,to_timestamp($10::double precision/1000)
            WHERE clock_timestamp()<to_timestamp($11::double precision/1000)`,
            [b.lease,b.installation,b.site,b.actor,b.sessionHash,b.epoch,b.spki,message.toString(),signature,b.expires,deadline])).rowCount===1);
        });
        return leaseFor(b,session,key);
      }};
    },
  };

  function leaseFor(b:Binding,session:Session,key:KeyObject){
    const lost=new AbortController();
    const expiry=AbortSignal.timeout(Math.max(0,b.expires-Date.now()));
    const signal=AbortSignal.any([lost.signal,expiry]);
    controllers.set(b.lease,lost);
    signal.addEventListener('abort',()=>controllers.delete(b.lease),{once:true});
    async function active(db:PoolClient){
      signal.throwIfAborted();
      need(Date.now()<b.expires&&(await db.query(`SELECT 1 FROM installation.test_owner_signers
        WHERE lease=$1 AND installation=$2 AND site=$3 AND stage='test' AND actor=$4 AND session_hash=$5
          AND epoch=$6 AND spki=$7 AND stopped IS NULL AND expires>clock_timestamp() FOR SHARE`,
        [b.lease,b.installation,b.site,b.actor,b.sessionHash,b.epoch,b.spki])).rowCount===1);
    }
    async function save(purpose:string,message:Buffer,proof:Buffer,deadline:number){
      verified(key,message,proof);
      await transaction(session,b.epoch,true,async db=>{
        await active(db);
        need((await db.query(`INSERT INTO installation.test_owner_decisions(lease,purpose,message,proof)
          SELECT $1,$2,$3,$4 WHERE clock_timestamp()<to_timestamp($5::double precision/1000)`,
          [b.lease,purpose,message.toString(),proof,deadline])).rowCount===1);
      });
    }
    return {lease:b.lease,session:{...session},epoch:b.epoch,close:()=>lost.abort(),
      // Plugins other than Forms. Their approvals share no table, slot or message with the ones here.
      ordinary:(pairing:OrdinaryPairing)=>ordinarySigner({...b,key,session:{...session},signal,lose:()=>lost.abort(),
        hold:(write,use)=>transaction(session,b.epoch,write,async db=>{
          await active(db);
          const answer=await use(db);
          await active(db);
          return answer;
        })},pairing),
      async resume(input:Parameters<typeof resumeReview>[1],client:Parameters<typeof resumeReview>[2],ports:ResumePorts){
        const deadline=Math.min(Date.now()+60_000,b.expires-480_000);
        const review=resumeReview(b,input,client,deadline);
        const stop=new AbortController(),keeper=ports.keeper.signal;
        const live=AbortSignal.any([signal,stop.signal,keeper]);
        async function history(db:PoolClient){
          live.throwIfAborted();
          need(ports.keeper.signal===keeper);
          await active(db);
          const rows=await db.query(`SELECT s.lease,p.proof AS plan,d.message AS decision,d.proof
            FROM installation.test_owner_signers s
            JOIN installation.test_owner_decisions p ON p.lease=s.lease AND p.purpose='plan'
            JOIN installation.test_owner_decisions d ON d.lease=s.lease AND d.purpose IN ('switch','retry-switch')
              AND (d.message::jsonb->5->'release')=$7::jsonb
            WHERE s.installation=$1 AND s.site=$2 AND s.actor=$3 AND s.epoch=$4 AND s.stage='test'
            AND s.spki=$5 AND s.stopped IS NULL AND p.message=$6
            AND p.approved<s.expires AND d.approved<s.expires FOR SHARE OF s,p,d`,
            [b.installation,b.site,b.actor,b.epoch,review.retained.plan.review.ownerSpki,review.original.toString(),review.retained.stamp.active!.release]);
          need(rows.rowCount===1);
          checkHistory(review,rows.rows[0]);
          return rows.rows[0].lease;
        }
        const stage=resumeStage(review,ports,live,async()=>{
          try{await transaction(session,b.epoch,false,history);}
          catch(error){stop.abort();throw error;}
        });
        await stage.verify();
        const consume=oneProof(key,review.message,deadline);
        return {message:Buffer.from(review.message),async approve(proof:Buffer){
          const signature=consume(proof);
          await stage.verify();
          await transaction(session,b.epoch,true,async db=>{
            const original=await history(db);
            need((await db.query(`INSERT INTO installation.test_owner_resumes(lease,original,message,proof)
              SELECT $1,$2,$3,$4 WHERE clock_timestamp()<to_timestamp($5::double precision/1000)`,
              [b.lease,original,review.message.toString(),signature,deadline])).rowCount===1);
          });
          const ticket={};
          resumes.set(ticket,{review,stage,controller:stop,signal:live,secret});
          return {signal:live,async start(database:Parameters<typeof startResumed>[1],tls:Parameters<typeof startResumed>[2]){
            return startResumed(ticket,database,tls);
          }};
        }};
      },
      async bind(input:TestPlan,proof:Buffer,pairing:Pairing){
        const plan=structuredClone(input), r=plan.review,signature=Buffer.from(proof);
        const signedPlan=matchPlan(b,plan);
        const original=pairing.signal;
        const combined=AbortSignal.any([signal,original,AbortSignal.timeout(Math.max(0,r.expires*1000-Date.now()))]);
        const supervisor:Supervisor={plan:structuredClone(plan),trusted:key,signature:signature.toString('hex'),signal:combined,
          async current(fp,id){
            try{
              combined.throwIfAborted();
              need(fp===held.fingerprint&&id===plan.systems.test&&pairing.signal===original&&
                await pairing.current(fp,id)===true&&pairing.signal===original);
              await transaction(session,b.epoch,false,active);
              combined.throwIfAborted();return true;
            }catch{lost.abort();return false;}
          }};
        const held=heldPlan(supervisor);
        await held.current();
        await save('plan',signedPlan,signature,r.expires*1000);
        await held.current();
        let installed:PackageDecision|undefined,intake:IntakeApproval|undefined;
        const ownerRegistry={async holds(who:Session,epoch:string,site:string,installation:string,
              spki:string,fingerprint:string,signal:AbortSignal){
          if(who.id!==session.id||who.actor!==b.actor||epoch!==b.epoch||site!==b.site||
            installation!==b.installation||spki!==b.spki||fingerprint!==held.fingerprint||
            signal!==combined||combined.aborted)return false;
          await held.current();return true;
        }};
        let approved:Command|undefined,deciding=false;
        return {supervisor,ownerRegistry,
          async guardNotice<T>(candidate:Supervisor,run:(current:()=>Promise<void>)=>Promise<T>){
            need(candidate===supervisor);
            await held.current();
            return transaction(session,b.epoch,false,async db=>{
              const current=async()=>{await active(db);await held.current();};
              await current();
              const answer=await run(current);
              await current();
              return answer;
            });
          },
          async currentApproval(){
          await held.current();
          return structuredClone(approved);
        },async review(input:Command){
          await held.current();
          const command=structuredClone(input),deadline=Math.min(Date.now()+60_000,r.expires*1000);
          const message=decisionMessage(plan,b.lease,command,deadline);
          need(approved?.action!=='withdraw'&&!deciding);
          const prior=approved,slot=decisionSlot(installed,intake,command);
          const consume=oneProof(key,message,deadline);
          return {message:Buffer.from(message),async approve(proof:Buffer){
            need(!deciding&&approved===prior);
            deciding=true;
            try {
              const signature=consume(proof);
              await held.current();
              await save(slot,message,signature,deadline);
              await held.current();
              if(command.action==='install-off')installed=command;
              if(command.action==='open-submissions'||command.action==='close-submissions')intake=command;
              if(command.action==='open-submissions'&&command.first)
                opening.set(supervisor,{message:message.toString(),signature:signature.toString('hex')});
              else opening.delete(supervisor);
              approved=command;
              return structuredClone(command);
            }finally{deciding=false;}
          }};
        }};
      }};
  }
}
