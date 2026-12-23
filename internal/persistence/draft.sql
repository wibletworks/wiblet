-- Internal storage only. Call after authorisation, one complete draft value per edit.
-- One statement, so it applies completely or not at all, with or without a transaction around it.
-- It creates what is absent and never alters a table.
DO $setup$
DECLARE
  home text := current_schema();
BEGIN
  -- current_schema() skips names it cannot use, so accept it only when it is the one name given.
  IF home IS NULL OR starts_with(home, 'pg_')
     OR current_setting('search_path') <> quote_ident(home) THEN
    RAISE EXCEPTION 'draft setup needs search_path to name one existing schema, not %',
      quote_literal(current_setting('search_path'));
  END IF;
  -- Setup changes triggers, so it waits for open revocations and holds up new ones. Give up instead.
  PERFORM set_config('lock_timeout', '8s', true);
  -- IF NOT EXISTS alone can still fail when two first-time setups overlap.
  PERFORM pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

  -- %1$I is the schema. Name it on every table: an unqualified name can fall back to a caller's
  -- temporary table, and a save acknowledged from there vanishes with the session.
  EXECUTE format($sql$
CREATE TABLE IF NOT EXISTS %1$I.drafts (id text PRIMARY KEY);
CREATE TABLE IF NOT EXISTS %1$I.edits (
  draft text NOT NULL REFERENCES %1$I.drafts(id),
  revision bigint NOT NULL CHECK (revision > 0),
  actor text NOT NULL,
  operation text NOT NULL,
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object'),
  PRIMARY KEY (draft, revision),
  UNIQUE (draft, actor, operation)
);

-- At READ COMMITTED the statement following the lock sees the previous writer's commit.
CREATE OR REPLACE FUNCTION %1$I.save_edit(target text, editor text, attempt text, base bigint, value jsonb)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  prior record;
  latest bigint;
BEGIN
  -- A snapshot older than the lock would miss that commit and fail on a duplicate revision.
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'save_edit requires READ COMMITTED';
  END IF;
  IF editor IS NULL OR editor = '' OR attempt IS NULL OR attempt = '' OR base IS NULL
     OR value IS NULL OR jsonb_typeof(value) <> 'object' THEN
    RETURN 'invalid';
  END IF;
  PERFORM 1 FROM %1$I.drafts WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  -- The edit itself is the receipt. Match before checking freshness, even after later edits.
  SELECT revision, body INTO prior FROM %1$I.edits
    WHERE draft = target AND actor = editor AND operation = attempt;
  IF FOUND THEN
    IF prior.revision - 1 <> base OR prior.body <> value THEN RETURN 'mismatch'; END IF;
    RETURN prior.revision::text;
  END IF;

  SELECT coalesce(max(revision), 0) INTO latest FROM %1$I.edits WHERE draft = target;
  IF latest <> base THEN RETURN 'stale'; END IF;
  INSERT INTO %1$I.edits (draft, revision, actor, operation, body)
    VALUES (target, latest + 1, editor, attempt, value);
  RETURN (latest + 1)::text;
END;
$fn$;

-- The field IDs a draft was created with. It holds names only, so creation cannot supply content.
-- A draft without a row was created without a list.
CREATE TABLE IF NOT EXISTS %1$I.draft_fields (
  draft text PRIMARY KEY REFERENCES %1$I.drafts(id),
  fields text[] NOT NULL CHECK (cardinality(fields) > 0 AND array_position(fields, NULL) IS NULL AND '' <> ALL (fields))
);
CREATE OR REPLACE FUNCTION %1$I.keep_draft_fields() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'a draft''s declared fields cannot change'; -- a retry of the first edit is checked against them
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_draft_fields BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.draft_fields
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_draft_fields();

-- What revision 0 holds: null in every declared field, or null when none were declared.
CREATE OR REPLACE FUNCTION %1$I.empty_body(target text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_object_agg(f, NULL) FROM %1$I.draft_fields d, unnest(d.fields) f WHERE d.draft = target;
$fn$;

-- No row: no such draft. Revision 0: nothing saved yet, and the body is empty_body.
-- Revision and body come from one snapshot, so the revision is a valid base for that body.
CREATE OR REPLACE FUNCTION %1$I.read_draft(target text)
RETURNS TABLE (revision bigint, body jsonb) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce(latest.revision, 0), coalesce(latest.body, %1$I.empty_body(d.id))
  FROM %1$I.drafts d LEFT JOIN LATERAL (
    SELECT e.revision, e.body FROM %1$I.edits e WHERE e.draft = d.id ORDER BY e.revision DESC LIMIT 1
  ) latest ON true
  WHERE d.id = target;
$fn$;

-- One stored draft per site and name, and one site and name per stored draft. The stored ID stays
-- inside the server. Rows never change, so a check against this table cannot go out of date.
CREATE TABLE IF NOT EXISTS %1$I.site_drafts (
  site text NOT NULL CHECK (site <> ''),
  name text NOT NULL CHECK (name <> ''),
  draft text NOT NULL UNIQUE REFERENCES %1$I.drafts(id),
  PRIMARY KEY (site, name)
);
CREATE OR REPLACE FUNCTION %1$I.keep_site_draft() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'a draft''s site mapping cannot change';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_site_draft BEFORE UPDATE OR DELETE ON %1$I.site_drafts
  FOR EACH ROW EXECUTE FUNCTION %1$I.keep_site_draft();
CREATE OR REPLACE TRIGGER keep_site_drafts BEFORE TRUNCATE ON %1$I.site_drafts
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_site_draft();

CREATE OR REPLACE FUNCTION %1$I.create_draft(place text, label text)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  fresh text := gen_random_uuid();
BEGIN
  INSERT INTO %1$I.drafts (id) VALUES (fresh);
  INSERT INTO %1$I.site_drafts (site, name, draft) VALUES (place, label, fresh);
  RETURN fresh;
END;
$fn$;
-- The same, starting with these fields empty. It grants nobody access to them.
CREATE OR REPLACE FUNCTION %1$I.create_draft(place text, label text, declared text[])
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  fresh text := %1$I.create_draft(place, label);
BEGIN
  INSERT INTO %1$I.draft_fields (draft, fields) VALUES (fresh, declared);
  RETURN fresh;
END;
$fn$;

-- One row lets one actor read or save one field of one draft. There is no "all fields" grant, so a
-- field added later starts closed. The site comes from the mapping and cannot disagree with it.
CREATE TABLE IF NOT EXISTS %1$I.draft_grants (
  site text NOT NULL,
  name text NOT NULL,
  actor text NOT NULL CHECK (actor <> ''),
  action text NOT NULL CHECK (action IN ('read', 'save')),
  field text NOT NULL,
  expires_at timestamptz,
  PRIMARY KEY (site, name, actor, action, field),
  FOREIGN KEY (site, name) REFERENCES %1$I.site_drafts(site, name)
);

-- Taking a grant away waits its turn behind a save of that draft, and later saves wait behind it.
-- Once the change commits, no save that relied on the old grant can still land. The wait is longer
-- than a save may take, so one stuck save cannot defeat it.
CREATE OR REPLACE FUNCTION %1$I.take_turn_with_saves() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
BEGIN
  PERFORM 1 FROM %1$I.drafts d JOIN %1$I.site_drafts m ON m.draft = d.id
    WHERE m.site = OLD.site AND m.name = OLD.name FOR UPDATE OF d;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$fn$;
CREATE OR REPLACE TRIGGER take_turn_with_saves BEFORE UPDATE OR DELETE ON %1$I.draft_grants
  FOR EACH ROW EXECUTE FUNCTION %1$I.take_turn_with_saves();

-- Two revocations of one grant meet on its row before the trigger above runs, so limit that wait too.
CREATE OR REPLACE FUNCTION %1$I.limit_grant_wait() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF (SELECT setting::int NOT BETWEEN 1 AND 8000 FROM pg_catalog.pg_settings WHERE name = 'lock_timeout') THEN
    PERFORM pg_catalog.set_config('lock_timeout', '8s', true);
  END IF;
  RETURN NULL;
END;
$fn$;
CREATE OR REPLACE TRIGGER limit_grant_wait BEFORE UPDATE OR DELETE ON %1$I.draft_grants
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.limit_grant_wait();

-- The one field policy. Every read and save asks here. Never answer the same question elsewhere.
CREATE OR REPLACE FUNCTION %1$I.granted_fields(place text, label text, who text, act text)
RETURNS text[] LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'draft access requires READ COMMITTED'; -- an old snapshot can show a revoked grant
  END IF;
  -- The clock now, not when the transaction began: a save may have waited past the expiry.
  RETURN ARRAY(SELECT field FROM %1$I.draft_grants
    WHERE site = place AND name = label AND actor = who AND action = act
      AND (expires_at IS NULL OR expires_at > clock_timestamp()));
END;
$fn$;

-- No row: nothing here for this actor, whether or not the draft exists. Withheld fields leave no trace.
CREATE OR REPLACE FUNCTION %1$I.load_draft(place text, label text, who text)
RETURNS TABLE (revision bigint, body jsonb) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  WITH may AS MATERIALIZED (SELECT %1$I.granted_fields(place, label, who, 'read') AS fields)
  SELECT d.revision, coalesce((SELECT jsonb_object_agg(f.key, f.value) FROM jsonb_each(d.body) f WHERE f.key = ANY (may.fields)), '{}')
  FROM may
  JOIN %1$I.site_drafts m ON m.site = place AND m.name = label
  CROSS JOIN LATERAL %1$I.read_draft(m.draft) d
  WHERE cardinality(may.fields) > 0;
$fn$;

-- One row lets one actor create drafts on one site. It fixes the fields each new draft declares and
-- the ones its creator may then read and save. Editing a draft does not include this right.
CREATE TABLE IF NOT EXISTS %1$I.draft_creators (
  site text NOT NULL CHECK (site <> ''),
  actor text NOT NULL CHECK (actor <> ''),
  declared text[] NOT NULL CHECK (cardinality(declared) > 0 AND array_position(declared, NULL) IS NULL AND '' <> ALL (declared)),
  granted text[] NOT NULL CHECK (cardinality(granted) > 0 AND granted <@ declared),
  expires_at timestamptz,
  PRIMARY KEY (site, actor)
);
-- Gives the name clients use, or null if this actor may not create. It runs with its owner's rights,
-- so a login that can call it still cannot create drafts or grants any other way.
CREATE OR REPLACE FUNCTION %1$I.create_own_draft(place text, who text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  permit record;
  label text := gen_random_uuid();
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'create_own_draft requires READ COMMITTED';
  END IF;
  -- Holding the row makes taking this right away wait for us, and us for it.
  SELECT * INTO permit FROM %1$I.draft_creators c WHERE c.site = place AND c.actor = who FOR SHARE;
  IF NOT FOUND OR permit.expires_at <= clock_timestamp() THEN RETURN NULL; END IF;
  PERFORM %1$I.create_draft(place, label, permit.declared);
  INSERT INTO %1$I.draft_grants (site, name, actor, action, field, expires_at)
    SELECT DISTINCT place, label, who, a, f, permit.expires_at FROM unnest('{read,save}'::text[]) a, unnest(permit.granted) f;
  RETURN label;
END;
$fn$;
REVOKE ALL ON FUNCTION %1$I.create_own_draft FROM PUBLIC;

-- Which fields a save_draft request named. Its edit row also holds fields the sender could not see.
CREATE TABLE IF NOT EXISTS %1$I.edit_requests (
  draft text NOT NULL,
  revision bigint NOT NULL,
  fields text[] NOT NULL,
  PRIMARY KEY (draft, revision),
  FOREIGN KEY (draft, revision) REFERENCES %1$I.edits(draft, revision)
);

-- The body is everything the actor can see, with their changes. What they cannot see is kept.
CREATE OR REPLACE FUNCTION %1$I.save_draft(place text, label text, who text, attempt text, base bigint, value jsonb)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  target text;
  readable text[];
  savable text[];
  named text[];
  prior record;
  latest bigint;
  current jsonb;
  reply text;
BEGIN
  IF who IS NULL OR who = '' OR attempt IS NULL OR attempt = '' OR base IS NULL
     OR value IS NULL OR jsonb_typeof(value) <> 'object' THEN
    RETURN 'invalid';
  END IF;
  -- Refuse before touching the draft, or the time taken would show that it exists.
  IF NOT %1$I.granted_fields(place, label, who, 'save') && %1$I.granted_fields(place, label, who, 'read') THEN
    RETURN 'denied';
  END IF;
  SELECT m.draft INTO STRICT target FROM %1$I.site_drafts m WHERE m.site = place AND m.name = label;
  PERFORM 1 FROM %1$I.drafts WHERE id = target FOR UPDATE;

  -- Ask again. Grants may have gone while this waited for the lock.
  readable := %1$I.granted_fields(place, label, who, 'read');
  savable := %1$I.granted_fields(place, label, who, 'save');
  named := ARRAY(SELECT jsonb_object_keys(value));
  -- One answer for any field out of sight, present or not, so a guess learns nothing.
  IF NOT savable && readable OR NOT named <@ readable THEN RETURN 'denied'; END IF;

  SELECT e.revision, e.body, q.fields INTO prior
    FROM %1$I.edits e LEFT JOIN %1$I.edit_requests q ON q.draft = e.draft AND q.revision = e.revision
    WHERE e.draft = target AND e.actor = who AND e.operation = attempt;
  IF FOUND THEN
    -- No recorded fields: the edit came through save_edit, which takes the whole body.
    IF prior.revision - 1 <> base OR value <> (
      SELECT coalesce(jsonb_object_agg(f.key, f.value), '{}') FROM jsonb_each(prior.body) f
      WHERE prior.fields IS NULL OR f.key = ANY (prior.fields)) THEN RETURN 'mismatch'; END IF;
    current := coalesce((SELECT e.body FROM %1$I.edits e WHERE e.draft = target AND e.revision = base), %1$I.empty_body(target));
  ELSE
    SELECT d.revision, d.body INTO latest, current FROM %1$I.read_draft(target) d;
    -- A visible field left out means the sender's view is old, perhaps from before a grant. Never delete it.
    IF latest <> base OR EXISTS (
      SELECT FROM jsonb_object_keys(current) k WHERE k = ANY (readable) AND k <> ALL (named)) THEN RETURN 'stale'; END IF;
  END IF;

  current := coalesce(current, '{}');
  IF EXISTS (SELECT FROM jsonb_each(value) f WHERE f.value IS DISTINCT FROM current -> f.key AND f.key <> ALL (savable)) THEN
    RETURN 'denied';
  END IF;
  IF prior.revision IS NOT NULL THEN RETURN prior.revision::text; END IF;
  reply := %1$I.save_edit(target, who, attempt, base, current || value);
  INSERT INTO %1$I.edit_requests (draft, revision, fields) VALUES (target, reply::bigint, named);
  RETURN reply;
END;
$fn$;
$sql$, home);
END;
$setup$;
