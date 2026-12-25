-- What was reviewed, who allowed it and what the destination accepted. Never what is live: the delivery folder decides that.
-- Run after draft.sql, in the same database. Safe to repeat. It creates what is absent and never alters a table.
DO $setup$ BEGIN
  PERFORM set_config('lock_timeout', '8s', true);
  PERFORM pg_advisory_xact_lock(hashtextextended('wiblet publishing setup', 0));

  CREATE SCHEMA IF NOT EXISTS releases;
  -- Nothing here alters a table, and an early test copy kept this in another place.
  IF to_regclass('releases.candidates') IS NOT NULL AND NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = to_regclass('releases.candidates') AND attname = 'heads') THEN
    RAISE EXCEPTION 'This copy was set up by an earlier version of publishing. Set up a new one.';
  END IF;

  -- Locking this row is how everything about one destination takes turns: freezing, approving, switching, and changing who may.
  CREATE TABLE IF NOT EXISTS releases.destinations (
    site text NOT NULL CHECK (site <> ''),
    id text NOT NULL CHECK (id ~ '^[a-z][a-z0-9-]{0,40}$'),
    label text NOT NULL CHECK (label <> ''),
    url text NOT NULL,
    PRIMARY KEY (site, id)
  );
  -- The newest one counts. A change ends every approval given under the one before.
  CREATE TABLE IF NOT EXISTS releases.policies (
    site text NOT NULL,
    destination text NOT NULL,
    version bigint NOT NULL CHECK (version > 0),
    independent boolean NOT NULL, -- whether someone who worked on a change is barred from approving it
    set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (site, destination, version),
    FOREIGN KEY (site, destination) REFERENCES releases.destinations(site, id)
  );
  -- What a stage is set to, from one version of its rules on. The newest up to the version that counts. Only a test site may have none, and
  -- then it is as it was before there were stages. Written with a version of the rules, so a change ends approvals as theirs does.
  CREATE TABLE IF NOT EXISTS releases.terms (
    site text NOT NULL,
    destination text NOT NULL,
    version bigint NOT NULL,
    body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object' AND body ->> 'access' IN ('open', 'private') AND jsonb_typeof(body -> 'search') = 'boolean'),
    PRIMARY KEY (site, destination, version),
    FOREIGN KEY (site, destination, version) REFERENCES releases.policies(site, destination, version)
  );
  -- One row, one act. Editing a draft or owning the site includes none of these.
  CREATE TABLE IF NOT EXISTS releases.grants (
    site text NOT NULL,
    destination text NOT NULL,
    actor text NOT NULL CHECK (actor <> ''),
    action text NOT NULL CHECK (action IN ('prepare', 'approve', 'publish')),
    expires_at timestamptz,
    PRIMARY KEY (site, destination, actor, action),
    FOREIGN KEY (site, destination) REFERENCES releases.destinations(site, id)
  );

  -- When someone stopped being allowed to approve. Their earlier approvals stay ended, even if the right comes back.
  CREATE TABLE IF NOT EXISTS releases.ended (
    site text NOT NULL,
    destination text NOT NULL,
    actor text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
  );

  -- Each is named by the SHA-256 of what it holds, so none can change.
  CREATE TABLE IF NOT EXISTS releases.files (hash text PRIMARY KEY, bytes bytea NOT NULL, CHECK (hash = encode(sha256(bytes), 'hex')));
  -- A large file of a release, such as a document. Its bytes lie in the installation's own folder, and this row keeps them there.
  CREATE TABLE IF NOT EXISTS releases.large_files (hash text PRIMARY KEY CHECK (hash ~ '^[0-9a-f]{64}$'), size bigint NOT NULL CHECK (size > 0));
  CREATE TABLE IF NOT EXISTS releases.contents (hash text PRIMARY KEY, body text NOT NULL, CHECK (hash = encode(sha256(convert_to(body, 'UTF8')), 'hex')));
  CREATE TABLE IF NOT EXISTS releases.bundles (hash text PRIMARY KEY, manifest text NOT NULL, CHECK (hash = encode(sha256(convert_to(manifest, 'UTF8')), 'hex')));

  CREATE TABLE IF NOT EXISTS releases.candidates (
    n bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    id text PRIMARY KEY GENERATED ALWAYS AS ('c-' || n::text) STORED,
    site text NOT NULL,
    destination text NOT NULL,
    base_generation bigint NOT NULL,
    digest text NOT NULL,
    bundle text NOT NULL REFERENCES releases.bundles(hash),
    content text NOT NULL REFERENCES releases.contents(hash),
    fixed jsonb NOT NULL,         -- everything else the digest covers, as it is shown
    contributors text[] NOT NULL, -- everyone whose work is in it, with whoever lent an agent its access
    heads jsonb NOT NULL,         -- each draft's revision when it was made, to tell older draft values from newer ones
    FOREIGN KEY (site, destination) REFERENCES releases.destinations(site, id)
  );
  CREATE TABLE IF NOT EXISTS releases.approvals (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    candidate text NOT NULL REFERENCES releases.candidates(id),
    digest text NOT NULL,
    policy bigint NOT NULL,
    actor text NOT NULL,
    name text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
  );
  -- Two copies with the same pages, one for each of two stages, that were approved in one act. Each also has an approval of its own.
  CREATE TABLE IF NOT EXISTS releases.pairs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    site text NOT NULL,
    one text NOT NULL REFERENCES releases.candidates(id),
    two text NOT NULL REFERENCES releases.candidates(id),
    at timestamptz NOT NULL DEFAULT clock_timestamp()
  );
  -- A copy shown for a limited time: which, who opened it and until when. The delivery folder decides whether it is open.
  CREATE TABLE IF NOT EXISTS releases.previews (
    id text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{32}$'),
    site text NOT NULL,
    destination text NOT NULL,
    candidate text NOT NULL REFERENCES releases.candidates(id),
    actor text NOT NULL,
    name text NOT NULL,
    at timestamptz NOT NULL,
    until timestamptz NOT NULL CHECK (until <= at + interval '24 hours'),
    FOREIGN KEY (site, destination) REFERENCES releases.destinations(site, id)
  );
  -- A program of the operator's own that reports on copies. Its name is the one check it may answer for. Never its token, only the SHA-256 of it.
  CREATE TABLE IF NOT EXISTS releases.runners (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    site text NOT NULL,
    name text NOT NULL CHECK (name ~ '^[a-z][a-z0-9-]{0,40}$'),
    hash text NOT NULL UNIQUE CHECK (hash ~ '^[0-9a-f]{64}$'),
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    until timestamptz NOT NULL DEFAULT 'infinity' -- when it was removed. What it said counts only until then
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_runner ON releases.runners (site, name) WHERE until = 'infinity';
  -- One report on one copy by one version of one check, under one version of the stage's terms. The same one twice is one.
  CREATE TABLE IF NOT EXISTS releases.evidence (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    candidate text NOT NULL REFERENCES releases.candidates(id),
    runner bigint NOT NULL REFERENCES releases.runners(id),
    digest text NOT NULL,
    terms bigint NOT NULL,
    version text NOT NULL,
    answer text NOT NULL, -- the SHA-256 of what it said
    passed boolean NOT NULL,
    found jsonb NOT NULL CHECK (jsonb_typeof(found) = 'array' AND passed = (found = '[]')), -- what is wrong and on which page
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (candidate, runner, digest, terms, version, answer)
  );
  -- An operation ID means one request for good. 'refused' is a promise that it can never take effect.
  CREATE TABLE IF NOT EXISTS releases.operations (
    site text NOT NULL,
    actor text NOT NULL,
    id text NOT NULL,
    request text NOT NULL,
    outcome text NOT NULL CHECK (outcome IN ('applied', 'refused')),
    candidate text,
    PRIMARY KEY (site, actor, id)
  );
  -- A copy of the delivery folder's own records, for history. If one is missing here it is added from there, never the other way.
  CREATE TABLE IF NOT EXISTS releases.activations (
    site text NOT NULL,
    destination text NOT NULL,
    generation bigint NOT NULL,
    release text NOT NULL,
    bundle text NOT NULL,
    candidate text,
    operation text NOT NULL,
    actor text NOT NULL,
    name text NOT NULL,
    at timestamptz NOT NULL,
    check_state text NOT NULL DEFAULT 'not-checked' CHECK (check_state IN ('not-checked', 'matched', 'failed')),
    check_at timestamptz,
    check_pages jsonb NOT NULL DEFAULT '[]',
    PRIMARY KEY (site, destination, generation),
    FOREIGN KEY (site, destination) REFERENCES releases.destinations(site, id)
  );

  CREATE OR REPLACE FUNCTION releases.keep() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN
    IF TG_TABLE_NAME = 'activations' AND TG_OP = 'UPDATE' AND to_jsonb(NEW) - '{check_state,check_at,check_pages}'::text[] = to_jsonb(OLD) - '{check_state,check_at,check_pages}'::text[] THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'what was released cannot change';
  END;
  $fn$;
  -- Not part of keep(), because an older version that is started again puts its own back.
  CREATE OR REPLACE FUNCTION releases.only_sooner() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      IF NEW.until <= OLD.until AND to_jsonb(NEW) - 'until' = to_jsonb(OLD) - 'until' THEN RETURN NEW; END IF;
    END IF;
    RAISE EXCEPTION '%', CASE TG_TABLE_NAME WHEN 'previews' THEN 'a copy that is shown can only end sooner' ELSE 'a runner can only be removed' END;
  END;
  $fn$;
  CREATE OR REPLACE TRIGGER only_sooner BEFORE UPDATE OR DELETE ON releases.previews FOR EACH ROW EXECUTE FUNCTION releases.only_sooner();
  CREATE OR REPLACE TRIGGER only_sooner_all BEFORE TRUNCATE ON releases.previews FOR EACH STATEMENT EXECUTE FUNCTION releases.only_sooner();
  CREATE OR REPLACE TRIGGER only_sooner BEFORE UPDATE OR DELETE ON releases.runners FOR EACH ROW EXECUTE FUNCTION releases.only_sooner();
  CREATE OR REPLACE TRIGGER only_sooner_all BEFORE TRUNCATE ON releases.runners FOR EACH STATEMENT EXECUTE FUNCTION releases.only_sooner();
  -- Changing who may, or the rules, waits for a switch under way. Once it commits, no later switch can rely on the old ones.
  CREATE OR REPLACE FUNCTION releases.take_turn() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
  DECLARE it record;
  BEGIN
    IF TG_OP = 'INSERT' THEN it := NEW; ELSE it := OLD; END IF;
    PERFORM 1 FROM releases.destinations d WHERE d.site = it.site AND d.id = it.destination FOR UPDATE;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END;
  $fn$;
  CREATE OR REPLACE FUNCTION releases.note_end() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      IF (NEW.site, NEW.destination, NEW.actor, NEW.action) = (OLD.site, OLD.destination, OLD.actor, OLD.action) AND (OLD.expires_at IS NULL OR OLD.expires_at > clock_timestamp()) THEN RETURN NULL; END IF;
    END IF;
    INSERT INTO releases.ended (site, destination, actor) VALUES (OLD.site, OLD.destination, OLD.actor);
    RETURN NULL;
  END;
  $fn$;
  CREATE OR REPLACE TRIGGER note_end AFTER UPDATE OR DELETE ON releases.grants FOR EACH ROW WHEN (OLD.action = 'approve') EXECUTE FUNCTION releases.note_end();
  -- An owner may approve their own work under some rules, so that ends with owning the site.
  CREATE OR REPLACE FUNCTION releases.note_owner() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
  BEGIN
    PERFORM 1 FROM releases.destinations d WHERE d.site = OLD.site ORDER BY d.id FOR UPDATE;
    INSERT INTO releases.ended (site, destination, actor) SELECT d.site, d.id, OLD.actor FROM releases.destinations d WHERE d.site = OLD.site;
    RETURN NULL;
  END;
  $fn$;
  CREATE OR REPLACE TRIGGER note_owner AFTER UPDATE OR DELETE ON drafts.site_owners FOR EACH ROW EXECUTE FUNCTION releases.note_owner();
  -- A program doesn't ask about terms it doesn't know, so it makes and approves nothing on a site that has one of those.
  -- It has a name of its own because an older version, started again on this database, puts its own know_terms back.
  DROP FUNCTION IF EXISTS releases.know_terms() CASCADE;
  CREATE OR REPLACE FUNCTION releases.heed_terms() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
  DECLARE
    here text;
    -- Each program says which terms it heeds. The first that did said '1'.
    heeds text[] := CASE coalesce(current_setting('wiblet.terms', true), '') WHEN '' THEN '{}' WHEN '1' THEN '{access,search}' ELSE string_to_array(current_setting('wiblet.terms', true), ' ') END;
  BEGIN
    IF TG_TABLE_NAME = 'candidates' THEN here := NEW.site; ELSE SELECT c.site INTO here FROM releases.candidates c WHERE c.id = NEW.candidate; END IF;
    IF EXISTS (SELECT FROM (SELECT DISTINCT ON (t.destination) t.body FROM releases.terms t WHERE t.site = here ORDER BY t.destination, t.version DESC) now, jsonb_object_keys(now.body) term WHERE term <> ALL (heeds))
      THEN RAISE EXCEPTION 'this site has stages set to something that this version of Wiblet doesn’t know'; END IF;
    RETURN NEW;
  END;
  $fn$;
  CREATE OR REPLACE TRIGGER heed_terms BEFORE INSERT ON releases.candidates FOR EACH ROW EXECUTE FUNCTION releases.heed_terms();
  CREATE OR REPLACE TRIGGER heed_terms BEFORE INSERT ON releases.approvals FOR EACH ROW EXECUTE FUNCTION releases.heed_terms();
  CREATE OR REPLACE TRIGGER take_turn BEFORE UPDATE OR DELETE ON releases.grants FOR EACH ROW EXECUTE FUNCTION releases.take_turn();
  CREATE OR REPLACE TRIGGER take_turn BEFORE INSERT ON releases.policies FOR EACH ROW EXECUTE FUNCTION releases.take_turn();
END $setup$;

DO $setup$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY '{policies,terms,ended,files,contents,bundles,candidates,approvals,pairs,evidence,operations,activations}'::text[] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER keep BEFORE UPDATE OR DELETE ON releases.%I FOR EACH ROW EXECUTE FUNCTION releases.keep()', t);
    EXECUTE format('CREATE OR REPLACE TRIGGER keep_all BEFORE TRUNCATE ON releases.%I FOR EACH STATEMENT EXECUTE FUNCTION releases.keep()', t);
  END LOOP;
END $setup$;

-- Whether this actor may do this now. An external agent never may, whatever rows name it: people approve and publish in G1.
CREATE OR REPLACE FUNCTION releases.may(place text, dest text, who text, act text)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = who) AND EXISTS (SELECT FROM releases.grants g
    WHERE g.site = place AND g.destination = dest AND g.actor = who AND g.action = act AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp()));
$fn$;

-- Who put a draft's value, as it was at one revision, in one field: everyone who changed it since it last matched `live`, with the person behind
-- each agent, latest first. An edit names whoever sent it, so a field merged from several people's text needs all of its edits.
CREATE OR REPLACE FUNCTION releases.authors(place text, label text, field text, live jsonb, up_to bigint)
RETURNS TABLE (actor text, sponsor text, client text, revision bigint) LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  WITH h AS (
    SELECT e.revision, e.actor, coalesce(e.body -> field, 'null') AS v, coalesce(lag(e.body -> field) OVER (ORDER BY e.revision), 'null') AS was
    FROM drafts.site_drafts m JOIN drafts.edits e ON e.draft = m.draft WHERE m.site = place AND m.name = label AND e.revision <= up_to)
  SELECT h.actor, d.sponsor, d.client, max(h.revision) FROM h LEFT JOIN drafts.delegations d ON d.actor = h.actor
  WHERE h.v <> h.was AND h.revision > (SELECT coalesce(max(x.revision), 0) FROM h x WHERE x.v = coalesce(live, 'null'))
  GROUP BY 1, 2, 3 ORDER BY 4 DESC;
$fn$;

-- Everyone who had a part in this value each time the draft got it, with the person behind each agent: whoever saved it, and whoever changed the
-- field on the way there since it last matched `live`. Two people's joined words are saved by only one of them.
CREATE OR REPLACE FUNCTION releases.writers(place text, label text, field text, live jsonb, val jsonb)
RETURNS SETOF text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  WITH h AS (
    SELECT e.revision, e.actor, coalesce(e.body -> field, 'null') AS v, coalesce(lag(e.body -> field) OVER (ORDER BY e.revision), 'null') AS was
    FROM drafts.site_drafts m JOIN drafts.edits e ON e.draft = m.draft WHERE m.site = place AND m.name = label),
  s AS (SELECT h.*, coalesce(max(h.revision) FILTER (WHERE h.v = coalesce(live, 'null')) OVER (ORDER BY h.revision ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS since FROM h)
  SELECT DISTINCT who FROM s got JOIN h ON h.revision <= got.revision AND h.v <> h.was AND h.revision > got.since
    LEFT JOIN drafts.delegations d ON d.actor = h.actor, unnest(ARRAY[h.actor, d.sponsor]) who
  WHERE got.v = val AND got.v <> got.was AND who IS NOT NULL;
$fn$;

-- Approving one's own work, where the policy allows it, takes owning the site. The server's login can't read that table.
CREATE OR REPLACE FUNCTION releases.owns(place text, who text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (SELECT FROM drafts.site_owners o WHERE o.site = place AND o.actor = who);
$fn$;
REVOKE ALL ON FUNCTION releases.owns FROM PUBLIC;

-- What a job given under People lets someone do at one destination of the site, or at each without `dest`. An editor sends copies
-- for approval, and a reviewer approves and publishes them. True if a right ended.
CREATE OR REPLACE FUNCTION releases.give_acts(place text, person text, jobs text[], dest text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  acts text[] := CASE WHEN 'owner' = ANY (jobs) THEN '{prepare,approve,publish}'::text[] ELSE CASE WHEN 'editor' = ANY (jobs) THEN '{prepare}'::text[] ELSE '{}' END || CASE WHEN 'reviewer' = ANY (jobs) THEN '{approve,publish}'::text[] ELSE '{}' END END;
  lost boolean;
BEGIN
  -- Only what they shouldn't have. A right that ends takes its approvals with it, so one that stays isn't touched.
  DELETE FROM releases.grants g WHERE g.site = place AND g.actor = person AND g.action <> ALL (acts) AND (dest IS NULL OR g.destination = dest);
  lost := FOUND;
  INSERT INTO releases.grants (site, destination, actor, action) SELECT d.site, d.id, person, a FROM releases.destinations d, unnest(acts) a WHERE d.site = place AND (dest IS NULL OR d.id = dest)
    ON CONFLICT (site, destination, actor, action) DO UPDATE SET expires_at = NULL WHERE grants.expires_at IS NOT NULL;
  RETURN lost;
END;
$fn$;
REVOKE ALL ON FUNCTION releases.give_acts FROM PUBLIC;
