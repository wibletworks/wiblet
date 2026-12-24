-- What this installation is and who claimed it. Run as the administrator, after the draft and identity tables.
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
REVOKE ALL ON FUNCTION installation.claimed, installation.try_claim, installation.finish_claim FROM PUBLIC;
GRANT USAGE ON SCHEMA installation TO wiblet_identity;
GRANT EXECUTE ON FUNCTION installation.claimed, installation.try_claim, installation.finish_claim TO wiblet_identity;
