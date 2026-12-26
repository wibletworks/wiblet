import { AsyncLocalStorage } from 'node:async_hooks';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import type { Pool } from 'pg';
import { identityOptions, type Identity as Base } from './identity.ts';
import { consumeAuthenticator } from './authenticator.ts';

interface Identity extends Base {
  handle(request: Request, code?: unknown): Promise<Response>;
}

export function strictOptions(pool: Pool, origin: string, secret: string) {
  const base = identityOptions(pool,origin,secret,false);
  return { ...base, session: { ...base.session, additionalFields: {
    wiblet_mfa: { type: 'boolean', input: false, required: false },
  } } } satisfies BetterAuthOptions;
}

export function strictIdentity(pool: Pool, origin: string, secret: string): Identity {
  const admission = sessionAdmission((actor, code) => consumeAuthenticator(pool, secret, actor, code));
  const auth = betterAuth({ ...strictOptions(pool, origin, secret), databaseHooks: admission.hooks });
  return {
    handle: (request, code) => admission.withCode(code, () => auth.handler(request)),
    async current(headers) {
      const found = await auth.api.getSession({ headers, query: { disableCookieCache: true, disableRefresh: true } });
      if (!found || found.session.wiblet_mfa !== true || !(await pool.query(`SELECT 1 FROM "user" u JOIN wiblet_authenticator a ON a.actor=u.id
        JOIN wiblet_strict_sessions m ON m.singleton
        JOIN session s ON s."userId"=u.id AND s.id=$2 AND s.wiblet_mfa IS TRUE
        WHERE u.id=$1 AND u.wiblet_totp AND s."expiresAt" > clock_timestamp()`, [found.user.id, found.session.id])).rowCount) return null;
      return { id: found.session.id, actor: found.user.id, name: found.user.name };
    },
  };
}

// The code comes only from the current request body. The hook runs after password verification,
// before Better Auth inserts a session and the database records the successful sign-in.
function sessionAdmission(consume: (actor: string, code: unknown) => Promise<boolean>) {
  const proof = new AsyncLocalStorage<unknown>();
  const hooks = {
    session: { create: { before: async session => await consume(session.userId, proof.getStore())
      ? { data: { ...session, wiblet_mfa: true } } : false as const } },
  } satisfies NonNullable<BetterAuthOptions['databaseHooks']>;
  return { hooks, withCode: <T>(code: unknown, run: () => T) => proof.run(code, run) };
}
