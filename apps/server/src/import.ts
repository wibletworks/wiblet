import { adminPool, type DatabaseSettings } from './database.ts';
import { Stop } from './installation.ts';
import { sound, type Project } from './project.ts';

/**
 * Puts a site project into an installation that has none, or changes nothing. For the operator’s terminal: from then on
 * the project's code runs in the Workbench, as whoever is signed in. Its fixtures stay behind, so there is no content yet.
 */
export async function importSite(s: DatabaseSettings, at: string): Promise<{ project: Project; already: boolean }> {
  const p = await sound(at), admin = adminPool(s); // Checked before the database is asked for anything.
  try {
    const client = await admin.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      // Another import waits here, then finds this one.
      const { owner } = (await client.query('SELECT owner FROM installation.installation FOR UPDATE')).rows[0];
      if (!owner) throw new Stop('Nobody owns this installation yet, so nobody could use the site. Claim it first. Nothing was changed.');
      const [here] = (await client.query('SELECT id, name, digest FROM installation.sites')).rows;
      if (here?.digest === p.digest) return { project: p, already: true };
      if (here?.id === p.id) throw new Stop(`${here.name} is here already, from other files than these. This version of Wiblet can’t update an imported site. Nothing was changed.`);
      if (here) throw new Stop(`This installation already has a site, ${here.name} (${here.id}). It can’t be replaced by ${p.name} (${p.id}). Nothing was changed.`);

      for (const t of p.targets) {
        await client.query('INSERT INTO link_targets (site, kind, id, label, src) VALUES ($1, $2, $3, $4, $5)', [p.id, t.kind, t.id, t.label, t.src ?? null]);
        await client.query('INSERT INTO link_grants (site, kind, id, actor) VALUES ($1, $2, $3, $4)', [p.id, t.kind, t.id, owner]);
      }
      for (const l of p.links) await client.query('INSERT INTO link_fields (site, field, kind) VALUES ($1, $2, $3)', [p.id, l.field, l.kind]);
      await client.query('SELECT record_project($1, $2::jsonb)', [p.id, JSON.stringify(p.schema)]);
      await client.query('INSERT INTO site_owners (site, actor) VALUES ($1, $2)', [p.id, owner]);
      const fields = p.schema.fields.map(f => f.id);
      await client.query('INSERT INTO draft_creators (site, actor, declared, granted) VALUES ($1, $2, $3, $3)', [p.id, owner, fields]);
      await client.query('INSERT INTO installation.sites (id, name, digest, schema, template) VALUES ($1, $2, $3, $4, $5)', [p.id, p.name, p.digest, JSON.stringify(p.schema), p.code]);
      if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('the import did not commit');
      return { project: p, already: false };
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
    finally { client.release(true); } // Closing it also ends a transaction that returned early.
  } finally { await admin.end(); }
}
