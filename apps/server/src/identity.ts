import { createHash } from 'node:crypto';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { verifyPassword } from 'better-auth/crypto';
import { getMigrations } from 'better-auth/db/migration';
import type { Pool, PoolClient } from 'pg';

// The rest of the server knows only this interface. Better Auth is a private prototype behind it.
export interface Session { id: string; actor: string; name: string }
export interface Identity {
  /** Answers sign-in, get-session and sign-out. The server decides which paths reach it. */
  handle(request: Request, code?: unknown): Promise<Response>;
  /** Asks the database every time. Null means signed out; a rejection means it could not find out. */
  current(headers: Headers): Promise<Session | null>;
}

/** The server sets this from the connection and drops any copy a client sends. */
export const CLIENT_ADDRESS = 'x-wiblet-client-address';

// Share the exact session, cookie, trusted origin and adapter settings with the optional OAuth router.
export { options as identityOptions };
function options(pool: Pool, origin: string, secret: string, signUp: boolean) {
  return {
    database: pool,
    baseURL: origin,
    basePath: '/api/auth',
    trustedOrigins: [origin],
    secret,
    emailAndPassword: { enabled: true, disableSignUp: !signUp, autoSignIn: false, minPasswordLength: 16 },
    // Twelve hours from sign-in, not extended. No cached copy, so ending a session takes effect at once.
    session: { expiresIn: 12 * 60 * 60, disableSessionRefresh: true, cookieCache: { enabled: false } },
    // An open Workbench asks who is signed in every few seconds, and tabs share an address. Guessing is limited at sign-in.
    rateLimit: { enabled: true, storage: 'memory', customRules: { '/get-session': false } },
    advanced: {
      // Cookies ignore ports, so without this, signing in to one Wiblet on this computer would sign you out of another.
      // The name is this copy’s own and says nothing of its secret, which is random and long.
      cookiePrefix: `wiblet-${createHash('sha256').update(`cookie ${secret}`).digest('hex').slice(0, 8)}`,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'strict' },
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS] },
    },
    telemetry: { enabled: false },
    onAPIError: { throw: true }, // Otherwise its router prints the whole database error.
    // Its messages can include an email address.
    logger: { level: 'error', log: level => console.error(`identity: ${level}`) },
  } satisfies BetterAuthOptions;
}

export function betterAuthIdentity(pool: Pool, origin: string, secret: string): Identity {
  const auth = betterAuth(options(pool, origin, secret, false));
  return {
    handle: request => auth.handler(request),
    async current(headers) {
      const found = await auth.api.getSession({ headers, query: { disableCookieCache: true, disableRefresh: true } });
      return found && { id: found.session.id, actor: found.user.id, name: found.user.name };
    },
  };
}

/** Setup only. The origin comes from trusted installation configuration, never an incoming request. */
export async function identitySetupOptions(pool: Pool, secret: string, oauthOrigin?: string): Promise<BetterAuthOptions> {
  const base = options(pool, oauthOrigin ?? 'http://127.0.0.1', secret, false);
  if (oauthOrigin === undefined) return base;
  const { oauthOptions } = await import('./mcp/oauth.ts');
  return oauthOptions(base, oauthOrigin).options;
}

/** Setup only: creates Better Auth's own tables in the pool's schema. */
export async function createIdentityTables(pool: Pool, secret: string, oauthOrigin?: string): Promise<void> {
  const setup = await identitySetupOptions(pool, secret, oauthOrigin);
  await (await getMigrations(setup)).runMigrations();
}

/** Setup only: there is no sign-up over HTTP. Returns the person's stable ID, which grants name. */
export async function addPerson(pool: Pool, secret: string, person: { name: string; email: string; password: string }): Promise<string> {
  const [known] = (await pool.query(`SELECT u.id, a.password FROM "user" u LEFT JOIN account a ON a."userId" = u.id AND a."providerId" = 'credential' WHERE u.email = $1`, [person.email])).rows;
  if (known) {
    if (!known.password) await setPassword(pool, secret, known.id, person.password); // An owner took their access away, and that with it.
    if (!known.password || await verifyPassword({ hash: known.password, password: person.password })) return known.id;
    throw new Error('That person already exists with another password. Nothing was changed.');
  }
  return (await betterAuth(options(pool, 'http://127.0.0.1', secret, true)).api.signUpEmail({ body: person })).user.id;
}

/** Better Auth’s own rule for an address, which it checks at every sign-in. Someone invited under any other could never come in. */
export const signsIn = (email: string) => /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/.test(email);

/** Gives someone this password in place of any they had. Their sessions go on: whoever calls it ends those. */
export async function setPassword(pool: Pool, secret: string, id: string, password: string): Promise<void> {
  const { internalAdapter: stored, password: { hash } } = await betterAuth(options(pool, 'http://127.0.0.1', secret, false)).$context;
  if (await stored.findCredentialAccount(id)) await stored.updatePassword(id, await hash(password));
  else await stored.linkAccount({ userId: id, accountId: id, providerId: 'credential', password: await hash(password) });
}

const OWN: { [statement: string]: string } = { begin: 'SAVEPOINT person', commit: 'RELEASE SAVEPOINT person', rollback: 'ROLLBACK TO SAVEPOINT person' };
/** A pool of this one connection. What Better Auth stores through it belongs to the transaction already open there, and is undone with it. */
export function within(client: PoolClient): Pool {
  const query = (statement: string, values?: unknown[]) => client.query(OWN[statement] ?? statement, values);
  return { query, connect: async () => ({ query, release() {} }) } as unknown as Pool;
}

// A previously upgraded database may never fall back to password-only
// admission, including when its HTTPS capability has been turned off.
export async function strictSessions(pool:Pool,required=false){
  const state=await pool.query(`SELECT to_regclass('identity.wiblet_strict_sessions') IS NOT NULL AS enabled,
    to_regclass('identity.wiblet_authenticator') IS NOT NULL AS enrolment,
    EXISTS(SELECT FROM information_schema.columns WHERE table_schema='identity'
      AND table_name='session' AND column_name='wiblet_mfa') AS marker`);
  const row=state.rows[0];
  if(row?.enabled===false && row.enrolment===false && row.marker===false && !required)return false;
  if(row?.enabled!==true || row.enrolment!==true || row.marker!==true ||
     (await pool.query('SELECT 1 FROM identity.wiblet_strict_sessions WHERE singleton')).rowCount!==1)
    throw Error('Verified session admission unavailable');
  return true;
}
