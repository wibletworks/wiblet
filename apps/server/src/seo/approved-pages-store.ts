import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import { canonical,sha256,type Activation,type Manifest } from '../../../../internal/publishing/delivery.ts';
import { marked,readStage } from '../../../../internal/publishing/access.ts';
import { TERMS,type Terms } from '../releases/stages.ts';
import { approvedPagesBinding,type ApprovedPagesSource } from './approved-pages.ts';
import { approvedPagesService,type PagesScope,type PagesTransaction,type PagesResult } from './approved-pages-contract.ts';

type Principal = {kind:'person'|'agent';actor:string;sponsor:string};
type Receipt = Parameters<PagesTransaction['record']>[0];
// The host binds this folder to the destination. Project only non-secret policy fields.
export async function releaseStagePolicy(folder:string) {
  if (!await marked(folder)) return;
  const stage=await readStage(folder);
  if (stage) return {id:stage.id,access:stage.access,search:stage.search};
}
export interface PagesHost {
  database:Host;
  // Selected by the authenticated installation/site/stage binding, never a client path.
  delivery:{stage():ReturnType<typeof releaseStagePolicy>;live():Promise<Activation|null>;manifest(hash:string):Promise<Manifest>};
  parse:PagesTransaction['parse'];
  // Central owner holds session, exact grant, whole metadata and history authority through commit.
  authorize(v:Value,person:Readonly<Principal>,scope:Readonly<PagesScope>):Promise<string|undefined>;
  // Same-transaction release gateway visibility check (including private fields and linked targets).
  clear(v:Value,subject:Readonly<Principal>,scope:Readonly<PagesScope>,bundle:string):Promise<boolean>;
  record(v:Value,event:Receipt):Promise<void>;
}

const history = `SELECT c.fixed::text FROM releases.activations x
  JOIN releases.candidates c ON x.candidate=c.id AND c.site=x.site AND c.destination=x.destination AND c.bundle=x.bundle
  JOIN releases.approvals a ON a.candidate=c.id AND a.digest=c.digest
  JOIN releases.bundles b ON b.hash=x.bundle
  JOIN releases.contents body ON body.hash=c.content AND c.content=b.manifest::jsonb->>'content'
  WHERE x.site=$1 AND x.destination=$2 AND x.generation=$3::bigint AND x.release=$4 AND x.bundle=$5
    AND c.id=$6 AND c.digest=$7 AND a.id=$8::bigint AND a.policy=$9::bigint AND b.manifest=$10
    AND x.operation=$11 AND x.actor=$12 AND x.at=$13::timestamptz
    AND NOT EXISTS (SELECT FROM releases.activations newer WHERE newer.site=x.site
      AND newer.destination=x.destination AND newer.generation>x.generation)
    AND NOT EXISTS (SELECT FROM (
      SELECT b.manifest::jsonb->>'missing' AS h
      UNION ALL SELECT el->>'file' FROM jsonb_array_elements(b.manifest::jsonb->'pages') el
      UNION ALL SELECT el->>'file' FROM jsonb_array_elements(b.manifest::jsonb->'media') el
    ) required WHERE NOT EXISTS(SELECT FROM releases.files f WHERE f.hash=required.h))`;

// Caller supplies trusted session and current registered scope separately from untrusted input.
export async function readStoredPages(host:PagesHost,principal:Principal,grant:PagesScope,body:unknown):Promise<PagesResult> {
  const input=approvedPagesService.decode(body);
  const person=Object.freeze({...principal});
  const scope=Object.freeze({...grant,source:Object.freeze({...grant.source})});
  const {actor,sponsor,kind}=person;
  if (!input || actor!==scope.agent || sponsor!==scope.sponsor ||
      !(kind==='person' && actor===sponsor || kind==='agent' && actor!==sponsor)) return {status:'denied'};
  try {
    return await host.database.transact(async v=>{
      const tx=await storedPagesTransaction(host,v,person,scope,scope.restrictions);
      return approvedPagesService.run(tx,scope,input);
    });
  } catch { return {status:'denied'}; }
}

// Inside a registered operation, keep the SQL reader and the grant on the same connection.
// releasePin comes from the held resource (a field grant also pins its draft and stable owner).
export async function storedPagesTransaction(host:PagesHost,v:Value,principal:Principal,grant:PagesScope,
    releasePin:string):Promise<PagesTransaction> {
  const person=Object.freeze({...principal});
  const scope=Object.freeze({...grant,source:Object.freeze({...grant.source})});
  const {actor,sponsor,kind}=person;
  if (actor!==scope.agent || sponsor!==scope.sponsor || scope.workspace!=='main' || scope.stage!==scope.destination ||
      !(kind==='person' && actor===sponsor || kind==='agent' && actor!==sponsor) ||
      typeof releasePin!=='string' || !/^[a-f0-9]{64}$/.test(releasePin)) throw Error('Invalid held resource');
  const {site,stage,installation}=scope, workspace='main', destination=stage;
  await v("SELECT set_config('transaction_timeout','7s',true), set_config('lock_timeout','3s',true)",[]);
  let pin:string|undefined, copy:ApprovedPagesSource|undefined;
  const current:PagesTransaction['current']=async()=>{
    const epoch=await host.authorize(v,person,scope);
    if (!epoch) return;
    if (kind==='agent') await v('SELECT drafts.hold_delegation($1)',[actor]);
    const origin=await v('SELECT url FROM releases.destinations WHERE site=$1 AND id=$2 FOR SHARE',[site,stage]);
    if (!origin) return;
    const involved=async()=>await v(`SELECT releases.may($1,$2,$3,'prepare') OR releases.may($1,$2,$3,'approve')
      OR releases.may($1,$2,$3,'publish')`,[site,stage,sponsor])==='t';
    if (!await involved()) return;
    const terms=JSON.parse(await v(TERMS,[site,stage])??'null') as Terms|null;
    if (!terms || !['open','private'].includes(terms.access) || typeof terms.search!=='boolean' ||
        Object.keys(terms).some(k=>!['access','search','after','together','needs','fronts'].includes(k))) return;
    const matchesStage=async()=>{
      const served=await host.delivery.stage();
      return served?.id===stage && served.access===terms.access && served.search===terms.search;
    };
    if (!await matchesStage()) return;
    const delegated=async()=>kind==='person' || await v(`SELECT EXISTS(SELECT FROM drafts.delegations d
      JOIN drafts.agent_reaches r ON r.actor=d.actor WHERE d.site=$1 AND d.actor=$2 AND d.sponsor=$3
      AND r.whole AND d.expires_at>clock_timestamp() AND ($4='open' OR r.private))`,[site,actor,sponsor,terms.access])==='t';
    if (!await delegated()) return;
    const policy=Number(await v('SELECT version FROM releases.policies WHERE site=$1 AND destination=$2 ORDER BY version DESC LIMIT 1',[site,stage]));
    const live=structuredClone(await host.delivery.live());
    if (!live?.approved || live.releaseId!==scope.resource || !/^[a-f0-9]{64}$/.test(live.bundle)) return;
    const key=canonical([live,terms,policy,origin,epoch]);
    if (pin!==undefined && pin!==key) return;
    const {format,releaseId,generation,bundle,approved}=live;
    const {candidateId,digest,approval}=approved;
    const manifest=copy?.inventory.manifest??structuredClone(await host.delivery.manifest(bundle));
    const files=new Map<string,string>();
    const source:ApprovedPagesSource={activation:{format,releaseId,generation,bundle,approved},files,completeAccess:true,
      inventory:{target:{site,installation,workspace,stage,destination,candidateId,digest},manifest,origin,
        policy,access:terms.access,search:terms.search,redirects:[]}};
    if (approvedPagesBinding(source)!==releasePin) return;
    const raw=await v(history,[site,stage,String(generation),releaseId,bundle,candidateId,digest,approval,
      String(policy),canonical(manifest),live.operationId,live.actor,live.at]);
    if (!raw) return;
    const fixed=JSON.parse(raw);
    if (fixed?.destination?.id!==stage || fixed.destination.url!==origin ||
        digest!=='sha256:'+sha256(canonical({site,bundle,fixed}))) return;
    if (await host.clear(v,person,scope,bundle)!==true) return;
    if (!copy) {
      let bytes=0;
      for (const {file} of manifest.pages) {
        if (!/^[a-f0-9]{64}$/.test(file)) return;
        if (!files.has(file)) {
          const encoded=await v("SELECT encode(bytes,'base64') FROM releases.files WHERE hash=$1 AND octet_length(bytes)<=262144",[file]);
          if (encoded===undefined) return;
          const html=Buffer.from(encoded,'base64').toString('utf8');
          if (sha256(html)!==file || Buffer.byteLength(html)>262144) return;
          files.set(file,html);
        }
        if ((bytes+=Buffer.byteLength(files.get(file)!))>4194304) return;
      }
      pin=key;
      copy=source;
    }
    if (canonical(await host.delivery.live())!==canonical(live) || !await matchesStage() ||
        !await involved() || !await delegated() ||
        await host.authorize(v,person,scope)!==epoch) return;
    return {copy,actor,sponsor,epoch,metadataAccess:true,approvedHistory:true};
  };
  return {current,parse:html=>host.parse(html),record:event=>host.record(v,event)};
}
