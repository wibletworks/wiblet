import {layoutLocks} from './layout-locks.ts';
import type {Client as KeeperConnection} from "../../../tools/plugin-sdk/postgres-off.mts";
import { createHash } from 'node:crypto';
import { escapeIdentifier as name, escapeLiteral as literal, type PoolClient } from 'pg';
import { Stop } from '../../../internal/bridge/private.ts';
import type { Stage } from './folder.ts';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { forms111, testFormsPin } from '../../../internal/bridge/forms-pin.ts';
import { instant, ageOf } from './clock.ts';

type Copy = { review:{digest:string}; tables:Record<string,{columns:Record<string,string|string[]>}> };
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

// Identifiers are derived here. No SQL fragments, defaults or expressions in the manifest.
function column(table: string, key: string, type: string | string[]) {
  const field = name(key);
  if (key === 'state' && Array.isArray(type))
    return `${field} text NOT NULL CHECK (${field} IN (${type.map(literal).join(', ')}))`;
  if (key === 'form' && type === 'form') return `${field} text NOT NULL`;
  if (type === 'answers') return `${field} jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(${field}) = 'array')`;
  if (type === 'text?' || type === 'long?' || type === 'email?') return `${field} text`;
  if (type === table + '?') return `${field} bigint`;
  throw new Stop('Unsupported table declaration.');
}

function plan(stage: Stage, database: string, { review, tables }: Copy) {
  const schema = 'p_' + stage + '_' + hash(database + ':' + review.digest).slice(0, 40);
  const reader = schema + '_read', writer = schema + '_write';
  const sql = [
    `CREATE SCHEMA ${name(schema)}`,
    `REVOKE ALL ON SCHEMA ${name(schema)} FROM PUBLIC`,
    ...[reader, writer].map(role => `CREATE ROLE ${name(role)} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`),
    `GRANT USAGE ON SCHEMA ${name(schema)} TO ${name(reader)}, ${name(writer)}`,
  ];
  for (const [table, { columns }] of Object.entries(tables)) {
    const target = name(schema) + '.' + name(table);
    const fields = [
      '_number bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY',
      '_time timestamptz NOT NULL DEFAULT clock_timestamp()',
      '_version bigint NOT NULL DEFAULT 1 CHECK (_version > 0)',
    ];
    for (const [key, type] of Object.entries(columns)) {
      fields.push(column(table, key, type) + (type === table + '?' ? ` REFERENCES ${target} (_number) ON DELETE SET NULL` : ''));
    }
    sql.push(`CREATE TABLE ${target} (${fields.join(', ')})`,
      `REVOKE ALL ON TABLE ${target} FROM PUBLIC`,
      `GRANT SELECT ON TABLE ${target} TO ${name(reader)}`,
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${target} TO ${name(writer)}`);
  }
  return { schema, reader, writer, sql };
}

// Compare the original stage objects on retry. No repair or replacement of a lost
// table, role or grant. OIDs deliberately bind this record to this physical database.
async function layout(client: KeeperConnection, { schema, reader, writer }: Pick<ReturnType<typeof plan>, 'schema' | 'reader' | 'writer'>) {
  const { rows } = await client.query(`
    WITH objects AS (
      SELECT c.* FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1
    ), roles AS (SELECT * FROM pg_roles WHERE rolname IN ($2, $3)), owner_role AS (SELECT oid FROM pg_roles WHERE rolname = 'postgres'),
    actual AS (
      SELECT c.oid, a.grantee, a.privilege_type, a.is_grantable, a.grantor
        FROM objects c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE a.grantee <> c.relowner
      UNION ALL
      SELECT n.oid, a.grantee, a.privilege_type, a.is_grantable, a.grantor
        FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a
        WHERE n.nspname = $1 AND a.grantee <> n.nspowner
    ), expected AS (
      SELECT c.oid, r.oid AS grantee, p.privilege, false, c.relowner FROM objects c CROSS JOIN roles r
        CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p(privilege)
        WHERE c.relkind = 'r' AND (r.rolname = $3 OR p.privilege = 'SELECT')
      UNION ALL
      SELECT n.oid, r.oid, 'USAGE', false, n.nspowner FROM pg_namespace n CROSS JOIN roles r WHERE n.nspname = $1
    )
    SELECT EXISTS (
      SELECT FROM (SELECT * FROM actual EXCEPT SELECT * FROM expected) extra
      UNION ALL SELECT FROM (SELECT * FROM expected EXCEPT SELECT * FROM actual) missing
      UNION ALL SELECT FROM objects WHERE relowner NOT IN (SELECT oid FROM owner_role)
      UNION ALL SELECT FROM pg_namespace WHERE nspname = $1 AND nspowner NOT IN (SELECT oid FROM owner_role)
      UNION ALL SELECT FROM pg_attribute WHERE attrelid IN (SELECT oid FROM objects) AND attacl IS NOT NULL
      UNION ALL SELECT FROM roles WHERE rolcanlogin OR rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls
      UNION ALL SELECT FROM pg_auth_members WHERE roleid IN (SELECT oid FROM roles) OR member IN (SELECT oid FROM roles)
      UNION ALL SELECT FROM roles WHERE has_database_privilege(oid, current_database(), 'CONNECT,CREATE,TEMPORARY')
    ) AS bad_acl, EXISTS (
      SELECT FROM pg_trigger WHERE tgrelid IN (SELECT oid FROM objects) AND NOT tgisinternal
      UNION ALL SELECT FROM pg_rewrite WHERE ev_class IN (SELECT oid FROM objects)
      UNION ALL SELECT FROM pg_policy WHERE polrelid IN (SELECT oid FROM objects)
    ) AS unexpected, jsonb_build_array(
      'storage-v2',
      (SELECT jsonb_agg(jsonb_build_array(n.oid, n.nspowner, n.nspacl)) FROM pg_namespace n WHERE n.nspname = $1),
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY rolname) FROM roles r),
      (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.oid) FROM pg_auth_members m
        WHERE m.roleid IN (SELECT oid FROM roles) OR m.member IN (SELECT oid FROM roles)),
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY setdatabase, setrole) FROM pg_db_role_setting s
        WHERE setrole IN (SELECT oid FROM roles)),
      (SELECT jsonb_agg(jsonb_build_array(d.oid, a) ORDER BY d.oid, a.grantee, a.grantor, a.privilege_type)
        FROM pg_database d CROSS JOIN LATERAL aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
        WHERE a.grantee IN (SELECT oid FROM roles) OR (d.datname = current_database() AND a.grantee = 0)),
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY seqrelid) FROM pg_sequence s WHERE seqrelid IN (SELECT oid FROM objects)),
      (SELECT jsonb_agg(to_jsonb(i) ORDER BY indexrelid) FROM pg_index i WHERE indrelid IN (SELECT oid FROM objects)),
      (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid) FROM pg_trigger t WHERE tgrelid IN (SELECT oid FROM objects)),
      (SELECT jsonb_agg(to_jsonb(k) ORDER BY k.oid) FROM pg_constraint k WHERE conrelid IN (SELECT oid FROM objects)),
      (SELECT jsonb_agg(jsonb_build_array(c.oid, c.relname, c.relkind, c.relowner, c.relacl, c.relrowsecurity,
        c.relforcerowsecurity, c.reloptions, c.relpersistence, c.relreplident, c.relam,
        (SELECT jsonb_agg(jsonb_build_array(a.attname, a.atttypid, a.atttypmod, a.attcollation, a.attnotnull,
          a.attisdropped, a.attgenerated, a.attidentity, a.attacl, d.adbin) ORDER BY a.attnum)
          FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
          WHERE a.attrelid = c.oid AND a.attnum > 0)
      ) ORDER BY c.oid) FROM objects c)
    )::text AS snapshot`, [schema, reader, writer]);
  // Internal triggers implement the declared foreign keys. Include them in the
  // digest too. Sequence counters and table statistics vary with ordinary use.
  need(rows.length===1 && rows[0]); if (rows[0].bad_acl) throw new Stop('The prepared stage changed or has unexpected privileges.');
  if (rows[0].unexpected) throw new Stop('The prepared stage changed. Unexpected trigger, rule or policy.');
  need(typeof rows[0]?.snapshot==='string'); return hash(rows[0].snapshot);
}

// Uses only the PostgreSQL catalogs. The scoped credential can recheck the
// same baseline without a direct grant on the package or control tables.
export async function recheckLayout(client: PoolClient, schema: string, expected: string) {
  if (expected !== await layout(client, { schema, reader: schema + '_read', writer: schema + '_write' }))
    throw new Stop('Scoped storage changed.');
}

function need(ok:unknown):asserts ok { if(!ok) throw new Stop('Test preparation unavailable.'); }

function describe(database:string,files:ReadonlyMap<string,Uint8Array>){
  const [review]=validatePlugins([files]);
  need(review && testFormsPin(review) && review.digest===forms111 &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(database));
  const {tables}=JSON.parse(new TextDecoder().decode(files.get('plugin.json')));
  const ddl=plan('test',database,{review,tables});
  const schema=hash(JSON.stringify(tables));
  return {ddl,schema,layout:hash(JSON.stringify(['forms-layout-v1',database,review.digest,schema,ddl.sql]))};
}

// Paired admin derives both hashes before signing. Physical OIDs exist only after DDL.
export function testLayout(database:string,files:ReadonlyMap<string,Uint8Array>){
  const {ddl,schema,layout}=describe(database,files);
  return {area:ddl.schema,schema,layout};
}

type Target={decision:object;database:string;epoch:number;system:string;policy:number;form:'question'|'enquiry';
  schema:string;layout:string;message:string;job:string;fingerprint:string};
// Internal Keeper transaction. Only the paired supervisor supplies the client and authorization.
export async function prepareLayoutIn(db:KeeperConnection,t:Target,files:ReadonlyMap<string,Uint8Array>,current:()=>Promise<void>){
  const {ddl,schema,layout:expected}=describe(t.database,files);
  need(schema===t.schema && expected===t.layout && ['question','enquiry'].includes(t.form));
  await current();
  await db.query("SET LOCAL transaction_timeout='8s'; SET LOCAL synchronous_commit=on; SET LOCAL search_path=pg_catalog; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='5s'");
  await db.query('SELECT pg_advisory_xact_lock_shared(1)');
  const {rows:[row]}=await db.query(`SELECT y.wall,y.up,y.boot,y.fresh FROM live.bridge b
    JOIN live.policy y ON y.single AND y.number=$4 AND y.open->$5::text->>'to'='forms.send'
    JOIN job_trial.binding t ON t.single AND t.restored_from IS NULL AND t.stage=b.stage AND t.name=b.name
      AND t.epoch=$2 AND t.system_id=(pg_control_system()).system_identifier AND t.system_id::text=$3
    JOIN plugin_off.stage s ON s.singleton AND s.active AND s.stage=b.stage AND s.database_id=b.name AND s.epoch=t.epoch
    JOIN plugin_off.job j ON j.job=$6 AND j.epoch=s.epoch AND j.state='spent' AND j.owner_id=s.owner_id
    JOIN plugin_off.install_decision d ON d.job=j.job AND d.fingerprint=$7 AND NOT d.withdrawn
    JOIN plugin_off.package p ON p.job=j.job AND p.id='forms' AND p.version='1.1.1' AND p.record->>'digest'=$8
      AND p.record->>'state'='off' AND p.record->>'sourcePin'=s.source_pins->>'forms'
    JOIN package_trial.head h ON h.plugin=p.id AND h.revision=1 AND h.witness IS NULL
      AND h.stamp=jsonb_build_object('scope',$9::jsonb->'scope','revision',1,'active',NULL)
    JOIN package_trial.changes c ON c.plugin=h.plugin AND c.revision=1 AND c.turn->'decision'=$9::jsonb
    WHERE b.single AND b.stage='test' AND b.name=$1 AND current_database()='wiblet_test'
      AND current_user=session_user AND session_user='postgres' AND inet_server_addr() IS NULL
      AND current_setting('listen_addresses')='' AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
      AND NOT pg_is_in_recovery() AND d.expires>extract(epoch FROM clock_timestamp())
    FOR SHARE OF b,y,t,s,j,d,p,h,c`,[t.database,t.epoch,t.system,t.policy,t.form,t.job,t.fingerprint,forms111,t.decision]);
  function fresh(){
    need(typeof row?.boot==='string' && row.boot && typeof row.fresh==='number' && row.fresh>0 && row.fresh<=300 &&
      ageOf({wall:Number(row.wall),up:Number(row.up),boot:row.boot},instant())<=row.fresh*1000);
  }
  fresh();
  // Fresh creation only. Never bless objects from a prior or uncertain transaction.
  await db.query(`CREATE SCHEMA plugin_control;
    REVOKE ALL ON SCHEMA plugin_control FROM PUBLIC;
    CREATE TABLE plugin_control.prepared(plugin text PRIMARY KEY,layout text NOT NULL,
      physical text NOT NULL, decision text NOT NULL, schema_digest text NOT NULL);
    REVOKE ALL ON plugin_control.prepared FROM PUBLIC`);
  const acl=await db.query(`SELECT NOT EXISTS(
    SELECT FROM pg_default_acl WHERE defaclrole='postgres'::regrole
    UNION ALL SELECT FROM pg_auth_members WHERE member IN ('wiblet_test_live'::regrole,'wiblet_test_keeper'::regrole) OR roleid='wiblet_test_keeper'::regrole OR roleid='wiblet_test_live'::regrole
    UNION ALL SELECT FROM pg_roles WHERE rolname IN ('wiblet_test_live','wiblet_test_keeper') AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    UNION ALL SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
      WHERE c.relnamespace='plugin_control'::regnamespace AND a.grantee<>c.relowner
  ) AS ok`);
  need(acl.rows[0]?.ok===true);
  for(const sql of ddl.sql)await db.query(sql);
  await db.query(layoutLocks(ddl.schema));
  const physical=await layout(db,ddl);
  need((await db.query("INSERT INTO plugin_control.prepared VALUES('forms',$1,$2,$3,$4)",
    [expected,physical,hash(t.message),schema])).rowCount===1);
  await current();
  fresh();
  return {area:ddl.schema,layout:expected,physical};
}
