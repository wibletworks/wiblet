import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import { resourceInventory } from '../../../../internal/operations/registration.mts';
import type { Descriptor } from '../../../../internal/operations/catalogue.mts';
import type { AgentCustody } from '../agent-credentials.ts';
import { ownerLineage } from '../owner-lineage.ts';
import { credentialBindings, credentialOperations } from './credential-operations.ts';
import { composeOperations, operationTools, type AuthenticatedPrincipal, type VerifiedBinding } from './dispatch.ts';

type Location = Pick<AuthenticatedPrincipal, 'installation' | 'workspace' | 'site' | 'stage'>;
type Reference = VerifiedBinding & Location;
type Selection = { action: 'list' } | { action: 'call'; input: Record<string, unknown> };
export type CredentialIssuer = {
  // Lock the current client, grant generation and task policy in this transaction.
  // A reference is immutable. Rotation MUST invalidate the previous grantId.
  hold(value: Value, reference: Reference): Promise<Readonly<{
    reference: Reference; agent: string; restrictions: string; custody: AgentCustody;
    allows(operation: Descriptor, target: Selection): Promise<boolean>;
  }> | null>;
};

export function installedCredentialTools(database: Host, location: Location, issuer: CredentialIssuer) {
  const { installation, workspace, site, stage } = location;
  const inventory = resourceInventory(credentialBindings());
  async function current(value: Value, { creatorId, clientId, grantId }: VerifiedBinding) {
    if (!creatorId || !clientId || !grantId) return;
    const ref = Object.freeze({ installation, workspace, site, stage, creatorId, clientId, grantId });
    const live = await issuer.hold(value,ref);
    if (!live || !Object.entries(ref).every(([k,v]) => live.reference[k as keyof Reference] === v)) return;
    const { agent, restrictions, custody } = live;
    if (!/^[a-f0-9]{64}$/.test(restrictions)) return;
    const chain = await ownerLineage(value,site,creatorId,agent);
    if (!chain) return;
    const principal = { installation, workspace, site, stage, sponsor: creatorId, client: clientId, grant: grantId, agent };
    return { principal, chain, restrictions, custody, allows: live.allows.bind(live) };
  }
  const modules = credentialOperations({
    hold(p,d,target,use) {
      return database.transact(async value => {
        const ref = { creatorId: p.sponsor, clientId: p.client, grantId: p.grant };
        const first = await current(value,ref);
        if (!first || first.principal.agent !== p.agent) throw Error('Credential reference unavailable');
        const { restrictions, custody, chain } = first;
        const scope = { ...p, destination: 'installation', resource: 'credentials', restrictions,
          source: { kind: 'core' as const, revision: d.revision } };
        const expiry = chain.links.at(-1)!.expires;
        let now = chain.at;
        return use({ grant: p.grant, client: p.client, scope, transaction: { value, custody },
          saved: inventory.review(scope,'granular',[d],expiry === 'never' ? null : expiry),
          now: () => now,
          async allowed(operation) {
            if (!await first.allows(operation,structuredClone(target))) return false;
            const live = await current(value,ref);
            if (!live || live.principal.agent !== p.agent || live.restrictions !== restrictions ||
                live.chain.ownerEpoch !== chain.ownerEpoch || live.chain.at < now) return false;
            now = live.chain.at;
            return true;
          },
        });
      });
    },
  });
  return operationTools(composeOperations(modules,[]),ref =>
    database.transact(async value => (await current(value,ref))?.principal ?? null));
}
