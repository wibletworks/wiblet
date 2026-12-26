// Management contract. The stage repository must hold the exact current
// grant and row mappings until accept resolves, including the HTTP finish event.
import { exportQuery, projectExport, type ExportGrant, type ExportPage } from './forms-export.ts';
import type { ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import { sessionHost, PEOPLE_TURN } from './database.ts';
import { createHash } from 'node:crypto';
import type { Identity, Session } from './identity.ts';
import type { Value } from '../../../internal/persistence/gateway.ts';

type Target = { page: 'one'; thing: string };
type Query = { action: 'menu' } | ({ action: 'records' } & Target) | ({ action: 'detail'; ref: string } & Target);
type Summary = { ref: string; version: number; state: string };
type Projection =
  | { action: 'menu'; items: { thing: string; label: string; tabs: { id: string; label: string; tone: string }[] }[] }
  | { action: 'records'; thing: string; complete: true; rows: Summary[] }
  | { action: 'detail'; thing: string; selected: Summary; row: Summary & { message: string } };

export const formsPin = Object.freeze({
  publisher: 'wiblet-works', plugin: 'forms', version: '1.1.1',
  digest: '3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01'
});
type Subject = typeof formsPin & { site: string; actor: string; stage: 'test'; revision: string; binding: string };
type Grant = Subject & {
  operation: 'forms.read'; major: 1; enabled: true; withdrawn: AbortSignal;
  // Only forms currently readable. Detail additionally requires the exact held row.
  forms: readonly string[];
  detail?: { thing: string; ref: string; version: number };
};
type Applicant = Readonly<Omit<Subject,'revision'>>;
export interface InstalledFormsAuthority {
  // Trusted reader's current grant revision, never accepted from a request.
  // It must change on any grant change. The host additionally binds the public
  // revision to this session, exact package and active stage selection.
  offer?(value:Value, applicant:Applicant):Promise<string|undefined>;
  // Separate operation. No fallback to an ordinary reader, even for a metadata export.
  holdExport?(value:Value, subject:Readonly<Subject>, query:ReturnType<typeof exportQuery>,
    accept:(page:ExportPage,grant:ExportGrant,current:()=>Promise<boolean>,
      audit:()=>Promise<void>)=>Promise<void>):Promise<void>;
  // No session token, caller-selected socket, grants or columns cross this boundary.
  hold(value: Value, subject: Readonly<Subject>,
    query: Readonly<Query>, accept: (data: Projection, grant: Grant, current: () => Promise<boolean>,
      audit: () => Promise<void>) => Promise<void>): Promise<void>;
}
function need(ok: unknown): asserts ok { if (!ok) throw new Error('Unavailable'); }
const id = (s: unknown): s is string => typeof s === 'string' && /^[a-z][a-z0-9-]{0,60}$/.test(s) &&
  !['prototype', 'constructor', 'settings', 'site', 'plugins', 'admin', 'project'].includes(s);
const opaque = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);

export function queryOf(text: string): Query {
  need(Buffer.byteLength(text) <= 2048);
  const q = JSON.parse(text);
  need(q?.v === 1 && q.stage === 'test' && JSON.stringify(q) === text);
  const names = Object.keys(q);
  need(names.every(k => !k.includes(',')));
  const keys = names.sort().join();
  if (q.action === 'menu' && keys === 'action,stage,v') return { action: 'menu' };
  need(q.page === 'one' && id(q.thing));
  if (q.action === 'records' && keys === 'action,page,stage,thing,v')
    return { action: 'records', page: 'one', thing: q.thing };
  need(q.action === 'detail' && keys === 'action,page,ref,stage,thing,v' && opaque(q.ref));
  return { action: 'detail', page: 'one', thing: q.thing, ref: q.ref };
}

export function project(q: Query, data: Projection) {
  const seen = new Set<string>();
  // The workbench decodes these fields with plugin-navigation.ts. Test both
  // decoders together without pulling the browser UI types into the server.
  const label = (s: string, most: number) => {
    need(typeof s === 'string' && s.length <= most && /[\p{L}\p{N}\p{P}\p{S}]/u.test(s) &&
      !/[\p{Cs}\p{Cc}\u2028\u2029\u061C\u200E\u200F\u202A-\u202E\u2066-\u206F]/u.test(s));
    return s;
  };
  if (data.action === 'menu') {
    need(q.action === 'menu' && Array.isArray(data.items) && data.items.length > 0 && data.items.length <= 128);
    const items = Array.from(data.items, ({ thing, label: name, tabs }) => {
      need(id(thing) && !seen.has(thing) && Array.isArray(tabs) && tabs.length > 0 && tabs.length <= 6);
      seen.add(thing);
      const states = new Set<string>();
      const tabDetails = Array.from(tabs, ({ id: key, label: title, tone }) => {
        need(id(key) && !states.has(key) && ['ok', 'draft', 'busy', 'stop', 'none'].includes(tone));
        states.add(key);
        return { id: key, label: label(title, 24), tone };
      });
      return { page: 'one', thing, label: label(name, 40), actions: [], tabs: [...states], tabDetails,
        read: { id: 'forms.read', version: 1, right: 'read', available: true } };
    });
    return { v: 1, status: 'ok', plugin: 'forms', title: 'Forms', icon: 'form', place: 'visitors',
      stage: { at: 'test', of: ['test'] }, settings: false, things: { one: 'form', many: 'Forms' }, groups: [{ items }] };
  }
  need(q.action !== 'menu' && q.thing === data.thing && q.action === data.action);
  const summary = ({ ref, version, state }: Summary) => {
    need(opaque(ref) && !seen.has(ref) && Number.isSafeInteger(version) && version > 0 && id(state));
    seen.add(ref);
    return { ref, version, values: { state } };
  };
  const target = { v: 1, status: 'ok', stage: 'test', thing: q.thing, page: 'one', cursor: null };
  if (data.action === 'records') {
    need(data.complete === true && Array.isArray(data.rows) && data.rows.length <= 25);
    return { ...target, projection: 'summary', rows: Array.from(data.rows, summary) };
  }
  const { row, selected } = data;
  need(q.action === 'detail' && row.ref === q.ref && selected.ref === q.ref &&
    selected.state === row.state && selected.version === row.version &&
    typeof row.message === 'string' && row.message.length <= 65536);
  const one = summary(row);
  return { ...target, projection: 'detail', rows: [{ ...one, values: { state: one.values.state, message: row.message } }] };
}

// Node also emits close after a successful finish. Keep the held read alive
// for its audit in that case. Delivery still requires an actual finish event.
export function formsDisconnect(res: ServerResponse, controller: AbortController) {
  return () => { if (!res.writableFinished) controller.abort(); };
}

// Resolve only on Node's response finish. Disconnect and timeout cannot be
// acknowledged as successful reads. No response body or actor enters an error.
export function formsDelivery(res: ServerResponse) {
  return (text: string, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    const timer = setTimeout(fail, 3000);
    function clear() {
      clearTimeout(timer);
      signal.removeEventListener('abort', fail);
      res.off('finish', done);
      res.off('close', fail);
      res.off('error', fail);
    }
    function done() { clear(); resolve(); }
    function fail() { clear(); reject(new Error('Unavailable')); res.destroy(); }
    if (signal.aborted || res.destroyed || res.headersSent) return fail();
    signal.addEventListener('abort', fail, { once: true });
    res.once('finish', done);
    res.once('close', fail);
    res.once('error', fail);
    try {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' }).end(text);
    } catch { fail(); }
  });
}

/** What stands for one session at the Bridge, which never gets the session itself. */
export const formsSession = (session: Pick<Session, 'id'>) => createHash('sha256').update('wiblet/forms/session/v1\0').update(session.id).digest('hex');

// The central owner supplies the bounded body of this same request, configured origin and held Bridge reader.
export async function installedFormsRead(pool: Pool, identity: Pick<Identity, 'current'>, source: InstalledFormsAuthority,
  origin: string, request: Request, wire: string, finish: ReturnType<typeof formsDelivery>) {
  const { headers, signal } = request;
  const revision = headers.get('x-forms-revision');
  need(request.method === 'POST' && request.url === origin + '/api/plugins/forms/read' &&
    headers.get('origin') === origin && headers.get('content-type') === 'application/json' &&
    !headers.has('authorization') && revision && /^[a-f0-9]{64}$/.test(revision) && !signal.aborted);
  need(Buffer.byteLength(wire)<=2048);
  const exporting=JSON.parse(wire)?.action==='export';
  const query = exporting ? exportQuery(wire) : Object.freeze(queryOf(wire));
  const session: Session | null = await identity.current(headers);
  need(session?.actor && session.id && !signal.aborted);
  const binding = formsSession(session);
  await sessionHost(pool, session, PEOPLE_TURN).transact(async value => {
    const site = await value('SELECT installation.site()', []);
    need(site && !signal.aborted);
    const subject = Object.freeze({ ...formsPin, site, actor: session.actor, stage: 'test' as const, revision, binding });
    const scope = new AbortController();
    let used = false, finished = false;
    try {
      if (query.action==='export') {
        need(source.holdExport && query.revision===revision);
        await source.holdExport(value,subject,query,async(page,grant,current,audit)=>{
          need(!used && !scope.signal.aborted);
          used=true;
          const stop=AbortSignal.any([scope.signal,signal,grant.withdrawn]);
          const expires=grant.expires;
          const text=JSON.stringify(projectExport(subject,query,grant,page));
          need(await current()===true && !stop.aborted && Date.now()<expires);
          const deadline=AbortSignal.timeout(Math.min(3000,Math.max(0,expires-Date.now())));
          const delivery=AbortSignal.any([stop,deadline]);
          need(!delivery.aborted && Date.now()<expires);
          await finish(text,delivery);
          need(!delivery.aborted);
          await audit();
          need(!stop.aborted);
          finished=true;
        });
        need(finished);
        return;
      }
      await source.hold(value, subject, query, async (data, grant, current, audit) => {
        need(!scope.signal.aborted && !used);
        used = true;
        need(Object.entries(subject).every(([k, v]) => grant[k as keyof Subject] === v) &&
          grant.enabled === true && grant.operation === 'forms.read' && grant.major === 1);
        const stop = AbortSignal.any([scope.signal, signal, grant.withdrawn]);
        const visible = new Set(grant.forms);
        need(!stop.aborted && Array.isArray(grant.forms) && visible.size === grant.forms.length && grant.forms.every(id));
        if (data.action === 'menu') need(data.items.every(item => visible.has(item.thing)));
        else need(visible.has(data.thing));
        if (data.action === 'detail') need(grant.detail?.thing === data.thing &&
          grant.detail.ref === data.row.ref && grant.detail.version === data.row.version);
        const text = JSON.stringify(project(query, structuredClone(data)));
        need(Buffer.byteLength(text) <= 131072 && await current() === true && !stop.aborted);
        await finish(text, stop);
        need(!stop.aborted);
        await audit();
        need(!stop.aborted);
        finished = true;
      });
      need(finished);
    } finally { scope.abort(); }
  });
}

// The stage and grant are resolved again on every read. A public revision
// selects no data on its own. Legacy readers can still read but never advertise.
export function stageReader(reader:InstalledFormsAuthority,registry:import('./installed-manual.ts').GuideRegistry,
    signal:AbortSignal):InstalledFormsAuthority {
  async function scope(value:Value,subject:Applicant,release:import('./installed-manual.ts').GuideBinding){
    signal.throwIfAborted();
    const applicant=Object.freeze({...formsPin,site:subject.site,actor:subject.actor,stage:subject.stage,binding:subject.binding});
    const raw=await reader.offer!(value,applicant);
    if(typeof raw!=='string'||!/^[a-f0-9]{64}$/.test(raw))return;
    const revision=createHash('sha256').update(JSON.stringify(['forms-menu-v1',applicant,release.generation,release.release,raw])).digest('hex');
    signal.throwIfAborted();
    return {raw,revision};
  }
  return {
    ...(reader.offer?{async offer(value:Value,subject:Applicant){
      return registry.withCurrent(value,subject.site,subject.stage,async release=>
        (await scope(value,subject,release))?.revision);
    }}:{}),
    async hold(value,subject,query,use){
      const ok=await registry.withCurrent(value,subject.site,subject.stage,async release=>{
        signal.throwIfAborted();
        const proof=reader.offer?await scope(value,subject,release):undefined;
        if(reader.offer)need(proof&&proof.revision===subject.revision);
        const inner=proof?Object.freeze({...subject,revision:proof.raw}):subject;
        await reader.hold(value,inner,query,(data,grant,current,audit)=>{
          need(grant.revision===inner.revision);
          return use(data,{...grant,revision:subject.revision,withdrawn:AbortSignal.any([grant.withdrawn,signal])},current,audit);
        });
        signal.throwIfAborted();
        return true;
      });
      need(ok);
    }
  };
}

export async function formsOffer(value:Value,session:Session,site:string,reader:InstalledFormsAuthority){
  if(!reader.offer||!session.actor||!session.id||!site)return;
  const binding=createHash('sha256').update('wiblet/forms/session/v1\0').update(session.id).digest('hex');
  const applicant=Object.freeze({...formsPin,site,actor:session.actor,stage:'test' as const,binding});
  const revision=await reader.offer(value,applicant);
  if(typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision))return;
  const subject=Object.freeze({...applicant,revision});
  const query=Object.freeze({action:'menu' as const});
  let called=false,verified=false,open=true;
  try{
    await reader.hold(value,subject,query,async(data,g,current)=>{
      need(open&&!called);
      called=true;
      need(Object.entries(subject).every(([k,v])=>g[k as keyof Subject]===v)&&
        g.operation==='forms.read'&&g.major===1&&g.enabled===true&&!g.withdrawn.aborted);
      need(Array.isArray(g.forms)&&g.forms.every(id)&&new Set(g.forms).size===g.forms.length);
      need(data.action==='menu'&&data.items.every(item=>g.forms.includes(item.thing)));
      need(Buffer.byteLength(JSON.stringify(project(query,structuredClone(data))))<=131072);
      need(await current()===true&&!g.withdrawn.aborted&&open);
      verified=true;
    });
    if(verified)return {revision};
  }finally{open=false;}
}
