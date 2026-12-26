-- Internal storage only. Call after authorisation, one complete draft value per edit.
-- One statement, so it applies completely or not at all, with or without a transaction around it.
-- Setup preserves existing grants. Only new delegations receive issuance revisions.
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

-- A body with null in each field of its collection that it lacks, so a field added later looks the same to
-- everyone who reads, saves or repeats. A draft in no collection stays as it is.
-- One row at a time, each by its key. As one join it was planned by what statistics say, and there are none on a few
-- fields: with some hundred entries it could go through all of them again for each field.
CREATE OR REPLACE FUNCTION %1$I.fill(stored text, held jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  entry record;
  kind text;
  nothing jsonb;
BEGIN
  SELECT m.site, m.name INTO entry FROM %1$I.site_drafts m WHERE m.draft = stored;
  kind := (SELECT c.collection FROM %1$I.entry_collections c WHERE c.site = entry.site AND c.name = entry.name);
  nothing := (SELECT jsonb_object_agg(f.id, NULL) FROM %1$I.collection_fields f WHERE f.site = entry.site AND f.collection = kind);
  RETURN CASE WHEN nothing IS NULL THEN held ELSE nothing || coalesce(held, '{}') END;
END;
$fn$;

-- No row: no such draft. Revision 0: nothing saved yet, and the body is empty_body.
-- Revision and body come from one snapshot, so the revision is a valid base for that body.
-- In plpgsql, which keeps its plan. In SQL it was planned again for each draft, and that took longer than reading it.
CREATE OR REPLACE FUNCTION %1$I.read_draft(target text)
RETURNS TABLE (revision bigint, body jsonb) LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  RETURN QUERY SELECT coalesce(latest.revision, 0), %1$I.fill(d.id, coalesce(latest.body, %1$I.empty_body(d.id)))
    FROM %1$I.drafts d LEFT JOIN LATERAL (
      SELECT e.revision, e.body FROM %1$I.edits e WHERE e.draft = d.id ORDER BY e.revision DESC LIMIT 1
    ) latest ON true
    WHERE d.id = target;
END;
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

-- The kinds of entry on a site, such as Exhibition. One belongs to the site's project, with every field it brought.
-- An owner makes the others. The two choices say who gets each new entry of one of those.
CREATE TABLE IF NOT EXISTS %1$I.collections (
  site text NOT NULL CHECK (site <> ''),
  id text NOT NULL CHECK (id ~ '^[a-z][a-zA-Z0-9_-]{0,62}$' AND id <> 'asset'), -- it is a kind of link too, and 'asset' is taken
  owner text NOT NULL CHECK (owner IN ('project', 'site')),
  name_field text NOT NULL,
  seen_by text CHECK (seen_by IN ('everyone', 'owners')),
  kept_by text CHECK (kept_by IN ('creators', 'owners')),
  PRIMARY KEY (site, id),
  CHECK ((owner = 'site') = (seen_by IS NOT NULL) AND (owner = 'site') = (kept_by IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_project ON %1$I.collections (site) WHERE owner = 'project';
-- An ID names one field on the whole site, for good. What it holds and links to never changes. Its label can.
CREATE TABLE IF NOT EXISTS %1$I.collection_fields (
  site text NOT NULL,
  id text NOT NULL CHECK (id ~ '^[a-z][a-zA-Z0-9_-]{0,62}$'),
  collection text NOT NULL,
  owner text NOT NULL CHECK (owner IN ('project', 'site')),
  type text NOT NULL CHECK (type IN ('text', 'long-text', 'date', 'choice', 'image', 'address', 'option', 'colour', 'menu', 'document', 'video')),
  target text CHECK (target <> ''), -- the kind it links to
  shared boolean NOT NULL,          -- false: only owners get it on new entries
  PRIMARY KEY (site, id),
  FOREIGN KEY (site, collection) REFERENCES %1$I.collections(site, id)
);
-- A site from before the last types has a shorter list. Every row fits the longer one.
DO $grow$ BEGIN
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = '%1$I.collection_fields'::regclass AND c.conname = 'collection_fields_type_check') NOT LIKE '%%''video''%%' THEN
    ALTER TABLE %1$I.collection_fields DROP CONSTRAINT collection_fields_type_check,
      ADD CONSTRAINT collection_fields_type_check CHECK (type IN ('text', 'long-text', 'date', 'choice', 'image', 'address', 'option', 'colour', 'menu', 'document', 'video'));
  END IF;
END $grow$;
-- Which collections hold the site's own pages, menus, details and design settings. The project brings their fields, and
-- nobody adds one here. parts.sql fills this.
CREATE TABLE IF NOT EXISTS %1$I.site_parts (
  site text NOT NULL,
  part text NOT NULL CHECK (part IN ('pages', 'menus', 'details', 'design')),
  collection text NOT NULL,
  PRIMARY KEY (site, part),
  UNIQUE (site, collection),
  FOREIGN KEY (site, collection) REFERENCES %1$I.collections(site, id)
);
-- What a collection looks like, with labels and order. The newest in a space counts. G1 has one space.
CREATE TABLE IF NOT EXISTS %1$I.schema_revisions (
  site text NOT NULL,
  space text NOT NULL DEFAULT 'main' CHECK (space = 'main'),
  collection text NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text,     -- null: it came with the project
  operation text,
  request jsonb,  -- exactly what was asked, to tell a repeat from another request
  PRIMARY KEY (site, space, collection, revision),
  UNIQUE (site, actor, operation),
  FOREIGN KEY (site, collection) REFERENCES %1$I.collections(site, id),
  CHECK ((actor IS NULL) = (operation IS NULL) AND (actor IS NULL) = (request IS NULL))
);
CREATE TABLE IF NOT EXISTS %1$I.entry_collections (
  site text NOT NULL,
  name text NOT NULL,
  collection text NOT NULL,
  PRIMARY KEY (site, name),
  UNIQUE (site, collection, name),
  FOREIGN KEY (site, name) REFERENCES %1$I.site_drafts(site, name),
  FOREIGN KEY (site, collection) REFERENCES %1$I.collections(site, id)
);
-- What each edit was checked against, and which entries it links to. An edit from before has neither.
CREATE TABLE IF NOT EXISTS %1$I.edit_schemas (
  draft text NOT NULL,
  revision bigint NOT NULL,
  schema bigint NOT NULL,
  PRIMARY KEY (draft, revision),
  FOREIGN KEY (draft, revision) REFERENCES %1$I.edits(draft, revision)
);
CREATE TABLE IF NOT EXISTS %1$I.entry_links (
  draft text NOT NULL,
  revision bigint NOT NULL,
  field text NOT NULL,
  site text NOT NULL,
  collection text NOT NULL,
  target text NOT NULL,
  PRIMARY KEY (draft, revision, field),
  FOREIGN KEY (draft, revision) REFERENCES %1$I.edits(draft, revision),
  FOREIGN KEY (site, collection, target) REFERENCES %1$I.entry_collections(site, collection, name)
);
CREATE INDEX IF NOT EXISTS entry_links_by_target ON %1$I.entry_links (site, target);
-- The entries that each edit of a menu links to. A menu holds several, so they can't be in the table above.
CREATE TABLE IF NOT EXISTS %1$I.menu_links (
  draft text NOT NULL,
  revision bigint NOT NULL,
  field text NOT NULL,
  site text NOT NULL,
  collection text NOT NULL,
  target text NOT NULL,
  PRIMARY KEY (draft, revision, field, target),
  FOREIGN KEY (draft, revision) REFERENCES %1$I.edits(draft, revision),
  FOREIGN KEY (site, collection, target) REFERENCES %1$I.entry_collections(site, collection, name)
);
CREATE INDEX IF NOT EXISTS menu_links_by_target ON %1$I.menu_links (site, target);
CREATE OR REPLACE FUNCTION %1$I.keep_structure() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'a site''s structure is only added to';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_structure BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.collections
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_structure();
CREATE OR REPLACE TRIGGER keep_structure BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.collection_fields
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_structure();
CREATE OR REPLACE TRIGGER keep_structure BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.schema_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_structure();
CREATE OR REPLACE TRIGGER keep_structure BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.entry_collections
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_structure();
CREATE OR REPLACE TRIGGER keep_structure BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.edit_schemas
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_structure();
CREATE OR REPLACE TRIGGER keep_structure BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.entry_links
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_structure();
CREATE OR REPLACE TRIGGER keep_structure BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.menu_links
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_structure();
CREATE OR REPLACE TRIGGER keep_structure BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.site_parts
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_structure();
-- The entries a menu's items go to, each once. Nothing for any other value.
CREATE OR REPLACE FUNCTION %1$I.menu_entries(value jsonb)
RETURNS TABLE (id text) LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT DISTINCT i ->> 'entry' FROM jsonb_array_elements(CASE jsonb_typeof(value) WHEN 'array' THEN value ELSE '[]' END) i WHERE jsonb_typeof(i -> 'entry') = 'string';
$fn$;
-- In the edit's own transaction, however it is saved, and with its owner's rights, so no login can make one up.
-- A link to an entry that isn't in the collection its field names stops the edit.
CREATE OR REPLACE FUNCTION %1$I.note_edit() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  entry record;
BEGIN
  SELECT c.* INTO entry FROM %1$I.site_drafts m JOIN %1$I.entry_collections c ON c.site = m.site AND c.name = m.name WHERE m.draft = NEW.draft;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO %1$I.edit_schemas (draft, revision, schema)
    SELECT NEW.draft, NEW.revision, max(r.revision) FROM %1$I.schema_revisions r WHERE r.site = entry.site AND r.collection = entry.collection;
  INSERT INTO %1$I.entry_links (draft, revision, field, site, collection, target)
    SELECT NEW.draft, NEW.revision, f.id, f.site, f.target, %1$I.linked(f.target, NEW.body -> f.id) FROM %1$I.collection_fields f
      JOIN %1$I.collections t ON t.site = f.site AND t.id = f.target
      WHERE f.site = entry.site AND f.collection = entry.collection AND %1$I.linked(f.target, NEW.body -> f.id) IS NOT NULL;
  INSERT INTO %1$I.menu_links (draft, revision, field, site, collection, target)
    SELECT NEW.draft, NEW.revision, f.id, e.site, e.collection, e.name FROM %1$I.collection_fields f CROSS JOIN LATERAL %1$I.menu_entries(NEW.body -> f.id) x
      LEFT JOIN %1$I.entry_collections e ON e.site = f.site AND e.name = x.id WHERE f.site = entry.site AND f.collection = entry.collection AND f.type = 'menu';
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION %1$I.note_edit FROM PUBLIC;
CREATE OR REPLACE TRIGGER note_edit AFTER INSERT ON %1$I.edits
  FOR EACH ROW EXECUTE FUNCTION %1$I.note_edit();

-- Changes to one site's structure take turns here until their transactions end. Making a draft shares the turn.
CREATE OR REPLACE FUNCTION %1$I.structure_turn(place text)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT hashtextextended(jsonb_build_array('structure', place)::text, 0);
$fn$;

-- In the project's own collection, once the site has one, or in the collection named.
CREATE OR REPLACE FUNCTION %1$I.create_draft_in(place text, label text, what text)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  fresh text := gen_random_uuid();
BEGIN
  PERFORM pg_advisory_xact_lock_shared(%1$I.structure_turn(place));
  INSERT INTO %1$I.drafts (id) VALUES (fresh);
  INSERT INTO %1$I.site_drafts (site, name, draft) VALUES (place, label, fresh);
  INSERT INTO %1$I.entry_collections (site, name, collection)
    SELECT place, label, coalesce(what, (SELECT c.id FROM %1$I.collections c WHERE c.site = place AND c.owner = 'project')) AS kind
    WHERE what IS NOT NULL OR EXISTS (SELECT FROM %1$I.collections c WHERE c.site = place AND c.owner = 'project');
  RETURN fresh;
END;
$fn$;
CREATE OR REPLACE FUNCTION %1$I.create_draft(place text, label text)
RETURNS text LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $fn$ SELECT %1$I.create_draft_in(place, label, NULL) $fn$;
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

-- An external agent, lent some of one person's access on one site until a set time. The agent has its
-- own grants, which are a ceiling: it may do only what its sponsor may do now as well. A row holds no
-- credential. Whatever proves which agent is calling belongs to the server, before anything here.
CREATE TABLE IF NOT EXISTS %1$I.delegations (
  actor text PRIMARY KEY,
  site text NOT NULL CHECK (site <> ''),
  sponsor text NOT NULL CHECK (sponsor <> ''),
  client text NOT NULL CHECK (client <> ''),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
);
-- sponsor always identifies the human root. issuer identifies the immediate
-- parent, and own_until keeps the child's requested term while a parent limits it.
ALTER TABLE %1$I.delegations ADD COLUMN IF NOT EXISTS issuer text REFERENCES %1$I.delegations(actor);
ALTER TABLE %1$I.delegations ADD COLUMN IF NOT EXISTS own_until timestamptz;
ALTER TABLE %1$I.delegations ADD COLUMN IF NOT EXISTS owner_epoch bigint;
ALTER TABLE %1$I.delegations ADD COLUMN IF NOT EXISTS credentials_epoch bigint;
CREATE INDEX IF NOT EXISTS delegation_children ON %1$I.delegations(issuer) WHERE issuer IS NOT NULL;
-- Preserve every finite grant. Positive infinity compares after now and is still
-- shortened by the ordinary end_agent path. NULL and negative infinity are invalid.
ALTER TABLE %1$I.delegations DROP CONSTRAINT IF EXISTS delegations_expires_at_check;
ALTER TABLE %1$I.delegations ADD CONSTRAINT delegations_expires_at_check
  CHECK (isfinite(expires_at) OR expires_at = 'infinity'::timestamptz);
CREATE OR REPLACE FUNCTION %1$I.start_delegation() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  deadline timestamptz;
BEGIN
  NEW.actor := gen_random_uuid(); -- never a name someone else has
  IF EXISTS (SELECT FROM %1$I.delegations d WHERE d.actor = NEW.sponsor) THEN
    RAISE EXCEPTION 'an agent cannot lend what it was lent';
  END IF;
  SELECT o.owner_epoch, o.credentials_epoch INTO NEW.owner_epoch, NEW.credentials_epoch
    FROM %1$I.site_owners o WHERE o.site=NEW.site AND o.actor=NEW.sponsor FOR SHARE;
  NEW.issuer := nullif(current_setting('wiblet.issuing_agent', true), '');
  NEW.own_until := NULL;
  IF NEW.issuer IS NOT NULL THEN
    PERFORM %1$I.hold_delegation(NEW.issuer);
    SELECT d.expires_at INTO deadline FROM %1$I.delegations d
      JOIN %1$I.agent_reaches r ON r.actor=d.actor AND r.owner_v1
      JOIN %1$I.site_owners o ON o.site=d.site AND o.actor=d.sponsor
      WHERE d.owner_epoch=NEW.owner_epoch AND d.credentials_epoch=NEW.credentials_epoch
        AND d.actor=NEW.issuer AND d.site=NEW.site AND d.sponsor=NEW.sponsor AND d.expires_at > clock_timestamp();
    IF NOT FOUND THEN RAISE EXCEPTION 'inactive issuing authority'; END IF;
    NEW.own_until := NEW.expires_at;
    NEW.expires_at := least(deadline, NEW.own_until);
  END IF;
  RETURN NEW;
END;
$fn$;
CREATE OR REPLACE TRIGGER start_delegation BEFORE INSERT ON %1$I.delegations
  FOR EACH ROW EXECUTE FUNCTION %1$I.start_delegation();
-- Each time an owner said that a running agent may go on, and until when. renew_agent writes these.
CREATE TABLE IF NOT EXISTS %1$I.agent_renewals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL REFERENCES %1$I.delegations(actor),
  who text NOT NULL,
  expires_at timestamptz NOT NULL
);
-- Edits name the agent, so this row is what says who stood behind them. It stays, and only its end can move: nearer, or
-- to what an owner just renewed it to while it still ran. One that has ended never starts again.
CREATE OR REPLACE FUNCTION %1$I.keep_delegation() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.owner_epoch IS NOT DISTINCT FROM OLD.owner_epoch
     AND NEW.credentials_epoch IS NOT DISTINCT FROM OLD.credentials_epoch AND NEW.issuer IS NOT DISTINCT FROM OLD.issuer AND
     (NEW.actor, NEW.site, NEW.sponsor, NEW.client, NEW.created_at) = (OLD.actor, OLD.site, OLD.sponsor, OLD.client, OLD.created_at) THEN
    IF NEW.own_until IS NOT DISTINCT FROM OLD.own_until AND NEW.expires_at <= OLD.expires_at THEN RETURN NEW; END IF;
    IF OLD.expires_at > clock_timestamp() THEN
      IF NEW.issuer IS NULL AND NEW.own_until IS NULL AND NEW.expires_at <= clock_timestamp() + interval '30 days'
        AND EXISTS (SELECT FROM %1$I.agent_renewals r WHERE r.actor = NEW.actor AND r.expires_at = NEW.expires_at)
      THEN RETURN NEW; END IF;
      -- A child can extend only to its own authorised term and the current
      -- parent ceiling. An ended child can never revive on a parent renewal.
      IF NEW.issuer IS NOT NULL AND NEW.own_until IS NOT NULL AND
        (NEW.own_until = OLD.own_until OR (NEW.own_until <= clock_timestamp() + interval '30 days'
          AND EXISTS (SELECT FROM %1$I.agent_renewals r WHERE r.actor=NEW.actor AND r.expires_at=NEW.own_until)))
        AND EXISTS (SELECT FROM %1$I.delegations p WHERE p.actor=NEW.issuer
          AND NEW.expires_at=least(NEW.own_until,p.expires_at))
      THEN RETURN NEW; END IF;
    END IF;
  END IF;
  RAISE EXCEPTION 'a delegation can only be ended or shortened';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_delegation BEFORE UPDATE OR DELETE ON %1$I.delegations
  FOR EACH ROW EXECUTE FUNCTION %1$I.keep_delegation();
CREATE OR REPLACE TRIGGER keep_delegations BEFORE TRUNCATE ON %1$I.delegations
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_delegation();
CREATE OR REPLACE TRIGGER limit_grant_wait BEFORE UPDATE ON %1$I.delegations
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.limit_grant_wait();
-- Holds an agent's delegation until the transaction ends, so ending it waits for a save under way. It
-- decides nothing: granted_fields does, afterwards. It runs with its owner's rights to lock that row.
CREATE OR REPLACE FUNCTION %1$I.hold_delegation(who text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  WITH RECURSIVE chain AS (
    SELECT actor, issuer, 0 AS depth FROM %1$I.delegations WHERE actor=who
    UNION ALL
    SELECT p.actor, p.issuer, c.depth+1 FROM chain c JOIN %1$I.delegations p ON p.actor=c.issuer
  )
  SELECT FROM chain c JOIN %1$I.delegations d USING (actor) ORDER BY c.depth DESC FOR SHARE OF d;
$fn$;
REVOKE ALL ON FUNCTION %1$I.hold_delegation FROM PUBLIC;

-- How far an agent may go by itself: one row for each that was let in for more than single fields. Without one it has only
-- its own grants, and nothing below changes that. Neither row ever changes: end the agent and let in another.
CREATE TABLE IF NOT EXISTS %1$I.agent_reaches (
  actor text PRIMARY KEY REFERENCES %1$I.delegations(actor),
  whole boolean NOT NULL,   -- everything on the site, with what is made there later
  saves boolean NOT NULL,   -- it may change drafts
  adds boolean NOT NULL,    -- it may make entries
  private boolean NOT NULL, -- also what is kept to the owners
  CHECK (saves OR NOT adds)
);
-- A separate, explicitly issued owner-audit capability. Existing delegations get false.
ALTER TABLE %1$I.agent_reaches ADD COLUMN IF NOT EXISTS activity boolean NOT NULL DEFAULT false CHECK (NOT activity OR private);
-- A reviewed list is immutable under keep_reach. NULL preserves the old contract.
ALTER TABLE %1$I.agent_reaches ADD COLUMN IF NOT EXISTS permissions jsonb
  CHECK (permissions IS NULL OR (jsonb_typeof(permissions) = 'object' AND permissions ?& '{mode,operations}'
    AND permissions ->> 'mode' IN ('full','granular') AND jsonb_typeof(permissions -> 'operations') = 'array'
    AND jsonb_array_length(permissions -> 'operations') > 0
    AND activity = ((permissions -> 'operations') ? 'core_entry_activity_v1')
    AND adds = ((permissions -> 'operations') ? 'core_entry_create_v1')
    AND saves = (adds OR (permissions -> 'operations') ?| '{core_entry_set_field_v1,core_entry_save_v1}')));
-- This issuer decision is immutable. A legacy reach or a list of all tools is never upgraded.
ALTER TABLE %1$I.agent_reaches ADD COLUMN IF NOT EXISTS owner_v1 boolean NOT NULL DEFAULT false
  CHECK (NOT owner_v1 OR (whole AND saves AND adds AND private AND activity AND permissions IS NULL));
-- Where one goes that isn't let in to all of it: a collection, with the entries made there later, or a single entry.
CREATE TABLE IF NOT EXISTS %1$I.agent_places (
  actor text NOT NULL REFERENCES %1$I.agent_reaches(actor),
  site text NOT NULL,
  collection text,
  name text,
  CHECK ((collection IS NULL) <> (name IS NULL)),
  UNIQUE NULLS NOT DISTINCT (actor, collection, name),
  FOREIGN KEY (site, collection) REFERENCES %1$I.collections(site, id),
  FOREIGN KEY (site, name) REFERENCES %1$I.site_drafts(site, name)
);
CREATE OR REPLACE FUNCTION %1$I.keep_reach() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'how far an agent may go cannot change'; -- so nothing widens it out of sight
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_reach BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.agent_reaches
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_reach();
CREATE OR REPLACE TRIGGER keep_reach BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.agent_places
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_reach();
CREATE OR REPLACE TRIGGER keep_reach BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.agent_renewals
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_reach();
-- Whether an agent was let in to all of a collection, with what is made there later. A collection kept to the owners takes
-- the word for that as well. It says nothing of its sponsor or its time: granted_fields and may_add ask those.
CREATE OR REPLACE FUNCTION %1$I.reaches_collection(place text, what text, agent text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (SELECT FROM %1$I.agent_reaches r WHERE r.actor = agent
    AND (r.whole OR EXISTS (SELECT FROM %1$I.agent_places p WHERE p.actor = agent AND p.site = place AND p.collection = what))
    AND (r.private OR NOT EXISTS (SELECT FROM %1$I.collections c WHERE c.site = place AND c.id = what AND c.seen_by = 'owners')));
$fn$;
-- The same for one entry, let in by itself or with its collection.
CREATE OR REPLACE FUNCTION %1$I.reaches_entry(place text, label text, agent text)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  what text := (SELECT e.collection FROM %1$I.entry_collections e WHERE e.site = place AND e.name = label);
BEGIN
  RETURN %1$I.reaches_collection(place, what, agent) OR EXISTS (SELECT FROM %1$I.agent_reaches r JOIN %1$I.agent_places p ON p.actor = r.actor
    WHERE r.actor = agent AND p.site = place AND p.name = label AND (r.private OR NOT EXISTS (SELECT FROM %1$I.collections c WHERE c.site = place AND c.id = what AND c.seen_by = 'owners')));
END;
$fn$;
-- Whether a field that this agent may work in links to this kind of thing, or is a menu, which can go to any page. Then it may
-- know such a thing by name, to choose it. It never opens one that way.
CREATE OR REPLACE FUNCTION %1$I.reaches_link(place text, what text, agent text)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  reach record;
BEGIN
  SELECT r.* INTO reach FROM %1$I.agent_reaches r WHERE r.actor = agent;
  IF NOT FOUND OR NOT reach.private AND EXISTS (SELECT FROM %1$I.collections c WHERE c.site = place AND c.id = what AND c.seen_by = 'owners') THEN RETURN false; END IF;
  RETURN reach.whole OR EXISTS (SELECT FROM %1$I.collection_fields f LEFT JOIN %1$I.link_fields l ON l.site = f.site AND l.field = f.id
    WHERE f.site = place AND (l.kind = what OR f.type = 'menu') AND (f.shared OR reach.private)
      AND f.collection IN (SELECT coalesce(p.collection, e.collection) FROM %1$I.agent_places p LEFT JOIN %1$I.entry_collections e ON e.site = p.site AND e.name = p.name WHERE p.actor = agent AND p.site = place));
END;
$fn$;

-- Every answered save an agent tried, refused ones too. Never what it wrote. The outcome is save_draft's reply.
CREATE TABLE IF NOT EXISTS %1$I.seo_edits (
  site text NOT NULL, actor text NOT NULL REFERENCES %1$I.delegations(actor),
  sponsor text NOT NULL, request text NOT NULL CHECK(request ~ '^[0-9a-f]{64}$'),
  digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
  revision bigint NOT NULL CHECK(revision>0),
  PRIMARY KEY(site,actor,request)
);

CREATE TABLE IF NOT EXISTS %1$I.delegated_saves (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL REFERENCES %1$I.delegations(actor),
  site text,
  name text,
  operation text,
  base bigint,
  outcome text NOT NULL
);
CREATE OR REPLACE FUNCTION %1$I.keep_delegated_saves() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'the record of what agents did cannot change';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_delegated_saves BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.delegated_saves
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_delegated_saves();

-- What a draft field can point at: images of kind 'asset', documents of kind '_file', and any other kind of record. An ID keeps
-- its meaning for good, so a stored link never comes to show something else. Only bytes held here.
CREATE TABLE IF NOT EXISTS %1$I.link_targets (
  site text NOT NULL CHECK (site <> ''),
  kind text NOT NULL CHECK (kind <> ''),
  id text NOT NULL CHECK (id ~ '^[A-Za-z0-9_-]{1,100}$'),
  label text NOT NULL CHECK (label <> ''),
  src text CHECK (starts_with(src, 'data:image/')),
  PRIMARY KEY (site, kind, id),
  CHECK ((kind = 'asset') = (src IS NOT NULL))
);
-- Which fields are links on a site. An asset field holds {asset, alt}, a document's {file, words}, any other the ID itself.
CREATE TABLE IF NOT EXISTS %1$I.link_fields (
  site text NOT NULL CHECK (site <> ''),
  field text NOT NULL CHECK (field <> ''),
  kind text NOT NULL CHECK (kind <> ''),
  PRIMARY KEY (site, field)
);
CREATE OR REPLACE FUNCTION %1$I.keep_links() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'what a link means cannot change';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_links BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.link_targets
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_links();
CREATE OR REPLACE TRIGGER keep_links BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.link_fields
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_links();

-- One row lets one actor see one target and link to it, in fields they may save.
CREATE TABLE IF NOT EXISTS %1$I.link_grants (
  site text NOT NULL,
  kind text NOT NULL,
  id text NOT NULL,
  actor text NOT NULL CHECK (actor <> ''),
  expires_at timestamptz,
  PRIMARY KEY (site, kind, id, actor),
  FOREIGN KEY (site, kind, id) REFERENCES %1$I.link_targets(site, kind, id)
);
CREATE OR REPLACE TRIGGER limit_grant_wait BEFORE UPDATE OR DELETE ON %1$I.link_grants
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.limit_grant_wait();

-- What is known of a picture that someone added here. One that came with the site's project has no row. The picture never
-- changes, so this doesn't either. The operation makes a repeated request the same picture.
CREATE TABLE IF NOT EXISTS %1$I.pictures (
  site text NOT NULL,
  kind text NOT NULL DEFAULT 'asset' CHECK (kind = 'asset'),
  id text NOT NULL,
  actor text NOT NULL CHECK (actor <> ''),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation text NOT NULL CHECK (operation <> ''),
  width int NOT NULL CHECK (width > 0),
  height int NOT NULL CHECK (height > 0),
  bytes int NOT NULL CHECK (bytes > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (site, id),
  UNIQUE (site, actor, operation),
  FOREIGN KEY (site, kind, id) REFERENCES %1$I.link_targets(site, kind, id)
);
-- The words about any picture, each time someone corrected them. The highest revision counts. Without one, a picture has
-- the name in link_targets and no other words.
CREATE TABLE IF NOT EXISTS %1$I.picture_words (
  site text NOT NULL,
  kind text NOT NULL DEFAULT 'asset' CHECK (kind = 'asset'),
  id text NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  label text NOT NULL CHECK (label <> ''),
  credit text NOT NULL,
  alt text NOT NULL,
  actor text NOT NULL CHECK (actor <> ''),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (site, id, revision),
  FOREIGN KEY (site, kind, id) REFERENCES %1$I.link_targets(site, kind, id)
);
CREATE OR REPLACE FUNCTION %1$I.keep_pictures() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'what is known of a picture or a document is only added to';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_pictures BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.pictures
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_pictures();
CREATE OR REPLACE TRIGGER keep_pictures BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.picture_words
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_pictures();
-- A document that someone added: what is known of it, apart from its bytes. Those lie in the installation's own folder under their
-- SHA-256, and internal/files keeps them. Its kind begins with a sign that no collection's ID can, so it never clashes with one.
CREATE TABLE IF NOT EXISTS %1$I.documents (
  site text NOT NULL,
  kind text NOT NULL DEFAULT '_file' CHECK (kind = '_file'),
  id text NOT NULL,
  actor text NOT NULL CHECK (actor <> ''),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation text NOT NULL CHECK (operation <> ''),
  type text NOT NULL CHECK (type ~ '^[a-z]{3,4}$'), -- the ending that a download gets, which says what it is
  bytes bigint NOT NULL CHECK (bytes > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (site, id),
  UNIQUE (site, actor, operation),
  FOREIGN KEY (site, kind, id) REFERENCES %1$I.link_targets(site, kind, id)
);
CREATE INDEX IF NOT EXISTS documents_by_file ON %1$I.documents (sha256);
-- Its name, each time someone corrected it.
CREATE TABLE IF NOT EXISTS %1$I.document_names (
  site text NOT NULL,
  id text NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  label text NOT NULL CHECK (label <> ''),
  actor text NOT NULL CHECK (actor <> ''),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (site, id, revision),
  FOREIGN KEY (site, id) REFERENCES %1$I.documents(site, id)
);
-- Taken out of the library, for good. Its rows stay, so an ID in an old revision still has a name and nobody gets it again.
CREATE TABLE IF NOT EXISTS %1$I.document_ends (
  site text NOT NULL,
  id text NOT NULL,
  actor text NOT NULL CHECK (actor <> ''),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (site, id),
  FOREIGN KEY (site, id) REFERENCES %1$I.documents(site, id)
);
CREATE OR REPLACE TRIGGER keep_pictures BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.documents
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_pictures();
CREATE OR REPLACE TRIGGER keep_pictures BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.document_names
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_pictures();
CREATE OR REPLACE TRIGGER keep_pictures BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.document_ends
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_pictures();
-- What a target is called now. A release keeps the name it went out with, so this is only for drafts and new copies.
CREATE OR REPLACE FUNCTION %1$I.target_label(place text, what text, target text)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce((SELECT w.label FROM %1$I.picture_words w WHERE w.site = place AND w.kind = what AND w.id = target ORDER BY w.revision DESC LIMIT 1),
    CASE WHEN what = '_file' THEN (SELECT n.label FROM %1$I.document_names n WHERE n.site = place AND n.id = target ORDER BY n.revision DESC LIMIT 1) END, t.label)
  FROM %1$I.link_targets t WHERE t.site = place AND t.kind = what AND t.id = target;
$fn$;

-- The ID a stored value links to, or null when it links to nothing. In plpgsql for the reason read_draft is.
CREATE OR REPLACE FUNCTION %1$I.linked(what text, value jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  v jsonb := CASE WHEN what NOT IN ('asset', '_file') THEN value WHEN jsonb_typeof(value) = 'object' THEN value -> CASE what WHEN 'asset' THEN 'asset' ELSE 'file' END END;
BEGIN
  RETURN nullif(CASE jsonb_typeof(v) WHEN 'string' THEN v #>> '{}' END, '');
END;
$fn$;
-- Whether a value has the shape its kind takes. An unfinished choice does: a draft can wait. The words of a document are those of its link here. A crop is
-- how this use frames its image, so it needs one, and is three whole numbers: percent across, down and zoom.
CREATE OR REPLACE FUNCTION %1$I.link_shaped(what text, value jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN what = '_file' THEN jsonb_typeof(value) = 'null' OR jsonb_typeof(value) = 'object' AND NOT EXISTS (SELECT FROM jsonb_each(CASE jsonb_typeof(value) WHEN 'object' THEN value ELSE '{}' END) f WHERE f.key NOT IN ('file', 'words') OR jsonb_typeof(f.value) <> 'string')
    ELSE CASE jsonb_typeof(value) WHEN 'null' THEN true WHEN 'string' THEN what <> 'asset' WHEN 'object' THEN what = 'asset'
    AND NOT EXISTS (SELECT FROM jsonb_each(value - 'crop') f WHERE f.key NOT IN ('asset', 'alt') OR jsonb_typeof(f.value) <> 'string')
    AND CASE jsonb_typeof(value -> 'crop') WHEN 'object' THEN coalesce(value ->> 'asset', '') <> ''
        AND (value -> 'crop') - '{x,y,zoom}'::text[] = '{}' AND 3 = (
          SELECT count(*) FROM (VALUES ('x', 0, 100), ('y', 0, 100), ('zoom', 100, 400)) r(k, least, most)
            CROSS JOIN LATERAL (SELECT CASE jsonb_typeof(value -> 'crop' -> k) WHEN 'number' THEN (value -> 'crop' ->> k)::numeric END) p(n)
          WHERE n BETWEEN least AND most AND n = trunc(n))
      ELSE NOT value ? 'crop' END ELSE false END END;
$fn$;
-- A declaration is for good, and hides a value without a target from everyone. So refuse it while a
-- draft on the site holds one, or holds something that is no link at all.
CREATE OR REPLACE FUNCTION %1$I.check_link_field() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF EXISTS (
    -- What read_draft gives, but for the fields it would fill in with nothing. Asked of every draft at once, because a site can have thousands.
    SELECT FROM %1$I.site_drafts m CROSS JOIN LATERAL (SELECT e.body FROM %1$I.edits e WHERE e.draft = m.draft ORDER BY e.revision DESC LIMIT 1) d
      CROSS JOIN LATERAL %1$I.linked(NEW.kind, d.body -> NEW.field) x(id)
    WHERE m.site = NEW.site AND d.body ? NEW.field AND (NOT %1$I.link_shaped(NEW.kind, coalesce(d.body -> NEW.field, 'null')) -- a draft without the field is fine
      OR x.id IS NOT NULL AND NOT EXISTS (SELECT FROM %1$I.link_targets t WHERE t.site = NEW.site AND t.kind = NEW.kind AND t.id = x.id)
        AND NOT EXISTS (SELECT FROM %1$I.entry_collections e WHERE e.site = NEW.site AND e.collection = NEW.kind AND e.name = x.id))) THEN
    RAISE EXCEPTION 'a draft already holds a value in this field that links to nothing';
  END IF;
  RETURN NEW;
END;
$fn$;
CREATE OR REPLACE TRIGGER check_link_field BEFORE INSERT ON %1$I.link_fields
  FOR EACH ROW EXECUTE FUNCTION %1$I.check_link_field();
-- A document that someone deleted. A release that has it still shows it, and nobody can choose it again.
CREATE OR REPLACE FUNCTION %1$I.link_ended(place text, what text, target text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT what = '_file' AND EXISTS (SELECT FROM %1$I.document_ends x WHERE x.site = place AND x.id = target);
$fn$;

-- Whether this actor may link to a target now, and see its name, which is the same thing. For an imported target that
-- takes a row in link_grants. For an entry it takes a read of its name, and never looks at the entry's other fields,
-- so two entries that link to each other can't send it round. An agent may only while its sponsor may too.
-- Whether its delegation still runs is for granted_fields to say, which every caller asks as well.
-- Every question about a link comes here. Never answer it elsewhere.
CREATE OR REPLACE FUNCTION %1$I.may_link(place text, what text, target text, who text)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  behind text := (SELECT d.sponsor FROM %1$I.delegations d WHERE d.actor = who);
BEGIN
  IF behind IS NOT NULL AND NOT %1$I.may_link(place, what, target, behind) THEN RETURN false; END IF;
  -- Its sponsor may, so the thing is there. One with a reach has no rows of its own.
  IF behind IS NOT NULL AND EXISTS (SELECT FROM %1$I.agent_reaches r WHERE r.actor = who) THEN
    RETURN %1$I.reaches_link(place, what, who) OR %1$I.reaches_entry(place, target, who) AND EXISTS (SELECT FROM %1$I.entry_collections e WHERE e.site = place AND e.name = target AND e.collection = what);
  END IF;
  RETURN EXISTS (SELECT FROM %1$I.link_grants g WHERE g.site = place AND g.kind = what AND g.id = target AND g.actor = who
      AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp()))
    OR EXISTS (SELECT FROM %1$I.entry_collections e JOIN %1$I.collections c ON c.site = e.site AND c.id = e.collection
      JOIN %1$I.draft_grants g ON g.site = e.site AND g.name = e.name AND g.field = c.name_field AND g.action = 'read' AND g.actor = who
      WHERE e.site = place AND e.collection = what AND e.name = target AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp()));
END;
$fn$;
-- The same, and holds the rows behind the answer until the transaction ends, so taking such a grant away
-- waits for a save that relies on it. It runs with its owner's rights to lock them.
CREATE OR REPLACE FUNCTION %1$I.hold_link(place text, what text, target text, who text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  people text[] := ARRAY(SELECT who UNION SELECT d.sponsor FROM %1$I.delegations d WHERE d.actor = who);
BEGIN
  PERFORM 1 FROM %1$I.link_grants g WHERE g.site = place AND g.kind = what AND g.id = target AND g.actor = ANY (people)
    ORDER BY g.actor FOR SHARE;
  PERFORM 1 FROM %1$I.draft_grants g WHERE g.site = place AND g.name = target AND g.action = 'read' AND g.actor = ANY (people)
    AND g.field = (SELECT c.name_field FROM %1$I.collections c JOIN %1$I.entry_collections e ON e.site = c.site AND e.collection = c.id
      WHERE c.site = place AND c.id = what AND e.name = target) ORDER BY g.actor FOR SHARE;
  RETURN %1$I.may_link(place, what, target, who); -- asked after any wait
END;
$fn$;
REVOKE ALL ON FUNCTION %1$I.hold_link FROM PUBLIC;
-- The same for a value that is being saved, which can't go to what has been deleted. Asked by itself, after any wait.
CREATE OR REPLACE FUNCTION %1$I.hold_choice(place text, what text, target text, who text)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF NOT %1$I.hold_link(place, what, target, who) THEN RETURN false; END IF;
  RETURN NOT %1$I.link_ended(place, what, target);
END;
$fn$;

-- The fields of a collection that no form shows now, though each value in them stays: those that the project no longer has,
-- those that an owner put away, and in a collection that was put away every one.
CREATE OR REPLACE FUNCTION %1$I.away_fields(place text, what text)
RETURNS text[] LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN n.definition ? 'putAway' THEN ARRAY(SELECT f.id FROM %1$I.collection_fields f WHERE f.site = place AND f.collection = what)
    ELSE ARRAY(SELECT f ->> 'id' FROM jsonb_array_elements(coalesce(n.definition -> 'retired', '[]') || coalesce(n.definition -> 'away', '[]')) f) END
  FROM (SELECT r.definition FROM %1$I.schema_revisions r WHERE r.site = place AND r.collection = what ORDER BY r.revision DESC LIMIT 1) n;
$fn$;

-- The one field policy. Every read and save asks here. Never answer the same question elsewhere.
CREATE OR REPLACE FUNCTION %1$I.granted_fields(place text, label text, who text, act text)
RETURNS text[] LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  lent record;
  reach text;       -- this actor again, if it is an agent with a reach
  changes boolean;
  private_ boolean;
  sponsored text[];
  gone text[];
  own text[]; -- what this actor has by itself, before what a link in it may hide
  held jsonb; -- its body, read once: every field's links are looked for in it
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'draft access requires READ COMMITTED'; -- an old snapshot can show a revoked grant
  END IF;
  -- An agent has nothing outside its delegation, and never more than its sponsor has now.
  SELECT d.site, d.sponsor, d.expires_at INTO lent FROM %1$I.delegations d WHERE d.actor = who;
  IF FOUND THEN
    IF lent.site <> place OR lent.expires_at <= clock_timestamp() THEN RETURN '{}'; END IF;
    SELECT r.actor, r.saves, r.private INTO reach, changes, private_ FROM %1$I.agent_reaches r WHERE r.actor = who;
    IF reach IS NOT NULL AND NOT (%1$I.reaches_entry(place, label, who) AND (act = 'read' OR act = 'save' AND changes)) THEN RETURN '{}'; END IF;
    sponsored := %1$I.granted_fields(place, label, lent.sponsor, act);
    -- Nobody sees a field that the project no longer has, or that an owner put away, so a program must not go on writing there.
    -- What a person had typed when it went is still stored.
    gone := coalesce((SELECT %1$I.away_fields(place, e.collection) FROM %1$I.entry_collections e WHERE e.site = place AND e.name = label), '{}');
  END IF;
  IF act = 'read' THEN held := (SELECT d.body FROM %1$I.site_drafts m CROSS JOIN LATERAL %1$I.read_draft(m.draft) d WHERE m.site = place AND m.name = label); END IF;
  -- The clock now, not when the transaction began: a save may have waited past the expiry.
  -- An agent with a reach has what its sponsor has there, without the fields kept to the owners unless it was let in to those.
  own := CASE WHEN reach IS NOT NULL THEN ARRAY(SELECT s FROM unnest(sponsored) s WHERE private_ OR NOT EXISTS (SELECT FROM %1$I.collection_fields f WHERE f.site = place AND f.id = s AND NOT f.shared))
    ELSE ARRAY(SELECT g.field FROM %1$I.draft_grants g WHERE g.site = place AND g.name = label AND g.actor = who AND g.action = act AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())) END;
  -- A field that links to something this actor may not see is out of sight with it.
  RETURN ARRAY(SELECT a.field FROM unnest(own) a(field)
    WHERE (sponsored IS NULL OR a.field = ANY (sponsored) AND a.field <> ALL (gone))
      AND NOT (act = 'read' AND EXISTS (
        SELECT FROM %1$I.link_fields l CROSS JOIN LATERAL %1$I.linked(l.kind, held -> l.field) x(id)
        WHERE l.site = place AND l.field = a.field AND x.id IS NOT NULL AND NOT %1$I.may_link(place, l.kind, x.id, who)))
      AND NOT (act = 'read' AND EXISTS ( -- and so is a menu, whichever of its items that is
        SELECT FROM %1$I.collection_fields f CROSS JOIN LATERAL %1$I.menu_entries(held -> f.id) x
        WHERE f.site = place AND f.id = a.field AND f.type = 'menu'
          AND NOT %1$I.may_link(place, (SELECT e.collection FROM %1$I.entry_collections e WHERE e.site = place AND e.name = x.id), x.id, who))));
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

-- What an entry is called in its draft now. Never empty, because someone has to be able to choose it.
CREATE OR REPLACE FUNCTION %1$I.entry_name(place text, label text)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce(nullif(btrim(CASE jsonb_typeof(d.body -> c.name_field) WHEN 'string' THEN d.body ->> c.name_field END), ''), 'No name yet')
  FROM %1$I.entry_collections e JOIN %1$I.collections c ON c.site = e.site AND c.id = e.collection
    JOIN %1$I.site_drafts m ON m.site = e.site AND m.name = e.name CROSS JOIN LATERAL %1$I.read_draft(m.draft) d
  WHERE e.site = place AND e.name = label;
$fn$;
-- What this actor may put in each link field they can see. No row: nothing here for this actor.
CREATE OR REPLACE FUNCTION %1$I.link_choices(place text, label text, who text)
RETURNS TABLE (choices jsonb) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  WITH may AS MATERIALIZED (SELECT %1$I.granted_fields(place, label, who, 'read') AS fields)
  SELECT coalesce((SELECT jsonb_object_agg(l.field, coalesce((
      SELECT jsonb_agg(jsonb_build_object('value', t.id, 'label', t.label) || CASE WHEN l.kind = '_file' THEN (SELECT jsonb_build_object('type', d.type, 'bytes', d.bytes) FROM %1$I.documents d WHERE d.site = place AND d.id = t.id) ELSE '{}' END ORDER BY t.label, t.id)
      FROM (SELECT i.id, %1$I.target_label(place, i.kind, i.id) AS label FROM %1$I.link_targets i WHERE i.site = place AND i.kind = l.kind
        UNION ALL SELECT e.name, %1$I.entry_name(place, e.name) FROM %1$I.entry_collections e WHERE e.site = place AND e.collection = l.kind) t
      WHERE %1$I.may_link(place, l.kind, t.id, who) AND NOT %1$I.link_ended(place, l.kind, t.id)), '[]'))
    FROM %1$I.link_fields l WHERE l.site = place AND l.field = ANY (may.fields)), '{}')
  FROM may WHERE cardinality(may.fields) > 0;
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
  PERFORM pg_advisory_xact_lock_shared(%1$I.structure_turn(place)); -- before the row, as a structure change does
  -- An agent's grants on a new draft would have no sponsor behind them.
  IF EXISTS (SELECT FROM %1$I.delegations d WHERE d.actor = who) THEN RETURN NULL; END IF;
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

-- Whether a field of this type can hold a value. The one rule for each built-in type (core@1), for every way of
-- saving. What a link or an image takes is link_shaped's to say.
CREATE OR REPLACE FUNCTION %1$I.fits(type text, value jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN type IN ('text', 'long-text') THEN jsonb_typeof(value) IN ('null', 'string')
    -- An error here would look like an unknown outcome, which the sender repeats. So ask, and never cast.
    WHEN type = 'date' THEN jsonb_typeof(value) = 'null' OR jsonb_typeof(value) = 'string' AND (value #>> '{}' = ''
      OR value #>> '{}' ~ '^\d{4}-\d\d-\d\d$' AND pg_input_is_valid(value #>> '{}', 'date'))
    WHEN type = 'address' THEN jsonb_typeof(value) = 'null' OR jsonb_typeof(value) = 'string' AND length(value #>> '{}') <= 200 AND value #>> '{}' ~ '^/(?!-(/|$))([A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*)?$' -- What begins with /-/ is the server’s own.
    WHEN type = 'option' THEN jsonb_typeof(value) IN ('null', 'string') -- listed says which
    WHEN type = 'colour' THEN jsonb_typeof(value) = 'null' OR jsonb_typeof(value) = 'string' AND value #>> '{}' ~ '^#[0-9A-Fa-f]{6}$'
    -- A film that stays with YouTube or Vimeo, as players.ts says. Its title can wait.
    WHEN type = 'video' THEN CASE jsonb_typeof(value) WHEN 'null' THEN true WHEN 'object' THEN value - '{from,id,key,title}'::text[] = '{}' AND NOT EXISTS (SELECT FROM jsonb_each(value) f WHERE jsonb_typeof(f.value) <> 'string')
      AND coalesce(CASE value ->> 'from' WHEN 'youtube' THEN value ->> 'id' ~ '^[A-Za-z0-9_-]{11}$' AND NOT value ? 'key' WHEN 'vimeo' THEN value ->> 'id' ~ '^[0-9]{1,20}$' AND coalesce(value ->> 'key', 'none') ~ '^[0-9A-Za-z]{4,40}$' END, false)
      AND coalesce(length(value ->> 'title') <= 200 AND value ->> 'title' !~ '[\u0001-\u001f\u007f-\u009f\u2028\u2029]', false) ELSE false END
    -- Each item has a label and one of the two. Any of them can be empty while someone is still writing.
    WHEN type = 'menu' THEN jsonb_typeof(value) = 'null' OR jsonb_typeof(value) = 'array' AND jsonb_array_length(value) <= 50 AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(value) i WHERE CASE WHEN jsonb_typeof(i) = 'object' AND i ? 'label' AND (i ? 'entry') <> (i ? 'href') AND i - '{label,entry,href}'::text[] = '{}' AND jsonb_typeof(i -> 'label') = 'string'
        THEN length(i ->> 'label') > 200 OR i ->> 'label' ~ '[\u0001-\u001f\u007f-\u009f\u2028\u2029]' OR CASE WHEN i ? 'entry' THEN jsonb_typeof(i -> 'entry') <> 'string' OR i ->> 'entry' !~ '^[A-Za-z0-9_-]{1,100}$'
          -- Only what a link may do. Anything else, such as a script, is not an address.
          ELSE jsonb_typeof(i -> 'href') <> 'string' OR length(i ->> 'href') > 1000 OR i ->> 'href' !~* '^((https?://[^\s/?#]|mailto:[^\s]|tel:[0-9+])[^\s<>"\\]*|/([^\s<>"\\/][^\s<>"\\]*)?)?$' END
        ELSE true END)
    ELSE true END;
$fn$;
-- Whether an option field may hold this: nothing, or a value that the newest list of that field has.
CREATE OR REPLACE FUNCTION %1$I.listed(place text, fid text, given jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_typeof(given) = 'null' OR EXISTS (SELECT FROM %1$I.collection_fields c
    CROSS JOIN LATERAL (SELECT r.definition FROM %1$I.schema_revisions r WHERE r.site = place AND r.collection = c.collection ORDER BY r.revision DESC LIMIT 1) n
    CROSS JOIN LATERAL jsonb_array_elements(n.definition -> 'fields') f CROSS JOIN LATERAL jsonb_array_elements(f -> 'of') o
    WHERE c.site = place AND c.id = fid AND f ->> 'id' = fid AND o -> 'value' = given);
$fn$;

-- Whoever gives a page an address takes turns here until their transactions end.
CREATE OR REPLACE FUNCTION %1$I.address_turn(place text)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT hashtextextended(jsonb_build_array('address', place)::text, 0);
$fn$;
-- Whether the draft of an entry, but not this one, is at an address now.
CREATE OR REPLACE FUNCTION %1$I.holds_address(place text, fid text, value jsonb, but text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT value <> 'null' AND EXISTS (SELECT FROM %1$I.collection_fields f JOIN %1$I.entry_collections e ON e.site = f.site AND e.collection = f.collection AND e.name IS DISTINCT FROM but
    JOIN %1$I.site_drafts m ON m.site = e.site AND m.name = e.name CROSS JOIN LATERAL %1$I.read_draft(m.draft) d WHERE f.site = place AND f.id = fid AND d.body -> fid = value);
$fn$;

-- The body is everything the actor can see, with their changes. What they cannot see is kept.
-- Call save_draft, never this: it is the part that decides, without the record.
CREATE OR REPLACE FUNCTION %1$I.decide_save(place text, label text, who text, attempt text, base bigint, value jsonb)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  target text;
  readable text[];
  savable text[];
  named text[];
  prior record;
  latest bigint;
  current jsonb;
  link record;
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

  PERFORM %1$I.hold_delegation(who);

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
    current := %1$I.fill(target, coalesce((SELECT e.body FROM %1$I.edits e WHERE e.draft = target AND e.revision = base), %1$I.empty_body(target)));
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
  -- What is stored already stays, and so does its answer.
  IF prior.revision IS NULL THEN
    SELECT 'type ' || c.type || ' ' || c.id INTO reply FROM jsonb_each(value) f
      JOIN %1$I.collection_fields c ON c.site = place AND c.id = f.key
      JOIN %1$I.entry_collections e ON e.site = place AND e.name = label AND e.collection = c.collection
      WHERE f.value IS DISTINCT FROM current -> f.key AND NOT (%1$I.fits(c.type, f.value) AND (c.type <> 'option' OR %1$I.listed(place, c.id, f.value))) ORDER BY c.id LIMIT 1;
    IF FOUND THEN RETURN reply; END IF;
  END IF;
  -- Each link this request changes, a retry too. Hidden, absent and another site's are one answer, which
  -- names the field the sender chose for. A retry may have been stored, so it is not told to choose again.
  -- Twice: waiting for one can outlast another's grant. By the second time every row is held, so nothing waits.
  FOR turn IN 1..2 LOOP
    FOR link IN SELECT l.field, l.kind, %1$I.link_shaped(l.kind, f.value) AS shaped, %1$I.linked(l.kind, f.value) AS id FROM jsonb_each(value) f
        JOIN %1$I.link_fields l ON l.site = place AND l.field = f.key
        WHERE f.value IS DISTINCT FROM current -> f.key
      UNION ALL SELECT c.id, (SELECT e.collection FROM %1$I.entry_collections e WHERE e.site = place AND e.name = x.id), true, x.id FROM jsonb_each(value) f
        JOIN %1$I.collection_fields c ON c.site = place AND c.id = f.key AND c.type = 'menu' CROSS JOIN LATERAL %1$I.menu_entries(f.value) x
        WHERE f.value IS DISTINCT FROM current -> f.key
      ORDER BY 2, 4 LOOP
      IF prior.revision IS NULL AND NOT link.shaped THEN RETURN 'invalid'; END IF;
      -- A menu goes to things that have a page: one kept here, or an entry of the project's own collection.
      IF link.id IS NOT NULL AND EXISTS (SELECT FROM %1$I.collection_fields c WHERE c.site = place AND c.id = link.field AND c.type = 'menu')
         AND NOT EXISTS (SELECT FROM %1$I.collections c LEFT JOIN %1$I.site_parts p ON p.site = c.site AND p.collection = c.id WHERE c.site = place AND c.id = link.kind AND (c.owner = 'project' OR p.part = 'pages')) THEN
        RETURN CASE WHEN prior.revision IS NULL THEN 'link ' || link.field ELSE 'denied' END;
      END IF;
      IF link.id IS NOT NULL AND NOT %1$I.hold_choice(place, link.kind, link.id, who) THEN
        RETURN CASE WHEN prior.revision IS NULL THEN 'link ' || link.field ELSE 'denied' END;
      END IF;
    END LOOP;
  END LOOP;
  -- Two pages can't be at one address. Whoever changes one takes turns here, after every other wait, so that this can hold nobody up.
  IF prior.revision IS NULL AND EXISTS (SELECT FROM jsonb_each(value) f JOIN %1$I.collection_fields c ON c.site = place AND c.id = f.key AND c.type = 'address'
      WHERE f.value IS DISTINCT FROM current -> f.key AND f.value <> 'null') THEN
    PERFORM pg_advisory_xact_lock(%1$I.address_turn(place));
    SELECT 'taken ' || c.id INTO reply FROM jsonb_each(value) f JOIN %1$I.collection_fields c ON c.site = place AND c.id = f.key AND c.type = 'address'
      WHERE f.value IS DISTINCT FROM current -> f.key AND %1$I.holds_address(place, c.id, f.value, label);
    IF FOUND THEN RETURN reply; END IF;
  END IF;
  -- The first time may also have outlasted a field's grant or an agent's time. Ask once more.
  savable := %1$I.granted_fields(place, label, who, 'save');
  IF NOT named <@ %1$I.granted_fields(place, label, who, 'read')
     OR EXISTS (SELECT FROM jsonb_each(value) f WHERE f.value IS DISTINCT FROM current -> f.key AND f.key <> ALL (savable)) THEN
    RETURN 'denied';
  END IF;
  IF prior.revision IS NOT NULL THEN RETURN prior.revision::text; END IF;
  reply := %1$I.save_edit(target, who, attempt, base, current || value);
  INSERT INTO %1$I.edit_requests (draft, revision, fields) VALUES (target, reply::bigint, named);
  RETURN reply;
END;
$fn$;
CREATE OR REPLACE FUNCTION %1$I.save_draft(place text, label text, who text, attempt text, base bigint, value jsonb)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  reply text := %1$I.decide_save(place, label, who, attempt, base, value);
BEGIN
  -- In the save's own transaction, so there is no edit by an agent without its record.
  INSERT INTO %1$I.delegated_saves (actor, site, name, operation, base, outcome)
    SELECT d.actor, place, label, attempt, base, reply FROM %1$I.delegations d WHERE d.actor = who;
  RETURN reply;
END;
$fn$;

-- Some fields, through save_draft, which decides. A first attempt sends what the actor sees now with these
-- changes. A repeat sends what the first attempt was made from, so edits since then don't alter it.
CREATE OR REPLACE FUNCTION %1$I.save_fields(place text, label text, who text, attempt text, base bigint, changes jsonb)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  prior record;
  sent jsonb;
BEGIN
  -- Take the turn before looking, or a first attempt still under way could be missed and then mixed with
  -- later edits. As in save_draft, someone who may not save never touches the draft.
  IF %1$I.granted_fields(place, label, who, 'save') && %1$I.granted_fields(place, label, who, 'read') THEN
    PERFORM 1 FROM %1$I.drafts d JOIN %1$I.site_drafts m ON m.draft = d.id WHERE m.site = place AND m.name = label FOR UPDATE OF d;
  END IF;
  SELECT e.draft, e.revision, q.fields INTO prior FROM %1$I.site_drafts m
    JOIN %1$I.edits e ON e.draft = m.draft JOIN %1$I.edit_requests q ON q.draft = e.draft AND q.revision = e.revision
    WHERE m.site = place AND m.name = label AND e.actor = who AND e.operation = attempt;
  IF FOUND THEN
    SELECT jsonb_object_agg(f.key, f.value) INTO sent FROM jsonb_each(%1$I.fill(prior.draft, coalesce(
      (SELECT e.body FROM %1$I.edits e WHERE e.draft = prior.draft AND e.revision = prior.revision - 1), %1$I.empty_body(prior.draft)))) f
      WHERE f.key = ANY (prior.fields);
  ELSE
    SELECT d.body INTO sent FROM %1$I.load_draft(place, label, who) d;
  END IF;
  RETURN %1$I.save_draft(place, label, who, attempt, base, coalesce(sent, '{}') || changes);
END;
$fn$;
CREATE OR REPLACE FUNCTION %1$I.save_field(place text, label text, who text, attempt text, base bigint, field text, value jsonb)
RETURNS text LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $fn$ SELECT %1$I.save_fields(place, label, who, attempt, base, jsonb_build_object(field, value)) $fn$;

-- Who owns a site. An owner may let agents in. It gives no access to any field.
CREATE TABLE IF NOT EXISTS %1$I.site_owners (
  site text NOT NULL CHECK (site <> ''),
  actor text NOT NULL CHECK (actor <> ''),
  PRIMARY KEY (site, actor)
);
-- Separate non-reused revisions for tenure and completed account recovery.
-- INSERT ... ON CONFLICT DO NOTHING leaves the incumbent revisions unchanged.
CREATE SEQUENCE IF NOT EXISTS %1$I.owner_revisions;
ALTER TABLE %1$I.site_owners ADD COLUMN IF NOT EXISTS owner_epoch bigint NOT NULL
  DEFAULT nextval((quote_ident(%1$L) || '.owner_revisions')::regclass);
ALTER TABLE %1$I.site_owners ADD COLUMN IF NOT EXISTS credentials_epoch bigint NOT NULL
  DEFAULT nextval((quote_ident(%1$L) || '.owner_revisions')::regclass);

-- Caller already authenticated the client. Return only an uninterrupted owner
-- chain, never credentials, scoped grants or a grant predating recorded revisions.
CREATE OR REPLACE FUNCTION %1$I.held_owner_chain(place text, person text, agent text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  tenure bigint;
  credentials bigint;
  checked timestamptz;
BEGIN
  SELECT o.owner_epoch, o.credentials_epoch INTO tenure, credentials
    FROM %1$I.site_owners o WHERE o.site=place AND o.actor=person FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM %1$I.hold_delegation(agent);
  checked := clock_timestamp();
  RETURN (WITH RECURSIVE chain AS (
    SELECT d.*, 0 AS depth FROM %1$I.delegations d WHERE d.actor=agent
    UNION ALL SELECT d.*, c.depth+1 FROM chain c JOIN %1$I.delegations d ON d.actor=c.issuer
  )
  SELECT jsonb_build_object('at',floor(extract(epoch FROM checked)*1000),
    'owner',tenure::text,'credentials',credentials::text,
    'links',jsonb_agg(jsonb_build_object('agent',c.actor,'issuer',c.issuer,
      'expires',CASE WHEN isfinite(c.expires_at) THEN to_jsonb(floor(extract(epoch FROM c.expires_at)*1000))
        ELSE '"never"'::jsonb END) ORDER BY c.depth DESC))::text
  FROM chain c LEFT JOIN %1$I.agent_reaches r ON r.actor=c.actor
  HAVING bool_or(c.issuer IS NULL) AND bool_and(r.owner_v1 IS TRUE AND c.site=place
    AND c.sponsor=person AND c.expires_at>checked AND c.owner_epoch IS NOT DISTINCT FROM tenure
    AND c.credentials_epoch IS NOT DISTINCT FROM credentials));
END;
$fn$;
REVOKE ALL ON FUNCTION %1$I.held_owner_chain FROM PUBLIC;
-- What proves an agent: the SHA-256 of a random token the server showed once. It ends with its delegation.
CREATE TABLE IF NOT EXISTS %1$I.agent_tokens (
  actor text PRIMARY KEY REFERENCES %1$I.delegations(actor),
  hash text NOT NULL UNIQUE CHECK (hash ~ '^[0-9a-f]{64}$')
);
CREATE TABLE IF NOT EXISTS %1$I.delegation_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL REFERENCES %1$I.delegations(actor),
  who text NOT NULL,
  what text NOT NULL CHECK (what IN ('issued', 'ended'))
);
CREATE OR REPLACE FUNCTION %1$I.keep_agent_records() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'an agent''s token and its record cannot change'; -- end the delegation instead
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_agent_records BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.agent_tokens
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_agent_records();
CREATE OR REPLACE TRIGGER keep_agent_records BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.delegation_events
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_agent_records();
-- Calls that proved nothing, by the minute, so that guessing can't fill the disk. It says nothing of who.
CREATE TABLE IF NOT EXISTS %1$I.unproven_agents (
  site text NOT NULL,
  minute timestamptz NOT NULL,
  tries bigint NOT NULL,
  PRIMARY KEY (site, minute)
);

-- These run with their owner's rights, so the server's login can ask but can't read a hash or write a
-- grant. The caller must pass its own site and the actor its session proved.

-- Lets in one agent for one draft, sponsored by the owner who asks. Gives its ID, 'denied' or 'invalid'.
CREATE OR REPLACE FUNCTION %1$I.issue_agent(place text, who text, named text, label text, fields jsonb, links jsonb, hours int, proof text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  wanted text[] := ARRAY(SELECT DISTINCT jsonb_array_elements_text(fields));
  pick record;
  agent text;
BEGIN
  -- Holding the row makes taking ownership away wait for us, and us for it.
  PERFORM 1 FROM %1$I.site_owners o WHERE o.site = place AND o.actor = who FOR SHARE;
  IF NOT FOUND OR EXISTS (SELECT FROM %1$I.delegations d WHERE d.actor = who) THEN RETURN 'denied'; END IF;
  -- The owner's limit is 30 days.
  IF hours IS NULL OR hours NOT BETWEEN 1 AND 720 OR cardinality(wanted) = 0 OR coalesce(named, '') = ''
     OR coalesce(proof, '') !~ '^[0-9a-f]{64}$' THEN RETURN 'invalid'; END IF;
  -- Only what the owner may do now. One answer for hidden and absent.
  IF NOT wanted <@ %1$I.granted_fields(place, label, who, 'read') OR NOT wanted <@ %1$I.granted_fields(place, label, who, 'save') THEN RETURN 'denied'; END IF;
  -- A menu is out of sight with any entry it goes to, and nobody can lend those here. So it is refused, not lent as nothing.
  IF EXISTS (SELECT FROM %1$I.collection_fields f WHERE f.site = place AND f.id = ANY (wanted) AND f.type = 'menu') THEN RETURN 'invalid'; END IF;
  FOR pick IN SELECT l.kind, t.id FROM jsonb_each(links) f CROSS JOIN LATERAL jsonb_array_elements_text(f.value) t(id)
      LEFT JOIN %1$I.link_fields l ON l.site = place AND l.field = f.key AND f.key = ANY (wanted) ORDER BY 1, 2 LOOP
    IF pick.kind IS NULL OR NOT %1$I.hold_choice(place, pick.kind, pick.id, who) THEN RETURN 'denied'; END IF;
  END LOOP;

  INSERT INTO %1$I.delegations (site, sponsor, client, expires_at)
    VALUES (place, who, named, clock_timestamp() + make_interval(hours => hours)) RETURNING actor INTO agent;
  INSERT INTO %1$I.agent_tokens (actor, hash) VALUES (agent, proof);
  INSERT INTO %1$I.draft_grants (site, name, actor, action, field)
    SELECT place, label, agent, a, f FROM unnest('{read,save}'::text[]) a, unnest(wanted) f;
  FOR pick IN SELECT DISTINCT l.kind, t.id, c.name_field FROM jsonb_each(links) f CROSS JOIN LATERAL jsonb_array_elements_text(f.value) t(id)
      JOIN %1$I.link_fields l ON l.site = place AND l.field = f.key LEFT JOIN %1$I.collections c ON c.site = place AND c.id = l.kind LOOP
    IF pick.name_field IS NULL THEN INSERT INTO %1$I.link_grants (site, kind, id, actor) VALUES (place, pick.kind, pick.id, agent);
    -- An entry's name, to read. It may be this draft's own, which is lent already.
    ELSE INSERT INTO %1$I.draft_grants (site, name, actor, action, field) VALUES (place, pick.id, agent, 'read', pick.name_field) ON CONFLICT DO NOTHING; END IF;
  END LOOP;
  INSERT INTO %1$I.delegation_events (actor, who, what) VALUES (agent, who, 'issued');
  RETURN agent;
END;
$fn$;

-- Lets in one agent with a reach, sponsored by the owner who asks. `asked` is {whole, collections, entries, saves, adds, private, optional activity and reviewed permissions}.
-- Gives its ID, 'denied' or 'invalid'. What it may do then is worked out at each call, from this and from what that owner may do.
CREATE OR REPLACE FUNCTION %1$I.let_in(place text, who text, named text, asked jsonb, hours int, proof text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  parts text[];
  entries text[];
  agent text;
BEGIN
  PERFORM 1 FROM %1$I.site_owners o WHERE o.site = place AND o.actor = who FOR SHARE;
  IF NOT FOUND OR EXISTS (SELECT FROM %1$I.delegations d WHERE d.actor = who) THEN RETURN 'denied'; END IF;
  IF asked ? 'preset' AND asked IS DISTINCT FROM
     '{"preset":"owner-v1","whole":true,"collections":[],"entries":[],"saves":true,"adds":true,"private":true,"activity":true}'::jsonb THEN RETURN 'invalid'; END IF;
  IF hours IS NULL OR hours NOT BETWEEN 0 AND 720 OR coalesce(named, '') = '' OR coalesce(proof, '') !~ '^[0-9a-f]{64}$' OR jsonb_typeof(asked) IS DISTINCT FROM 'object'
     OR EXISTS (SELECT FROM unnest('{whole,saves,adds,private}'::text[]) k WHERE jsonb_typeof(asked -> k) IS DISTINCT FROM 'boolean')
     OR EXISTS (SELECT FROM unnest('{collections,entries}'::text[]) k WHERE jsonb_typeof(asked -> k) IS DISTINCT FROM 'array')
     OR asked - '{whole,saves,adds,private,collections,entries,activity,permissions,preset}'::text[] <> '{}'::jsonb
     OR (asked ? 'activity' AND jsonb_typeof(asked -> 'activity') IS DISTINCT FROM 'boolean') THEN RETURN 'invalid'; END IF;
  IF coalesce((asked -> 'activity')::boolean, false) AND NOT (asked -> 'private')::boolean THEN RETURN 'invalid'; END IF;
  parts := ARRAY(SELECT DISTINCT jsonb_array_elements_text(asked -> 'collections'));
  entries := ARRAY(SELECT DISTINCT jsonb_array_elements_text(asked -> 'entries'));
  -- All of it, or some of it, and never neither. Making entries takes a collection to make them in, and being able to change them.
  IF (asked -> 'whole')::boolean = (cardinality(parts) + cardinality(entries) > 0) OR (asked -> 'adds')::boolean AND NOT ((asked -> 'saves')::boolean AND ((asked -> 'whole')::boolean OR cardinality(parts) > 0)) THEN RETURN 'invalid'; END IF;
  -- Only what is here and this owner can open. One answer for hidden and absent.
  IF EXISTS (SELECT FROM unnest(parts) p WHERE NOT EXISTS (SELECT FROM %1$I.collections c WHERE c.site = place AND c.id = p))
     OR EXISTS (SELECT FROM unnest(entries) e WHERE cardinality(%1$I.granted_fields(place, e, who, 'read')) = 0) THEN RETURN 'denied'; END IF;
  INSERT INTO %1$I.delegations (site, sponsor, client, expires_at)
    VALUES (place, who, named, CASE WHEN hours = 0 THEN 'infinity'::timestamptz ELSE clock_timestamp() + make_interval(hours => hours) END) RETURNING actor INTO agent;
  INSERT INTO %1$I.agent_tokens (actor, hash) VALUES (agent, proof);
  INSERT INTO %1$I.agent_reaches (actor, whole, saves, adds, private, activity, permissions, owner_v1) VALUES (agent, (asked -> 'whole')::boolean, (asked -> 'saves')::boolean, (asked -> 'adds')::boolean, (asked -> 'private')::boolean, coalesce((asked -> 'activity')::boolean, false), asked -> 'permissions', asked ? 'preset');
  INSERT INTO %1$I.agent_places (actor, site, collection, name) SELECT agent, place, p, NULL FROM unnest(parts) p UNION ALL SELECT agent, place, NULL, e FROM unnest(entries) e;
  INSERT INTO %1$I.delegation_events (actor, who, what) VALUES (agent, who, 'issued');
  RETURN agent;
END;
$fn$;
-- Lets a running agent go on for this long from now, for an owner of its site. Its token and its reach stay as they are. Gives
-- 'renewed', 'ended' if it has, 'denied' or 'invalid'. Never more than 30 days ahead, so an owner has looked at each one since.
CREATE OR REPLACE FUNCTION %1$I.renew_agent(place text, who text, agent text, hours int)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  until timestamptz;
  child record;
BEGIN
  PERFORM 1 FROM %1$I.site_owners o WHERE o.site = place AND o.actor = who FOR SHARE;
  IF NOT FOUND THEN RETURN 'denied'; END IF;
  IF hours IS NULL OR hours NOT BETWEEN 1 AND 720 THEN RETURN 'invalid'; END IF;
  PERFORM %1$I.hold_delegation(d.issuer) FROM %1$I.delegations d WHERE d.actor=agent AND d.site=place AND d.issuer IS NOT NULL;
  PERFORM 1 FROM %1$I.delegations d WHERE d.actor = agent AND d.site = place FOR UPDATE; -- ending it waits for this, and this for that
  IF NOT FOUND THEN RETURN 'denied'; END IF;
  until := clock_timestamp() + make_interval(hours => hours);
  IF (SELECT d.expires_at FROM %1$I.delegations d WHERE d.actor = agent) <= clock_timestamp() THEN RETURN 'ended'; END IF;
  IF EXISTS (SELECT FROM %1$I.delegations d WHERE d.actor = agent AND NOT isfinite(coalesce(d.own_until,d.expires_at))) THEN RETURN 'invalid'; END IF;
  INSERT INTO %1$I.agent_renewals (actor, who, expires_at) VALUES (agent, who, until);
  UPDATE %1$I.delegations d SET own_until = CASE WHEN d.issuer IS NOT NULL THEN until END,
    expires_at = least(until, (SELECT p.expires_at FROM %1$I.delegations p WHERE p.actor=d.issuer)) WHERE d.actor = agent;
  -- Parent first, so each lower level sees the newly effective deadline.
  FOR child IN WITH RECURSIVE tree AS (
    SELECT actor, 1 AS depth FROM %1$I.delegations WHERE issuer=agent
    UNION ALL SELECT d.actor, t.depth+1 FROM tree t JOIN %1$I.delegations d ON d.issuer=t.actor
  ) SELECT actor FROM tree ORDER BY depth, actor LOOP
    UPDATE %1$I.delegations d SET expires_at=least(d.own_until,p.expires_at)
      FROM %1$I.delegations p WHERE d.actor=child.actor AND p.actor=d.issuer
        AND d.expires_at > clock_timestamp() AND d.expires_at <> least(d.own_until,p.expires_at);
  END LOOP;
  RETURN 'renewed';
END;
$fn$;

-- Ends an agent for its delegator or an owner of its site. Waits for a save of its own already under way.
CREATE OR REPLACE FUNCTION %1$I.end_agent(place text, who text, agent text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF NOT EXISTS (SELECT FROM %1$I.delegations d WHERE d.actor = agent AND d.site = place AND (d.sponsor = who
      OR EXISTS (SELECT FROM %1$I.site_owners o WHERE o.site = place AND o.actor = who))) THEN RETURN 'denied'; END IF;
  -- Lock before taking the tree snapshot, so any concurrent issuance that
  -- won the turn is included. All issuers hold the ancestor chain.
  PERFORM 1 FROM %1$I.delegations d WHERE d.actor=agent AND d.site=place FOR UPDATE;
  WITH RECURSIVE tree AS (
    SELECT agent AS actor
    UNION ALL SELECT d.actor FROM tree t JOIN %1$I.delegations d ON d.issuer=t.actor
  ), ended AS (
    UPDATE %1$I.delegations d SET expires_at=clock_timestamp() FROM tree t
      WHERE d.actor=t.actor AND d.site=place AND d.expires_at>clock_timestamp() RETURNING d.actor
  ) INSERT INTO %1$I.delegation_events (actor, who, what) SELECT actor, who, 'ended' FROM ended;
  RETURN 'ended';
END;
$fn$;

-- When each agent last came with its token, reading too, to the nearest ten seconds. It says nothing of what for.
CREATE TABLE IF NOT EXISTS %1$I.agent_uses (
  actor text PRIMARY KEY REFERENCES %1$I.delegations(actor),
  last_at timestamptz NOT NULL
);
-- The original verifier stays immutable. Replacements name the same delegation.
-- Lock that original row through the entire operation, including queued draft calls.
CREATE TABLE IF NOT EXISTS %1$I.agent_replacements (
  actor text NOT NULL REFERENCES %1$I.agent_tokens(actor),
  generation bigint NOT NULL CHECK (generation > 0),
  hash text NOT NULL UNIQUE CHECK (hash ~ '^[0-9a-f]{64}$'),
  who text NOT NULL, caller text NOT NULL, operation text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (actor, generation), UNIQUE (actor, operation)
);
CREATE OR REPLACE TRIGGER keep_agent_records BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.agent_replacements
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_agent_records();

CREATE OR REPLACE FUNCTION %1$I.hold_agent_proof(agent text, proof text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
BEGIN
  PERFORM 1 FROM %1$I.agent_tokens t WHERE t.actor=agent FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN proof = coalesce((SELECT r.hash FROM %1$I.agent_replacements r WHERE r.actor=agent
      ORDER BY r.generation DESC LIMIT 1), (SELECT t.hash FROM %1$I.agent_tokens t WHERE t.actor=agent));
END;
$fn$;
REVOKE ALL ON FUNCTION %1$I.hold_agent_proof FROM PUBLIC;

CREATE OR REPLACE FUNCTION %1$I.hold_credential_owner(place text, person text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT o.owner_epoch::text || ':' || o.credentials_epoch::text FROM %1$I.site_owners o
    WHERE o.site=place AND o.actor=person FOR SHARE
$fn$;
REVOKE ALL ON FUNCTION %1$I.hold_credential_owner FROM PUBLIC;

-- An immediate caller and a human actor are distinct even for a revocation.
CREATE TABLE IF NOT EXISTS %1$I.credential_events (
  site text NOT NULL, person text NOT NULL, caller text NOT NULL,
  operation text NOT NULL, action text NOT NULL CHECK (action IN ('issue','rotate','revoke')),
  target text NOT NULL REFERENCES %1$I.delegations(actor),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(site,caller,operation)
);
CREATE OR REPLACE TRIGGER keep_agent_records BEFORE UPDATE OR DELETE OR TRUNCATE ON %1$I.credential_events
  FOR EACH STATEMENT EXECUTE FUNCTION %1$I.keep_agent_records();
CREATE OR REPLACE FUNCTION %1$I.record_credential_event(place text, human text, by_actor text,
    attempt text, what text, grant_actor text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  INSERT INTO %1$I.credential_events(site,person,caller,operation,action,target)
    SELECT place,human,by_actor,attempt,what,d.actor FROM %1$I.delegations d
      WHERE d.site=place AND d.actor=grant_actor AND (what='revoke' OR d.sponsor=human)
      ON CONFLICT DO NOTHING;
  RETURN FOUND;
END;
$fn$;
REVOKE ALL ON FUNCTION %1$I.record_credential_event FROM PUBLIC;

CREATE OR REPLACE FUNCTION %1$I.credential_status(place text, human text, by_actor text, attempt text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object('action',e.action,'id',e.target)::text FROM %1$I.credential_events e
    WHERE e.site=place AND e.person=human AND e.caller=by_actor AND e.operation=attempt
      AND %1$I.held_owner_chain(place,human,by_actor) IS NOT NULL
$fn$;
REVOKE ALL ON FUNCTION %1$I.credential_status FROM PUBLIC;

-- A separately authenticated issuer supplies the person and immediate caller.
-- No replacement may change the grant, recipient, lifetime or parental links.
CREATE OR REPLACE FUNCTION %1$I.replace_agent_token(place text, person text, caller_id text,
    agent text, expected bigint, attempt text, proof text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s' AS $fn$
DECLARE
  current_generation bigint;
  target record;
BEGIN
  IF expected IS NULL OR expected < 0 OR expected >= 9223372036854775807 OR caller_id IS NULL
    OR coalesce(attempt,'') !~ '^[A-Za-z0-9_.:-]{1,100}$' OR coalesce(proof,'') !~ '^[0-9a-f]{64}$'
    THEN RETURN 'invalid'; END IF;
  PERFORM 1 FROM %1$I.site_owners o WHERE o.site=place AND o.actor=person FOR SHARE;
  IF NOT FOUND THEN RETURN 'denied'; END IF;
  PERFORM %1$I.hold_delegation(agent);
  SELECT d.issuer, coalesce(r.owner_v1,false) AS full_owner INTO target
    FROM %1$I.delegations d LEFT JOIN %1$I.agent_reaches r USING (actor)
    WHERE d.actor=agent AND d.site=place AND d.sponsor=person AND d.expires_at>clock_timestamp();
  IF NOT FOUND THEN RETURN 'denied'; END IF;
  IF target.full_owner OR target.issuer IS NOT NULL THEN
    IF %1$I.held_owner_chain(place,person,CASE WHEN target.full_owner THEN agent ELSE target.issuer END)
      IS NULL THEN RETURN 'denied'; END IF;
  END IF;
  -- An agent can receive only a replacement bounded by its own uninterrupted chain.
  IF caller_id <> person THEN
    IF %1$I.held_owner_chain(place,person,caller_id) IS NULL OR NOT EXISTS (
      WITH RECURSIVE parents AS (
        SELECT d.issuer FROM %1$I.delegations d WHERE d.actor=agent
        UNION ALL SELECT d.issuer FROM parents p JOIN %1$I.delegations d ON d.actor=p.issuer
      ) SELECT FROM parents WHERE issuer=caller_id
    ) THEN RETURN 'denied'; END IF;
  END IF;
  -- A registered OAuth grant uses its own reference family, never a raw key.
  IF to_regclass('installation.owner_enrolments') IS NOT NULL THEN
    IF EXISTS (SELECT FROM installation.owner_enrolments e WHERE e.actor=agent) THEN RETURN 'denied'; END IF;
  END IF;
  PERFORM 1 FROM %1$I.agent_tokens t WHERE t.actor=agent FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT FROM %1$I.delegations d WHERE d.actor=agent
    AND d.expires_at>clock_timestamp()) THEN RETURN 'denied'; END IF;
  SELECT coalesce(max(r.generation),0) INTO current_generation FROM %1$I.agent_replacements r WHERE r.actor=agent;
  IF current_generation<>expected OR EXISTS (SELECT FROM %1$I.agent_replacements r
    WHERE r.actor=agent AND r.operation=attempt) THEN RETURN 'repeated'; END IF;
  IF EXISTS (SELECT FROM %1$I.agent_tokens t WHERE t.hash=proof) THEN RETURN 'invalid'; END IF;
  INSERT INTO %1$I.agent_replacements(actor,generation,hash,who,caller,operation)
    VALUES (agent,expected+1,proof,person,caller_id,attempt);
  RETURN 'rotated';
END;
$fn$;
REVOKE ALL ON FUNCTION %1$I.replace_agent_token FROM PUBLIC;

-- Whose token this is, and whether its time is up. Null: nobody's here. It allows nothing by itself.
CREATE OR REPLACE FUNCTION %1$I.prove_agent(place text, proof text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  found_ record;
BEGIN
  SELECT d.actor, d.expires_at > clock_timestamp() AND
    ((d.issuer IS NULL AND NOT EXISTS (SELECT FROM %1$I.agent_reaches r WHERE r.actor=d.actor AND r.owner_v1))
      OR EXISTS (SELECT FROM %1$I.site_owners o WHERE o.site=d.site AND o.actor=d.sponsor
        AND o.owner_epoch=d.owner_epoch AND o.credentials_epoch=d.credentials_epoch)) AS live
    INTO found_ FROM (
      SELECT t.actor FROM %1$I.agent_tokens t WHERE t.hash=proof
      UNION ALL SELECT r.actor FROM %1$I.agent_replacements r WHERE r.hash=proof
    ) candidate JOIN %1$I.delegations d USING (actor) WHERE d.site=place
      AND %1$I.hold_agent_proof(d.actor, proof);
  IF found_.actor IS NULL THEN RETURN NULL; END IF;
  IF found_.live AND NOT EXISTS (SELECT FROM %1$I.agent_uses u WHERE u.actor = found_.actor AND u.last_at > clock_timestamp() - interval '10 seconds') THEN
    INSERT INTO %1$I.agent_uses AS u VALUES (found_.actor, clock_timestamp()) ON CONFLICT (actor) DO UPDATE SET last_at = greatest(u.last_at, excluded.last_at);
  END IF;
  RETURN found_.actor || CASE WHEN found_.live THEN ' live' ELSE ' ended' END;
END;
$fn$;
CREATE OR REPLACE FUNCTION %1$I.count_unproven(place text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  INSERT INTO %1$I.unproven_agents AS u VALUES (place, date_trunc('minute', clock_timestamp()), 1)
    ON CONFLICT (site, minute) DO UPDATE SET tries = u.tries + 1;
$fn$;
-- Every agent on the site for an owner, otherwise the ones this person lent access to.
CREATE OR REPLACE FUNCTION %1$I.list_agents(place text, who text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT coalesce(json_agg(jsonb_build_object('id', d.actor, 'client', d.client, 'yours', d.sponsor = who,
      'expiresAt', CASE WHEN isfinite(d.expires_at) THEN to_char(d.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') ELSE 'never' END,
      'ended', d.expires_at <= clock_timestamp())
    || coalesce((SELECT jsonb_build_object('generation',r.generation::text) FROM %1$I.agent_replacements r
      WHERE r.actor=d.actor ORDER BY r.generation DESC LIMIT 1), '{}'::jsonb)
    || CASE WHEN d.issuer IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('issuer', d.issuer,
      'neverExpires', NOT isfinite(d.own_until)) END
    || CASE WHEN EXISTS (SELECT FROM %1$I.agent_reaches r WHERE r.actor=d.actor AND r.owner_v1)
      THEN jsonb_build_object('preset','owner-v1') ELSE '{}'::jsonb END
    ORDER BY d.created_at DESC, d.actor), '[]')
  FROM %1$I.delegations d WHERE d.site = place AND (d.sponsor = who
    OR EXISTS (SELECT FROM %1$I.site_owners o WHERE o.site = place AND o.actor = who));
$fn$;
REVOKE ALL ON FUNCTION %1$I.issue_agent, %1$I.let_in, %1$I.renew_agent, %1$I.end_agent, %1$I.prove_agent, %1$I.count_unproven, %1$I.list_agents FROM PUBLIC;
$sql$, home);
END;
$setup$;
