import { hashPassword, verifyPassword } from 'better-auth/crypto';
import type { Pool, PoolClient } from 'pg';
import { PEOPLE_TURN, SignedOut } from './database.ts';
import type { Session } from './identity.ts';
import { isName, isPassword, transaction } from './installation.ts';

/** How often someone may type a wrong current password, and for how long that counts. A session someone left open is no way to guess it. */
const TRIES = 5, WINDOW = 5 * 60_000;

/** One's own name, password and sessions. Make it once for each server: it counts wrong tries in memory. Nobody can reach anyone else's here. */
export function ownAccount(accounts: Pool) {
  const wrong = new Map<string, { n: number; until: number }>();
  /** For as long as this session exists, as every other change is. Its row is held, so signing out waits. */
  const asked = <T>({ id, actor }: Session, run: (client: PoolClient) => Promise<T>, first = false) => transaction(accounts, async client => {
    if (first) await client.query(PEOPLE_TURN); // Before anything of theirs, because it ends sessions.
    if ((await client.query('SELECT hold_session($1, $2) AS held', [id, actor])).rows[0].held !== true) throw new SignedOut();
    return run(client);
  });
  const endOthers = async (client: PoolClient, { id, actor }: Session) => (await client.query('DELETE FROM session WHERE "userId" = $1 AND id <> $2 AND "expiresAt" > clock_timestamp()', [actor, id])).rowCount!;
  return {
    /** Where they are signed in, newest first. `agent` is what that browser said it was, for its own person to recognise. */
    async sessions({ id, actor }: Session): Promise<{ current: boolean; at: string; until: string; agent: string }[]> {
      const { rows } = await accounts.query('SELECT id, "createdAt" AS at, "expiresAt" AS until, "userAgent" AS agent FROM session WHERE "userId" = $1 AND "expiresAt" > clock_timestamp() ORDER BY "createdAt" DESC, id', [actor]);
      return rows.map(r => ({ current: r.id === id, at: r.at.toISOString(), until: r.until.toISOString(), agent: String(r.agent ?? '').slice(0, 400) }));
    },
    async rename(session: Session, given: unknown): Promise<{ name: string } | 'name'> {
      const { name } = Object(given) as { name?: unknown };
      if (!isName(name)) return 'name';
      await asked(session, client => client.query('UPDATE "user" SET name = $2, "updatedAt" = clock_timestamp() WHERE id = $1', [session.actor, name.trim()]));
      return { name: name.trim() };
    },
    /** Needs the one they have. Every other session of theirs ends with it. */
    async changePassword(session: Session, given: unknown): Promise<{ ended: number } | 'password' | 'current' | 'wait'> {
      const { current, password } = Object(given) as { [name: string]: unknown }, { actor } = session;
      if (!isPassword(password)) return 'password';
      const now = Date.now(), before = wrong.get(actor), tries = before && before.until > now ? before : { n: 0, until: now + WINDOW };
      if (tries.n >= TRIES) return 'wait';
      wrong.set(actor, { ...tries, n: tries.n + 1 }); // Before it is checked, so that many at once count too.
      const stored = (await accounts.query(`SELECT password FROM account WHERE "userId" = $1 AND "providerId" = 'credential'`, [actor])).rows[0]?.password as string | undefined;
      if (typeof current !== 'string' || current.length > 128 || !stored || !await verifyPassword({ hash: stored, password: current })) return 'current';
      const hash = await hashPassword(password);
      const said = await asked(session, async client => {
        // Not if it changed since: then what they typed isn't the current one any more.
        if (!(await client.query(`UPDATE account SET password = $2, "updatedAt" = clock_timestamp() WHERE "userId" = $1 AND "providerId" = 'credential' AND password = $3`, [actor, hash, stored])).rowCount) return 'current' as const;
        return { ended: await endOthers(client, session) };
      }, true);
      if (said !== 'current') wrong.delete(actor);
      return said;
    },
    signOutOthers: async (session: Session): Promise<{ ended: number }> => ({ ended: await asked(session, client => endOthers(client, session), true) }),
  };
}
