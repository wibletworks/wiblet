import { draftGateway, TAKEN, type Body, type Host } from '../../../internal/persistence/gateway.ts';
import { STRANGE, usable } from './agents.ts';

export interface Entry { id: string; title: string }
/** What a draft's name is in when nobody wrote down which collection it belongs to. */
const TITLE = 'title';
/** Something visible, on one line. Marks that join or direct text are fine beside it. */
const readable = (text: string) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(text) && !/[\p{Cc}\p{Zl}\p{Zp}\p{Surrogate}]/u.test(text);

/**
 * The entries of one site's collections, and the collections themselves, for one person. Without a collection's ID this is
 * the one the site's project brought. Who may do what is decided in the database, never here.
 */
export function entriesOf(host: Host, actor: string, site: string, /** The site came with a project, whose code can ask for something. A server for one given site has none. */ imported = false) {
  return {
    /** Those this person may open at an address here. A title they may not see is empty, like one that is not set. A collection they can't see has none, and neither has one that an owner put away. */
    entries: (collection = ''): Promise<Entry[]> => host.transact(async value => JSON.parse((await value(`
      SELECT coalesce(json_agg(json_build_object('id', name, 'title', title) ORDER BY lower(title), name), '[]') FROM (
        SELECT m.name, coalesce(m.whole, CASE jsonb_typeof(d.body -> m.field) WHEN 'string' THEN d.body ->> m.field ELSE '' END) AS title
        FROM (SELECT DISTINCT g.name, coalesce(c.name_field, $3) AS field,
          -- There is one of these, so it goes by what it is.
          (SELECT n.definition ->> 'label' FROM site_parts p, newest(p.site, p.collection) n WHERE p.site = c.site AND p.collection = c.id AND p.part IN ('details', 'design')) AS whole FROM draft_grants g LEFT JOIN entry_collections e ON e.site = g.site AND e.name = g.name
          LEFT JOIN collections c ON c.site = e.site AND c.id = e.collection
          WHERE g.site = $1 AND g.actor = $2 AND g.action = 'read' AND g.name ~ '^[A-Za-z0-9_-]{1,100}$'
            AND CASE $4 WHEN '' THEN coalesce(c.owner = 'project', true) ELSE c.id = $4 END AND NOT is_away($1, $4)) m, load_draft($1, m.name, $2) d) e`, [site, actor, TITLE, collection]))!)),

    /** The collections and fields this person has a use for. */
    schema: (): Promise<object> => host.transact(async value => JSON.parse((await value('SELECT read_schema($1, $2)', [site, actor]))!)),
    /** One change to them. The database refuses it, and records that, unless this person owns the site. */
    async change(sent: unknown): Promise<object> {
      const { operationId, change, ...more } = Object(sent) as { [name: string]: unknown };
      // What PostgreSQL can't store would be an error, which looks like an unknown outcome. So ask for nothing instead.
      let asked = !Object.keys(more).length && typeof change === 'object' && change && !hasUnstorable(change) ? change as { [part: string]: unknown } : {};
      // A label nobody could see is no label. The rest of what a label needs is checked there.
      for (const part of ['label', 'plural', 'nameLabel']) if (typeof asked[part] === 'string' && !/[\p{L}\p{N}\p{P}\p{S}]/u.test(asked[part])) asked = { ...asked, [part]: '' };
      if (Array.isArray(asked.fields)) asked = { ...asked, fields: asked.fields.map(f => typeof f?.label === 'string' && !/[\p{L}\p{N}\p{P}\p{S}]/u.test(f.label) ? { ...f, label: '' } : f) };
      return host.transact(async value => {
        // An ID that is made up from a name must not be one that the site’s code means for something else.
        await value("SELECT set_config('transaction_timeout', '6s', true)", []);
        if (imported) await value("SELECT set_config('wiblet.asks', coalesce(installation.asks()::text, ''), true)", []);
        return JSON.parse((await value('SELECT change_structure($1, $2, $3, $4::jsonb)', [site, actor, usable(operationId) ?? '', JSON.stringify(asked)]))!);
      });
    },
    /** What links to this entry, where this person can read it. Null if they can't see this one. */
    uses: (id: string): Promise<object[] | null> => host.transact(async value => JSON.parse(await value('SELECT entry_uses($1, $2, $3)', [site, id, actor]) ?? 'null')),

    /**
     * Creates it with its title, and with the first values of other fields if there are any, or changes nothing. They are the
     * creator's own first edit. The same request again gets the same answer, and creates nothing. `address` is for a page
     * whose address another one has, and `values` for anything else that isn't accepted in one of them. `wrong` hears which, and why.
     */
    async create(given: unknown, operationId: unknown, collection?: string, values: unknown = {}, wrong: (issues: { [fieldId: string]: string }) => void = () => {}): Promise<Entry | 'denied' | 'title' | 'operation' | 'mismatch' | 'address' | 'values'> {
      const title = typeof given === 'string' ? given.trim() : '';
      if ([...title].length > 200 || !readable(title)) return 'title';
      if (!usable(operationId)) return 'operation';
      if (typeof values !== 'object' || !values || Array.isArray(values) || hasUnstorable(values, 0, 60)) return 'values';
      return host.transact(async value => {
        await value("SELECT set_config('transaction_timeout', '5s', true)", []);
        const [how, id] = (await value("SELECT create_once($1, $2, $3, nullif($4, ''))", [site, actor, operationId as string, collection ?? '']))?.split(' ') ?? [];
        if (how === 'mismatch') return how; // That request made something of another kind.
        if (!id) throw new Unmade('denied');
        const name = await value('SELECT c.name_field FROM entry_collections e JOIN collections c ON c.site = e.site AND c.id = e.collection WHERE e.site = $1 AND e.name = $2', [site, id]) ?? TITLE;
        const draft = draftGateway({ transact: run => run(value) }, actor, site); // in this same transaction
        const first = { draftId: id, operationId: 'create', baseRevision: 0 }, filled = { ...values as Body, [name]: title };
        // Throwing undoes the draft and the request too, so nothing half made is left.
        if (Object.hasOwn(values, name)) throw new Unmade('values', { [name]: 'This is the title. Give it once.' });
        // A repeat is a repeat of that first edit, so its receipt decides: another title or value, or access gone since. It
        // sends the fields there were then.
        if (how === 'again') {
          const sent = JSON.parse(await value(`SELECT to_json(q.fields) FROM site_drafts m JOIN edits e ON e.draft = m.draft JOIN edit_requests q ON q.draft = e.draft AND q.revision = e.revision
            WHERE m.site = $1 AND m.name = $2 AND e.actor = $3 AND e.operation = 'create'`, [site, id, actor]) ?? 'null') as string[] | null;
          if (!sent) throw new Unmade('denied');
          if (Object.keys(filled).some(f => !sent.includes(f))) return 'mismatch';
          const { status } = await draft.save({ ...first, body: { ...Object.fromEntries(sent.map(f => [f, null])), ...filled } });
          if (status === 'mismatch') return status;
          if (status !== 'saved') throw new Unmade('denied');
          return { id, title };
        }
        const empty = await draft.read(id);
        if (empty.status !== 'ok') throw new Unmade('denied');
        const strange = Object.keys(values).filter(f => !Object.hasOwn(empty.draft.body, f));
        if (strange.length) throw new Unmade('values', Object.fromEntries(strange.map(f => [f, STRANGE])));
        const said = await draft.save({ ...first, body: { ...empty.draft.body, ...filled } });
        if (said.status === 'denied') throw new Unmade('denied');
        if (said.status === 'invalid' && Object.keys(values).length) throw new Unmade(said.issues?.page_path === TAKEN ? 'address' : 'values', said.issues);
        if (said.status !== 'saved') throw new Error('a new entry could not take its title');
        return { id, title };
      }).catch(error => { if (error instanceof Unmade) { if (error.issues) wrong(error.issues); return error.why; } throw error; });
    },
  };
}
class Unmade extends Error { why: 'denied' | 'address' | 'values'; issues: { [fieldId: string]: string } | undefined; constructor(why: Unmade['why'], issues?: Unmade['issues']) { super(why); this.why = why; this.issues = issues; } }
/** NUL or half a surrogate pair, in any text or name inside it. */
const hasUnstorable = (value: unknown, depth = 0, most = 10): boolean => typeof value === 'string' ? /[\0\p{Surrogate}]/u.test(value)
  : typeof value === 'object' && value !== null && (depth === most || Object.entries(value).some(([key, v]) => hasUnstorable(key) || hasUnstorable(v, depth + 1, most))); // No change is that deep.
