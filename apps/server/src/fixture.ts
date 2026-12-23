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

/** Lets a synthetic person who exists already create exhibitions, or lets them again. Only ever on request. */
export async function allowCreating(s: DatabaseSettings, email: string): Promise<void> {
  const admin = adminPool(s);
  try {
    const [person] = (await admin.query('SELECT id FROM identity."user" WHERE email = $1', [email])).rows;
    if (!person) throw new Error('Run the fixture command first.');
    await permit(admin, person.id);
  } finally { await admin.end(); }
}

/** One person who may edit one new, empty exhibition and create more. Repeating it never restores access or content. */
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
      }
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
  } finally { await Promise.all([identity.end(), admin.end()]); }
}
