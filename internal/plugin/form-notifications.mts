// Isolated host contract. Only trusted fixture code supplies these ports. Never a plugin API.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { decide, notice, request, type Registry, type Pin, type DispatchRequest, type Decision, type Event } from './providers.mts';

type Scope = { site: string; stage: 'dev' | 'test' | 'production' };
type Form = { form: string; digest: string };
type Edit = Scope & Form & { expected: number; generation: number; route: string | null };
type Admission = Scope & Form & { receipt: string; ref: string };
type Approval = { expires: number; owner: string };
type Attempt = () => Promise<unknown>;
type Ports = {
  now(): number;
  registry(): Registry;
  // Check authenticated current owner and exact route, form, template, consumer and stage.
  authorize(change: Edit, consumer: Pin): Approval | undefined;
  current(change: Edit, consumer: Pin, owner: string): boolean;
  // Freeze one reviewed payload. Only a test recorder can be supplied here.
  prepare(selected: DispatchRequest, route: string): Attempt | undefined;
};
type State = Decision['status'] | 'pending' | 'waiting' | 'held' | 'accepted' | 'unknown' | 'failed'
  | 'conflict' | 'quota' | 'rate-held' | 'exhausted';
type Setting = Approval & { revision: number; route: string | null; generation: number };
type Entry = { input: Admission; event: Event; decision: Decision; revision: number; state: State;
  attempt: Attempt | undefined; attempts: number; due: number; expires: number };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest = /^[a-f0-9]{64}$/;
function requireValid(value: unknown): asserts value {
  if (!value) throw Error('Notification unavailable');
}
const final = new Set(['accepted','unknown','failed','conflict','quota','rate-held','exhausted']);
const windowMs = 86_400_000;

export function formNotifications(scope: Scope, consumer: Pin, approved: readonly Form[], ports: Ports) {
  scope = structuredClone(scope);
  consumer = structuredClone(consumer);
  requireValid(['dev','test','production'].includes(scope.stage) && consumer.id==='forms' && digest.test(consumer.digest));
  const forms = new Map(approved.map(f=>[f.form,f.digest]));
  requireValid(forms.size && forms.size===approved.length && approved.every(f=>
    /^[a-z][a-z0-9-]{0,60}$/.test(f.form) && digest.test(f.digest)));
  // Host-only. Every authority writer invalidates before mutation, even if it
  // restores identical values. The final comparison runs no external code.
  let epoch=0n;
  const authority=Object.freeze({
    invalidate(){ epoch++; },
    hold(){ const start=epoch; return ()=>epoch===start; }
  });
  const settings = new Map<string,Setting>();
  const entries = new Map<string,Entry>();
  const references = new Map<string,Entry>();
  const history: Array<{receipt:string; form:string; revision:number; state:State; attempts:number}> = [];
  let last = 0, snapshot: Registry | undefined;
  function clock() {
    const time = ports.now();
    requireValid(Number.isSafeInteger(time) && time>=last && time<=Number.MAX_SAFE_INTEGER-windowMs);
    return last=time;
  }
  function registry(source=ports.registry()) {
    const next = structuredClone(source);
    requireValid(next.site===scope.site && next.stage===scope.stage && Number.isSafeInteger(next.generation)
      && next.generation>0 && (!snapshot || next.generation>snapshot.generation || isDeepStrictEqual(next,snapshot)));
    return snapshot=next;
  }
  function bound(value: Scope & Form) {
    requireValid(value.site===scope.site && value.stage===scope.stage && forms.has(value.form) && forms.get(value.form)===value.digest);
  }
  function current(form:string,setting:Setting) {
    try {
      return ports.current({site:scope.site,stage:scope.stage,form,digest:forms.get(form)!,
        expected:setting.revision-1,generation:setting.generation,route:setting.route},
        structuredClone(consumer),setting.owner)===true;
    } catch { return false; }
  }
  // Settings are private and replaced, never edited in place. Check the exact
  // reference after callbacks, including the clock. A deployed worker must hold
  // the authority and registry locks through reservation and transport start.
  function fence(unchanged:()=>boolean,form:string,setting:Setting,active:Registry,prior:Setting|undefined) {
    const live=ports.registry();
    if (!isDeepStrictEqual(registry(live),active) || active.generation!==setting.generation ||
        !current(form,setting)) return;
    const at=clock();
    if (setting.expires>at && current(form,setting) && settings.get(form)===prior && isDeepStrictEqual(snapshot,active) &&
        isDeepStrictEqual(live,active) && unchanged()) return at;
  }
  function revision(form:string) { return settings.get(form)?.revision ?? 0; }
  function mark(row:Entry,state:State) {
    row.state=state;
    history.push({ receipt:row.input.receipt,form:row.input.form,revision:row.revision,state,attempts:row.attempts });
    if (state!=='waiting' && state!=='queued' && state!=='pending') row.attempt=undefined;
    return state;
  }
  function configure(change:Edit) {
    const unchanged=authority.hold();
    change=structuredClone(change);
    bound(change);
    const prior=settings.get(change.form);
    const active=registry();
    requireValid(change.expected===(prior?.revision??0) && change.generation===active.generation &&
      (change.route===null || (typeof change.route==='string' && digest.test(change.route))));
    const approval = ports.authorize(structuredClone(change),structuredClone(consumer));
    requireValid(approval && uuid.test(approval.owner) && Number.isSafeInteger(approval.expires));
    const next = change.expected+1;
    const setting={revision:next,route:change.route,generation:change.generation,
      expires:approval.expires,owner:approval.owner};
    requireValid(fence(unchanged,change.form,setting,active,prior)!==undefined);
    authority.invalidate();
    settings.set(change.form,setting);
    for (const row of entries.values()) if (row.input.form===change.form &&
      (row.state==='queued'||row.state==='waiting')) mark(row,'held');
    return next;
  }
  // The caller supplies only the winning record identity or a verified exact retry.
  // Store the original decision even if no provider can be resolved.
  function admit(input:Admission) {
    const unchanged=authority.hold();
    // Do not retain unknown fields such as visitor answers.
    input={site:input.site,stage:input.stage,form:input.form,digest:input.digest,receipt:input.receipt,ref:input.ref};
    bound(input);
    requireValid(typeof input.receipt==='string' && typeof input.ref==='string' && uuid.test(input.receipt) && uuid.test(input.ref));
    const prior=entries.get(input.receipt);
    if (prior) {
      requireValid(isDeepStrictEqual(input,prior.input));
      return prior.decision.status;
    }
    requireValid(!references.has(input.ref));
    const event={site:scope.site,stage:scope.stage,consumer,event:input.receipt,job:randomUUID()};
    const setting=settings.get(input.form);
    const original=revision(input.form);
    const now=clock();
    let decision:Decision={...event,status:setting?.route?'unavailable':'off'};
    let attempt:Attempt|undefined;
    if (setting?.route && setting.expires>now && current(input.form,setting)) {
      try {
        const active=registry();
        if (setting.generation===active.generation) {
          const result=decide(active,event,true,notice,'new');
          const selected=request(active,event,true,result.decision);
          if (selected) {
            const prepared=ports.prepare(selected,setting.route);
            if (prepared && fence(unchanged,input.form,setting,active,setting)!==undefined) {
              attempt=prepared;
              decision=result.decision;
            }
          }
        }
      } catch { /* Preserve the entry without a job on unavailable registry or routing. */ }
    }
    requireValid(!entries.has(input.receipt) && !references.has(input.ref));
    const row:Entry={input,event,decision,revision:original,state:decision.status,
      attempt,attempts:0,due:now,expires:now+windowMs};
    entries.set(input.receipt,row);
    references.set(input.ref,row);
    return mark(row,decision.status);
  }
  const checking=new WeakSet<Entry>();
  function eligible(row:Entry) {
    const unchanged=authority.hold();
    const {form,receipt,ref}=row.input;
    const setting=settings.get(form);
    const state=row.state;
    try {
      if (!setting?.route || setting.revision!==row.revision || !current(form,setting)) return;
      const active=registry();
      if (!request(active,row.event,true,row.decision)) return;
      const at=fence(unchanged,form,setting,active,setting);
      if (entries.get(receipt)===row && references.get(ref)===row && row.state===state) return at;
    } catch { /* Fail closed on a changed registry or invalid clock. */ }
  }
  async function dispatch(receipt:string) {
    const row=entries.get(receipt);
    requireValid(row);
    if ((row.state!=='queued' && row.state!=='waiting') || !row.attempt || checking.has(row)) return row.state;
    const state=row.state;
    checking.add(row);
    const now=eligible(row);
    checking.delete(row);
    if (row.state!==state) return row.state;
    if (now===undefined) return mark(row,'held');
    if (now>=row.expires) return mark(row,'unknown');
    if (now<row.due) return row.state;
    row.attempts++;
    mark(row,'pending');
    try {
      const result=await row.attempt();
      if (typeof result==='string' && final.has(result)) return mark(row,result as State);
      const after=clock();
      const due=(result as {retryAt?:unknown})?.retryAt;
      if (typeof due==='number' && Number.isSafeInteger(due) && due>after && due<row.expires && row.attempts<3) {
        const checked=eligible(row);
        if (checked===undefined) return mark(row,'held');
        if (checked>=row.expires) return mark(row,'unknown');
        row.due=due;
        return mark(row,'waiting');
      }
    } catch { /* No automatic retries after an ambiguous outcome. */ }
    return mark(row,'unknown');
  }
  function config(form:string) {
    const unchanged=authority.hold();
    requireValid(forms.has(form));
    const setting=settings.get(form);
    let state:'off'|'unavailable'|'approved'=setting?.route?'unavailable':'off';
    if (setting?.route && setting.expires>clock() && current(form,setting)) {
      try {
        const active=registry();
        if (active.generation===setting.generation && decide(active,
          {...scope,consumer,event:'configuration',job:randomUUID()},true,notice,'new').enqueue &&
          fence(unchanged,form,setting,active,setting)!==undefined) state='approved';
      } catch { /* Unavailable. */ }
    }
    requireValid(settings.get(form)===setting);
    return {state,revision:revision(form)};
  }
  function status(form:string,ref:string) {
    const row=references.get(ref);
    requireValid(row && row.input.form===form);
    return {revision:row.revision,admission:row.decision.status,state:row.state,attempts:row.attempts};
  }
  const identity=Object.freeze({site:scope.site,stage:scope.stage,pin:consumer.digest});
  return {identity,authority,configure,admit,dispatch,config,status,audit:()=>structuredClone(history)};
}
