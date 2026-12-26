// Unmounted management contract. The stage repository must hold the exact current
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
export interface InstalledFormsAuthority {
  // The opaque revision that hold would accept from this same session now, or nothing.
  // Asked for with every look at the installation. It only decides whether Forms is listed.
  offer?(value: Value, subject: Readonly<Omit<Subject, 'revision'>>): Promise<string | undefined>;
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
