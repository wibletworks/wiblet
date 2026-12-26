-- Ordinary plugins on one private Test stage. Keeper runs this once, as the server's administrator, after live.sql.
-- Nothing here is on, and nothing here grants a plugin anything. Forms keeps its own schemas and logins. This file reads
-- plugin_off, if it is there, only to leave its IDs alone. The caller's transaction owns the commit.
CREATE SCHEMA ordinary;
REVOKE ALL ON SCHEMA ordinary FROM PUBLIC;

-- Who may decide, from Keeper alone. A new pairing or owner adds a line. Earlier decisions keep the line they were made under.
CREATE TABLE ordinary.binding (
  number int PRIMARY KEY CHECK (number > 0), installation uuid NOT NULL, site text NOT NULL, database_id uuid NOT NULL,
  epoch bigint NOT NULL CHECK (epoch > 0), owner_id text NOT NULL, owner_spki text NOT NULL CHECK (length(owner_spki) = 59),
  system_id bigint NOT NULL, bound timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE ordinary.stage (single boolean PRIMARY KEY DEFAULT true CHECK (single), current int NOT NULL REFERENCES ordinary.binding);
-- One line for each ID, for good. So an ID keeps its publisher and its instance after the plugin was removed.
CREATE TABLE ordinary.family (
  id text PRIMARY KEY, publisher text NOT NULL, instance uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  revision bigint NOT NULL CHECK (revision > 0), state text NOT NULL CHECK (state IN ('off', 'withdrawn', 'removed')),
  version text NOT NULL, digest text NOT NULL
);
CREATE TABLE ordinary.version (
  id text NOT NULL REFERENCES ordinary.family, version text NOT NULL, digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  withdrawn boolean NOT NULL DEFAULT false, PRIMARY KEY (id, version)
);
-- The installed version's bytes only.
CREATE TABLE ordinary.file (
  id text NOT NULL REFERENCES ordinary.family, path text COLLATE "C" NOT NULL, bytes bytea NOT NULL, PRIMARY KEY (id, path)
);
CREATE TABLE ordinary.change (
  id text NOT NULL REFERENCES ordinary.family, revision bigint NOT NULL CHECK (revision > 0), once text UNIQUE NOT NULL,
  binding int NOT NULL REFERENCES ordinary.binding, message text NOT NULL CHECK (length(message) <= 4096),
  signature text NOT NULL CHECK (length(signature) = 86), receipt jsonb NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id, revision)
);
REVOKE ALL ON ALL TABLES IN SCHEMA ordinary FROM PUBLIC;

-- The binding that counts now, if this is the one login for it and still the stage that was bound.
CREATE FUNCTION ordinary.bound() RETURNS ordinary.binding
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT b FROM ordinary.stage s JOIN ordinary.binding b ON b.number = s.current
    JOIN live.bridge l ON l.single AND l.stage = 'test' AND l.name = b.database_id
  WHERE current_database() = 'wiblet_test' AND session_user = 'ordinary_writer'
    AND b.system_id = (pg_control_system()).system_identifier
    AND EXISTS (SELECT FROM pg_roles r WHERE r.rolname = session_user
      AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member = r.oid OR roleid = r.oid))
$fn$;

-- One signed decision, whole or not at all. The caller has checked the signature, which PostgreSQL can't. Every field comes
-- from the signed words, never from an argument beside them. A refusal has one word for the program.
CREATE FUNCTION ordinary.apply(message text, signature text, checked text, paths text[], contents bytea[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  d jsonb := message::jsonb; b ordinary.binding; was ordinary.family; known ordinary.version; prior ordinary.change;
  act text := d->>'action'; plugin text := d->>'id'; wanted text := d->>'version'; hash text := d->>'digest';
  taken boolean := false; next_state text; actual text; answer jsonb; seconds double precision;
BEGIN
  -- One change at a time on this stage. Keeper takes the same lock for a new binding.
  PERFORM 1 FROM ordinary.stage FOR UPDATE;
  b := ordinary.bound();
  IF b.number IS NULL OR d->>'format' IS DISTINCT FROM 'wiblet-ordinary-plugin/v1' OR d->>'stage' IS DISTINCT FROM 'test'
    OR d->>'installation' IS DISTINCT FROM b.installation::text OR d->>'site' IS DISTINCT FROM b.site
    OR d->>'database' IS DISTINCT FROM b.database_id::text OR d->>'epoch' IS DISTINCT FROM b.epoch::text
    -- `checked` is the key that the caller held the signature against. The owner may have another one since.
    OR d->>'owner' IS DISTINCT FROM b.owner_id OR checked IS DISTINCT FROM b.owner_spki THEN RAISE EXCEPTION 'binding' USING ERRCODE = 'WB001'; END IF;

  -- The same decision again gets the answer it had, also after it ran out. Nothing happens twice.
  SELECT * INTO prior FROM ordinary.change c WHERE c.once = d->>'once';
  IF FOUND THEN
    IF prior.message IS DISTINCT FROM apply.message THEN RAISE EXCEPTION 'once' USING ERRCODE = 'WB001'; END IF;
    RETURN prior.receipt;
  END IF;
  seconds := extract(epoch FROM clock_timestamp());
  IF ((d->>'issued')::bigint <= seconds AND (d->>'expires')::bigint > seconds
    AND (d->>'expires')::bigint - (d->>'issued')::bigint BETWEEN 1 AND 900) IS NOT TRUE
    THEN RAISE EXCEPTION 'expired' USING ERRCODE = 'WB001'; END IF;

  IF to_regclass('plugin_off.package') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT FROM plugin_off.package p WHERE p.id = $1)' INTO taken USING plugin;
  END IF;
  IF taken OR plugin = 'forms' THEN RAISE EXCEPTION 'reserved' USING ERRCODE = 'WB001'; END IF;

  SELECT * INTO was FROM ordinary.family f WHERE f.id = plugin FOR UPDATE;
  IF coalesce(was.revision, 0)::text IS DISTINCT FROM d->>'revision' THEN RAISE EXCEPTION 'revision' USING ERRCODE = 'WB001'; END IF;
  IF was.id IS NOT NULL AND was.publisher IS DISTINCT FROM d->>'publisher' THEN RAISE EXCEPTION 'publisher' USING ERRCODE = 'WB001'; END IF;
  SELECT * INTO known FROM ordinary.version v WHERE v.id = plugin AND v.version = wanted;
  IF known.digest <> hash THEN RAISE EXCEPTION 'bytes' USING ERRCODE = 'WB001'; END IF;

  IF act IN ('install', 'update') THEN
    IF known.withdrawn THEN RAISE EXCEPTION 'withdrawn' USING ERRCODE = 'WB001'; END IF;
    IF act = 'install' AND was.state IN ('off', 'withdrawn') THEN RAISE EXCEPTION 'installed' USING ERRCODE = 'WB001'; END IF;
    IF act = 'update' AND (was.state IN ('off', 'withdrawn')
      AND string_to_array(wanted, '.')::int[] > string_to_array(was.version, '.')::int[]) IS NOT TRUE
      THEN RAISE EXCEPTION 'older' USING ERRCODE = 'WB001'; END IF;
    IF act = 'install' AND (SELECT count(*) FROM ordinary.family f WHERE f.state <> 'removed') >= 32
      THEN RAISE EXCEPTION 'full' USING ERRCODE = 'WB001'; END IF;
    -- The digest that the owner signed, worked out here once more from the bytes that are about to be kept.
    IF (cardinality(paths) BETWEEN 1 AND 256 AND cardinality(paths) = cardinality(contents)) IS NOT TRUE
      THEN RAISE EXCEPTION 'package' USING ERRCODE = 'WB001'; END IF;
    SELECT encode(sha256(convert_to('[' || string_agg('["' || p || '","' || encode(sha256(c), 'hex') || '"]', ',' ORDER BY p COLLATE "C") || ']', 'UTF8')), 'hex')
      INTO actual FROM unnest(paths, contents) AS f(p, c);
    IF actual IS DISTINCT FROM hash THEN RAISE EXCEPTION 'package' USING ERRCODE = 'WB001'; END IF;
    next_state := 'off';
  ELSIF act IN ('withdraw', 'remove') AND paths IS NULL AND contents IS NULL THEN
    IF (was.version = wanted AND was.digest = hash AND (was.state = 'off' OR (act = 'remove' AND was.state = 'withdrawn'))) IS NOT TRUE
      THEN RAISE EXCEPTION 'installed' USING ERRCODE = 'WB001'; END IF;
    next_state := CASE act WHEN 'withdraw' THEN 'withdrawn' ELSE 'removed' END;
  ELSE RAISE EXCEPTION 'package' USING ERRCODE = 'WB001'; END IF;

  INSERT INTO ordinary.family AS f (id, publisher, revision, state, version, digest)
    VALUES (plugin, d->>'publisher', 1, next_state, wanted, hash)
    ON CONFLICT (id) DO UPDATE SET revision = f.revision + 1, state = next_state, version = wanted, digest = hash
    RETURNING * INTO was;
  INSERT INTO ordinary.version (id, version, digest) VALUES (plugin, wanted, hash) ON CONFLICT DO NOTHING;
  IF act = 'withdraw' THEN UPDATE ordinary.version v SET withdrawn = true WHERE v.id = plugin AND v.version = wanted; END IF;
  IF act <> 'withdraw' THEN DELETE FROM ordinary.file f WHERE f.id = plugin; END IF;
  IF paths IS NOT NULL THEN INSERT INTO ordinary.file (id, path, bytes) SELECT plugin, p, c FROM unnest(paths, contents) AS f(p, c); END IF;
  answer := jsonb_build_object('publisher', was.publisher, 'id', was.id, 'version', was.version, 'digest', was.digest,
    'instance', was.instance, 'revision', was.revision, 'state', was.state, 'once', d->>'once', 'action', act);
  INSERT INTO ordinary.change (id, revision, once, binding, message, signature, receipt)
    VALUES (plugin, was.revision, d->>'once', b.number, message, signature, answer);
  RETURN answer;
END $fn$;

-- Everything needed to check the record again, and no file. A binding's key comes from Keeper, so a reader can check each signature.
CREATE FUNCTION ordinary.record() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('current', to_jsonb(b) - 'bound' - 'system_id', 'families', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'publisher', f.publisher, 'id', f.id, 'version', f.version, 'digest', f.digest, 'instance', f.instance, 'revision', f.revision, 'state', f.state,
      'changes', (SELECT jsonb_agg(jsonb_build_object('message', c.message, 'signature', c.signature, 'receipt', c.receipt, 'by', jsonb_build_object(
          'installation', x.installation, 'site', x.site, 'database', x.database_id, 'epoch', x.epoch, 'owner', x.owner_id, 'spki', x.owner_spki)) ORDER BY c.revision)
        FROM ordinary.change c JOIN ordinary.binding x ON x.number = c.binding WHERE c.id = f.id)) ORDER BY f.id)
    FROM ordinary.family f), '[]'::jsonb))
  FROM ordinary.bound() b WHERE b.number IS NOT NULL
$fn$;

CREATE FUNCTION ordinary.files(plugin text) RETURNS TABLE (path text, bytes bytea)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT f.path, f.bytes FROM ordinary.bound() b JOIN ordinary.file f ON f.id = plugin WHERE b.number IS NOT NULL ORDER BY f.path
$fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ordinary FROM PUBLIC;
