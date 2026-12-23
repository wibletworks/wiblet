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

-- No row: no such draft. Revision 0 with a null body: nothing saved yet.
-- Revision and body come from one snapshot, so the revision is a valid base for that body.
CREATE OR REPLACE FUNCTION %1$I.read_draft(target text)
RETURNS TABLE (revision bigint, body jsonb) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce(latest.revision, 0), latest.body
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
$sql$, home);
END;
$setup$;
