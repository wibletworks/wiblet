import { readFileSync } from 'node:fs';
import { Pool, type PoolConfig } from 'pg';
import type { Host, Value } from '../../../internal/persistence/gateway.ts';
import { createIdentityTables, type Session } from './identity.ts';

export interface DatabaseSettings {
  /** This computer, unless it is another container. */
  host?: string;
  port: number;
  database: string;
  adminPassword: string;
  identityPassword: string;
  draftsPassword: string;
}

/** What answering requests needs: the two limited logins. Giving it the administrator's password is a type error. */
export type ServingSettings = Omit<DatabaseSettings, 'adminPassword'> & { adminPassword?: never };
export const forServing = ({ adminPassword: _, ...rest }: DatabaseSettings): ServingSettings => rest;

type Address = Pick<DatabaseSettings, 'host' | 'port' | 'database'>;
function pool(s: Address, user: string, password: string, schema: string, more: PoolConfig = {}): Pool {
  const made = new Pool({
    host: s.host ?? '127.0.0.1', port: s.port, database: s.database, user, password, max: 5, connectionTimeoutMillis: 3000,
    // Compiling a query helps one that runs for seconds. Here it only made short ones take half a second, because the functions in them look costly.
    options: `-c jit=off -c search_path=${schema} -c statement_timeout=8s -c idle_in_transaction_session_timeout=8s`, ...more,
  });
  made.on('error', () => {}); // An idle connection ended, as in a database restart. The next request opens another.
  return made;
}
/** Setup, the local commands and tests only. What answers requests is never given this. */
export const adminPool = (s: DatabaseSettings) => pool(s, 'postgres', s.adminPassword, 'drafts');
export const identityPool = (s: Omit<DatabaseSettings, 'adminPassword'>) => pool(s, 'wiblet_identity', s.identityPassword, 'identity');
// Every value as PostgreSQL's own text, which is what the gateway expects.
export const draftsPool = (s: Omit<DatabaseSettings, 'adminPassword'>) => pool(s, 'wiblet_drafts', s.draftsPassword, 'drafts',
  { types: { getTypeParser: () => (value: unknown) => value } as unknown as NonNullable<PoolConfig['types']> });

export class SignedOut extends Error {}

/** Changing who has access, or ending anyone’s sessions, waits here first, before it holds even its own session. src/people.sql says why. */
export const PEOPLE_TURN = "SELECT pg_advisory_xact_lock(hashtextextended('wiblet people', 0))";
/** One transaction per call, for as long as this session exists. */
export const sessionHost = (drafts: Pool, session: Session, first?: typeof PEOPLE_TURN): Host => draftsHost(drafts, async value => {
  if (first) await value(first, []);
  // Signing out waits for this transaction. A save that arrives after it finds no session.
  if (await value('SELECT identity.hold_session($1, $2)', [session.id, session.actor]) !== 't') throw new SignedOut();
});

/** One transaction per call. `admit` runs first in each and throws to refuse it. */
export function draftsHost(drafts: Pool, admit: (value: Value) => Promise<void>): Host {
  return {
    async transact(run) {
      const client = await drafts.connect();
      let broken: Error | undefined;
      const ended = (error: Error) => { broken ??= error; };
      client.on('error', ended); // PostgreSQL may end a stuck transaction between statements.
      // It says why only then. What asks next hears just that the connection is gone, so pass on what it said.
      const query = <T>(asked: Promise<T>) => asked.catch(error => { throw (error as { code?: string }).code ? error : broken ?? error; });
      try {
        await query(client.query('BEGIN ISOLATION LEVEL READ COMMITTED'));
        const value = async (statement: string, values: string[]) => (await query(client.query({ text: statement, values, rowMode: 'array' }))).rows[0]?.[0] as string | undefined;
        await admit(value);
        const result = await run(value);
        // COMMIT on a failed transaction succeeds and answers ROLLBACK.
        if ((await query(client.query('COMMIT'))).command !== 'COMMIT') throw new Error('the transaction did not commit');
        return result;
      } catch (error) {
        broken ??= error as Error;
        throw error;
      } finally {
        client.off('error', ended);
        client.release(broken ?? false); // Closing the connection rolls back whatever was open.
      }
    },
  };
}

const draftSql = readFileSync(new URL('../../../internal/persistence/draft.sql', import.meta.url), 'utf8');
const membersSql = readFileSync(new URL('../../../internal/persistence/members.sql', import.meta.url), 'utf8');
const structureSql = readFileSync(new URL('../../../internal/persistence/structure.sql', import.meta.url), 'utf8');
const picturesSql = readFileSync(new URL('../../../internal/persistence/pictures.sql', import.meta.url), 'utf8');
const documentsSql = readFileSync(new URL('../../../internal/persistence/documents.sql', import.meta.url), 'utf8');
const partsSql = readFileSync(new URL('../../../internal/persistence/parts.sql', import.meta.url), 'utf8');
const activitySql = readFileSync(new URL('activity.sql', import.meta.url), 'utf8');

/** Safe to repeat. Creates what is missing: roles, schemas, tables and functions. No people and no content. */
export async function setUp(s: DatabaseSettings, secret: string, oauthOrigin?: string): Promise<void> {
  if (oauthOrigin !== undefined) (await import('./mcp/network.ts')).endpoints(oauthOrigin);
  const admin = adminPool(s), identity = identityPool(s);
  try {
    for (const [role, password] of [['wiblet_identity', s.identityPassword], ['wiblet_drafts', s.draftsPassword]] as const) {
      if (!/^[\w-]{20,}$/.test(password)) throw new Error('database passwords must be long and plain');
      if (!(await admin.query('SELECT FROM pg_roles WHERE rolname = $1', [role])).rowCount) await admin.query(`CREATE ROLE ${role}`);
      await admin.query(`ALTER ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '${password}'`);
    }
    await admin.query('CREATE SCHEMA IF NOT EXISTS drafts; CREATE SCHEMA IF NOT EXISTS identity AUTHORIZATION wiblet_identity');
    await admin.query(draftSql);
    await createIdentityTables(identity, secret, oauthOrigin);
    // The draft role learns only whether one session still exists. It cannot read accounts or tokens.
    await identity.query(`
      CREATE OR REPLACE FUNCTION identity.hold_session(held text, who text) RETURNS boolean
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
        SELECT EXISTS (SELECT FROM (SELECT FROM identity.session
          WHERE id = held AND "userId" = who AND "expiresAt" > clock_timestamp() FOR SHARE) s)
      $fn$;
      REVOKE ALL ON FUNCTION identity.hold_session FROM PUBLIC;
      GRANT USAGE ON SCHEMA identity TO wiblet_drafts;
      GRANT EXECUTE ON FUNCTION identity.hold_session TO wiblet_drafts;
      CREATE OR REPLACE FUNCTION identity.hold_agent_session(held text, who text) RETURNS boolean
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
      BEGIN
        IF to_regclass('identity.wiblet_strict_sessions') IS NULL
          OR to_regclass('identity.wiblet_authenticator') IS NULL THEN RETURN false; END IF;
        PERFORM 1 FROM identity.session s JOIN identity."user" u ON u.id=s."userId"
          JOIN identity.wiblet_authenticator a ON a.actor=u.id JOIN identity.wiblet_strict_sessions m ON m.singleton
          WHERE s.id=held AND u.id=who AND s.wiblet_mfa IS TRUE AND u.wiblet_totp IS TRUE
            AND s."expiresAt">clock_timestamp() FOR SHARE OF s,u,a,m;
        RETURN FOUND;
      END;
      $fn$;
      REVOKE ALL ON FUNCTION identity.hold_agent_session FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION identity.hold_agent_session TO wiblet_drafts`);
    // Enough to read and append edits. It cannot change grants or delegations, or rewrite history, and
    // creates drafts only through the function that checks who may.
    // UPDATE (id) is what PostgreSQL asks for to lock a draft.
    await admin.query(`
      GRANT USAGE ON SCHEMA drafts TO wiblet_drafts;
      GRANT SELECT ON drafts.drafts, drafts.site_drafts, drafts.draft_fields, drafts.draft_grants, drafts.edits, drafts.edit_requests, drafts.link_targets, drafts.link_fields, drafts.link_grants, drafts.delegations, drafts.agent_reaches, drafts.agent_places,
        drafts.collections, drafts.collection_fields, drafts.schema_revisions, drafts.entry_collections, drafts.edit_schemas, drafts.entry_links, drafts.menu_links, drafts.site_parts, drafts.picture_words, drafts.documents, drafts.document_names, drafts.document_ends TO wiblet_drafts;
      GRANT EXECUTE ON FUNCTION drafts.create_own_draft, drafts.hold_link, drafts.hold_delegation, drafts.held_owner_chain, drafts.hold_agent_proof, drafts.replace_agent_token, drafts.hold_credential_owner, drafts.record_credential_event, drafts.credential_status, drafts.issue_agent, drafts.let_in, drafts.renew_agent, drafts.end_agent, drafts.prove_agent, drafts.count_unproven, drafts.list_agents TO wiblet_drafts;
      GRANT SELECT, INSERT ON drafts.seo_edits TO wiblet_drafts;
      GRANT INSERT ON drafts.edits, drafts.edit_requests, drafts.delegated_saves TO wiblet_drafts;
      GRANT UPDATE (id) ON drafts.drafts TO wiblet_drafts`);
    await admin.query(activitySql);
    await admin.query(membersSql);
    await admin.query(structureSql);
    await admin.query(picturesSql);
    await admin.query(documentsSql);
    await admin.query(partsSql);
  } finally { await Promise.all([admin.end(), identity.end()]); }
}
