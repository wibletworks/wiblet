import { adminPool, identityPool, type DatabaseSettings } from './database.ts';
import { addPerson } from './identity.ts';

/**
 * A second invented person, for trying two people in one exhibition. They may read and save every shared field of the
 * exhibitions there are now, use every imported picture and artist, and create exhibitions. In a collection that the owner
 * made they get what its two choices give someone like them. They own nothing. Repeating it adds newer entries, and gives
 * back anything that was taken away.
 */
export async function addColleague(s: DatabaseSettings, secret: string, site: string, login: { email: string; password: string }): Promise<number> {
  const identity = identityPool(s), admin = adminPool(s);
  try {
    const actor = await addPerson(identity, secret, { name: 'Kit Example', ...login });
    const client = await admin.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock_shared(structure_turn($1))', [site]); // No field is added meanwhile.
      // Someone whose access an owner took away has a row without a job, which keeps new things from them. This gives it back.
      // The owners get a row first if there are any: without one, new entries would stop reaching them.
      await client.query("INSERT INTO members (site, actor, jobs) SELECT o.site, o.actor, '{}' FROM site_owners o WHERE o.site = $1 AND EXISTS (SELECT FROM members m WHERE m.site = o.site) ON CONFLICT DO NOTHING", [site]);
      await client.query("DELETE FROM members m WHERE m.site = $1 AND m.actor = $2 AND m.jobs = '{}' AND NOT EXISTS (SELECT FROM site_owners o WHERE o.site = m.site AND o.actor = m.actor)", [site, actor]);
      await client.query('SELECT let_create($1, $2)', [site, actor]); // Before the drafts that the grants lock, as everywhere.
      await client.query(`INSERT INTO draft_grants (site, name, actor, action, field)
        SELECT e.site, e.name, $2, action, f.id FROM entry_collections e JOIN collections c ON c.site = e.site AND c.id = e.collection
          JOIN collection_fields f ON f.site = c.site AND f.collection = c.id AND f.shared, unnest('{read,save}'::text[]) action
        WHERE e.site = $1 AND (c.owner = 'project' OR c.kept_by = 'creators' OR c.seen_by = 'everyone' AND action = 'read')
        ON CONFLICT (site, name, actor, action, field) DO UPDATE SET expires_at = NULL`, [site, actor]);
      await client.query(`INSERT INTO link_grants (site, kind, id, actor) SELECT site, kind, id, $2 FROM link_targets WHERE site = $1
        ON CONFLICT (site, kind, id, actor) DO UPDATE SET expires_at = NULL`, [site, actor]);
      const { rows: [{ n }] } = await client.query(`SELECT count(*)::int AS n FROM entry_collections e JOIN collections c ON c.site = e.site AND c.id = e.collection
        WHERE e.site = $1 AND c.owner = 'project'`, [site]);
      await client.query('COMMIT');
      return n;
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
  } finally { await Promise.all([identity.end(), admin.end()]); }
}
