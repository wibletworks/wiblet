-- What this installation is, who claimed it and what was imported into it. Run as the administrator, after the draft and identity tables.
-- It creates what is absent and never alters a table. One request, so it applies completely or not at all.
CREATE SCHEMA IF NOT EXISTS installation;

-- One row. Its ID is also in the installation's private files, so neither can be used with another's.
CREATE TABLE IF NOT EXISTS installation.installation (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  id uuid NOT NULL,
  owner text CHECK (owner <> ''),
  claimed_at timestamptz,
  CHECK ((owner IS NULL) = (claimed_at IS NULL))
);
CREATE OR REPLACE FUNCTION installation.keep_installation() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.id = OLD.id AND OLD.owner IS NULL THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'an installation is claimed once';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_installation BEFORE UPDATE OR DELETE ON installation.installation
  FOR EACH ROW EXECUTE FUNCTION installation.keep_installation();
CREATE OR REPLACE TRIGGER keep_installations BEFORE TRUNCATE ON installation.installation
  FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_installation();

-- The one code that can claim it now: the SHA-256 of what a local command printed. A new one replaces it.
CREATE TABLE IF NOT EXISTS installation.claim_code (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  wrong int NOT NULL DEFAULT 0
);

-- The one site it has, put there whole by a local import. A local update puts a newer version of the same project in its place.
CREATE TABLE IF NOT EXISTS installation.sites (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  id text NOT NULL CHECK (id ~ '^[a-z][a-z0-9-]{0,62}$'),
  name text NOT NULL CHECK (name <> ''),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'), -- of everything that was imported
  schema jsonb NOT NULL CHECK (jsonb_typeof(schema) = 'object'),
  template text NOT NULL CHECK (template <> ''), -- one JavaScript module
  imported_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE OR REPLACE FUNCTION installation.keep_site() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'an imported site cannot be replaced or removed';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_site BEFORE DELETE OR TRUNCATE ON installation.sites
  FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_site();
-- Every version that was ever here, in order. A page that is still open can ask for the template it was opened with.
CREATE TABLE IF NOT EXISTS installation.site_versions (
  n bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  digest text NOT NULL,
  name text NOT NULL,
  schema jsonb NOT NULL,
  template text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE OR REPLACE FUNCTION installation.keep_site_versions() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'the versions a site had cannot change';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_site_versions BEFORE UPDATE OR DELETE OR TRUNCATE ON installation.site_versions
  FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_site_versions();
-- An import from before versions were kept.
INSERT INTO installation.site_versions (digest, name, schema, template, at)
  SELECT digest, name, schema, template, imported_at FROM installation.sites WHERE NOT EXISTS (SELECT FROM installation.site_versions);
CREATE OR REPLACE FUNCTION installation.change_site() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id <> OLD.id OR NEW.imported_at <> OLD.imported_at OR NEW.digest = OLD.digest) THEN
    RAISE EXCEPTION 'an imported site cannot be replaced by another, or changed under the same digest';
  END IF;
  INSERT INTO installation.site_versions (digest, name, schema, template) VALUES (NEW.digest, NEW.name, NEW.schema, NEW.template);
  RETURN NEW;
END;
$fn$;
CREATE OR REPLACE TRIGGER change_site BEFORE INSERT OR UPDATE ON installation.sites
  FOR EACH ROW EXECUTE FUNCTION installation.change_site();
-- What an installer will record. There isn't one yet, so nothing in Wiblet writes here.
CREATE TABLE IF NOT EXISTS installation.plugins (
  id text PRIMARY KEY CHECK (id <> ''),
  name text NOT NULL CHECK (name <> ''),
  version text NOT NULL CHECK (version <> '')
);

-- These run with their owner's rights, so the server's own logins can't read the hash, issue a code or
-- name an owner without one.
CREATE OR REPLACE FUNCTION installation.claimed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT owner IS NOT NULL FROM installation.installation;
$fn$;
-- Gives 'ok', 'code' or 'closed'. Two claims take turns here until their transactions end. A wrong code counts,
-- so commit that answer. Wrong, old and never issued are one answer.
CREATE OR REPLACE FUNCTION installation.try_claim(proof text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  held record;
  code record;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
    RAISE EXCEPTION 'claiming requires READ COMMITTED'; -- an old snapshot can miss the claim it waited for
  END IF;
  SELECT i.owner INTO STRICT held FROM installation.installation i FOR UPDATE;
  IF held.owner IS NOT NULL THEN RETURN 'closed'; END IF;
  SELECT c.* INTO code FROM installation.claim_code c FOR UPDATE;
  IF NOT FOUND OR code.expires_at <= clock_timestamp() OR code.wrong >= 5 THEN RETURN 'code'; END IF;
  IF code.hash IS DISTINCT FROM proof THEN
    UPDATE installation.claim_code SET wrong = wrong + 1;
    RETURN 'code';
  END IF;
  RETURN 'ok';
END;
$fn$;
-- Names the owner and spends the code. Asks again, so it can't be used by itself.
CREATE OR REPLACE FUNCTION installation.finish_claim(proof text, who text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF installation.try_claim(proof) <> 'ok' OR NOT EXISTS (SELECT FROM identity."user" u WHERE u.id = who) THEN
    RAISE EXCEPTION 'this claim cannot be finished';
  END IF;
  UPDATE installation.installation SET owner = who, claimed_at = clock_timestamp();
  DELETE FROM installation.claim_code;
END;
$fn$;
-- Whether someone is an owner here: whoever claimed it, and whoever owns its site.
CREATE OR REPLACE FUNCTION installation.owned_by(who text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT EXISTS (SELECT FROM installation.installation i WHERE i.owner = who) OR EXISTS (SELECT FROM installation.sites s JOIN drafts.site_owners o ON o.site = s.id WHERE o.actor = who);
$fn$;
-- What is here. Everyone signed in needs the site's name and its code. Its fields are drafts.read_schema's to give, to each
-- person their own. Only an owner gets the counts and the plugins.
CREATE OR REPLACE FUNCTION installation.inventory(who text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_strip_nulls(json_build_object('owner', installation.owned_by(who),
    'collections', CASE WHEN installation.owned_by(who) THEN (SELECT coalesce(json_agg(json_build_object('id', c.id, 'label', n.definition ->> 'label', 'plural', n.definition ->> 'plural',
        'away', CASE WHEN n.definition ? 'putAway' THEN true END, 'entries', (SELECT count(*) FROM drafts.entry_collections e WHERE e.site = c.site AND e.collection = c.id)) ORDER BY c.owner, lower(n.definition ->> 'label'), c.id), '[]')
      FROM drafts.collections c CROSS JOIN LATERAL drafts.newest(c.site, c.id) n WHERE c.site = s.id -- There is always one of each of these.
        AND NOT EXISTS (SELECT FROM drafts.site_parts p WHERE p.site = c.site AND p.collection = c.id AND p.part IN ('details', 'design'))) END,
    'plugins', CASE WHEN installation.owned_by(who) THEN (SELECT coalesce(json_agg(json_build_object('id', p.id, 'name', p.name, 'version', p.version) ORDER BY p.name, p.id), '[]') FROM installation.plugins p) END))::jsonb
    || jsonb_build_object('site', CASE WHEN s.id IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object('id', s.id, 'name', s.name, 'digest', s.digest, 'draws', s.schema::jsonb #> '{parts,collections}', 'none', s.schema::jsonb -> 'none')) END)
  FROM installation.installation i LEFT JOIN installation.sites s ON true;
$fn$;
-- What its code asks for of collections that an owner makes, or null.
CREATE OR REPLACE FUNCTION installation.asks()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$ SELECT schema::jsonb #> '{parts,collections}' FROM installation.sites; $fn$;
-- Which version of it is here now: {id, digest}, or null. Asked with every request about publishing, so it reads one row.
CREATE OR REPLACE FUNCTION installation.version()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT jsonb_build_object('id', id, 'digest', digest) FROM installation.sites;
$fn$;
CREATE OR REPLACE FUNCTION installation.site()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT id FROM installation.sites;
$fn$;
-- Who signed in and out, for an owner. Null for anyone else.
CREATE OR REPLACE FUNCTION installation.read_sign_ins(who text, before bigint)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE WHEN installation.owned_by(who) THEN drafts.sign_in_page(before) END;
$fn$;
-- The site's own code. Asked for by its digest, so an open page never mixes two. An earlier version stays there for a page that is still open.
CREATE OR REPLACE FUNCTION installation.template(sum text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT template FROM installation.site_versions WHERE digest = sum LIMIT 1;
$fn$;
-- The fields the project brought, which its page design was built for. For the server itself. A person's own are in read_schema.
CREATE OR REPLACE FUNCTION installation.imported_schema(sum text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT schema FROM installation.site_versions WHERE digest = sum LIMIT 1;
$fn$;
REVOKE ALL ON FUNCTION installation.version, installation.asks, installation.owned_by, installation.imported_schema, installation.claimed, installation.try_claim, installation.finish_claim, installation.inventory, installation.site, installation.template, installation.read_sign_ins FROM PUBLIC;
GRANT USAGE ON SCHEMA installation TO wiblet_identity, wiblet_drafts;
GRANT EXECUTE ON FUNCTION installation.version, installation.asks, installation.imported_schema, installation.inventory, installation.site, installation.template, installation.read_sign_ins TO wiblet_drafts;
GRANT EXECUTE ON FUNCTION installation.claimed, installation.try_claim, installation.finish_claim TO wiblet_identity;
