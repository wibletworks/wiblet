-- Ordinary plugins on one private Test stage. Keeper runs this once, as the server's administrator, after live.sql.
-- Nothing here turns itself on. Forms keeps its own schemas and logins. This file reads
-- plugin_off, if it is there, only to leave its IDs alone. The caller's transaction owns the commit.
CREATE SCHEMA ordinary;
REVOKE ALL ON SCHEMA ordinary FROM PUBLIC;

-- Who may decide, from Keeper alone. A new pairing or owner adds a line. Earlier decisions keep the line they were made under.
CREATE TABLE ordinary.binding (
  number int PRIMARY KEY CHECK (number > 0), installation uuid NOT NULL, site text NOT NULL, database_id uuid NOT NULL,
  epoch bigint NOT NULL CHECK (epoch > 0), owner_id text NOT NULL, owner_spki text NOT NULL CHECK (length(owner_spki) = 59),
  system_id bigint NOT NULL, bound timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE ordinary.stage (single boolean PRIMARY KEY DEFAULT true CHECK (single), current int NOT NULL REFERENCES ordinary.binding,
  -- How many decisions there were, and the last link of the chain they make. The Bridge and the admin remember both outside this database.
  number bigint NOT NULL DEFAULT 0, head text NOT NULL DEFAULT repeat('0', 64));
-- One line for each ID, for good. So an ID keeps its publisher and its instance after the plugin was removed.
CREATE TABLE ordinary.family (
  id text PRIMARY KEY, publisher text NOT NULL, instance uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  revision bigint NOT NULL CHECK (revision > 0), state text NOT NULL CHECK (state IN ('on', 'off', 'withdrawn', 'removed')),
  version text NOT NULL, digest text NOT NULL,
  -- What the owner allowed while it is on, and the binding it was turned on under. With another binding it is closed.
  allows text[] NOT NULL DEFAULT '{}', on_binding int REFERENCES ordinary.binding, CHECK ((state = 'on') = (on_binding IS NOT NULL AND cardinality(allows) > 0))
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
  number bigint UNIQUE NOT NULL, binding int NOT NULL REFERENCES ordinary.binding, message text NOT NULL CHECK (length(message) <= 4096),
  signature text NOT NULL CHECK (length(signature) = 86), receipt jsonb NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id, revision)
);
-- Made by Keeper alone: one plugin's own schema and login, both named "area". They stay with the instance, also after removal.
CREATE TABLE ordinary.layout (
  id text PRIMARY KEY REFERENCES ordinary.family, area text UNIQUE NOT NULL CHECK (area ~ '^o_[0-9a-f]{40}$'),
  layout text NOT NULL CHECK (layout ~ '^[0-9a-f]{64}$'), physical text NOT NULL, prepared timestamptz NOT NULL DEFAULT clock_timestamp()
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

-- What an area really is now: its tables, columns, rules, rights and login, by name. Any change to one of them gives another answer.
CREATE FUNCTION ordinary.physical(area text) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  WITH n AS (SELECT * FROM pg_namespace WHERE nspname = area), c AS (SELECT * FROM pg_class WHERE relnamespace IN (SELECT oid FROM n)),
    r AS (SELECT * FROM pg_roles WHERE rolname = area)
  SELECT encode(sha256(convert_to(jsonb_build_array(
    (SELECT jsonb_build_array(nspowner::regrole, nspacl::text) FROM n),
    (SELECT to_jsonb(r) - 'oid' FROM r), (SELECT count(*) FROM pg_auth_members WHERE member IN (SELECT oid FROM r) OR roleid IN (SELECT oid FROM r)),
    (SELECT jsonb_agg(jsonb_build_array(relname, relkind, relowner::regrole, relacl::text, relrowsecurity, relforcerowsecurity, relpersistence) ORDER BY relname) FROM c),
    (SELECT jsonb_agg(jsonb_build_array(c.relname, attname, format_type(atttypid, atttypmod), attnotnull, attidentity, attgenerated, attacl::text, pg_get_expr(adbin, adrelid)) ORDER BY c.relname, attnum)
      FROM pg_attribute a JOIN c ON c.oid = attrelid LEFT JOIN pg_attrdef ON adrelid = attrelid AND adnum = attnum WHERE attnum > 0 AND NOT attisdropped),
    (SELECT jsonb_agg(jsonb_build_array(conname, conrelid::regclass, pg_get_constraintdef(k.oid), convalidated) ORDER BY conrelid::regclass::text, conname) FROM pg_constraint k WHERE conrelid IN (SELECT oid FROM c)),
    (SELECT jsonb_agg(jsonb_build_array(polname, polrelid::regclass, polcmd, polpermissive, polroles::regrole[], pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)) ORDER BY polrelid::regclass::text, polname) FROM pg_policy WHERE polrelid IN (SELECT oid FROM c)),
    (SELECT jsonb_agg(pg_get_triggerdef(oid) ORDER BY tgname) FROM pg_trigger WHERE tgrelid IN (SELECT oid FROM c) AND NOT tgisinternal),
    (SELECT jsonb_agg(pg_get_ruledef(oid) ORDER BY rulename) FROM pg_rewrite WHERE ev_class IN (SELECT oid FROM c)),
    (SELECT count(*) FROM pg_proc WHERE pronamespace IN (SELECT oid FROM n))
  )::text, 'UTF8')), 'hex')
$fn$;

-- One signed decision, whole or not at all. The caller has checked the signature, which PostgreSQL can't. Every field comes
-- from the signed words, never from an argument beside them. A refusal has one word for the program.
CREATE FUNCTION ordinary.apply(message text, signature text, checked text, paths text[], contents bytea[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '6s' AS $fn$
DECLARE
  d jsonb := message::jsonb; b ordinary.binding; was ordinary.family; known ordinary.version; prior ordinary.change;
  act text := d->>'action'; plugin text := d->>'id'; wanted text := d->>'version'; hash text := d->>'digest';
  taken boolean := false; next_state text; actual text; answer jsonb; seconds double precision; at ordinary.stage;
  allowed text[] := '{}'; place ordinary.layout;
BEGIN
  -- One change at a time on this stage, after every operation that began before it. Keeper takes the same lock for a new binding.
  PERFORM pg_advisory_xact_lock(7224);
  SELECT * INTO at FROM ordinary.stage FOR UPDATE;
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

  IF act IN ('install', 'update', 'go-back') THEN
    IF known.withdrawn THEN RAISE EXCEPTION 'withdrawn' USING ERRCODE = 'WB001'; END IF;
    IF act = 'install' AND was.state <> 'removed' THEN RAISE EXCEPTION 'installed' USING ERRCODE = 'WB001'; END IF;
    IF act <> 'install' AND was.state = 'on' THEN RAISE EXCEPTION 'on' USING ERRCODE = 'WB001'; END IF;
    IF act = 'go-back' AND (known.id IS NOT NULL AND was.state IN ('off', 'withdrawn')
      AND string_to_array(wanted, '.')::int[] < string_to_array(was.version, '.')::int[]) IS NOT TRUE
      THEN RAISE EXCEPTION 'earlier' USING ERRCODE = 'WB001'; END IF;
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
  ELSIF act IN ('turn-on', 'turn-off', 'withdraw', 'remove') AND paths IS NULL AND contents IS NULL THEN
    IF (was.version = wanted AND was.digest = hash AND (was.state = 'off' AND act <> 'turn-off'
      OR was.state = 'on' AND act IN ('turn-off', 'withdraw') OR was.state = 'withdrawn' AND act = 'remove')) IS NOT TRUE
      THEN RAISE EXCEPTION 'installed' USING ERRCODE = 'WB001'; END IF;
    next_state := CASE act WHEN 'turn-on' THEN 'on' WHEN 'turn-off' THEN 'off' WHEN 'withdraw' THEN 'withdrawn' ELSE 'removed' END;
    IF act = 'turn-on' THEN
      IF known.withdrawn IS NOT FALSE THEN RAISE EXCEPTION 'withdrawn' USING ERRCODE = 'WB001'; END IF;
      SELECT * INTO place FROM ordinary.layout l WHERE l.id = plugin;
      IF (place.layout = d->>'layout' AND place.physical = ordinary.physical(place.area)) IS NOT TRUE THEN RAISE EXCEPTION 'tables' USING ERRCODE = 'WB001'; END IF;
      -- Its own copy of the files, once more, just before it may be used.
      SELECT encode(sha256(convert_to('[' || string_agg('["' || f.path || '","' || encode(sha256(f.bytes), 'hex') || '"]', ',' ORDER BY f.path COLLATE "C") || ']', 'UTF8')), 'hex')
        INTO actual FROM ordinary.file f WHERE f.id = plugin;
      IF actual IS DISTINCT FROM hash THEN RAISE EXCEPTION 'package' USING ERRCODE = 'WB001'; END IF;
      allowed := ARRAY(SELECT jsonb_array_elements_text(d->'allows'));
      IF cardinality(allowed) = 0 THEN RAISE EXCEPTION 'package' USING ERRCODE = 'WB001'; END IF;
    END IF;
  ELSE RAISE EXCEPTION 'package' USING ERRCODE = 'WB001'; END IF;

  INSERT INTO ordinary.family AS f (id, publisher, revision, state, version, digest, allows, on_binding)
    VALUES (plugin, d->>'publisher', 1, next_state, wanted, hash, allowed, CASE act WHEN 'turn-on' THEN b.number END)
    ON CONFLICT (id) DO UPDATE SET revision = f.revision + 1, state = next_state, version = wanted, digest = hash,
      allows = excluded.allows, on_binding = excluded.on_binding
    RETURNING * INTO was;
  INSERT INTO ordinary.version (id, version, digest) VALUES (plugin, wanted, hash) ON CONFLICT DO NOTHING;
  IF act = 'withdraw' THEN UPDATE ordinary.version v SET withdrawn = true WHERE v.id = plugin AND v.version = wanted; END IF;
  IF act = 'remove' OR paths IS NOT NULL THEN DELETE FROM ordinary.file f WHERE f.id = plugin; END IF;
  IF paths IS NOT NULL THEN INSERT INTO ordinary.file (id, path, bytes) SELECT plugin, p, c FROM unnest(paths, contents) AS f(p, c); END IF;
  answer := jsonb_build_object('publisher', was.publisher, 'id', was.id, 'version', was.version, 'digest', was.digest,
    'instance', was.instance, 'revision', was.revision, 'state', was.state, 'allows', was.allows, 'once', d->>'once', 'action', act);
  UPDATE ordinary.stage SET number = at.number + 1, head = encode(sha256(convert_to(at.head || E'\n' || message || E'\n' || signature, 'UTF8')), 'hex');
  INSERT INTO ordinary.change (id, revision, once, number, binding, message, signature, receipt)
    VALUES (plugin, was.revision, d->>'once', at.number + 1, b.number, message, signature, answer);
  RETURN answer;
END $fn$;

-- How far the record goes, and the next 100 signed steps after `since`.
CREATE FUNCTION ordinary.point() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('number', s.number, 'head', s.head, 'binding', s.current) FROM ordinary.stage s, ordinary.bound() b WHERE b.number = s.current
$fn$;
CREATE FUNCTION ordinary.steps(since bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('message', c.message, 'signature', c.signature, 'spki', x.owner_spki) ORDER BY c.number)
    FROM ordinary.change c JOIN ordinary.binding x ON x.number = c.binding WHERE c.number > since AND c.number <= since + 100), '[]'::jsonb) FROM ordinary.bound() b WHERE b.number IS NOT NULL
$fn$;

-- For a plugin's own login. Every row of its tables asks this, so once it is off that login sees and changes nothing.
CREATE FUNCTION ordinary.open() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (SELECT FROM ordinary.layout l JOIN ordinary.family f ON f.id = l.id AND f.state = 'on' JOIN ordinary.stage s ON s.current = f.on_binding
    WHERE l.area = session_user AND current_database() = 'wiblet_test')
$fn$;
-- First in each operation. It stays on, as it was reviewed, until this transaction ends: a change waits for that.
CREATE FUNCTION ordinary.hold(plugin text, instance uuid, revision bigint, digest text, operation text, number bigint, head text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(7224);
  RETURN EXISTS (SELECT FROM ordinary.layout l JOIN ordinary.family f ON f.id = l.id JOIN ordinary.stage s ON s.current = f.on_binding
      JOIN ordinary.binding b ON b.number = s.current JOIN live.bridge v ON v.single AND v.stage = 'test' AND v.name = b.database_id
    WHERE l.area = session_user AND current_database() = 'wiblet_test' AND b.system_id = (pg_control_system()).system_identifier
      AND f.id = hold.plugin AND f.state = 'on' AND f.instance = hold.instance AND f.revision = hold.revision AND f.digest = hold.digest
      AND hold.operation = ANY (f.allows) AND s.number = hold.number AND s.head = hold.head AND l.physical = ordinary.physical(l.area));
END $fn$;

-- Everything needed to check the record again, and no file. A binding's key comes from Keeper, so a reader can check each signature.
CREATE FUNCTION ordinary.record() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('current', to_jsonb(b) - 'bound' - 'system_id', 'at', ordinary.point(), 'families', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'publisher', f.publisher, 'id', f.id, 'version', f.version, 'digest', f.digest, 'instance', f.instance, 'revision', f.revision, 'state', f.state, 'allows', f.allows,
      -- Whether it could be used now, as far as the database can tell.
      'ready', coalesce(f.state = 'on' AND f.on_binding = b.number AND (SELECT l.physical = ordinary.physical(l.area) FROM ordinary.layout l WHERE l.id = f.id), false),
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
