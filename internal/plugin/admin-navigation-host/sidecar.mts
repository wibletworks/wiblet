// Offline registration. No loader, endpoint, plugin execution or change to contract 1.
import { check, fields, id, words } from '../declarations.mts';
import { validatePlugins } from '../validate.mts';

type Files = ReadonlyMap<string, Uint8Array>;
type Pin = ReturnType<typeof validatePlugins>[number];
type Op = { do: string; by: string; of?: string; in?: string; from?: string };
type Manifest = { id: string; name: string; settings?: object; operations: Record<string, Op>;
  tables: Record<string, { columns: { state: string[] } }> };
export type Registry = {
  site: string; stage: 'test' | 'dev' | 'production'; generation: number;
  plugin: string; pin: string; kind: string | null; // Reviewed instance registry, independent of table column names.
  operations: { id: string; right: string; version: number; public: boolean; aside: boolean }[];
  project?: { revision: string; name: string; pages: unknown };
};
export type Operation = { id: string; right: string; version: number; table: string; public: boolean; aside: boolean };
const tones = ['ok','draft','busy','stop','none'] as const;
export type Tab = { id: string; label: string; tone: typeof tones[number] };
export type Page = { page: string; title?: string; each?: string; under?: string; read: Operation;
  count: string[]; tabs: Tab[]; actions: (Operation & {label:string})[]; project: boolean };
type Group = { label?: string; pages: string[] };
const icons = ['entries','form','home','structure','person','agent','details','document','film','calendar',
  'text','lines','more','full','close','previous','next','down'];
export function segment(value: unknown, at: string) {
  const key = id(value,at);
  check(key.length <= 61 && !['settings','site','plugins','admin','project'].includes(key),at);
  return key;
}
export function label(value: unknown, at: string, limit: number) {
  words(value,at);
  check(typeof value === 'string' && value === value.trim() && value.length <= limit &&
    !/[<>\u2028\u2029]|(?:[a-z][a-z0-9+.-]*:|\/\/)/iu.test(value),at);
  return value;
}
function dictionary(value: unknown, at: string, max: number) {
  check(value && typeof value === 'object' && !Array.isArray(value),at);
  const entries = Object.entries(value);
  check(entries.length && entries.length <= max,at);
  return entries;
}
function names(value: unknown, at: string, max: number, min = 1) {
  check(Array.isArray(value) && value.length >= min && value.length <= max,at);
  const result = value.map(x => id(x,at));
  check(new Set(result).size === result.length,at + ' duplicate');
  return result;
}
// Existing string entries stay valid. Decorations never supply rights, counts or availability.
function decorated(value: unknown, at: string, tab: boolean): Tab[] {
  if (value === undefined) return [];
  check(Array.isArray(value) && value.length >= (tab ? 2 : 1) && value.length <= (tab ? 6 : 2),at);
  const result = value.map(x => {
    const entry = typeof x === 'string' ? {id:x} : fields(x,at,['id','label'],tab ? ['tone'] : []);
    const key = id(entry.id,at);
    const tone = 'tone' in entry ? entry.tone : 'none';
    check(tones.some(t=>t===tone),at+'.tone');
    return {id:key,label:'label' in entry ? label(entry.label,at+'.label',tab ? 24 : 40) : key,
      tone:tone as Tab['tone']};
  });
  check(new Set(result.map(x=>x.id)).size === result.length,at+' duplicate');
  return result;
}
function parse(bytes: Uint8Array) {
  check(bytes.length <= 65536,'admin.json size');
  const source = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const data: unknown = JSON.parse(source);
  // A complete parse precedes token scanning. Decode escaped property names before comparing.
  const stack: Set<string>[] = [];
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
    if (token === '{' || token === '[') {
      check(stack.length < 12,'admin.json depth');
      stack.push(new Set());
    } else if (token === '}' || token === ']') stack.pop();
    else if (!token.startsWith('"')) check(token === '1','admin.json version');
    else if (token.endsWith(':')) {
      const key: string = JSON.parse(token.slice(0,-1)), keys = stack.at(-1)!;
      check(!keys.has(key),'admin.json duplicate key');
      keys.add(key);
    }
  }
  return fields(data,'admin.json',['version','icon','place','pages'],['things','menu']);
}

export function inspectNavigation(files: Files, review: Registry, dependencies: readonly Files[] = [], history: readonly Pin[] = []) {
  check(typeof review.site === 'string' && /^[a-z][a-z0-9-]{0,60}$/.test(review.site) &&
    ['test','dev','production'].includes(review.stage) && Number.isSafeInteger(review.generation) &&
    review.generation > 0,'registry scope');
  const pins = validatePlugins([files,...dependencies],history);
  const manifest: Manifest = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files.get('plugin.json')!));
  const pin = pins.find(x => x.id === manifest.id)!;
  check(pin.id === review.plugin && pin.digest === review.pin,'admin.json approved package');
  for (const path of files.keys()) check(path.split('/')[0]!.toLowerCase() !== 'admin.json' || path === 'admin.json','admin.json path');
  const bytes = files.get('admin.json');
  if (!bytes) return null;
  const data = parse(bytes);
  check(data.version === 1,'admin.json version');
  const icon = id(data.icon,'icon'), place = id(data.place,'place');
  check(icons.includes(icon),'icon');
  check(['visitors','content','site'].includes(place),'place');
  let title = pin.id;
  try { title = label(manifest.name,'plugin name',40); } catch { /* Unsafe or long display name uses the verified ID. */ }
  let nouns: {one:string;many:string} | null = null;
  let kind: string | null = null;
  if (data.things !== undefined) {
    const [key,value] = dictionary(data.things,'things',1)[0]!;
    kind = segment(key,'things kind');
    const noun = fields(value,'things.'+key,['one','many']);
    nouns = {one:label(noun.one,'things.one',24),many:label(noun.many,'things.many',24)};
  }
  check(kind === review.kind,'things registry');
  const ops = new Map<string,Operation>();
  check(review.operations.length <= 32,'registry size');
  for (const entry of review.operations) {
    const key = id(entry.id,'registry operation');
    check(!ops.has(key) && Object.hasOwn(manifest.operations,key),'registry operation');
    const op = manifest.operations[key]!;
    check(op.do !== 'add' && op.by === entry.right && entry.version === 1 &&
      typeof entry.public === 'boolean' && typeof entry.aside === 'boolean' &&
      (!entry.aside || op.do === 'list'),'registry right or version');
    ops.set(key,{id:pin.id+'.'+key,right:entry.right,version:entry.version,table:(op.of ?? op.in ?? op.from)!,
      public:entry.public,aside:entry.aside});
  }
  const pages = new Map<string,Page>();
  function register(value: unknown, project: boolean) {
    const prefix = project ? 'site.'+pin.id+'.' : '';
    const registered: string[] = [];
    for (const [key,item] of dictionary(value,'pages',8)) {
      const page = prefix+segment(key,'page id'), at = 'pages.'+page;
      const p = fields(item,at,['right','read'],project ? ['title','count','tabs','actions'] :
        ['title','each','under','count','tabs','actions']);
      const readKey = id(p.read,at+'.read'), read = ops.get(readKey);
      check(read && read.right === p.right && manifest.operations[readKey]!.do === 'list' &&
        (!project || read.public),at+'.read');
      const states = manifest.tables[read.table]!.columns.state;
      const count = p.count === undefined ? [] : names(p.count,at+'.count',16);
      const tabs = decorated(p.tabs,at+'.tabs',true);
      check(count.every(x => states.includes(x) && x !== 'aside'),at+'.count');
      check(tabs.every(({id:x}) => x === 'aside' ? read.aside && !states.includes(x) : states.includes(x)),at+'.tabs');
      const actions = decorated(p.actions,at+'.actions',false).map(({id:x,label}) => {
        const action = ops.get(x);
        check(action && action.table === read.table && manifest.operations[x]!.do !== 'list' &&
          (!project || action.public),at+'.actions');
        return {...action,label};
      });
      const resolved: Page = {page,read,actions,count,tabs,project};
      if (p.each !== undefined) {
        check(kind !== null && p.each === kind && p.title === undefined,at+'.each');
        resolved.each = kind;
      } else resolved.title = label(p.title,at+'.title',40);
      if (p.under !== undefined) resolved.under = segment(p.under,at+'.under');
      pages.set(page,resolved);
      registered.push(page);
    }
    return registered;
  }
  const local = register(data.pages,false);
  for (const p of pages.values()) if (p.under) {
    const parent = pages.get(p.under);
    check(parent && !parent.under && (!parent.each || p.each === parent.each),'pages.'+p.page+'.under');
  }
  const roots = local.filter(key => !pages.get(key)!.under);
  const groups: Group[] = [];
  if (data.menu === undefined) {
    check(roots.length === 1,'menu required');
    groups.push({pages:roots});
  } else {
    check(Array.isArray(data.menu) && data.menu.length && data.menu.length <= 3,'menu');
    const seen = new Set<string>();
    for (const item of data.menu) {
      const group = fields(item,'menu group',['pages'],['label']);
      const keys = names(group.pages,'menu pages',12);
      for (const key of keys) {
        check(!seen.has(key) && pages.has(key),'menu duplicate or missing page');
        seen.add(key);
      }
      groups.push({pages:keys,...(group.label !== undefined && {label:label(group.label,'menu label',24)})});
    }
    check(seen.size <= 12 && roots.every(key => seen.has(key)),'menu coverage');
  }
  if (review.project) {
    check(/^[a-f0-9]{64}$/.test(review.project.revision),'project revision');
    groups.push({label:label(review.project.name,'project name',24),pages:register(review.project.pages,true)});
  }
  return { pin,title,nouns,icon,place,kind,groups,pages,settings:!!manifest.settings,
    site:review.site,stage:review.stage,generation:review.generation,
    revision:review.project?.revision ?? null };
}
