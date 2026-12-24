import type { Pool } from 'pg';
import { draftGateway, type SaveResult, type SetFieldRequest } from '../../../internal/persistence/gateway.ts';
import { draftsHost } from './database.ts';

/** This ID is not an agent on this site. The caller's proof of who is calling is wrong, so nothing was done. */
export class NotAnAgent extends Error {}

/**
 * What one external agent may do on one site. `agent` is the `actor` of a row in `delegations`. The server
 * must have proved which agent is calling: never take either value from a tool argument, a request body or
 * a person's session. Every call asks again what the agent and its sponsor may do now.
 */
export function agentDrafts(pool: Pool, agent: string, site: string) {
  const host = draftsHost(pool, async value => {
    // An ended delegation passes, so that its refusals are on the record. The grants refuse it.
    if (await value('SELECT EXISTS (SELECT FROM delegations WHERE actor = $1 AND site = $2)', [agent, site]) !== 't') throw new NotAnAgent();
  });
  const { read, choices } = draftGateway(host, agent, site);
  return {
    read, choices,
    /** Takes what the agent sent as it came. Anything but the five fields of a SetFieldRequest is refused. */
    async setField(sent: unknown): Promise<SaveResult> {
      const given = Object(sent) as { [name: string]: unknown };
      let recorded = false; // save_draft records what it answers
      const drafts = draftGateway({ transact: run => { recorded = true; return host.transact(run); } }, agent, site);
      const exact = !Array.isArray(sent) && Object.keys(given).sort().join() === 'baseRevision,draftId,field,operationId,value';
      const said: SaveResult = exact ? await drafts.setField(given as unknown as SetFieldRequest) : { status: 'invalid' };
      if (!recorded) await host.transact(value => value(`INSERT INTO delegated_saves (actor, site, name, operation, outcome)
        SELECT $1, $2, named ->> 0, named ->> 1, $4 FROM (SELECT $3::jsonb AS named) n`, [agent, site, JSON.stringify([name(given.draftId), name(given.operationId)]), said.status]));
      return said;
    },
  };
}
/** For the record: a usable ID as it was, or null for anything else an agent put there. */
const name = (value: unknown) => typeof value === 'string' && value.length <= 200 && !/[\0\p{Surrogate}]/u.test(value) ? value : null;
