import { verifyPassword } from 'better-auth/crypto';
import type { Pool } from 'pg';

/** For what reaches another server, or lets someone else’s code in: a session that somebody left open isn’t enough. */
const FRESH = 10 * 60_000, TRIES = 5, WINDOW = 5 * 60_000;

/** Whether someone gave their password lately, in this session. Kept in memory, so it is asked again after a restart. */
export function lately(accounts: Pool) {
  const given = new Map<string, number>(), wrong = new Map<string, { n: number; until: number }>();
  return {
    async is({ id }: { id: string }): Promise<boolean> {
      if ((given.get(id) ?? 0) > Date.now() - FRESH) return true;
      const { rows: [s] } = await accounts.query('SELECT "createdAt" AS at FROM session WHERE id = $1', [id]);
      return !!s && s.at.getTime() > Date.now() - FRESH;
    },
    async give({ id, actor }: { id: string; actor: string }, password: unknown): Promise<'ok' | 'wrong' | 'wait'> {
      const now = Date.now(), before = wrong.get(actor), tries = before && before.until > now ? before : { n: 0, until: now + WINDOW };
      if (tries.n >= TRIES) return 'wait';
      wrong.set(actor, { ...tries, n: tries.n + 1 }); // Before it is checked, so that many at once count too.
      const stored = (await accounts.query(`SELECT password FROM account WHERE "userId" = $1 AND "providerId" = 'credential'`, [actor])).rows[0]?.password as string | undefined;
      if (typeof password !== 'string' || password.length > 128 || !stored || !await verifyPassword({ hash: stored, password })) return 'wrong';
      wrong.delete(actor); given.set(id, Date.now()); for (const [k, at] of given) if (at < Date.now() - FRESH) given.delete(k);
      return 'ok';
    },
  };
}
