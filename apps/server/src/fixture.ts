import { schema } from '../../admin/example/fixture.ts';
import { adminPool, identityPool, type DatabaseSettings } from './database.ts';
import { addPerson } from './identity.ts';

/** Invented, like everything in the example it belongs to. Created only by the explicit fixture command. */
export const SITE = 'alder-street';
export const DRAFT = 'tides';

/** One person who may edit one new, empty exhibition. Repeating it never restores access or content. */
export async function addFixture(s: DatabaseSettings, secret: string, login: { email: string; password: string }): Promise<void> {
  const identity = identityPool(s), admin = adminPool(s);
  try {
    const actor = await addPerson(identity, secret, { name: 'Jo Example', ...login });
    const client = await admin.connect();
    try {
      await client.query('BEGIN');
      if (!(await client.query('SELECT FROM site_drafts WHERE site = $1 AND name = $2', [SITE, DRAFT])).rowCount) {
        const fields = schema.fields.map(f => f.id);
        await client.query('SELECT create_draft($1, $2, $3::text[])', [SITE, DRAFT, fields]);
        await client.query(`INSERT INTO draft_grants (site, name, actor, action, field)
          SELECT $1, $2, $3, action, field FROM unnest('{read,save}'::text[]) action, unnest($4::text[]) field`, [SITE, DRAFT, actor, fields]);
      }
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } finally { client.release(); }
  } finally { await Promise.all([identity.end(), admin.end()]); }
}
