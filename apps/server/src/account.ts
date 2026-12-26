import { hashPassword, verifyPassword } from 'better-auth/crypto';
import type { Pool, PoolClient } from 'pg';
import { consumeAuthenticator } from './authenticator.ts';
import { PEOPLE_TURN, SignedOut } from './database.ts';
import type { Session } from './identity.ts';
import { isName, isPassword, transaction } from './installation.ts';

/** How often someone may type a wrong current password, and for how long that counts. A session someone left open is no way to guess it. */
const TRIES = 5, WINDOW = 5 * 60_000;

/** Counts wrong tries by person, in memory. */
export function tries() {
  const wrong = new Map<string, { n: number; until: number }>();
  return {
    /** False once there were too many. Call it before checking, so that many at once count too. */
    take(who: string): boolean {
      const now = Date.now(), before = wrong.get(who), held = before && before.until > now ? before : { n: 0, until: now + WINDOW };
      if (held.n >= TRIES) return false;
      wrong.set(who, { ...held, n: held.n + 1 });
      return true;
    },
    clear: (who: string) => { wrong.delete(who); },
  };
}

/**
 * For a sign-in. What this gives says whether the password it was let in with still counts, and otherwise ends that session.
 * Checking a password takes a while, and it can be changed or taken away in the meantime. Whoever does that ends the
 * sessions there are then, and takes the same turn, so either they find this one or it finds the new password.
 */
export async function signingIn(accounts: Pool, email: unknown): Promise<(token: string) => Promise<boolean>> {
  const now = `SELECT a.password FROM account a JOIN "user" u ON u.id = a."userId" WHERE u.email = $1 AND a."providerId" = 'credential'`, values = [typeof email === 'string' ? email.toLowerCase() : ''];
  const before = (await accounts.query(now, values)).rows[0]?.password as string | undefined;
  return token => transaction(accounts, async client => {
    await client.query(PEOPLE_TURN);
    if (before !== undefined && (await client.query(now, values)).rows[0]?.password === before) return true;
    await client.query('DELETE FROM session WHERE token = $1', [token]);
    return false;
  });
}

/** One's own name, password and sessions. Make it once for each server: it counts wrong tries in memory. Nobody can reach anyone else's here. `strict` is the installation's secret where every sign-in needs an authenticator. */
export function ownAccount(accounts: Pool, strict?: string) {
  const wrong = tries();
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
    /** Needs the one they have, and with `strict` a current code. Every other session of theirs ends with it. */
    async changePassword(session: Session, given: unknown): Promise<{ ended: number } | 'password' | 'current' | 'authenticator' | 'wait'> {
      const { current, password, authenticator } = Object(given) as { [name: string]: unknown }, { actor } = session;
      if (!isPassword(password)) return 'password';
      if (!wrong.take(actor)) return 'wait';
      const stored = (await accounts.query(`SELECT password FROM account WHERE "userId" = $1 AND "providerId" = 'credential'`, [actor])).rows[0]?.password as string | undefined;
      if (typeof current !== 'string' || current.length > 128 || !stored || !await verifyPassword({ hash: stored, password: current })) return 'current';
      const hash = await hashPassword(password);
      const said = await asked(session, async client => {
        // First, because what this returns is committed.
        if (strict && !await consumeAuthenticator(client, strict, actor, authenticator)) return 'authenticator' as const;
        // Not if it changed since: then what they typed isn't the current one any more.
        if (!(await client.query(`UPDATE account SET password = $2, "updatedAt" = clock_timestamp() WHERE "userId" = $1 AND "providerId" = 'credential' AND password = $3`, [actor, hash, stored])).rowCount) return 'current' as const;
        // A new way in that an owner made for them would undo this. The local example has no such links.
        if ((await client.query("SELECT to_regprocedure('installation.end_links(text)') IS NOT NULL AS has")).rows[0].has) await client.query('SELECT installation.end_links($1)', [actor]);
        return { ended: await endOthers(client, session) };
      }, true);
      if (typeof said === 'object') wrong.clear(actor);
      return said;
    },
    signOutOthers: async (session: Session): Promise<{ ended: number }> => ({ ended: await asked(session, client => endOthers(client, session), true) }),
  };
}
