// One shared contract for the private admin endpoint and plugin.forms.export v1.
// The held host supplies the complete permitted mapping and the operation page.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { forms111 } from '../../../internal/bridge/forms-pin.ts';

const hash = '^[a-f0-9]{64}$';
const size = 10;
export const formsExportSchema = {
  type:'object', additionalProperties:false,
  required:['v','stage','action','thing','revision','offset','snapshot','personal'],
  properties:{v:{const:1},stage:{const:'test'},action:{const:'export'},
    thing:{enum:['enquiry','question']},revision:{type:'string',pattern:hash},
    offset:{type:'integer',minimum:0,maximum:990,multipleOf:size},
    snapshot:{type:'string',pattern:'^(?:[a-f0-9]{64})?$'},personal:{type:'boolean'}}
} as const;

function need(ok:unknown):asserts ok { if (!ok) throw Error('Unavailable'); }
export function exportQuery(wire:string) {
  need(Buffer.byteLength(wire)<=2048);
  const q=JSON.parse(wire);
  need(q?.v===1 && q.stage==='test' && q.action==='export' && JSON.stringify(q)===wire &&
    same(Object.keys(q).sort(),[...formsExportSchema.required].sort()) &&
    (q.thing==='question'||q.thing==='enquiry') && typeof q.personal==='boolean' &&
    typeof q.revision==='string' && new RegExp(hash).test(q.revision) &&
    Number.isInteger(q.offset) && q.offset>=0 && q.offset<=990 && q.offset%size===0 &&
    typeof q.snapshot==='string' && (q.offset===0?q.snapshot==='':new RegExp(hash).test(q.snapshot)));
  return Object.freeze(q as {v:1;stage:'test';action:'export';thing:'question'|'enquiry';revision:string;
    offset:number;snapshot:string;personal:boolean});
}
type Query=ReturnType<typeof exportQuery>;
type Subject={publisher:string;plugin:string;version:string;digest:string;site:string;stage:'test';
  actor:string;revision:string;binding:string};
type Row={ref:string;version:number};
export type ExportGrant=Subject & {
  operation:'forms.export';major:1;enabled:true;thing:Query['thing'];read:true;export:true;
  personal:readonly string[];expires:number;withdrawn:AbortSignal;
  // Native operation order of authorized refs from the held stage, scoped to this form.
  rows:readonly (Row & {form:string})[];
};
export type ExportPage={result:'page';rows:readonly (Row & {values:Record<string,unknown>})[]};

export function exportInput(q:Query) {
  return {columns:q.personal?['form','state','message']:['form','state'],offset:q.offset,limit:size};
}

export function projectExport(subject:Subject,query:Query,g:ExportGrant,page:ExportPage) {
  const q=exportQuery(JSON.stringify(query));
  need(subject.publisher==='wiblet-works' && subject.plugin==='forms' && subject.version==='1.1.1' &&
    subject.digest===forms111 && subject.site && subject.actor && subject.stage==='test' &&
    typeof subject.binding==='string' && new RegExp(hash).test(subject.binding) &&
    q.revision===subject.revision && Object.entries(subject).every(([key,v])=>g[key as keyof Subject]===v));
  need(g.enabled===true && g.operation==='forms.export' && g.major===1 && g.thing===q.thing &&
    g.read===true && g.export===true && Array.isArray(g.personal) && (!q.personal||g.personal.includes('message')) &&
    g.withdrawn instanceof AbortSignal && !g.withdrawn.aborted && Number.isSafeInteger(g.expires) && Date.now()<g.expires);
  need(Array.isArray(g.rows) && g.rows.length<=1000 && q.offset<Math.max(1,g.rows.length));
  const seen=new Set<string>();
  const mapping=Array.from(g.rows,r=>{
    need(r.form===q.thing && typeof r.ref==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(r.ref)
      && !seen.has(r.ref) && Number.isSafeInteger(r.version) && r.version>0);
    seen.add(r.ref);
    return [r.ref,r.version] as const;
  });
  const snapshot=createHash('sha256').update(JSON.stringify([subject.site,subject.actor,subject.binding,
    subject.digest,q.revision,q.thing,q.personal,mapping])).digest('hex');
  need(!q.offset || snapshot===q.snapshot);
  const selected=mapping.slice(q.offset,q.offset+size);
  need(page.result==='page' && Array.isArray(page.rows) && page.rows.length===selected.length);
  const rows=selected.map(([ref,version],i)=>{
    const row=page.rows[i]!;
    const {form,state,message}=row.values;
    need(row.ref===ref && row.version===version && form===q.thing && typeof state==='string' &&
      ['new','open','handled','spam'].includes(state) &&
      (!q.personal || message===null || (typeof message==='string' && message.length<=65536)));
    return {ref,version,form,state,...(q.personal?{message}:{})};
  });
  const next=q.offset+size<mapping.length?q.offset+size:null;
  const result={v:1,status:'ok',stage:'test',action:'export',thing:q.thing,revision:q.revision,personal:q.personal,
    offset:q.offset,snapshot,next,rows};
  need(Buffer.byteLength(JSON.stringify(result))<=131072);
  return result;
}
