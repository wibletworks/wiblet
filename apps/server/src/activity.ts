import { draftGateway, type Host, type SaveRequest, type SaveResult, type Value } from '../../../internal/persistence/gateway.ts';
import { usable } from './agents.ts';

/**
 * Reading and saving for a signed-in person, with each refused save on record in the transaction that
 * answered it. The database itself records the time of an accepted one. An unknown outcome leaves neither.
 */
export function personDrafts(host: Host, actor: string, site: string) {
  const { read, choices, picture } = draftGateway(host, actor, site);
  return {
    read, choices, picture,
    async save(request: SaveRequest): Promise<SaveResult> {
      const sent = Object(request) as { [name: string]: unknown };
      const record = async (value: Value, said: SaveResult) => {
        if (said.status !== 'saved') await value(`INSERT INTO refused_saves (actor, site, name, operation, outcome)
          SELECT $1, $2, named ->> 0, named ->> 1, $4 FROM (SELECT $3::jsonb AS named) n`, [actor, site, JSON.stringify([usable(sent.draftId), usable(sent.operationId)]), said.status]);
      };
      let asked = false; // What the gateway settles by itself never reaches the database.
      const recording: Host = { transact: run => { asked = true; return host.transact(async value => { const said = await run(value); await record(value, said as SaveResult); return said; }); } };
      const said = await draftGateway(recording, actor, site).save(request);
      if (!asked) await host.transact(value => record(value, said));
      return said;
    },
  };
}

/** What was done to one exhibition, newest first, for an owner of the site. Null for anyone else, and for one they can't open. */
export const activityOf = (host: Host, person: string, site: string) => async (draftId: string, before: string | null): Promise<object | null> => {
  const said = await host.transact(value => value("SELECT read_activity($1, $2, $3, nullif($4, ''))", [site, draftId, person, before ?? '']));
  return said ? { status: 'ok', ...JSON.parse(said) } : null;
};

/** When each entry of one collection last changed in something this person may read, by its ID. Who did it is only for an owner, or when it was this person. A collection they can't see has none. */
export const lastChangesOf = (host: Host, person: string, site: string) => async (collection: string): Promise<object> => JSON.parse((await host.transact(value => value('SELECT last_changes($1, $2, $3)', [site, collection, person])))!);

/** Who signed in, signed out or had a session ended, newest first, for the owner. Without a site this is an installation, whose owner is who claimed it. Null for anyone else. */
export async function signInsOf(host: Host, person: string, site: string | undefined, before: string | null): Promise<object | null> {
  const said = await host.transact(value => site ? value("SELECT read_sign_ins($1, $2, nullif($3, '')::bigint)", [site, person, before ?? ''])
    : value("SELECT installation.read_sign_ins($1, nullif($2, '')::bigint)", [person, before ?? '']));
  return said ? { status: 'ok', ...JSON.parse(said) } : null;
}
