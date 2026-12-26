// Host-only. The paired runtime owns authenticated delivery and the stage provisioner.
import { createPublicKey, verify } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import type { Value } from '../../internal/persistence/gateway.ts';
import { newOnce } from '../../internal/bridge/link.ts';
import { installDecision } from './dispatch-owner.mts';
import type { Admission } from './management.mts';
import { inspectionFingerprint, type Review } from './paired-off.mts';

type Action = 'install-off' | 'withdraw-off';
type Binding = { review: Review; job: string; signal: AbortSignal };
type Decision = { stage:'test'; action:Action; fingerprint:string; job:string; epoch:number };
type Message = Decision & { proof:string; once:string };
type Issuer = Binding & {
  auth: Admission;
  // Read the independent explicit decision under the owner session lock.
  heldDecision(value:Value, session:string, owner:string): Promise<Decision | undefined>;
  signOwner(bytes:Buffer):Promise<Buffer>;
  sendOnce(request:Message):Promise<unknown>;
};
type Provisioner = Binding & {
  // Return true only after committing a unique insert or irreversible withdrawal.
  commit(request:Message):Promise<boolean>;
};
function check(ok:unknown):asserts ok { if (!ok) throw Error('Unavailable'); }

function scoped(host:Binding, action:Action) {
  const {signal,job}=host, r=structuredClone(host.review);
  check(action==='install-off'||action==='withdraw-off');
  const fingerprint=inspectionFingerprint(r);
  const decision:Decision={stage:'test',action,fingerprint,job,epoch:r.epoch};
  const install=installDecision(r,job);
  const bytes=action==='install-off' ? install :
    Buffer.from(JSON.stringify(['wiblet-test-withdraw-off/v1',fingerprint,job]));
  const key=createPublicKey({key:Buffer.from(r.ownerSpki,'base64url'),type:'spki',format:'der'});
  check(key.asymmetricKeyType==='ed25519' &&
    key.export({type:'spki',format:'der'}).toString('base64url')===r.ownerSpki);
  const current=()=>check(!signal.aborted && signal===host.signal && job===host.job &&
    inspectionFingerprint(host.review)===fingerprint);
  current();
  const validate=(m:Message)=>{
    current();
    check(typeof m.once==='string' && /^[A-Za-z0-9_-]{24}$/.test(m.once) &&
      typeof m.proof==='string' && m.proof.length===86 &&
      same(m,{...decision,once:m.once,proof:m.proof}));
    const signature=Buffer.from(m.proof,'base64url');
    check(signature.length===64 && signature.toString('base64url')===m.proof &&
      verify(null,bytes,key,signature));
    return {...decision,once:m.once,committed:true};
  };
  return {current,validate,decision,bytes,r};
}

// Called only behind the paired Test verifier with independently loaded custody.
export async function receiveOwnerChange(stage:Provisioner, input:unknown) {
  try {
    const m=structuredClone(input) as Message;
    const {current,validate}=scoped(stage,m.action);
    const ack=validate(m);
    check(await stage.commit(m)===true);
    current();
    return ack;
  } catch { return null; }
}

export async function issueOwnerChange(host:Issuer, action:Action) {
  let entered=false, attempted=false;
  try {
    const {auth}=host;
    const {decision,current,validate,bytes,r}=scoped(host,action);
    const session=structuredClone(await auth.current());
    check(session?.actor===r.owner && await auth.site()===r.site);
    return await auth.held(session).transact(async value=>{
      check(!entered);
      entered=true;
      const authorize=async()=>{
        if(action==='install-off') check(await value('SELECT installation.off_pending($1,$2,$3,$4)',
          [session.id,r.owner,r.site,r.request])===r.installation);
        check(same(await host.heldDecision(value,session.id,r.owner),decision));
        check(await auth.site()===r.site);
        current();
      };
      await authorize();
      const proof=(await host.signOwner(Buffer.from(bytes))).toString('base64url');
      await authorize();
      const m={...decision,once:newOnce(),proof};
      const ack=validate(m);
      check(!attempted);
      attempted=true;
      check(same(await host.sendOnce(m),ack));
      await authorize();
      return 'committed' as const;
    });
  } catch { return attempted ? 'reconcile' as const : 'unavailable' as const; }
}
