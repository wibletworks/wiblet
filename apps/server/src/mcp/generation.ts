import {readFileSync} from 'node:fs';
import type {Pool} from 'pg';
import type {Session} from '../identity.ts';
import {sessionHost,PEOPLE_TURN} from '../database.ts';
import {installedCredentials} from '../agent-credentials.ts';
import type {ApprovedIssuer} from './installed-https.ts';
import {deployment,registeredClient,registration,type Registration,type Deployment} from './registered-client.ts';
import {prepareRegistration} from './prepare-registration.ts';
import {consentPage} from './consent-page.ts';

export function prepareTestIssuer(pools:Parameters<typeof prepareRegistration>[0],
    target:Deployment,input:Registration,secret:string){
  const registration=prepareRegistration(pools,target,input,secret);
  return {...registration,async migrate(){
    await registration.migrate();
    await pools.writer.query(readFileSync(new URL('./owner-generations.sql',import.meta.url),'utf8'));
    await pools.writer.query(readFileSync(new URL('./owner-enrolment.sql',import.meta.url),'utf8'));
  }};
}

// Opaque, immutable OAuth grant references only. A raw key ID or a client label
// is never treated as authorization. Rotation cannot change this reference.
export function registeredIssuer(selected:Deployment,input:Registration):ApprovedIssuer{
  const target=deployment(selected),{installation,workspace,site,stage}=target;
  const {clientId,origin,callback}=registration(input);
  const approved=registeredClient(input);
  if(workspace!=='main')throw Error('Expected main workspace');
  return {clientId,origin,callback,render:consentPage(target),
    async candidates(v,asked,human,client){
      if(asked.installation!==installation||asked.site!==site||asked.stage!==stage||
        asked.workspace!==workspace||client!==clientId||!await approved(v,target,human,client))return [];
      const ids=await v(`SELECT json_agg(e.grant_id ORDER BY e.created_at DESC)::text
        FROM installation.owner_enrolments e JOIN drafts.delegations d ON e.actor=d.actor
        WHERE e.installation=$1 AND e.workspace=$2 AND e.stage=$3 AND e.client_id=$4
        AND d.site=$5 AND d.sponsor=$6 AND d.expires_at>clock_timestamp()`,
        [installation,workspace,stage,client,site,human]);
      return ids?JSON.parse(ids):[];
    },
    async readIssued(v,grant){
      if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(grant))return null;
      const raw=await v(`SELECT json_build_array(d.actor,d.sponsor,d.owner_epoch::text,d.credentials_epoch::text)::text
        FROM installation.owner_enrolments e JOIN drafts.delegations d ON e.actor=d.actor
        JOIN drafts.agent_reaches a ON a.actor=d.actor AND a.owner_v1
        WHERE e.grant_id=$1 AND e.installation=$2 AND e.workspace=$3 AND e.stage=$4
        AND e.client_id=$5 AND d.site=$6 AND d.expires_at>clock_timestamp()
        AND installation.test_client_term(d.site,d.sponsor,e.client_id,d.owner_epoch,d.credentials_epoch)`,
        [grant,installation,workspace,stage,clientId,site]);
      if(!raw)return null;
      const [agent,sponsor,owner,credentials]=JSON.parse(raw);
      if(!owner||!credentials||!await approved(v,target,sponsor,clientId))return null;
      return {principal:{...target,agent,sponsor,grant,client:clientId},mode:'owner-v1',
        ownerEpoch:BigInt(owner),credentialsEpoch:BigInt(credentials)};
    }};
}

// Explicit owner issuance only. Consent can select, never create. The one-time
// key does not leave this transaction or become an OAuth access token.
export function enrolTestOwner(pool:Pool,session:Session,target:Deployment,
    input:Registration,request:{operationId:string;hours:number|'never'}){
  const source=registeredIssuer(target,input);
  const {site,installation,stage,workspace}=deployment(target);
  const approved=registeredClient(input);
  return sessionHost(pool,session,PEOPLE_TURN).transact(async v=>{
    if(!await approved(v,target,session.actor,source.clientId))throw Error('Client approval unavailable');
    const service=installedCredentials({transact:run=>run(v)},site,{session});
    const issue=await service.issue({client:source.clientId,preset:'owner-v1',operationId:request.operationId,hours:request.hours});
    if(issue.status!=='issued')throw Error('Owner issuance refused');
    const grant=await v(`INSERT INTO installation.owner_enrolments(actor,installation,workspace,stage,client_id)
      VALUES ($1,$2,$3,$4,$5) RETURNING grant_id`,[issue.id,installation,workspace,stage,source.clientId]);
    const current=grant && await source.readIssued(v,grant);
    if(!current||current.principal.sponsor!==session.actor||current.principal.agent!==issue.id)throw Error('Owner binding refused');
    return {grant,expiresAt:issue.expiresAt};
  });
}
