// Unmounted Test adapter. The host owns one checked-out stage client and all transaction boundaries.
import { isDeepStrictEqual as same } from 'node:util';
import type { Value } from '../persistence/gateway.ts';
import { decide, notice, request, type Intent, type Pin, type Registry } from './providers.mts';
import { validatePlugins } from './validate.mts';

type Client = { query(sql: string, args: unknown[]): Promise<{ rows: Record<string, any>[] }> };
type Source = { stage: 'test'; name: string; epoch: number };
type Scope = { site: string; installation: string; source: Source };
type Actor = { site: string; stage: 'test'; actor: string; human: string; grant: string | null; issuer: string | null };
type Action = 'status' | 'configure' | 'select' | 'withdraw';
type Setting = { generation: number; selected: boolean; configured: boolean };
type Files = ReadonlyMap<string, Uint8Array>;
type Package = { pin: Pin; management: Files; stage: Files };
type Booking = { owner: string; release: string; policy: number; epoch: number; form: string; digest: string;
  revision: number; route: string; routeGeneration: number; expires: number; generation: number };
type Target = Actor & ({ action: Action } | { action: 'admit' | 'pending'; booking: Booking });
type Held = {
  scope: Scope; target: Target; consumer: Package; provider: Package; profile: string; ready: boolean;
  withdrawn: AbortSignal; current(): Promise<boolean>;
};
type Authorize = (value: Value, target: Target, scope: Scope) => Promise<Held | undefined>;
type Job = Omit<Booking,'expires'|'generation'|'routeGeneration'> & { site: string; source: Source; decision: Intent };
type Lock = {
  registry: Registry; provider: Pin; files: Files; profile: string; ready: boolean; configured: boolean;
  withdrawn: AbortSignal; current(): Promise<boolean>;
  write(expected: number, next: Setting): Promise<boolean>;
  audit(before: number, after: number): Promise<boolean>;
};
export type ProviderHost = { hold(value: Value, target: Actor & { action: Action }): Promise<Lock | undefined> };

function need(ok: unknown): asserts ok { if (!ok) throw Error('Provider stage unavailable'); }
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const digest = (s: string) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
function inspect(pkg: Package) {
  for (const bytes of [pkg.management,pkg.stage]) {
    const [pin] = validatePlugins([bytes]);
    need(pin && same({ ...pin, contract: 1 },pkg.pin));
  }
  return JSON.parse(new TextDecoder().decode(pkg.stage.get('plugin.json')));
}

export function stageProvider(db: Client, input: Scope, authorize: Authorize) {
  const scope = structuredClone(input);
  const { installation, site, source } = scope;
  const { stage, name, epoch } = source;
  need(stage === 'test' && site && installation && name && positive(epoch));
  async function one(sql: string, args: unknown[]) {
    const { rows } = await db.query(sql,args);
    need(rows.length === 1);
    return rows[0]!;
  }
  async function policy(write: boolean) {
    const row = await one(`SELECT p.generation,p.external,p.profile,p.pins FROM notice_trial.policy p
      JOIN job_trial.binding b USING(stage,name,epoch) JOIN live.bridge l USING(stage,name)
      WHERE p.installation=$1 AND p.site=$2 AND p.stage=$3 AND p.name=$4 AND p.epoch=$5
        AND b.restored_from IS NULL AND current_database()='wiblet_test'
      FOR SHARE OF b,l FOR ${write ? 'UPDATE' : 'SHARE'} OF p`,[installation,site,stage,name,epoch]);
    need(positive(Number(row.generation)) && typeof row.external === 'boolean');
    return row;
  }
  async function resolve(value: Value, target: Target, row: Record<string, any>) {
    need(target.stage === stage && target.site === site && target.human && target.actor);
    const held = await authorize(value,structuredClone(target),structuredClone(scope));
    if (!held) return;
    const current = async () => await held.current() === true && !held.withdrawn.aborted &&
      same(scope,held.scope) && same(target,held.target);
    if (!await current()) return;
    const { consumer, provider, profile, ready } = structuredClone({
      consumer:held.consumer, provider:held.provider, profile:held.profile, ready:held.ready });
    // Bad retained bytes make optional mail unavailable. A failed transaction or host read still propagates.
    let buyer, seller;
    try { buyer = inspect(consumer); seller = inspect(provider); }
    catch { return; }
    const { uses } = buyer, { provides } = seller;
    need(uses && provides && digest(profile) && consumer.pin.id !== provider.pin.id);
    const pins = { consumer:consumer.pin, provider:provider.pin };
    const generation = Number(row.generation);
    const configured = row.profile !== null;
    if (configured && (row.profile !== profile || !same(row.pins,pins))) return;
    const binding = { site, stage, generation, service:notice.uses, major:notice.major, provider:provider.pin };
    const registration = { site, stage, installed:true, enabled:true };
    // Transient recorder only. Management never receives a send grant.
    const registry: Registry = { site,stage,generation,bindings:row.external ? [binding] : [],
      registrations:[{ ...registration,pin:consumer.pin,uses },{ ...registration,pin:provider.pin,provides }],
      ownerGrants:[] };
    if ('booking' in target && row.external && configured && ready === true && target.booking.generation === generation)
      return { current, registry:{ ...registry, ownerGrants:[{ ...binding,consumer:consumer.pin,
        right:'notify' as const,...uses[0],...provides[0] }] }, pins, profile, held, provider, configured, ready };
    return { current, registry, pins, profile, held, provider, configured, ready };
  }

  const hold: ProviderHost['hold'] = async (value,input) => {
    const target = structuredClone(input);
    const { action,actor,human } = target;
    need(['status','configure','select','withdraw'].includes(action) && !('booking' in target));
    const row = await policy(action !== 'status');
    const state = await resolve(value,target,row);
    if (!state) return;
    const { registry,pins,profile,held,provider,configured,current,ready } = state;
    const before = registry.generation;
    let after = before, audited = false;
    return { registry:structuredClone(registry),provider:structuredClone(provider.pin),files:provider.stage,profile,configured,current,ready,withdrawn:held.withdrawn,
      async write(expected,next) {
        need(!audited && action !== 'status' && expected === before && after === before && await current());
        const selected = action === 'select', keep = action !== 'withdraw';
        need((!keep || ready === true) && (!selected || (configured && !row.external)) &&
          same(next,{ generation:before+1, configured:keep, selected }));
        const result = await one(`UPDATE notice_trial.policy SET generation=generation+1,external=$2,profile=$3,pins=$4
          WHERE generation=$1 RETURNING generation`,[before,selected,keep ? profile : null,keep ? JSON.stringify(pins) : null]);
        after = Number(result.generation);
        need(after === before+1 && await current());
        return true;
      },
      async audit(old,next) {
        need(!audited && old === before && next === after && (action === 'status' || after > before) && await current());
        await one(`INSERT INTO notice_trial.audit(actor,creator,action,before_generation,after_generation)
          VALUES ($1,$2,$3,$4,$5) RETURNING ordinal`,[actor,human,action,before,after]);
        audited = true;
        need(await current());
        return true;
      } };
  };

  type EventTarget = Actor & { booking: Booking };
  function eventTarget(input: EventTarget, action: 'admit' | 'pending') {
    const target = { ...structuredClone(input), action };
    const b = target.booking;
    const { owner,release,policy,epoch,form,digest:definition,revision,route,routeGeneration,expires,generation } = b;
    need(same(b,{ owner,release,policy,epoch,form,digest:definition,revision,route,routeGeneration,expires,generation }));
    need(target.stage === stage && target.site === site && b.owner === target.human &&
      [b.epoch,b.revision,b.routeGeneration,b.generation,b.expires,b.policy].every(positive) &&
      digest(b.route) && digest(b.digest) && /^[a-z][a-z0-9-]{0,60}$/.test(b.form)
      && typeof b.release === 'string' && b.release.length > 0 && b.release.length <= 128);
    return target;
  }
  async function live(b: Booking) {
    const {rows} = await db.query(`SELECT number FROM live.policy WHERE number=$1 AND open->$2::text->>'to'='forms.send'
      AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN wall AND least(wall+fresh*1000,$3::bigint-1)
      FOR SHARE`,[b.policy,b.form,b.expires]);
    return rows.length === 1;
  }
  function evidence(b: Booking, decision: Intent): Job {
    const { owner,release,policy,epoch,form,digest,revision,route } = b;
    return structuredClone({ site,source,owner,release,policy,epoch,form,digest,revision,route,decision });
  }
  const packet = (b: Booking) => JSON.stringify({ template:notice.template, route:b.route });
  type Reservation = { event: { event:string; job:string }; decision:Intent; payload:string };
  type Write = (client: Client, registry: Registry | undefined,
    reserve: (client: Client, ticket: Reservation) => Promise<void>, mode: 'off'|'unavailable'|'eligible') => Promise<void>;
  const proof = ({actor,human,grant,issuer,booking}: EventTarget) => ({actor,human,grant,issuer,booking});

  // Wrap only the winning operation. The caller writes the entry, job and decision with formNoticeAdmission.
  async function admitIn(value: Value, input: EventTarget, receipt: string, write: Write) {
    const target = eventTarget(input,'admit'), b = target.booking;
    const row = await policy(false);
    const attempt = await one(`SELECT rush FROM live.attempts WHERE receipt=$1 AND form=$2 AND act='forms.send'
      AND xmin=pg_current_xact_id()::xid AND NOT EXISTS(SELECT FROM notice_trial.decisions WHERE receipt=$1)`,
      [receipt,b.form]);
    const state = row.external && attempt.rush === false && await live(b) ? await resolve(value,target,row) : undefined;
    const approved = state && state.registry.ownerGrants.length === 1 && await state.current() ? state : undefined;
    const mode = !row.external || attempt.rush ? 'off' : approved ? 'eligible' : 'unavailable';
    let reserved: string | undefined, open = true;
    try {
      await write(db,structuredClone(approved?.registry),async (client,ticket) => {
        need(open && client === db && !reserved && approved);
        const { event,decision,payload } = structuredClone(ticket);
        need(event.event === receipt && decision.event === receipt && event.job === decision.job && payload === packet(b)
          && request(approved.registry,{site,stage,consumer:approved.pins.consumer,event:receipt,job:event.job},true,decision));
        reserved = event.job;
        need(await approved.current());
        await one(`INSERT INTO notice_trial.evidence(job,receipt,proof)
          SELECT j.key,d.receipt,$3::jsonb FROM notice_trial.decisions d JOIN job_trial.jobs j ON j.key=d.job
          WHERE d.receipt=$1 AND d.job=$2 AND d.status='queued' AND d.decision=$4::jsonb
            AND j.kind='external' AND j.state='waiting' AND j.request=$5
            AND d.xmin=pg_current_xact_id()::xid AND j.xmin=d.xmin RETURNING job`,
          [receipt,event.job,JSON.stringify({ ...proof(target),decision }),JSON.stringify(decision),payload]);
      },mode);
    } finally { open = false; }
    const marker = await one(`SELECT status,job FROM notice_trial.decisions d
      WHERE d.receipt=$1 AND d.xmin=pg_current_xact_id()::xid AND (d.job IS NULL OR EXISTS (
        SELECT FROM notice_trial.evidence e WHERE e.job=d.job AND e.receipt=d.receipt
        AND e.writer=pg_current_xact_id() AND e.xmin=d.xmin))`,[receipt]);
    need(mode === 'eligible' || marker.status === mode);
    need(marker.job === (reserved ?? null) && (marker.status === 'queued') === !!reserved);
    if (reserved) need(approved && await live(b) && await approved.current());
    return marker.status as 'queued'|'off'|'unavailable';
  }

  // Re-read under the lease on each side of recordSend. Never use this to recreate a missing receipt.
  async function pendingIn(value: Value, input: EventTarget, key: string) {
    const target = eventTarget(input,'pending'), b = target.booking;
    const row = await policy(false);
    if (!row.external || !await live(b)) return;
    const state = await resolve(value,target,row);
    if (!state || !state.registry.ownerGrants.length) return;
    const { rows } = await db.query(`SELECT d.decision,e.receipt,e.proof FROM notice_trial.evidence e
      JOIN notice_trial.decisions d USING(job,receipt) JOIN job_trial.jobs j ON j.key=e.job
      JOIN live.attempts a ON a.receipt=e.receipt
      WHERE e.job=$1 AND a.form=$2 AND NOT a.rush AND a.act='forms.send'
        AND j.kind='external' AND j.state IN ('claimed','sending') AND j.request=$3
        AND (e.proof-'decision')=$4::jsonb AND e.proof->'decision'=d.decision AND d.status='queued'`,
      [key,b.form,packet(b),JSON.stringify(proof(target))]);
    const [saved] = rows;
    if (rows.length !== 1 || !saved || !request(state.registry,
      {site,stage,consumer:state.pins.consumer,event:saved.receipt,job:key},true,saved.decision)
      || !await state.current() || !await live(b) || state.held.withdrawn.aborted) return;
    const { decision } = decide(state.registry,
      {site,stage,consumer:state.pins.consumer,event:saved.receipt,job:key},true,notice,'new');
    if (decision.status !== 'queued' || !same(decision,saved.decision)) return;
    return { job:evidence(b,decision), receipt:evidence(saved.proof.booking,saved.decision),
      registry:state.registry, enabled:true, expires:b.expires };
  }
  return { hold,admitIn,pendingIn };
}
