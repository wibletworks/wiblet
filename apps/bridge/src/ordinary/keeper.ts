import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import { ownerKey, type Scope } from '../../../../internal/plugin/ordinary.mts';

// Keeper's part for ordinary plugins on Test: the schema, one login that can only call its functions, and who may decide.
// It installs nothing. A trusted supervisor supplies the binding and holds it through the commit. No request ever reaches this.

export const LOGIN = 'ordinary_writer';
export type Binding = Omit<Scope, 'stage'> & { /** The owner's public key, confirmed on its own path. */ ownerSpki: string; /** Which PostgreSQL server this is, from its own control file. */ system: string };
export interface Keeper {
  /** As the administrator of Test's own database. */
  connect(): Promise<PoolClient>;
  /** Gives the new login its password, from the vault, inside this transaction. It must be stored as SCRAM. */
  password(db: PoolClient, login: string): Promise<void>;
  /** Whether the pairing and the owner still stand. */
  current(): Promise<boolean>;
}
function need(ok: unknown): asserts ok { if (!ok) throw new Error('This Test stage can’t be prepared for plugins. Nothing was changed.'); }

async function inTurn(keeper: Keeper, binding: Binding, change: (db: PoolClient, make: (number: number) => Promise<void>) => Promise<void>) {
  const { installation, site, database, epoch, owner, ownerSpki, system } = structuredClone(binding);
  ownerKey(ownerSpki);
  need(/^[1-9][0-9]{0,18}$/.test(system) && Number.isSafeInteger(epoch) && epoch > 0 && await keeper.current() === true);
  const db = await keeper.connect(); let finishing = false;
  try {
    await db.query("BEGIN; SET LOCAL search_path = pg_catalog; SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '10s'; SET LOCAL synchronous_commit = on");
    const here = await db.query(`SELECT 1 FROM live.bridge b WHERE b.single AND b.stage = 'test' AND b.name = $1 AND current_database() = 'wiblet_test'
      AND (pg_control_system()).system_identifier::text = $2 FOR SHARE OF b`, [database, system]);
    need(here.rowCount === 1);
    await change(db, async number => {
      await db.query('INSERT INTO ordinary.binding (number, installation, site, database_id, epoch, owner_id, owner_spki, system_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        [number, installation, site, database, epoch, owner, ownerSpki, system]);
    });
    need(await keeper.current() === true);
    finishing = true;
    if ((await db.query('COMMIT')).command !== 'COMMIT') throw new Error();
  } catch (error) {
    if (finishing) throw new Error('It isn’t certain whether Test was prepared for plugins. Look before trying again.');
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { db.release(true); }
}

/** Once, on a stage that has none of this. An earlier or half-known one is left for a person to look at. */
export const prepareOrdinary = (keeper: Keeper, binding: Binding) => inTurn(keeper, binding, async (db, make) => {
  const free = await db.query("SELECT 1 WHERE to_regnamespace('ordinary') IS NULL AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname = $1)", [LOGIN]);
  need(free.rowCount === 1);
  await db.query(`CREATE ROLE ${LOGIN} LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 3`);
  await keeper.password(db, LOGIN);
  // One that stayed without a password, or got a weaker kind, or was changed on the way.
  const safe = await db.query(`SELECT 1 FROM pg_authid r WHERE r.rolname = $1 AND r.rolpassword LIKE 'SCRAM-SHA-256$%' AND r.rolcanlogin AND r.rolconnlimit = 3
    AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
    AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member = r.oid OR roleid = r.oid)
    AND NOT has_schema_privilege(r.oid, 'live', 'USAGE') AND NOT has_database_privilege(r.oid, current_database(), 'CREATE, TEMP')
    AND NOT EXISTS (SELECT FROM pg_database d WHERE d.datallowconn AND has_database_privilege(r.oid, d.oid, 'CONNECT'))`, [LOGIN]);
  need(safe.rowCount === 1);
  await db.query(readFileSync(new URL('./ordinary.sql', import.meta.url), 'utf8'));
  await db.query(`GRANT CONNECT ON DATABASE wiblet_test TO ${LOGIN}; GRANT USAGE ON SCHEMA ordinary TO ${LOGIN};
    GRANT EXECUTE ON FUNCTION ordinary.apply(text, text, text, text[], bytea[]), ordinary.record(), ordinary.files(text) TO ${LOGIN}`);
  await make(1);
  await db.query('INSERT INTO ordinary.stage (current) VALUES (1)');
});

/** After a new pairing or a new owner. What was installed stays. Decisions for the earlier binding stop counting. */
export const rebindOrdinary = (keeper: Keeper, binding: Binding) => inTurn(keeper, binding, async (db, make) => {
  const was = (await db.query(`SELECT b.number, b.epoch::text, b.installation::text = $1 AND b.site = $2 AND b.database_id::text = $3 AS same,
    b.owner_id = $4 AND b.owner_spki = $5 AS person FROM ordinary.stage s JOIN ordinary.binding b ON b.number = s.current FOR UPDATE OF s`,
    [binding.installation, binding.site, binding.database, binding.owner, binding.ownerSpki])).rows[0];
  // The same place, and never an earlier pairing.
  need(was?.same === true && binding.epoch >= Number(was.epoch) && (binding.epoch > Number(was.epoch) || !was.person));
  await make(was.number + 1);
  await db.query('UPDATE ordinary.stage SET current = $1', [was.number + 1]);
});
