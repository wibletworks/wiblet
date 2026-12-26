import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { escapeIdentifier as name, escapeLiteral as literal, type PoolClient } from 'pg';
import { inspectOrdinary, layoutOf, ownerKey, type Pin, type Scope } from '../../../../internal/plugin/ordinary.mts';

// Keeper's part for ordinary plugins on Test: the schema, one login that can only call its functions, and who may decide.
// Also each plugin's own tables, with a login that reaches nothing else. It installs nothing and turns nothing on. A trusted supervisor supplies the binding and holds it through the commit. No request ever reaches this.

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

/** A login that can sign in with a password, is in no group, and gets to nothing but what is granted next. */
async function newLogin(db: PoolClient, keeper: Keeper, login: string) {
  await db.query(`CREATE ROLE ${login} LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 3`);
  await keeper.password(db, login);
  // One that stayed without a password, or got a weaker kind, or was changed on the way.
  const safe = await db.query(`SELECT 1 FROM pg_authid r WHERE r.rolname = $1 AND r.rolpassword LIKE 'SCRAM-SHA-256$%' AND r.rolcanlogin AND r.rolconnlimit = 3
    AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
    AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member = r.oid OR roleid = r.oid)
    AND NOT has_schema_privilege(r.oid, 'live', 'USAGE') AND NOT has_database_privilege(r.oid, current_database(), 'CREATE, TEMP')
    AND NOT EXISTS (SELECT FROM pg_database d WHERE d.datallowconn AND has_database_privilege(r.oid, d.oid, 'CONNECT'))`, [login]);
  need(safe.rowCount === 1);
  await db.query(`GRANT CONNECT ON DATABASE wiblet_test TO ${login}`);
}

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
  await newLogin(db, keeper, LOGIN);
  await db.query(readFileSync(new URL('./ordinary.sql', import.meta.url), 'utf8'));
  await db.query(`GRANT USAGE ON SCHEMA ordinary TO ${LOGIN};
    GRANT EXECUTE ON FUNCTION ordinary.apply(text, text, text, text[], bytea[]), ordinary.record(), ordinary.point(), ordinary.steps(bigint), ordinary.files(text) TO ${LOGIN}`);
  await make(1);
  await db.query('INSERT INTO ordinary.stage (current) VALUES (1)');
});

/** After a new pairing or a new owner. What was installed stays, and what was on is closed until the owner turns it off and on again. Decisions for the earlier binding stop counting. */
export const rebindOrdinary = (keeper: Keeper, binding: Binding) => inTurn(keeper, binding, async (db, make) => {
  await db.query('SELECT pg_advisory_xact_lock(7224)');
  const was = (await db.query(`SELECT b.number, b.epoch::text, b.installation::text = $1 AND b.site = $2 AND b.database_id::text = $3 AS same,
    b.owner_id = $4 AND b.owner_spki = $5 AS person FROM ordinary.stage s JOIN ordinary.binding b ON b.number = s.current FOR UPDATE OF s`,
    [binding.installation, binding.site, binding.database, binding.owner, binding.ownerSpki])).rows[0];
  // The same place, and never an earlier pairing.
  need(was?.same === true && binding.epoch >= Number(was.epoch) && (binding.epoch > Number(was.epoch) || !was.person));
  await make(was.number + 1);
  await db.query('UPDATE ordinary.stage SET current = $1', [was.number + 1]);
});

/** The schema and login of one plugin on one stage. */
export const areaOf = (database: string, instance: string) => 'o_' + createHash('sha256').update(`${database}:${instance}`).digest('hex').slice(0, 40);

// Only names and types come from the package, and only the ones its declaration check knows. No SQL, default or expression does.
function column(table: string, key: string, type: string | string[]) {
  const field = name(key);
  if (key === 'state' && Array.isArray(type)) return `${field} text NOT NULL CHECK (${field} IN (${type.map(literal).join(', ')}))`;
  if (key === 'form' && type === 'form') return `${field} text NOT NULL`;
  if (type === 'answers') return `${field} jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(${field}) = 'array')`;
  if (type === 'text?' || type === 'long?' || type === 'email?') return `${field} text`;
  if (type === table + '?') return `${field} bigint`;
  throw new Error('This plugin declares a table that can’t be made here.');
}

/** The tables of an installed plugin, before it can be turned on. It stays off. `installed` is what the supervisor reviewed. A plugin's tables are made once. */
export const prepareTables = (keeper: Keeper, binding: Binding, installed: Pin & { instance: string; revision: number }) => inTurn(keeper, binding, async db => {
  await db.query('SELECT pg_advisory_xact_lock(7224)');
  const { publisher, id, version, digest, instance, revision } = installed;
  const here = await db.query(`SELECT 1 FROM ordinary.stage s JOIN ordinary.binding b ON b.number = s.current JOIN ordinary.family f ON f.id = $1
    WHERE f.publisher = $2 AND f.version = $3 AND f.digest = $4 AND f.instance = $5 AND f.revision = $6 AND f.state = 'off' AND NOT EXISTS (SELECT FROM ordinary.layout l WHERE l.id = f.id)
      AND b.epoch = $7 AND b.owner_id = $8 AND b.owner_spki = $9 AND b.database_id = $10`,
    [id, publisher, version, digest, instance, revision, binding.epoch, binding.owner, binding.ownerSpki, binding.database]);
  need(here.rowCount === 1);
  const files = new Map<string, Buffer>((await db.query('SELECT path, bytes FROM ordinary.file WHERE id = $1', [id])).rows.map(({ path, bytes }) => [path, bytes]));
  need(inspectOrdinary(files).pin.digest === digest);
  const { tables, may, digest: layout } = layoutOf(files), area = areaOf(binding.database, instance), all = Object.keys(tables);
  need((await db.query('SELECT 1 WHERE to_regnamespace($1) IS NULL AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname = $1)', [area])).rowCount === 1);
  await newLogin(db, keeper, area);
  await db.query(`CREATE SCHEMA ${area}; REVOKE ALL ON SCHEMA ${area} FROM PUBLIC; GRANT USAGE ON SCHEMA ${area}, ordinary TO ${area};
    GRANT EXECUTE ON FUNCTION ordinary.open(), ordinary.hold(text, uuid, bigint, text, text, bigint, text) TO ${area}`);
  for (const table of all) {
    const target = `${area}.${name(table)}`;
    const fields = Object.entries(tables[table]!.columns).map(([key, type]) => column(table, key, type) + (type === table + '?' ? ` REFERENCES ${target} (_number) ON DELETE SET NULL` : ''));
    // `_form` is the exact form that a visitor's record came from. Nothing here adds one yet, so the login has no INSERT.
    await db.query(`CREATE TABLE ${target} (_number bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, _ref uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
      _at timestamptz NOT NULL DEFAULT clock_timestamp(), _version bigint NOT NULL DEFAULT 1 CHECK (_version > 0), _form text, ${fields.join(', ')});
      GRANT SELECT ON ${target} TO ${area}`);
    const { set, remove } = may[table]!;
    if (set.length) await db.query(`GRANT UPDATE (_version, ${set.map(name).join(', ')}) ON ${target} TO ${area}`);
    if (remove) await db.query(`GRANT DELETE ON ${target} TO ${area}`);
  }
  // Who did what, and which attempt was that. Only ever added to.
  await db.query(`CREATE TABLE ${area}._act (number bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT clock_timestamp(), attempt text UNIQUE NOT NULL,
    proof text NOT NULL, actor text NOT NULL, kind text NOT NULL CHECK (kind IN ('person', 'agent')), operation text NOT NULL, revision bigint NOT NULL, ref uuid NOT NULL);
    GRANT SELECT, INSERT (attempt, proof, actor, kind, operation, revision, ref) ON ${area}._act TO ${area}`);
  for (const table of [...all.map(name), '_act']) await db.query(`ALTER TABLE ${area}.${table} ENABLE ROW LEVEL SECURITY; REVOKE ALL ON ${area}.${table} FROM PUBLIC;
    CREATE POLICY while_on ON ${area}.${table} TO ${area} USING ((SELECT ordinary.open())) WITH CHECK ((SELECT ordinary.open()))`);
  await db.query('INSERT INTO ordinary.layout (id, area, layout, physical) VALUES ($1, $2, $3, ordinary.physical($2))', [id, area, layout]);
});
