// Central ownership retains the listener, authenticated dispatcher and all writes.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import type { Value } from '../../../internal/persistence/gateway.ts';
import type { PackageGuideReview } from '../../../internal/plugin/installation-manual.mts';
import { withInputSchema, type Binding } from '../../../internal/operations/catalogue.mts';
import { resourceInventory } from '../../../internal/operations/registration.mts';
import type { Identity } from './identity.ts';
import { coreCatalogue, coreGuideDigest, coreManualHost } from './manual-core.ts';
import { installedManual, type Consent, type GuideRegistry } from './installed-manual.ts';
import { installationManual } from './installation-manual-reader.ts';
import { defineOperation, type OperationHost } from './mcp/dispatch.ts';
import { manualContracts, manualTools, type ManualAgentReview } from './mcp/manual-tools.ts';

type Input = Record<string, string>;
type Transaction = { value: Value; review: ManualAgentReview; approval?: Consent };
export type ManualOperationHost = OperationHost<Transaction, Input>;
type Json = null | boolean | number | string | Json[] | { [name: string]: Json };

// Ordinary installed HTTP needs no agent grant. A missing stage host exposes
// only the sealed core inventory, never a package discovered on disk.
export function manualReader(origin: string, identity: Pick<Identity,'current'>, drafts: Pool,
    guides?: ReturnType<typeof installedManual>) {
  let human: ReturnType<typeof coreManualHost> | undefined;
  return (req: IncomingMessage, res: ServerResponse) => {
    const path = (req.url ?? '').split('?',1)[0]!;
    if (path !== '/docs' && !path.startsWith('/docs/')) return false;
    human ??= coreManualHost(identity,drafts,guides);
    return installationManual(req,res,origin,human);
  };
}

export function localManual(settings: {
  origin: string; identity: Pick<Identity, 'current'>; drafts: Pool;
  store: string; reviews: readonly PackageGuideReview[]; registry: GuideRegistry;
  operations: ManualOperationHost;
}) {
  const { origin, identity, drafts, store, reviews, registry, operations } = settings;
  if (new URL(origin).origin !== origin || !/^https?:/.test(origin)) throw Error('Invalid manual origin');
  const guides = installedManual(store, reviews, registry);
  const route = manualReader(origin,identity,drafts,guides);
  const core = coreCatalogue(), revision = coreGuideDigest();
  const bindings: Binding[] = [];
  const modules = manualContracts().map(contract => {
    const binding: Binding = {
      owner: 'core', id: 'core.docs.' + contract.action, revision, major: 1, kind: 'read', target: 'stage',
      purpose: contract.description, input: contract.name, output: contract.name + '.result',
      errors: 'manual-v1', checks: ['creator', 'stage', 'delegation', 'guide-consent'],
      preconditions: ['current-binding'], retry: 'read', jobs: 'none', retention: 'none',
      preview: null, reverse: null, verify: 'core.docs.describe', guide: 'apps/server/manual-core.md',
    };
    bindings.push(withInputSchema(binding, contract.inputSchema));
    return defineOperation<Transaction & { now: () => number }, Input, Json>({
      binding, inputSchema: contract.inputSchema as Parameters<typeof defineOperation>[0]['inputSchema'],
      decode: contract.decode,
      hold(principal, descriptor, target, run) {
        return operations.hold(principal, descriptor, target, held => {
          const { scope, transaction } = held, { review } = transaction;
          return run({ ...held, transaction: { ...transaction, now: held.now },
            allowed: async operation => {
              if (scope.source.kind !== 'core' || scope.source.revision !== revision ||
                  scope.resource !== 'core/docs' || review.agent !== scope.agent || review.site !== scope.site ||
                  review.stage !== scope.stage || review.current !== true || review.authenticated !== true ||
                  !Number.isSafeInteger(review.expires) || held.now() >= review.expires ||
                  !['read', 'discover'].includes(review.access)) return false;
              // A body search also needs a saved read pin. A discovery-only
              // review never executes the full-text search or reads a body.
              if (review.access === 'discover' && !['search', 'describe'].includes(contract.action)) return false;
              if (review.access === 'read' && (contract.action === 'search' || contract.action === 'related')) {
                const read = pins.visible(scope, held.saved, held.now()).find(p => p.name === 'core_docs_read_v1');
                if (!read || !await held.allowed(read)) return false;
              }
              return await held.allowed(operation) && held.now() < review.expires;
            } });
        });
      },
      async run(tx, scope, input) {
        // Reuse the dispatcher's held transaction. Never resolve a second credential.
        const grants = guides.agents({ hold: use => use(tx.review, tx.now(), tx.value, tx.approval) });
        const reply = await manualTools(scope, grants, core).call(contract.name, input);
        return JSON.parse(JSON.stringify(reply.structuredContent)) as Json;
      },
      project: result => result,
    });
  });
  const pins = resourceInventory(bindings);
  return {
    modules, pins,
    route,
  };
}
