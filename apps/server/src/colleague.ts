import { adminPool, identityPool, type DatabaseSettings } from './database.ts';
import { addPerson } from './identity.ts';

/**
 * A second invented person, for trying two people in one exhibition. They may read and save every field of the exhibitions
 * there are now, use every picture and artist, and create exhibitions. They own nothing. Repeating it adds newer
 * exhibitions, and gives back anything that was taken away.
 */
export async function addColleague(s: DatabaseSettings, secret: string, site: string, login: { email: string; password: string }): Promise<number> {
  const identity = identityPool(s), admin = adminPool(s);
  try {
    const actor = await addPerson(identity, secret, { name: 'Kit Example', ...login });
    const client = await admin.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO draft_grants (site, name, actor, action, field)
        SELECT m.site, m.name, $2, action, field FROM site_drafts m JOIN draft_fields d ON d.draft = m.draft, unnest(d.fields) field, unnest('{read,save}'::text[]) action WHERE m.site = $1
        ON CONFLICT (site, name, actor, action, field) DO UPDATE SET expires_at = NULL`, [site, actor]);
      await client.query(`INSERT INTO link_grants (site, kind, id, actor) SELECT site, kind, id, $2 FROM link_targets WHERE site = $1
        ON CONFLICT (site, kind, id, actor) DO UPDATE SET expires_at = NULL`, [site, actor]);
      // The same fields as the site's owner gets.
      await client.query(`INSERT INTO draft_creators (site, actor, declared, granted) SELECT c.site, $2, c.declared, c.declared
        FROM draft_creators c JOIN site_owners o ON o.site = c.site AND o.actor = c.actor WHERE c.site = $1 LIMIT 1
        ON CONFLICT (site, actor) DO UPDATE SET declared = excluded.declared, granted = excluded.granted, expires_at = NULL`, [site, actor]);
      const { rows: [{ n }] } = await client.query('SELECT count(*)::int AS n FROM site_drafts WHERE site = $1', [site]);
      await client.query('COMMIT');
      return n;
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
  } finally { await Promise.all([identity.end(), admin.end()]); }
}
