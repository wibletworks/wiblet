import { isDeepStrictEqual } from 'node:util';
import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import type { ResourceScope, HeldResource } from '../../../../internal/operations/registration.mts';
import { attentionOperations } from '../attention/operations.ts';
import { operator, permitted, type Access, type Authorize } from '../attention/queue.ts';
import { composeOperations, operationTools, type AuthenticatedPrincipal, type VerifiedBinding } from '../mcp/dispatch.ts';
import { network, type RemoteTools } from '../mcp/network.ts';

export type Grant = {
  principal: AuthenticatedPrincipal; scope: ResourceScope; saved: HeldResource<unknown>['saved']; access: Access;
};
type Issuer = (value: Value, binding: VerifiedBinding) => Promise<Grant | null>;
type Verify = Parameters<typeof network>[1];

// One private fixture mount. Production assemblers should register the same
// family with their shared dispatcher. No listener, credential source or default grant.
export function mountReview(host: Host, session: Authorize, issue: Issuer,
  revision: string, origin: string, verify: Verify, clock = Date.now) {
  // Never pin a fresh selection during discovery. Read the issuer's saved grant.
  async function resolve(binding: VerifiedBinding) {
    const saved = structuredClone(await host.transact(v => issue(v,binding)));
    if (!saved || saved.principal.stage !== 'test') return null;
    const { principal,scope,access } = saved;
    if (principal.sponsor !== binding.creatorId || principal.client !== binding.clientId ||
        principal.grant !== binding.grantId || !saved.saved) return null;
    const live = async (value: Value) => isDeepStrictEqual(saved,await issue(value,binding)) ? access : null;
    const family = attentionOperations(revision,{
      hold(p,_d,_target,run) {
        return host.transact(async value => {
          if (!isDeepStrictEqual(p,principal)) throw Error('Review unavailable');
          const current = () => live(value);
          return run({ transaction:{ value,current },grant:p.grant,client:p.client,scope,saved:saved.saved,
            now:clock, allowed:async () => !!await current() });
        });
      },
    });
    const tools = operationTools(composeOperations(family.modules,[]),async b => {
      if (!isDeepStrictEqual(b,binding) || !await host.transact(live)) return null;
      permitted(access,'status',clock());
      return principal;
    });
    const api = await tools.resolve(binding);
    if (!api) return null;
    return {
      async list() {
        const first = clock();
        const result = await tools.list(api);
        if (!await host.transact(live)) return [];
        const last = clock();
        if (last < first) return [];
        permitted(access,'status',last);
        const pins = family.inventory.visible(scope,saved.saved,last);
        return result.every(tool => pins.some(pin => pin.name === tool.name)) ? result : [];
      },
      call:(name:string,args:Record<string,unknown>) => tools.call(api,name,args),
    };
  }
  type Api = NonNullable<Awaited<ReturnType<typeof resolve>>>;
  const tools: RemoteTools<Api> = { resolve,list:api => api.list(),call:(api,name,args) => api.call(name,args) };
  return {
    native:operator(host,session,clock),
    /** For a host whose sign-in builds the network itself, as remoteManagement does. */
    tools,
    mcp:network<Api>(origin,verify,tools),
  };
}
