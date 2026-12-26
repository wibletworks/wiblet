import type { PageLink } from '../../../admin/src/contracts.ts';
import { canonical,digestOf,sha256,type Activation,type Manifest } from '../../../../internal/publishing/delivery.ts';
import { letterOf,type StageId } from '../releases/stages.ts';
import type { readApprovedHtml } from './approved-page-html.ts';

export type Site = { installation:string; site:string; workspace:'main'; stage:StageId; destination:StageId };
export type ApprovedPagesSource = {
  activation:Pick<Activation,'format'|'releaseId'|'generation'|'bundle'|'approved'>;
  inventory:{ target:Site & {candidateId:string;digest:string}; origin:string; access:'open'|'private'; search:boolean;
    policy:number; manifest:Manifest; redirects:readonly unknown[] };
  files:ReadonlyMap<string,string>;
  completeAccess:true;
};
export type PageParser = (html:string)=>Promise<ReturnType<typeof readApprovedHtml>>;
export const listings = ['private','stage-excluded','noindex','bot-restricted','no-block-observed'] as const;
export const issues = ['title-missing','title-multiple','title-duplicate','description-missing','description-multiple',
  'description-duplicate','canonical-missing','canonical-multiple','canonical-invalid','canonical-alternate',
  'broken-link','unreachable','jsonld-invalid','image-alt'] as const;
// Extracted from seo-first-slice.patch's SeoPage. Keep the incoming count separate from outgoing targets.
interface SeoPage extends PageLink { title: string | null; description: string | null; /** Approved local preferred address only. */ preferred: string | null; /** It asks them to stay away. */ hidden: boolean; /** How many other pages link to it. */ links: number }
export interface Page extends SeoPage {
  address:string; listing:typeof listings[number]; outgoing:string[]; broken:number; depth:number|null;
  structured:number; invalidJson:number; imagesWithoutAlt:number; findings:(typeof issues[number])[];
}

const hex = (s:string)=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
const safePath = (p:string)=>typeof p==='string' && /^\/[a-zA-Z0-9_~./-]{0,511}$/.test(p) &&
  !p.startsWith('/-/') && !p.includes('//') && new URL(p,'https://local.invalid').pathname===p;

// Pin the host's independently verified release and policy. A digest alone grants no access.
export function approvedPagesBinding(copy:ApprovedPagesSource) {
  const {activation:a,inventory:s} = copy;
  const {target:t,manifest:m} = s, grant = a.approved;
  if (copy.completeAccess!==true || t.workspace!=='main' || t.stage!==t.destination ||
      !['dev','test','production'].includes(t.stage) || a.format!==1 || !Number.isSafeInteger(a.generation) || a.generation<1 ||
      a.releaseId!==letterOf(t.stage)+'-'+a.generation || !Number.isSafeInteger(s.policy) || s.policy<1 ||
      !grant || grant.policy!=='p'+s.policy || typeof grant.approval!=='string' || !/^[1-9][0-9]{0,18}$/.test(grant.approval) ||
      typeof t.candidateId!=='string' || !/^c-[1-9][0-9]{0,18}$/.test(t.candidateId) || grant.candidateId!==t.candidateId ||
      typeof t.digest!=='string' || !/^sha256:[0-9a-f]{64}$/.test(t.digest) || grant.digest!==t.digest ||
      !['open','private'].includes(s.access) || typeof s.search!=='boolean' || typeof s.origin!=='string' ||
      s.origin.length>512 || URL.parse(s.origin)?.origin!==s.origin ||
      !(s.origin.startsWith('https://') || t.stage!=='production' && /^http:\/\/127\.0\.0\.1:\d+$/.test(s.origin)) ||
      !Array.isArray(s.redirects) || s.redirects.length || m.format!==1 || 'redirects' in m ||
      !Array.isArray(m.pages) || !m.pages.length || m.pages.length>1000 || !Array.isArray(m.media) || m.media.length>2000 ||
      ![m.content,m.design,m.missing].every(hex) || digestOf(m)!==a.bundle) return;
  return sha256(canonical(['approved-pages-v1',a,t,s.origin,s.policy,s.access,s.search]));
}

export async function buildPages(copy:ApprovedPagesSource,parse:PageParser,onBroken?:(path:string,position:number)=>void) {
  const {manifest,origin,access,search} = copy.inventory;
  const sources = new Map<string,{html:string;label:string;file:string}>(), media = new Set<string>();
  let bytes=0, links=0;
  for (const {path,file,label} of manifest.pages) {
    const html = copy.files.get(file);
    if (!safePath(path) || sources.has(path) || typeof label!=='string' || label.length>1024 || typeof html!=='string' || Buffer.byteLength(html)>262144 ||
        (bytes+=Buffer.byteLength(html))>4194304 || sha256(html)!==file) throw Error('Incomplete page');
    sources.set(path,{html,label,file});
  }
  for (const {path,file} of manifest.media) {
    if (!safePath(path) || sources.has(path) || media.has(path) || !hex(file)) throw Error('Ambiguous route');
    media.add(path);
  }
  const pages = new Map<string,Page>(), titles = new Map<string,Page>(), descriptions = new Map<string,Page>();
  // A repeated file shares the parse within this hold. Relative URLs still resolve against each page path.
  const parsed = new Map<string,Awaited<ReturnType<PageParser>>>();
  for (const [path,{html,label,file}] of sources) {
    const d = parsed.get(file) ?? await parse(html);
    parsed.set(file,d);
    if (d.links.length>500 || (links+=d.links.length)>20000 || d.links.some(x=>x.length>2048) ||
        [...d.titles,...d.descriptions].some(v=>typeof v!=='string'||v.length>8192)) throw Error('Page limit');
    const findings:Page['findings'] = [];
    const title = d.titles.length===1 && d.titles[0] || null;
    const description = d.descriptions.length===1 && d.descriptions[0] || null;
    if (!title) findings.push(d.titles.length>1?'title-multiple':'title-missing');
    if (!description) findings.push(d.descriptions.length>1?'description-multiple':'description-missing');
    const address = origin+path;
    let canonical:string|null=null;
    const raw = d.preferred[0];
    if (d.preferred.length>1) findings.push('canonical-multiple');
    else if (raw===undefined) findings.push('canonical-missing');
    else if (!raw.startsWith(origin+'/') || !sources.has(raw.slice(origin.length))) findings.push('canonical-invalid');
    else {
      canonical=raw;
      if (canonical!==address) findings.push('canonical-alternate');
    }
    const targets=new Set<string>();
    let broken=0;
    for (const [index,href] of d.links.entries()) {
      const url=URL.parse(href,address);
      if (!url) { broken++; onBroken?.(path,index+1); continue; }
      if (url.origin!==origin || !['http:','https:'].includes(url.protocol) || media.has(url.pathname) || url.pathname.startsWith('/-/')) continue;
      if (sources.has(url.pathname)) targets.add(url.pathname);
      else { broken++; onBroken?.(path,index+1); }
    }
    if (broken) findings.push('broken-link');
    if (d.invalidJson) findings.push('jsonld-invalid');
    if (d.imagesWithoutAlt) findings.push('image-alt');
    const listing = access==='private'?'private':!search?'stage-excluded':
      d.noindex?'noindex':d.restricted?'bot-restricted':'no-block-observed';
    const page:Page = {path,label,address,title,description,preferred:canonical,hidden:d.noindex||d.restricted,listing,outgoing:[...targets],links:0,broken,depth:null,
      structured:d.structured,invalidJson:d.invalidJson,imagesWithoutAlt:d.imagesWithoutAlt,findings};
    for (const [value,index,code] of [[title,titles,'title-duplicate'],[description,descriptions,'description-duplicate']] as const) {
      if (!value) continue;
      const key=value.toLowerCase(), first=index.get(key);
      if (!first) index.set(key,page);
      else { if (!first.findings.includes(code)) first.findings.push(code); findings.push(code); }
    }
    pages.set(path,page);
  }
  const all=[...pages.values()];
  for (const page of all) for (const path of page.outgoing) if (path!==page.path) pages.get(path)!.links++;
  const home=pages.get('/');
  if (home) {
    home.depth=0;
    const queue=[home];
    for (const from of queue) for (const to of from.outgoing) {
      const next=pages.get(to)!;
      if (next.depth===null) { next.depth=from.depth!+1; queue.push(next); }
    }
    for (const page of all) if (page.depth===null) page.findings.push('unreachable');
  }
  return {all,counts:{ pages:all.length,links:all.reduce((n,p)=>n+p.outgoing.length,0),broken:all.reduce((n,p)=>n+p.broken,0),
    findings:all.reduce((n,p)=>n+p.findings.length,0),affected:all.filter(p=>p.findings.length).length,
    unreachable:home ? all.filter(p=>p.depth===null).length : null,
    listing:Object.fromEntries(listings.map(state=>[state,all.filter(p=>p.listing===state).length])) }};
}
