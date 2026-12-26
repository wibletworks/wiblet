// Private Test host composition. No socket, package loader or database driver.
// Create independently at each end from the authenticated connection, never a request.
import type {Client} from './postgres-off.mts';

export type OwnerScope = Readonly<{
  stage:'test'; database:string; epoch:number; job:string; fingerprint:string; expires:number;
}>;
export type OwnerConnection = {
  signal:AbortSignal;
  // Read only stage-local state at the receiver. Invalidate the signal on replacement.
  current(scope:OwnerScope):Promise<boolean>;
};
type Outcome='committed'|'unavailable'|'reconcile';
type Action='install-off'|'withdraw-off';
function need(ok:unknown):asserts ok { if(!ok) throw Error('Owner channel unavailable'); }

function lifetime(input:OwnerScope, peer:OwnerConnection) {
  const scope=Object.freeze({...input}), {signal}=peer;
  need(Object.keys(scope).sort().join(' ')==='database epoch expires fingerprint job stage' &&
    scope.stage==='test' && typeof scope.database==='string' &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(scope.database) &&
    Number.isSafeInteger(scope.epoch) && scope.epoch>0 && Number.isSafeInteger(scope.expires) &&
    typeof scope.job==='string' && /^[a-f0-9]{64}$/.test(scope.job) &&
    typeof scope.fingerprint==='string' && /^[a-f0-9]{64}$/.test(scope.fingerprint) &&
    signal instanceof AbortSignal);
  const stop=new AbortController();
  const deadline=AbortSignal.timeout(Math.max(0,Math.min(2147483647,scope.expires*1000-Date.now())));
  const alive=AbortSignal.any([signal,stop.signal,deadline]);
  function valid() {
    if(alive.aborted || peer.signal!==signal || Date.now()>=scope.expires*1000 ||
      input.stage!==scope.stage || input.database!==scope.database || input.epoch!==scope.epoch ||
      input.job!==scope.job || input.fingerprint!==scope.fingerprint || input.expires!==scope.expires)
      stop.abort();
    return !alive.aborted;
  }
  async function current() {
    let abort:()=>void=()=>{};
    const lost=new Promise<boolean>(resolve=>{ abort=()=>resolve(false); });
    alive.addEventListener('abort',abort,{once:true});
    try {
      if(valid() && await Promise.race([lost,peer.current(scope)])===true && valid()) return true;
    } catch {} finally { alive.removeEventListener('abort',abort); }
    stop.abort();
    return false;
  }
  return {scope,signal:alive,current,valid,close:()=>stop.abort()};
}

// Bind exactly one invocation of the ordinary authenticated sender. No transport retry.
export function ownerDelivery(scope:OwnerScope, peer:OwnerConnection, action:Action,
  send:(action:Action, signal:AbortSignal)=>Promise<Outcome>) {
  const link=lifetime(scope,peer);
  let used=false;
  return async ():Promise<Outcome>=>{
    if(used || (action!=='install-off' && action!=='withdraw-off')) return 'unavailable';
    used=true;
    if(!await link.current() || !link.valid()) return 'unavailable';
    let lost:()=>void=()=>{};
    const closed=new Promise<'reconcile'>(resolve=>{
      lost=()=>resolve('reconcile');
      link.signal.addEventListener('abort',lost,{once:true});
    });
    try {
      const result=await Promise.race([closed,send(action,link.signal)]);
      if(result==='reconcile' || !await link.current() || !link.valid()) return 'reconcile';
      return result==='committed'||result==='unavailable' ? result : 'reconcile';
    } catch { return 'reconcile'; }
    finally { link.signal.removeEventListener('abort',lost); link.close(); }
  };
}

const identity=`SELECT current_database()='wiblet_test' AND session_user=current_user
  AND current_user='off_decider' AND NOT pg_is_in_recovery()
  AND current_setting('transaction_read_only')='off'
  AND EXISTS (SELECT FROM pg_catalog.pg_roles r WHERE r.rolname=session_user AND r.rolcanlogin
    AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
    AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member=r.oid OR roleid=r.oid)) AS permitted`;

const sequence=[
  'BEGIN ISOLATION LEVEL READ COMMITTED',
  "SET LOCAL statement_timeout='2s'",
  'SELECT plugin_off.owner_change($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS stored',
  'COMMIT',
];

// Hand decisions only to the runtime's decideOff. It owns BEGIN, owner_change,
// and COMMIT. SQL verifies the spent job, locks and terminal withdrawal.
export function ownerStage(scope:OwnerScope, peer:OwnerConnection, freshDecider:()=>Promise<Client>) {
  const link=lifetime(scope,peer);
  return {
    close:link.close,
    async ownerCurrent(job:string,fingerprint:string) {
      return job===link.scope.job && fingerprint===link.scope.fingerprint && await link.current() && link.valid();
    },
    decisions:{
      signal:link.signal,
      async connect():Promise<Client> {
        need(await link.current() && link.valid());
        const client=await freshDecider();
        try {
          need(link.valid());
          const result=await client.query(identity);
          need(result.rowCount===1 && result.rows[0]?.permitted===true && await link.current() && link.valid());
          let released=false, next=0, busy=false;
          return {
            async query(sql,values) {
              need(!released && !busy && next<sequence.length && sql===sequence[next]);
              busy=true;
              const args=values?.map(v=>Buffer.isBuffer(v)?Buffer.from(v):v);
              const r=link.scope;
              if(next===2) need(args?.length===13 && args[0]===r.job && args[1]===r.fingerprint &&
                args[5]===r.database && args[6]===r.epoch && args[8]===r.expires &&
                (args[10]==='install-off'||args[10]==='withdraw-off'));
              else need(args===undefined);
              need(await link.current() && !released && link.valid());
              const reply=await client.query(sql,args);
              if(next===2) need(reply.rowCount===1 && reply.rows[0]?.stored===true);
              else need(reply.command===['BEGIN','SET','','COMMIT'][next]);
              need(await link.current() && !released && link.valid());
              next++;
              busy=false;
              return reply;
            },
            release() { if(!released){ released=true; client.release(true); } },
          };
        } catch { client.release(true); throw Error('Owner channel unavailable'); }
      },
    },
  };
}
