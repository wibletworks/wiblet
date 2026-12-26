import { withInputSchema, type Binding } from '../../../../internal/operations/catalogue.mts';
import { createHash } from 'node:crypto';
import type { Value } from '../../../../internal/persistence/gateway.ts';
import { credentialCommand, installedCredentials, type AgentCustody } from '../agent-credentials.ts';
import { ownerLineage } from '../owner-lineage.ts';
import { defineOperation, type OperationHost } from './dispatch.ts';

type Transaction = { value: Value; custody: AgentCustody };
type Receipt = { status: string; id: string; expiresAt?: string };
const word = { type: 'string', pattern: '^[A-Za-z0-9_.:-]{1,100}$' };
const flag = { type: 'boolean' };
const ids = { type: 'array', maxItems: 500, items: { type: 'string', minLength: 1, maxLength: 200 } };
const reach = { type: 'object', additionalProperties: false,
  properties: { whole: flag, private: flag, saves: flag, adds: flag, collections: ids, entries: ids },
  required: ['whole','private','saves','adds','collections','entries'] };
const common = { type: 'object', additionalProperties: false } as const;
const schemas = {
  status: { ...common, required: ['operationId'], properties: { operationId: word } },
  issue: { ...common, required: ['operationId','client','hours','reach'], properties: {
    operationId: word, client: { type: 'string', minLength: 1, maxLength: 100 }, reach,
    hours: { oneOf: [{ type: 'integer', minimum: 1, maximum: 720 }, { const: 'never' }] },
  } },
  rotate: { ...common, required: ['operationId','target','generation'], properties: {
    operationId: word, target: word, generation: { type: 'string', pattern: '^(0|[1-9][0-9]{0,18})$' },
  } },
  revoke: { ...common, required: ['operationId','target'], properties: { operationId: word, target: word } },
};
const purposes = {
  status: 'Check the committed receipt for one of your credential operations.',
  issue: 'Issue a granular child grant through the approved private recipient.',
  rotate: 'Replace a live descendant credential without changing its grant.',
  revoke: 'End a grant and its descendants.',
};

const actions = ['issue','rotate','revoke','status'] as const;
function binding(action: typeof actions[number]): Binding {
  const name = 'core.agents.' + action;
  const read = action === 'status';
  return withInputSchema({
    owner: 'core', id: name, major: 1, kind: read ? 'read' : 'key', target: 'installation',
    revision: createHash('sha256').update(name + '/raw-credential/1').digest('hex'),
    purpose: purposes[action], input: name, output: 'credential-receipt', errors: 'credential-v1',
    checks: ['creator','issuer','client','generation','custody'], preconditions: ['current-owner'],
    retry: read ? 'read' : 'reconcile', retention: 'credential-events', jobs: 'none', preview: null,
    verify: 'core.agents.status', reverse: null, guide: 'apps/server/src/agent-credentials.md',
  }, schemas[action]);
}
export const credentialBindings = () => actions.map(binding);

// Supply only when the installed issuer has a verified recipient and a live,
// transaction-bound generation. Nothing here accepts an actor from a tool.
export function credentialOperations(host: OperationHost<Transaction, Record<string, unknown>>) {
  return actions.map(action => {
    return defineOperation<Transaction, Record<string, unknown>, Receipt>({
      binding: binding(action),
      inputSchema: schemas[action],
      decode(raw) {
        if (action === 'status') {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 1 ||
              !('operationId' in raw) || typeof raw.operationId !== 'string' || !new RegExp(word.pattern).test(raw.operationId)) return;
          return { operationId: raw.operationId };
        }
        const parsed = credentialCommand(action,raw);
        // Full Owner creation stays unavailable in both adapters.
        if (!parsed || parsed.issue && 'preset' in parsed.issue.scope) return;
        return raw as Record<string, unknown>;
      },
      hold(principal, descriptor, target, use) {
        return host.hold(principal, descriptor, target, resource => use({
          ...resource,
          allowed: async d => resource.scope.source.kind === 'core' &&
            !!await ownerLineage(resource.transaction.value, principal.site, principal.sponsor, principal.agent) &&
            await resource.allowed(d),
        }));
      },
      async run({ value, custody }, scope, request) {
        if (action === 'status') {
          const raw = await value('SELECT credential_status($1,$2,$3,$4)',
            [scope.site,scope.sponsor,scope.agent,String(request.operationId)]);
          if (!raw) return { status: 'missing', id: String(request.operationId) };
          const receipt = JSON.parse(raw);
          if (!['issue','rotate','revoke'].includes(receipt.action) || typeof receipt.id !== 'string')
            throw Error('Invalid credential receipt');
          return { status: receipt.action, id: receipt.id };
        }
        const service = installedCredentials({ transact: run => run(value) }, scope.site,
          { agent: scope.agent, human: scope.sponsor, custody });
        const result = await service[action](request);
        // The enclosing operation host owns COMMIT. Propagate any refusal so
        // partial writes and staged handoffs roll back together.
        if (result.status === 'ended') return { status: 'ended', id: String(request.target) };
        if ((result.status === 'issued' || result.status === 'rotated') && !('token' in result))
          return { status: result.status, id: result.id, expiresAt: result.expiresAt };
        throw Error('Credential operation did not complete');
      },
      project: result => ({ status: result.status, id: result.id, ...(result.expiresAt ? { expiresAt: result.expiresAt } : {}) }),
    });
  });
}
