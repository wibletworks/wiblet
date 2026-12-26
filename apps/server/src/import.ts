import { adminPool, type DatabaseSettings } from './database.ts';
import { Stop } from './installation.ts';
import { keepSource, mendSource, type Source } from './origin/records.ts';
import { sound, type Project } from './project.ts';
import { finish } from './stored.ts';

/** The files changed after someone looked at them. */
export class NotAsShown extends Stop { constructor() { super('It has changed since you looked. Nothing was changed.'); } }
/** What starter/site has in its wiblet.json. */
const STARTER = 'my-site';
/**
 * Puts a site project into an installation that has none, or changes nothing. For the operator’s terminal: from then on
 * the project's code runs in the Workbench, as whoever is signed in. Its fixtures stay behind, so there is no content yet.
 */
export async function importSite(s: DatabaseSettings, at: string, { shown, by, source, storing }: { /** The digest of what someone looked at. */ shown?: string; /** Who asks, where that isn’t whoever has this computer. */ by?: string; /** Where it is from, which is stored with it or not at all. */ source?: Source; /** Hears the number of the transaction before it ends. */ storing?: (number: string) => void } = {}): Promise<{ project: Project; already: boolean; /** It was here, and where it is from wasn’t. */ mended?: true }> {
  const p = await sound(at);
  if (shown !== undefined && p.digest !== shown) throw new NotAsShown();
  if (p.id === STARTER) throw new Stop(`This still has the ID of the starter, ${STARTER}, and a site keeps its ID for good. Write one of its own in ${at}/wiblet.json, and its name. Nothing was changed.`);
  const admin = adminPool(s); // Checked before the database is asked for anything.
  try {
    const client = await admin.connect(); client.on('error', () => {}); // What was asked for says so.
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      // Another import waits here, then finds this one.
      const { owner } = (await client.query('SELECT owner FROM installation.installation FOR UPDATE')).rows[0];
      if (!owner) throw new Stop('Nobody owns this installation yet, so nobody could use the site. Claim it first. Nothing was changed.');
      if (by !== undefined && (await client.query('SELECT installation.owned_by($1) AS yes', [by])).rows[0].yes !== true) throw new Stop('Only an owner can bring in a site. Nothing was changed.');
      const [here] = (await client.query('SELECT id, name, digest FROM installation.sites')).rows;
      if (here?.digest === p.digest) {
        // A folder outside `projects/` has the same files, and takes nothing away from what is known.
        if (!source || 'given' in source && source.given.folder === null || !await mendSource(client, source)) return { project: p, already: true };
        await finish(client, s, storing); return { project: p, already: true, mended: true };
      }
      if (here?.id === p.id) throw new Stop(`${here.name} is here already, from other files than these. To bring those in and keep what people made here, run wiblet update ${at}. Nothing was changed.`);
      if (here) throw new Stop(`This installation already has a site, ${here.name} (${here.id}). It can’t be replaced by ${p.name} (${p.id}). Nothing was changed.`);

      for (const t of p.targets) {
        await client.query('INSERT INTO link_targets (site, kind, id, label, src) VALUES ($1, $2, $3, $4, $5)', [p.id, t.kind, t.id, t.label, t.src ?? null]);
        await client.query('INSERT INTO link_grants (site, kind, id, actor) VALUES ($1, $2, $3, $4)', [p.id, t.kind, t.id, owner]);
      }
      for (const l of p.links) await client.query('INSERT INTO link_fields (site, field, kind) VALUES ($1, $2, $3)', [p.id, l.field, l.kind]);
      await client.query('SELECT record_project($1, $2::jsonb)', [p.id, JSON.stringify(p.schema)]);
      await client.query('INSERT INTO site_owners (site, actor) VALUES ($1, $2)', [p.id, owner]);
      await client.query('SELECT let_create($1, $2)', [p.id, owner]);
      if (p.schema.parts) await client.query('SELECT put_parts($1, $2, $3::jsonb, $4::jsonb)', [p.id, owner, JSON.stringify(p.schema.parts), JSON.stringify(Object.fromEntries(p.links.map(l => [l.field, l.kind])))]); // The owner's own first edits, so once they may make them.
      await client.query('INSERT INTO installation.sites (id, name, digest, schema, template) VALUES ($1, $2, $3, $4, $5)', [p.id, p.name, p.digest, JSON.stringify(p.schema), p.code]);
      if (source) await keepSource(client, source, true);
      await finish(client, s, storing);
      return { project: p, already: false };
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
    finally { client.release(true); } // Closing it also ends a transaction that returned early.
  } finally { await admin.end(); }
}
