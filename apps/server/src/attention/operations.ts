import { isDeepStrictEqual } from 'node:util';
import { withInputSchema, type Binding } from '../../../../internal/operations/catalogue.mts';
import { resourceInventory } from '../../../../internal/operations/registration.mts';
import { defineOperation, type OperationHost } from '../mcp/dispatch.ts';
import type { Value } from '../../../../internal/persistence/gateway.ts';
import { atCommit, decode, permitted, review, type Access, type Action, type Command, type View } from './queue.ts';

type Unit = { value: Value; current(): Promise<Access | null> };
const actions = ['status','request','acknowledge','handled'] as const;
const purpose = {
  status:'Inspect the current Test review and evidence age.',
  request:'Request an authorised review without repeating the external job.',
  acknowledge:'Acknowledge this Test review without changing the job.',
  handled:'Record that this review was handled elsewhere. Delivery stays unverified.',
};
const id = (action: Action) => 'core.attention.' + action;
const schema = (action: Action) => ({
  type:'object' as const, additionalProperties:false as const,
  properties: action === 'status' ? {} as Record<string, never> : {
    version:{type:'integer',minimum:1}, request:{type:'string',format:'uuid'}, resource:{type:'string',format:'uuid'},
  },
  required:action === 'status' ? [] : ['version','request','resource'],
});

// Only explicitly saved pins may be offered as a follow-up. Being able to see
// a receipt or request review never implies permission to acknowledge or close.
export function attentionOperations(revision: string, host: OperationHost<Unit,Command | null>) {
  const bindings = actions.map((action): Binding => withInputSchema({
    owner:'core', id:id(action), major:1, revision, target:'stage-record', purpose:purpose[action],
    kind:action === 'status' ? 'read' : action === 'request' ? 'request' : 'act',
    checks:['actor','sponsor','test','current-effect',action], preconditions:['current-review'],
    input:action === 'status' ? 'empty-v1' : 'attention-command-v1', output:'attention-state-v1',
    errors:'attention-errors-v1', retry:action === 'status' ? 'read' : 'same-key',
    retention:'audit', jobs:'none', preview:null, verify:id('status'), reverse:null,
    guide:'apps/server/src/attention/README.md',
  },schema(action)));
  const inventory = resourceInventory(bindings);
  type Call = { execute(input:Command | null):Promise<View> };
  const modules = actions.map((action,i) => defineOperation<Call,Command | null,View>({
    binding:bindings[i]!, inputSchema:schema(action), decode:raw => decode(action,raw),
    hold(p,d,target,use) {
      return host.hold(p,d,target,async held => {
        const { transaction:unit, scope } = held;
        const access = structuredClone(await unit.current());
        const { installation,workspace,site,stage,destination,resource } = scope;
        if (!access || p.stage !== 'test' || scope.source.kind !== 'core' || scope.source.revision !== revision ||
            access.actor !== p.agent || access.sponsor !== p.sponsor ||
            !isDeepStrictEqual(access.target,{ installation,workspace,site,stage,destination,resource }))
          throw Error('Review unavailable');
        const selected = () => inventory.visible(scope,held.saved,held.now());
        const allowed = async () => {
          if (!await held.allowed(d) || !isDeepStrictEqual(access,await unit.current())) return false;
          permitted(access,action,held.now());
          return selected().some(op => op.id === id('status'));
        };
        // registeredService performs its last permission check after projection.
        // Keep only this invocation's private projection until that check returns.
        let pending: { view: View; at: number } | undefined;
        const result = await use({ ...held, allowed, transaction: {
          async execute(input) {
            const at = held.now();
            const view = await review(unit.value,access,action,input ?? {},at);
            const pins = selected();
            const next: View['next'] = [];
            for (const option of view.next) {
              const pin = pins.find(op => op.id === id(option));
              if (pin && await held.allowed(pin)) next.push(option);
            }
            pending = { view:{ ...view,next }, at };
            return pending.view;
          },
        } });
        if (pending) {
          const end = held.now();
          permitted(access,action,end);
          if (end < pending.at || !inventory.visible(scope,held.saved,end).some(pin => pin.id === d.id))
            throw Error('Review unavailable');
          Object.assign(pending.view,atCommit(pending.view,end));
        }
        return result;
      });
    },
    run:(tx,_scope,input) => tx.execute(input), project:result => result,
  }));
  return { inventory, modules };
}
