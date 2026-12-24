import { schema } from '../../admin/example/fixture.ts';
import type { Pool, PoolClient } from 'pg';
import { adminPool, identityPool, type DatabaseSettings } from './database.ts';
import { addPerson } from './identity.ts';

/** Invented, like everything in the example it belongs to. Created only by the explicit fixture command. */
export const SITE = 'alder-street';
export const DRAFT = 'tides';

const FIELDS = schema.fields.map(f => f.id);
const permit = (db: Pool | PoolClient, actor: string) => db.query(`INSERT INTO draft_creators (site, actor, declared, granted) VALUES ($1, $2, $3, $3)
  ON CONFLICT (site, actor) DO UPDATE SET declared = excluded.declared, granted = excluded.granted, expires_at = NULL`, [SITE, actor, FIELDS]);

const own = (db: Pool | PoolClient, actor: string) => db.query('INSERT INTO site_owners VALUES ($1, $2) ON CONFLICT DO NOTHING', [SITE, actor]);

/** The example's own pictures and artists, under the IDs its fields already use. */
async function offer(db: Pool | PoolClient, actor: string) {
  for (const f of schema.fields) if (f.type === 'image' || f.id === 'artist') {
    const kind = f.type === 'image' ? 'asset' : f.id;
    for (const o of 'options' in f ? f.options : []) {
      await db.query('INSERT INTO link_targets VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [SITE, kind, o.value, o.label, 'src' in o ? o.src : null]);
      await db.query('INSERT INTO link_grants VALUES ($1, $2, $3, $4) ON CONFLICT (site, kind, id, actor) DO UPDATE SET expires_at = NULL', [SITE, kind, o.value, actor]);
    }
    // Last, so no stored choice is ever without its target.
    await db.query('INSERT INTO link_fields VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [SITE, f.id, kind]);
  }
}

const record = (db: Pool | PoolClient) => db.query('SELECT record_project($1, $2::jsonb)', [SITE, JSON.stringify(schema)]);
/** Puts the example's own fields in the database, once. A copy made before that was done has drafts to put with them. */
export async function recordExample(s: DatabaseSettings): Promise<void> {
  const admin = adminPool(s);
  try { await record(admin); } finally { await admin.end(); }
}

/** Lets a synthetic person who exists already choose every picture and artist, or lets them again. Only ever on request. */
export const offerChoices = (s: DatabaseSettings, email: string) => forPerson(s, email, offer);
/** The same for creating exhibitions. */
export const allowCreating = (s: DatabaseSettings, email: string) => forPerson(s, email, permit);
/** The same for owning the site, which is what letting an agent in takes. */
export const makeOwner = (s: DatabaseSettings, email: string) => forPerson(s, email, own);
async function forPerson(s: DatabaseSettings, email: string, give: (db: PoolClient, actor: string) => Promise<unknown>): Promise<void> {
  const admin = adminPool(s);
  try {
    const [person] = (await admin.query('SELECT id FROM identity."user" WHERE email = $1', [email])).rows;
    if (!person) throw new Error('Run the fixture command first.');
    const client = await admin.connect();
    try { await client.query('BEGIN'); await give(client, person.id); await client.query('COMMIT'); }
    catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
  } finally { await admin.end(); }
}

/** One person who may edit one new, empty exhibition, own the site, create more and use the example's pictures and artists. Repeating it never restores access or content. */
export async function addFixture(s: DatabaseSettings, secret: string, login: { email: string; password: string }): Promise<void> {
  const identity = identityPool(s), admin = adminPool(s);
  try {
    const actor = await addPerson(identity, secret, { name: 'Jo Example', ...login });
    const client = await admin.connect();
    try {
      await client.query('BEGIN');
      if (!(await client.query('SELECT FROM site_drafts WHERE site = $1 AND name = $2', [SITE, DRAFT])).rowCount) {
        await client.query('SELECT create_draft($1, $2, $3::text[])', [SITE, DRAFT, FIELDS]);
        await client.query(`INSERT INTO draft_grants (site, name, actor, action, field)
          SELECT $1, $2, $3, action, field FROM unnest('{read,save}'::text[]) action, unnest($4::text[]) field`, [SITE, DRAFT, actor, FIELDS]);
        await permit(client, actor);
        await own(client, actor);
        await offer(client, actor);
        await record(client);
      }
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
  } finally { await Promise.all([identity.end(), admin.end()]); }
}
