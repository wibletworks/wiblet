import type {Pool} from 'pg';
import type {Session} from '../identity.ts';
import {sessionHost,PEOPLE_TURN} from '../database.ts';
import {ownerLineage} from '../owner-lineage.ts';
import type {Publishing} from '../releases/gateway.ts';
import {canonical,sha256} from '../../../../internal/publishing/delivery.ts';
import {testProject} from './test-project.ts';
import {testOwnerSeo} from './installed-seo.ts';
import {detachedPages,reviewTestRelease,type TestRelease} from './test-release.ts';
import type {PageParser} from './approved-pages.ts';
import type {Value} from '../../../../internal/persistence/gateway.ts';

type Rules=Parameters<typeof testProject>[0]['rules'];
export interface TestRegistration {
  installation:string;site:string;publishing:Publishing;
  design:string;rules:Rules;signal:AbortSignal;
  // The supervisor holds the installation and isolated Test management system.
  current(v:Value):Promise<boolean>;
  record:TestRelease['access']['record'];
}
export function privateTestRegistration(input:TestRegistration) {
  const {installation,site,publishing,design,signal,current,record}=input;
  const rules=structuredClone(input.rules);
  const folder=publishing.folder;
  if(!folder||publishing.destination!=='test'||publishing.design.id!==design||!installation||!site||
    typeof current!=='function'||typeof record!=='function'||signal.aborted)throw Error('No private Test registration');
  const contract=publishing.design.design.contract;
  if(contract.parts||contract.entries||rules.some(rule=>[rule.addressColumn,rule.modeColumn,rule.column].some(k=>
    !['text','long-text'].includes(contract.fields[k]?.type??'')||
    !publishing.schema.fields.some(f=>f.id===k&&['text','long-text'].includes(f.type)))))
    throw Error('Unsupported Test field contract');
  const live=async(v:Value)=>!signal.aborted && publishing.destination==='test' && publishing.folder===folder &&
    publishing.design.id===design && await current(v)===true &&
    await v('SELECT installation.site()',[])===site && !signal.aborted;
  const release=testProject({installation,site,folder,design,rules,
    async currentSchema(v,id,rule){
      if(id!==design||!await live(v))return false;
      await v('SELECT pg_advisory_xact_lock_shared(drafts.structure_turn($1))',[site]);
      // Lock physical identity before reading the latest committed edit in a new statement.
      const physical=await v(`SELECT d.id FROM drafts.site_drafts m JOIN drafts.drafts d ON d.id=m.draft
        WHERE m.site=$1 AND m.name=$2 FOR UPDATE OF d`,[site,rule.draft]);
      if(physical!==rule.route)return false;
      return await v(`SELECT EXISTS(SELECT FROM drafts.read_draft($1) d
        WHERE d.body->>$2=$3 AND d.body ? $4 AND d.body ? $5
          AND d.body->>$5 IN ('inherit','override','omit'))`,
        [physical,rule.addressColumn,rule.path,rule.column,rule.modeColumn])==='t';
    },
    access:{
      async authorize(v,p,s){
        if(s.installation!==installation||s.site!==site||s.workspace!=='main'||s.stage!=='test'||s.destination!=='test'||
          s.agent!==p.actor||s.sponsor!==p.sponsor||!await live(v)||
          await v('SELECT releases.owns($1,$2)',[site,p.sponsor])!=='t')return;
        const chain=p.kind==='agent'?await ownerLineage(v,site,p.sponsor,p.actor):null;
        if(p.kind==='agent'&&!chain)return;
        return sha256(canonical([installation,site,design,p.actor,p.sponsor,s.resource,s.restrictions,
          String(chain?.ownerEpoch),String(chain?.credentialsEpoch)]));
      },
      async clear(v,p,_s,bundle){
        // Dedicated fixed-record projects only. Reject linked/private dependencies we cannot prove.
        const raw=await v(`SELECT c.body FROM releases.bundles b JOIN releases.contents c
          ON c.hash=b.manifest::jsonb->>'content' WHERE b.hash=$1 AND octet_length(c.body)<=4194304`,[bundle]);
        if(!raw)return false;
        const data=JSON.parse(raw);
        if(!data.records||typeof data.records!=='object'||Array.isArray(data.records)||
          Object.keys(data).some(k=>k!=='records'&&k!=='links')||Object.keys(data.links??{}).length)return false;
        const rows=Object.entries(data.records);
        if(!rows.length||rows.length>200)return false;
        for(const [name,body] of rows){
          if(!body||typeof body!=='object'||Array.isArray(body)||
             Object.values(body).some(x=>x!==null&&!['string','boolean','number'].includes(typeof x)))return false;
          if(await v(`SELECT $5::jsonb <@ to_jsonb(drafts.granted_fields($1,$2,$3,'read'))
            AND $5::jsonb <@ to_jsonb(drafts.granted_fields($1,$2,$4,'read'))`,
            [site,name,p.actor,p.sponsor,JSON.stringify(Object.keys(body))])!=='t')return false;
        }
        return await live(v);
      },
      record,
    }});
  return {
    runtime:(browser:Parameters<typeof detachedPages>[0])=>({release,browser}),
    owner(pool:Pool,session:Session,parse:PageParser){
      const person=Object.freeze({...session});
      const host=sessionHost(pool,person,PEOPLE_TURN);
      const review=reviewTestRelease(release,parse,signal);
      return testOwnerSeo(host,review,async(v,p)=>p.agent===person.actor&&await live(v)&&
        await v('SELECT identity.hold_session($1,$2)',[person.id,person.actor])==='t',
        {installation,site,workspace:'main',stage:'test',agent:person.actor,sponsor:person.actor,
          grant:'test-owner-session',client:'workbench'});
    },
  };
}
