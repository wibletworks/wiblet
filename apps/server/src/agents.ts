import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { draftGateway, type Host, type SaveResult, type SetFieldRequest } from '../../../internal/persistence/gateway.ts';
import { draftsHost } from './database.ts';

const hashed = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Which agent sent this `Authorization` header, or null for anything but one token issued here. It reads
 * nothing else, so a cookie never counts. One that has ended is still named, so its refusal can be recorded.
 */
export async function proveAgent(pool: Pool, header: string | undefined, site: string): Promise<{ agent: string; live: boolean } | null> {
  const token = /^Bearer (wiblet_agent_[\w-]{43})$/i.exec(header ?? '')?.[1];
  const found = token && (await pool.query({ text: 'SELECT prove_agent($1, $2)', values: [site, hashed(token)], rowMode: 'array' })).rows[0]?.[0] as string | null;
  if (found) { const [agent, state] = found.split(' '); return { agent: agent!, live: state === 'live' }; }
  await pool.query('SELECT count_unproven($1)', [site]);
  return null;
}

/** Letting agents in and ending them, for a signed-in person. Whether they may is decided in the database. */
export function agentAccess(host: Host, person: string, site: string) {
  return {
    list: () => host.transact(async value => JSON.parse((await value('SELECT lent_agents($1, $2)', [site, person]))!) as { owner: boolean; agents: unknown[] }),
    /** The token is in this answer and nowhere else. */
    async issue(asked: unknown): Promise<{ id: string; token: string; expiresAt: string } | 'denied' | 'invalid' | 'repeated'> {
      const { client, draftId, fields, links = {}, hours = 24, operationId, ...more } = Object(asked) as { [name: string]: unknown };
      // One line that can be seen, and nothing hidden in it.
      if (Object.keys(more).length || typeof client !== 'string' || !/^[^\p{C}\p{Zl}\p{Zp}]{1,100}$/u.test(client) || !/[\p{L}\p{N}]/u.test(client)) return 'invalid';
      if (operationId !== undefined && !usable(operationId)) return 'invalid';
      if (!usable(draftId) || !names(fields) || !Number.isInteger(hours) || (hours as number) < 1 || (hours as number) > 720) return 'invalid';
      if (typeof links !== 'object' || links === null || Array.isArray(links) || !Object.entries(links).every(([field, ids]) => usable(field) && names(ids))) return 'invalid';
      const token = `wiblet_agent_${randomBytes(32).toString('base64url')}`;
      return host.transact(async value => {
        await value("SELECT set_config('transaction_timeout', '5s', true)", []);
        const id = await value('SELECT issue_agent($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::int, $8)', [site, person, client, draftId as string, JSON.stringify(fields), JSON.stringify(links), String(hours), hashed(token)]);
        if (id === 'denied' || id === 'invalid') return id;
        // Throwing undoes the second one.
        if (operationId !== undefined && await value('SELECT claim_issue($1, $2, $3, $4)', [site, person, operationId as string, id!]) !== 't') throw new Repeated();
        const expiresAt = await value(`SELECT to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM delegations WHERE actor = $1`, [id!]);
        return { id: id!, token, expiresAt: expiresAt! };
      }).catch(error => { if (error instanceof Repeated) return 'repeated'; throw error; });
    },
    /** Waits for a save of that agent already under way. Safe to repeat. */
    end: (agent: string) => host.transact(async value => (await value('SELECT end_agent($1, $2, $3)', [site, person, agent])) === 'ended'),
  };
}
class Repeated extends Error {}
const names = (value: unknown) => Array.isArray(value) && value.length > 0 && value.length <= 100 && value.every(usable);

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
    /** What one draft it was lent holds and may link to, in the site's own words. Nothing else of the site's structure. Anything but {draftId} is refused. */
    async readSchema(sent: unknown): Promise<{ status: 'denied' | 'invalid' } | { status: 'ok'; collection: object; fields: object[] }> {
      const given = Object(sent) as { [name: string]: unknown }, draftId = usable(given.draftId);
      if (!draftId || Object.keys(given).join() !== 'draftId') return { status: 'invalid' };
      // Not of an entry it may only choose by name.
      const found = await host.transact(value => value("SELECT read_entry_schema($1, $2, $3) WHERE cardinality(granted_fields($1, $2, $3, 'save')) > 0", [site, draftId, agent]));
      if (!found) return { status: 'denied' };
      const { collection, fields } = JSON.parse(found) as { collection: object; fields: { choices?: { value: string; label: string }[] }[] };
      // A picture's bytes help nobody choose by name, and can be large.
      return { status: 'ok', collection, fields: fields.map(f => f.choices ? { ...f, choices: f.choices.map(({ value, label }) => ({ value, label })) } : f) };
    },
    /** Takes what the agent sent as it came. Anything but the five fields of a SetFieldRequest is refused. */
    async setField(sent: unknown): Promise<SaveResult> {
      const given = Object(sent) as { [name: string]: unknown };
      let recorded = false; // save_draft records what it answers
      const drafts = draftGateway({ transact: run => { recorded = true; return host.transact(run); } }, agent, site);
      const exact = !Array.isArray(sent) && Object.keys(given).sort().join() === 'baseRevision,draftId,field,operationId,value';
      const said: SaveResult = exact ? await drafts.setField(given as unknown as SetFieldRequest) : { status: 'invalid' };
      if (!recorded) await host.transact(value => value(`INSERT INTO delegated_saves (actor, site, name, operation, outcome)
        SELECT $1, $2, named ->> 0, named ->> 1, $4 FROM (SELECT $3::jsonb AS named) n`, [agent, site, JSON.stringify([usable(given.draftId), usable(given.operationId)]), said.status]));
      return said;
    },
  };
}
/** For a record: a usable ID as it was, or null for anything else someone put there. */
export const usable = (value: unknown) => typeof value === 'string' && value.length <= 200 && !/[\0\p{Surrogate}]/u.test(value) ? value : null;
