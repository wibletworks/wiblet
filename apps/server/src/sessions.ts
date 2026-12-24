import { adminPool, PEOPLE_TURN, type DatabaseSettings } from './database.ts';
import { Stop } from './installation.ts';

/**
 * Ends every live session one person has, or none. For the operator's terminal. A save already under way finishes
 * first, and the next request with any of those sessions finds it gone. It doesn't stop them signing in again.
 */
export async function endSessions(s: DatabaseSettings, email: string): Promise<{ name: string; ended: number }> {
  const admin = adminPool(s);
  try {
    const [person] = (await admin.query('SELECT id, name FROM identity."user" WHERE email = $1', [email.toLowerCase()])).rows;
    if (!person) throw new Stop('Nobody here signs in with that email address. Nothing was changed.');
    const client = await admin.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await client.query(PEOPLE_TURN); // As everyone does who ends someone's sessions.
      await client.query("SELECT set_config('wiblet.ending', 'operator', true)"); // For the record of it, in activity.sql.
      const { rowCount } = await client.query('DELETE FROM identity.session WHERE "userId" = $1 AND "expiresAt" > clock_timestamp()', [person.id]);
      if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('ending the sessions did not commit');
      return { name: person.name, ended: rowCount! };
    } catch (error) {
      if ((error as { code?: string }).code === '57014') throw new Stop('Something held one of their sessions for too long, so none was ended. Run it again.');
      throw error;
    } finally { client.release(true); } // Closing it undoes whatever was still open.
  } finally { await admin.end(); }
}
