import { RetiredProof } from './agent-credentials.ts';
import type { Host } from '../../../internal/persistence/gateway.ts';
import { ownerLineage } from './owner-lineage.ts';

export class NotAnAgent extends Error {}
class Withdrawn extends NotAnAgent {}

/** Keep database failures and uncertain writes on the server's ordinary error path.
 * An ended independent key still reaches the gateway to record its refusal. */
export async function agentReply(live: boolean, run: () => Promise<unknown>) {
  try {
    const body = await run();
    if (live) return { status: 200, body };
  } catch (error) {
    if (!(error instanceof Withdrawn || error instanceof RetiredProof)) throw error;
  }
  return { status: 401, body: { error: 'invalid-proof' } };
}

// Only immutable grant identity is read before locking. A dependent scoped
// grant must hold its issuing owner, but still runs as the scoped actor.
const identity = `SELECT json_build_array(d.sponsor, d.issuer, coalesce(r.owner_v1,false))
  FROM delegations d LEFT JOIN agent_reaches r USING (actor)
  WHERE d.actor=$1 AND d.site=$2`;

export function agentDraftHost(database: Host, agent: string, site: string): Host {
  return {
    transact: run => database.transact(async value => {
      const row = await value(identity, [agent, site]);
      if (!row) throw new NotAnAgent();
      const record: unknown = JSON.parse(row);
      if (!Array.isArray(record) || record.length !== 3) throw new NotAnAgent();
      const [human, issuer, owner] = record;
      if (typeof human !== 'string' || !human || typeof owner !== 'boolean' ||
          !(issuer === null || typeof issuer === 'string' && issuer)) throw new NotAnAgent();
      // Preserve legacy field and reach checks, including the recording of refused saves.
      if (!owner && issuer === null) return run(value);

      const ownerAgent = owner ? agent : issuer;
      const held = await ownerLineage(value, site, human, ownerAgent);
      if (!held) throw new Withdrawn();
      if (!owner) await value('SELECT hold_delegation($1)', [agent]);

      const checkChild = async () => {
        if (!owner && await value(`SELECT EXISTS (SELECT FROM delegations
          WHERE actor=$1 AND site=$2 AND sponsor=$3 AND issuer=$4
            AND owner_epoch=$5::bigint AND credentials_epoch=$6::bigint
            AND expires_at>clock_timestamp())`, [agent, site, human, issuer,
          String(held.ownerEpoch), String(held.credentialsEpoch)]) !== 't') throw new Withdrawn();
      };
      await checkChild();
      const result = await run(value);
      // Locks prevent a concurrent change, but time may pass while the service runs.
      const current = await ownerLineage(value, site, human, ownerAgent);
      if (!current || current.ownerEpoch !== held.ownerEpoch || current.credentialsEpoch !== held.credentialsEpoch)
        throw new Withdrawn();
      await checkChild();
      return result;
    }),
  };
}
