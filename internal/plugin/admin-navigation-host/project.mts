import { isDeepStrictEqual } from 'node:util';
import { check, fields } from '../declarations.mts';
import { inspectNavigation, label, segment, type Operation, type Page } from './sidecar.mts';

type Catalog = NonNullable<ReturnType<typeof inspectNavigation>>;
type Scope = { site: string; stage: 'test' | 'dev' | 'production'; plugin: string; pin: string;
  revision: string | null; generation: number };
type Identity = { actor: string; session: string; grant: number };
type Target = string | null;
type Ability = { id: string; version: number; right: string; available: boolean; targets: Target[];
  refs: string[]; counts: boolean; state: boolean; aside: boolean };
export type Installation = {
  scope: Scope; status: 'off' | 'quarantine' | 'ready'; kind: string | null;
  things: { id: string; name: string; closed: boolean }[];
  records: { ref: string; table: string; thing: Target; state: string }[];
};
export type Decision = {
  scope: Scope; identity: Identity; enabled: boolean; expires: number;
  project?: Record<string,{targets:Target[]; refs:string[]; counts:boolean; actions:string[]}>;
  rights: string[]; operations: Ability[]; public: string[]; settings: boolean; configure: string[];
};
type Route = { page: string; thing: Target };
type Destination = { id: string; version: number; right: string; available: boolean };
export type NavigationItem = { page: string; thing?: string; label: string; read: Destination; actions: Destination[];
  tabs: string[]; under?: Route; count?: number; word?: 'Closed'; settings?: true };
const unavailable = () => ({v:1,status:'unavailable'} as const);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const unique = <T,>(values:T[],max:number) => Array.isArray(values) && values.length <= max && new Set(values).size === values.length;
const fold = (s:string) => s.normalize('NFC').toLowerCase().trim();
type Header = {stage:{at:Scope['stage'];of:Scope['stage'][]}; plugin:string; icon:string; place:string};
type Group = {label?:string;items:NavigationItem[]};
type Body = Header & ({item:NavigationItem} | {groups:Group[];settings:boolean;next:number|null});
export type NavigationReply = ReturnType<typeof unavailable> | ({v:1;status:'ok'} & Body);
function response(body:Body):NavigationReply {
  const reply = {v:1 as const,status:'ok' as const,...body};
  check(Buffer.byteLength(JSON.stringify(reply)) <= 131072,'reply');
  return structuredClone(reply);
}

// The host owns every argument except wire. Fetch fresh locked inputs for each menu or direct lookup.
// UI and MCP use this same projection. It cannot execute a listed operation.
export function projectNavigation(catalog:Catalog | null, source:Installation, who:Identity, grant:Decision | null,
    wire:string, now:number):NavigationReply {
  try {
    if (!catalog || source.status !== 'ready' || !grant || grant.enabled !== true) return unavailable();
    const {scope} = source;
    check(isDeepStrictEqual(scope,grant.scope) && isDeepStrictEqual(who,grant.identity) &&
      typeof who.actor === 'string' && who.actor.trim() && typeof who.session === 'string' && who.session.trim() &&
      positive(who.grant) && positive(scope.generation) && positive(now) && positive(grant.expires) && now < grant.expires &&
      scope.site === catalog.site && scope.stage === catalog.stage && scope.generation === catalog.generation &&
      scope.plugin === catalog.pin.id && scope.pin === catalog.pin.digest && scope.revision === catalog.revision &&
      source.kind === catalog.kind && ['dev','test','production'].includes(scope.stage),'review');
    check(typeof scope.site === 'string' && /^[a-z][a-z0-9-]{0,60}$/.test(scope.site),'site');
    check(typeof wire === 'string' && Buffer.byteLength(wire) <= 2048,'request');
    const data = JSON.parse(wire);
    check(JSON.stringify(data) === wire && data.v === 1 && data.stage === scope.stage,'stage');
    if (data.action === 'menu') {
      fields(data,'menu',['v','action','stage','query','offset','limit']);
      check(typeof data.query === 'string' && data.query.length <= 100 && !/[\p{Cc}\p{Cs}]/u.test(data.query) &&
        Number.isSafeInteger(data.offset) && data.offset >= 0 && data.offset <= 2048 &&
        positive(data.limit) && data.limit <= 25,'page');
    } else {
      fields(data,'open',['v','action','stage','page','thing']);
      check(data.action === 'open' && typeof data.page === 'string' &&
        (data.thing === null || typeof data.thing === 'string'),'open');
    }
    check(unique(source.things.map(x=>x.id),128) && (catalog.kind || !source.things.length),'instance registry');
    const things = new Map(source.things.map(x=>{
      segment(x.id,'instance id');
      label(x.name,'instance name',40);
      check(typeof x.closed === 'boolean','instance status');
      return [x.id,x] as const;
    }));
    check(unique(source.records.map(r=>r.ref),10000) && source.records.every(r =>
      typeof r.ref === 'string' && r.ref.length > 0 && r.ref.length <= 128 &&
      (catalog.kind ? r.thing !== null && things.has(r.thing) : r.thing === null)),'records');
    check(unique(grant.operations.map(x=>x.id),32) && unique(grant.rights,32) &&
      unique(grant.configure,128) && unique(grant.public,32),'grant');
    const grants = new Map(grant.operations.map(x=>{
      check(unique(x.targets,128) && unique(x.refs,10000) && typeof x.available === 'boolean','operation');
      return [x.id,{...x,refs:new Set(x.refs)}] as const;
    }));
    function permitted(op:Operation, project:boolean) {
      const g = grants.get(op.id);
      if (!g || g.version !== op.version || g.right !== op.right || !grant!.rights.includes(op.right) ||
          (project && (!op.public || !grant!.public.includes(op.id)))) return;
      return g;
    }
    const describe = (op:Operation,available:boolean):Destination =>
      ({id:op.id,right:op.right,version:op.version,available});
    function item(p:Page,thing:Target):NavigationItem | undefined {
      const read = permitted(p.read,p.project);
      if (!read?.available || !!p.each !== (thing !== null)) return;
      const ceiling = p.project && grant!.project && Object.hasOwn(grant!.project,p.page) ? grant!.project[p.page] : undefined;
      if (p.project && !ceiling) return;
      if (ceiling) check(unique(ceiling.targets,128) && unique(ceiling.refs,10000) && unique(ceiling.actions,2),'project');
      const targets = read.targets.filter(x=>!ceiling || ceiling.targets.includes(x)).filter(x=>catalog!.kind ? x !== null && things.has(x) : x === null);
      const selected = thing === null ? targets : targets.filter(x=>x===thing);
      if (!selected.length) return;
      const instance = thing === null ? undefined : things.get(thing);
      const result:NavigationItem = {page:p.page,label:instance?.name ?? p.title!,read:describe(p.read,true),
        tabs:p.tabs.filter(x=>x==='aside' ? read.aside === true : read.state === true),
        actions:p.actions.flatMap(op=>{
          const action = permitted(op,p.project);
          return action && (!ceiling || ceiling.actions.includes(op.id)) && selected.every(x=>action.targets.includes(x)) ? [describe(op,action.available)] : [];
        })};
      if (p.under) {
        const parent = catalog!.pages.get(p.under)!;
        const parentThing = parent.each ? thing : null;
        if (!item(parent,parentThing)) return;
        result.under = {page:p.under,thing:parentThing};
      }
      if (instance) {
        result.thing = instance.id;
        if (catalog!.settings && grant!.configure.includes(instance.id)) result.settings = true;
      }
      if (instance?.closed) result.word = 'Closed';
      else if (p.count.length && (!ceiling || ceiling.counts === true) && read.counts === true && read.state === true) {
        const allowed = new Set(selected);
        const refs = ceiling && new Set(ceiling.refs);
        result.count = source.records.filter(r=>(!refs || refs.has(r.ref)) && r.table === p.read.table && allowed.has(r.thing) &&
          read.refs.has(r.ref) && p.count.includes(r.state)).length;
      }
      return result;
    }
    const stage = {at:scope.stage,of:[scope.stage]};
    const header = {stage,plugin:scope.plugin,icon:catalog.icon,place:catalog.place};
    if (data.action === 'open') {
      const page = catalog.pages.get(data.page);
      const selected = page && item(page,data.thing);
      return selected ? response({...header,item:selected}) : unavailable();
    }
    const query = fold(data.query);
    let seen = 0, visible = false;
    const groups:Group[]=[];
    for (const group of catalog.groups) {
      const items:NavigationItem[]=[];
      for (const name of group.pages) {
        const page = catalog.pages.get(name)!;
        for (const key of page.each ? [...things.keys()].sort() : [null]) {
          const projected = item(page,key);
          if (!projected) continue;
          visible = true;
          if (!fold(projected.label).includes(query)) continue;
          if (seen >= data.offset && seen < data.offset + data.limit) items.push(projected);
          seen++;
        }
      }
      if (items.length) groups.push({...(group.label && {label:group.label}),items});
    }
    if (!visible) return unavailable();
    return response({...header,groups,settings:catalog.settings && grant.settings === true,
      next:seen>data.offset+data.limit ? data.offset+data.limit : null});
  } catch { return unavailable(); }
}
