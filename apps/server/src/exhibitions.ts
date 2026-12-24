import { draftGateway, type Host } from '../../../internal/persistence/gateway.ts';
import { usable } from './agents.ts';

export interface Entry { id: string; title: string }
const TITLE = 'title';

/** Every draft on this site is an exhibition. Access to each is decided where drafts are, never here. */
export function exhibitions(host: Host, actor: string, site: string) {
  return {
    /** Those this person may open at an address here. A title they may not see is empty, like one that is not set. */
    entries: (): Promise<Entry[]> => host.transact(async value => JSON.parse((await value(`
      SELECT coalesce(json_agg(json_build_object('id', name, 'title', title) ORDER BY lower(title), name), '[]') FROM (
        SELECT m.name, CASE jsonb_typeof(d.body -> $3) WHEN 'string' THEN d.body ->> $3 ELSE '' END AS title
        FROM (SELECT DISTINCT name FROM draft_grants WHERE site = $1 AND actor = $2 AND action = 'read' AND name ~ '^[A-Za-z0-9_-]{1,100}$') m, load_draft($1, m.name, $2) d) e`, [site, actor, TITLE]))!)),

    /**
     * Creates it with its title, or changes nothing. The title is the creator's own first edit. The same request again
     * gets the same answer, and creates nothing.
     */
    async create(given: unknown, operationId: unknown): Promise<Entry | 'denied' | 'title' | 'operation' | 'mismatch'> {
      const title = typeof given === 'string' ? given.trim() : '';
      // Something visible, on one line. Marks that join or direct text are fine beside it.
      if ([...title].length > 200 || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(title) || /[\p{Cc}\p{Zl}\p{Zp}\p{Surrogate}]/u.test(title)) return 'title';
      if (!usable(operationId)) return 'operation';
      return host.transact(async value => {
        await value("SELECT set_config('transaction_timeout', '5s', true)", []);
        const [how, id] = (await value('SELECT create_once($1, $2, $3)', [site, actor, operationId as string]))?.split(' ') ?? [];
        if (!id) throw new Denied();
        const draft = draftGateway({ transact: run => run(value) }, actor, site); // in this same transaction
        const first = { draftId: id, operationId: 'create', baseRevision: 0 };
        // A repeat is a repeat of that first edit, so its receipt decides: another title, or access gone since.
        if (how === 'again') {
          const { status } = await draft.setField({ ...first, field: TITLE, value: title });
          if (status === 'mismatch') return status;
          if (status !== 'saved') throw new Denied();
          return { id, title };
        }
        const empty = await draft.read(id);
        if (empty.status !== 'ok') throw new Denied();
        const { status } = await draft.save({ ...first, body: { ...empty.draft.body, [TITLE]: title } });
        // Throwing undoes the draft and the request too, so nothing half made is left.
        if (status === 'denied') throw new Denied();
        if (status !== 'saved') throw new Error('a new exhibition could not take its title');
        return { id, title };
      }).catch(error => { if (error instanceof Denied) return 'denied'; throw error; });
    },
  };
}
class Denied extends Error {}
