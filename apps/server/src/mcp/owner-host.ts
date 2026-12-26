import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool } from 'pg';
import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import { draftsHost, PEOPLE_TURN } from '../database.ts';
import type { Session } from '../identity.ts';
import { ownerLineage } from '../owner-lineage.ts';
import { strictIdentity, strictOptions } from '../strict-identity.ts';
import { clientDocuments, remoteManagement, type BrowserPage } from './oauth.ts';
import type { Binding, RemoteTools } from './network.ts';
import { deployment, registeredClient, registration, type Deployment, type Registration } from './registered-client.ts';

type Option = Readonly<{ id:string; label:string; expires:number|'never'; preset:'Full Owner'|'Scoped' }>;
type Action = RemoteTools<Binding>;

// The central dispatcher owns the mapping from an opaque grant generation to an
// existing agent. Every callback runs inside the transaction that holds approval.
export interface OwnerRuntime {
  candidates(value: Value, target: Deployment, creator: string, client: string): Promise<readonly string[]>;
  read(value: Value, target: Deployment, binding: Readonly<Binding>): Promise<{ actor:string; label:string } | null>;
  list(value: Value, target: Deployment, actor: string): ReturnType<Action['list']>;
  call(value: Value, target: Deployment, actor: string, name:string, input:Record<string,unknown>): ReturnType<Action['call']>;
  render(page: BrowserPage, choices: readonly Option[]): Promise<string>;
}

export function ownerTools(host: Host, selected: Deployment, input: Registration, runtime: OwnerRuntime) {
  const target = deployment(selected), approved = registeredClient(input);
  async function read(value: Value, binding: Binding) {
    const { creatorId, grantId, clientId } = binding;
    if (!grantId.trim() || !await approved(value,target,creatorId,clientId)) return null;
    const grant = await runtime.read(value,target,Object.freeze({...binding}));
    if (!grant) return null;
    const preset = await value('SELECT owner_v1 FROM drafts.agent_reaches WHERE actor=$1',[grant.actor]);
    let expires: Option['expires'];
    if (preset==='t') {
      const chain = await ownerLineage(value,target.site,creatorId,grant.actor);
      if (!chain) return null;
      expires = chain.links.at(-1)!.expires;
    } else {
      // held_owner_chain only applies to Full Owner. A direct scoped grant must
      // keep its own term and the ordinary dispatcher still applies every scope.
      if (preset!==undefined && preset!=='f') return null;
      await value('SELECT drafts.hold_delegation($1)',[grant.actor]);
      const until = await value(`SELECT floor(extract(epoch FROM d.expires_at)*1000)::text
        FROM drafts.delegations d WHERE installation.test_client_term($1,$2,$3,d.owner_epoch,d.credentials_epoch)
        AND d.site=$1 AND d.sponsor=$2 AND d.actor=$4 AND d.issuer IS NULL
        AND installation.site()=$1 AND isfinite(d.expires_at) AND d.expires_at>clock_timestamp()`,
        [target.site,creatorId,clientId,grant.actor]);
      if (!until || !Number.isSafeInteger(Number(until)) || Number(until)<=0) return null;
      expires=Number(until);
    }
    const option: Option = { id:grantId, label:grant.label, expires, preset:preset==='t' ? 'Full Owner' : 'Scoped' };
    return { actor:grant.actor, option };
  }
  const tools: Action = {
    resolve(binding) {
      const copy = Object.freeze({...binding});
      return host.transact(async value => await read(value,copy) ? copy : null);
    },
    list(binding) {
      return host.transact(async value => {
        const grant = await read(value,binding);
        return grant ? runtime.list(value,target,grant.actor) : [];
      });
    },
    call(binding,name,input) {
      return host.transact(async value => {
        const grant = await read(value,binding);
        if (!grant) throw Error('Access ended');
        return runtime.call(value,target,grant.actor,name,input);
      });
    },
  };
  async function choices(session: Session, clientId: string) {
    const { actor:creatorId, id } = session;
    return host.transact(async value => {
      if (!id || await value('SELECT identity.hold_strict_session($1,$2)',[id,creatorId])!=='t' ||
          !await approved(value,target,creatorId,clientId)) return [];
      const options: Option[] = [];
      for (const grantId of new Set(await runtime.candidates(value,target,creatorId,clientId))) {
        const grant = await read(value,{creatorId,clientId,grantId});
        if (grant) options.push(grant.option);
      }
      return options;
    });
  }
  return { tools, choices };
}

// Caller owns the two restricted pools and the outer management HTTP listener.
export function ownerHost(pools: { identity:Pool; drafts:Pool }, secret:string, target:Deployment,
    input:Registration, runtime:OwnerRuntime) {
  const { origin,callback,clientId } = registration(input);
  const host = draftsHost(pools.drafts,async value=>{ await value(PEOPLE_TURN,[]); });
  const { tools,choices } = ownerTools(host,target,input,runtime);
  const identity = strictIdentity(pools.identity,origin,secret);
  const request = new AsyncLocalStorage<{ session?:Session }>();
  const documents = { ...clientDocuments([]), permits:(id:string)=>id===clientId };
  const route = remoteManagement(strictOptions(pools.identity,origin,secret),origin,[callback],tools,documents,
    async page => {
      if (page.page==='login') return runtime.render(page,[]);
      const session = request.getStore()?.session;
      if (!session || page.creatorId!==session.actor) throw Error('Admission ended');
      return runtime.render(page,await choices(session,page.clientId));
    }, async headers => {
      const session = await identity.current(headers);
      const held = request.getStore();
      if (!session || !held) return null;
      held.session = session;
      return session;
    });
  return Object.freeze({ identity, async handle(req:Request) {
    const path = new URL(req.url).pathname;
    if (path==='/api/auth/oauth2/register') return new Response(null,{status:404});
    const response = await request.run({},()=>route(req));
    if (path==='/.well-known/oauth-authorization-server/api/auth' && response?.ok) {
      const metadata = await response.json() as Record<string,unknown>;
      delete metadata.registration_endpoint;
      return Response.json(metadata,{headers:{'cache-control':'no-store'}});
    }
    return response;
  } });
}
