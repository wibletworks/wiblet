// The acquisition receipt identifies the package. Only the held Test release can admit a visitor.
import { isDeepStrictEqual as same } from 'node:util';
import { isFrom, MOST } from '../../../internal/bridge/link.ts';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { compileForms } from '../../../internal/publishing/form.ts';
import type { Act, Acts } from './acts.ts';
import type { Attempt } from '../../../internal/bridge/visit.ts';
import type { PoolClient } from 'pg';

const pin = Object.freeze({id:'forms',publisher:'wiblet-works',version:'1.1.1',
  digest:'3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01'});
type Signed = {text:string;signature:string};
type Pairing = {stage:'test';epoch:number;owner:string;admin:string;bridge:string};
type Exchange = {ask:Signed;answer:Signed};
type Project = {compiler:string;draw:string;declarations:Parameters<typeof compileForms>[1]};
type Binding = Pairing & {site:string;database:string;candidate:string;generation:number;
  policy:number;build:string;once:string};
type Host = {
  // Keeper supplies the original committed exchange and BOTH retained snapshots.
  // Recheck the current pairing, activation, release, epoch, sponsor and withdrawal
  // under locks held by this transaction through the caller's COMMIT.
  hold(db:PoolClient):Promise<{binding:Binding;exchange:Exchange;management:Map<string,Buffer>;stage:Map<string,Buffer>}>;
  // The restricted operation writer uses this same client. No pool or nested transaction.
  write(db:PoolClient,attempt:Attempt,taken:Parameters<Act['run']>[2]):Promise<void>;
};
function need(ok:unknown):asserts ok {if(!ok) throw Error('Test form unavailable');}
function verified(key:string,word:'ask'|'answer',value:Signed) {
  need(typeof value.text==='string' && Buffer.byteLength(value.text)<=MOST &&
    typeof value.signature==='string' && value.signature.length===86 &&
    Buffer.from(value.signature,'base64url').toString('base64url')===value.signature &&
    isFrom(key,word,value.text,value.signature));
  const body=JSON.parse(value.text);
  need(typeof body.moment==='string' && body.moment.length>0 && body.moment.length<=512);
  return body;
}

// Also used at build time. This does not open Live or confer any permission.
export function visitorBuild(pair:Pairing,exchange:Exchange,management:Map<string,Buffer>,
  stage:Map<string,Buffer>,project:Project) {
  need(pair.stage==='test' && Number.isSafeInteger(pair.epoch) && pair.epoch>0 &&
    pair.admin!==pair.bridge && typeof pair.owner==='string' && pair.owner.length>0);
  const {ask,answer}=exchange;
  const request=verified(pair.admin,'ask',ask),reply=verified(pair.bridge,'answer',answer);
  const {once,moment}=request;
  need(typeof once==='string' && /^[a-zA-Z0-9_-]{24}$/.test(once) &&
    same(validatePlugins([stage]),[pin]) && same(management,stage));
  const order=request.given.files.map(([path]:[string])=>path);
  need(order.length===stage.size && new Set(order).size===stage.size);
  const files=order.map((path:string)=>[path,stage.get(path)!.toString('base64')]);
  need(ask.text===JSON.stringify({format:1,stage:'test',epoch:pair.epoch,moment,once,call:'plugins.installOff',
    given:{stage:'test',action:'install-off',owner:pair.owner,pin,files}}));
  need(answer.text===JSON.stringify({format:1,once,moment:reply.moment,value:{...pin,state:'off'}}));
  const compiled=compileForms({compiler:project.compiler,draw:project.draw,pin,files:stage},project.declarations,'release');
  return {...compiled,once};
}

export function installedVisitor(approved:Binding,project:Project,host:Host):Acts {
  const expected=structuredClone(approved),input=structuredClone(project);
  need(expected.stage==='test' && expected.site && expected.database && /^sha256:[a-f0-9]{64}$/.test(expected.candidate) &&
    [expected.generation,expected.policy].every(x=>Number.isSafeInteger(x) && x>0));
  return {'forms.send':{
    check(fields,id) {
      const declaration=input.declarations.find(d=>d.id===id && d.to==='forms.send');
      if(!declaration || Object.keys(fields).some(key=>!Object.hasOwn(declaration.fields,key)) ||
        Object.entries(declaration.fields).some(([key,f])=>f.required && !fields[key]?.trim()))
        return {fine:false,form:[]};
      return {fine:true};
    },
    async run(db,attempt,taken) {
      const held=await host.hold(db);
      need(same(held.binding,expected));
      const {snapshot,once}=visitorBuild(expected,held.exchange,held.management,held.stage,input);
      need(once===expected.once && snapshot.digest===expected.build && attempt.form===taken.form &&
        snapshot.forms.some(f=>f.id===attempt.form && f.digest===attempt.digest));
      // The restricted writer has no access to the queue. Keeper checks the migration
      // at startup. Refuse a missing or disabled trigger before the operation writes.
      const result=await db.query(`SELECT 1 FROM pg_catalog.pg_trigger t
        JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid
        JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
        JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
        JOIN pg_catalog.pg_namespace s ON s.oid=c.relnamespace
        WHERE current_database()='wiblet_test' AND t.tgenabled='O' AND NOT t.tgisinternal
          AND n.nspname='form_receipts' AND p.prosecdef AND t.tgtype=5
          AND ((s.nspname='plugin_ops' AND c.relname='journal' AND t.tgname='forms_receipt'
                AND p.proname='enqueue' AND NOT t.tgdeferrable)
            OR (s.nspname='live' AND c.relname='attempts' AND t.tgname='forms_confirmation'
                AND p.proname='confirm' AND t.tgdeferrable AND t.tginitdeferred))`);
      need(result.rowCount===2);
      await host.write(db,attempt,taken);
    }
  }};
}

type Write = ReturnType<typeof import('./plugin-operations.ts').postgresOperations>['write'];
export type InstalledIntake = {
  binding: Binding & { installation:string };
  project: Project;
  hold(db:PoolClient):Promise<Awaited<ReturnType<Host['hold']>> & {binding:InstalledIntake['binding']}>;
  // Dedicated restricted credentials, never the normal Live pool.
  connect(): Promise<PoolClient>;
  // Separate held provider decision. No job, recipient or opt-in comes from the visitor.
  noticeTurn?<T>(db:PoolClient,run:(current:()=>Promise<void>)=>Promise<T>):Promise<T>;
  noticeIn?(db:PoolClient,form:string,digest:string):Promise<Parameters<Write>[5]['notification']>;
  authorize(db:PoolClient,attempt:Attempt,taken:Parameters<Act['run']>[2]):Promise<{
    operation:Parameters<typeof import('./plugin-operations.ts').postgresOperations>;
    grant:Parameters<Write>[1]; review:Parameters<Write>[2]; receipt:Parameters<Write>[5];
  }>;
};

// Only this composition is accepted on the installed Test path. Its writer
// cannot be replaced with arbitrary request code or another connection.
export function testIntake(input:InstalledIntake):Acts {
  const approved=structuredClone(input.binding);
  return installedVisitor(approved,input.project,{
    hold:db=>input.hold(db),
    async write(db,attempt,taken) {
      const {postgresOperations}=await import('./plugin-operations.ts');
      const {operation,grant,review,receipt}=await input.authorize(db,structuredClone(attempt),structuredClone(taken));
      const {site,database,generation,candidate,policy,build,once,installation,epoch,owner}=approved;
      need(receipt.scope.installation===installation && receipt.scope.source.epoch===epoch &&
        receipt.scope.site===site && receipt.scope.source.name===database && receipt.notification===null &&
        receipt.activation===generation && receipt.policy===policy && receipt.release===candidate);
      async function held(){
        const check=await db.query('SELECT form_receipts.hold($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS admitted',
          [site,database,generation,candidate,policy,build,once,installation,epoch,owner]);
        need(check.rowCount===1 && check.rows[0].admitted===true);
      }
      await held();
      const notification=input.noticeIn && !taken.rush ? await input.noticeIn(db,attempt.form,attempt.digest) : null;
      if (notification!==null) {
        const {target}=notification;
        need(target.stage==='test' && target.site===site && target.booking.owner===owner &&
          target.booking.form===attempt.form && target.booking.digest===attempt.digest &&
          target.booking.release===candidate && target.booking.policy===policy &&
          target.booking.revision===receipt.revision);
      }
      await postgresOperations(...operation).write(db,grant,review,attempt,taken,{...receipt,notification});
      await held();
    },
  });
}
