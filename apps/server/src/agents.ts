import type { Pool } from 'pg';
import { draftGateway } from '../../../internal/persistence/gateway.ts';
import { draftsHost } from './database.ts';

/** This ID is not an agent on this site. The caller's proof of who is calling is wrong, so nothing was done. */
export class NotAnAgent extends Error {}

/**
 * What one external agent may do on one site. `agent` is the `actor` of a row in `delegations`. The server
 * must have proved which agent is calling: never take either value from a tool argument, a request body or
 * a person's session. Every call asks again what the agent and its sponsor may do now.
 */
export function agentDrafts(pool: Pool, agent: string, site: string) {
  const { read, choices, setField } = draftGateway(draftsHost(pool, async value => {
    // An ended delegation passes, so that its refusals are on the record. The grants refuse it.
    if (await value('SELECT EXISTS (SELECT FROM delegations WHERE actor = $1 AND site = $2)', [agent, site]) !== 't') throw new NotAnAgent();
  }), agent, site);
  return { read, choices, setField };
}
