-- A way back in for someone who lost their authenticator, only where every sign-in needs one. Run as the administrator after
-- people.sql, as one transaction. Safe to repeat. By itself it changes nobody's sign-in and gives no right.
-- **Only the administrator can begin.** That is whoever runs the installation, at its terminal. No login of the server may
-- call begin_recovery, so no owner, agent, page or request can begin or approve one.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

-- Each code that was made, for good. Only its SHA-256 is here. It is for one person of this installation, in place of the
-- one authenticator they had then.
CREATE TABLE IF NOT EXISTS installation.authenticator_recoveries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hash text NOT NULL UNIQUE CHECK (hash ~ '^[0-9a-f]{64}$'),
  installation uuid NOT NULL,
  person text NOT NULL CHECK (person <> ''),
  replaces text NOT NULL CHECK (replaces ~ '^[0-9a-f]{64}$'), -- the SHA-256 of that sealed authenticator
  made_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '15 minutes' CHECK (isfinite(expires_at)),
  wrong int NOT NULL DEFAULT 0 CHECK (wrong BETWEEN 0 AND 5),
  ended_at timestamptz,
  outcome text CHECK (outcome IN ('used', 'replaced', 'wrong')),
  CHECK ((ended_at IS NULL) = (outcome IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_recovery ON installation.authenticator_recoveries (person) WHERE ended_at IS NULL;
CREATE OR REPLACE FUNCTION installation.keep_recovery() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.ended_at IS NULL AND NEW.wrong >= OLD.wrong AND to_jsonb(NEW) - '{wrong,ended_at,outcome}'::text[] = to_jsonb(OLD) - '{wrong,ended_at,outcome}'::text[] THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'a recovery is kept, and ends once';
END;
$fn$;
CREATE OR REPLACE TRIGGER keep_recovery BEFORE UPDATE OR DELETE ON installation.authenticator_recoveries FOR EACH ROW EXECUTE FUNCTION installation.keep_recovery();
CREATE OR REPLACE TRIGGER keep_recoveries BEFORE TRUNCATE ON installation.authenticator_recoveries FOR EACH STATEMENT EXECUTE FUNCTION installation.keep_recovery();

-- The SHA-256 of the authenticator someone has now, if they can use one here: strict sign-in is on, and they have access, a
-- password and a whole record. Null for anyone else. With `hold`, their sign-ins wait until this transaction ends.
CREATE OR REPLACE FUNCTION installation.authenticator_now(them text, hold boolean DEFAULT false)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  kept text;
BEGIN
  IF to_regclass('identity.wiblet_strict_sessions') IS NULL OR to_regclass('identity.wiblet_authenticator') IS NULL THEN RETURN NULL; END IF;
  IF hold THEN PERFORM 1 FROM identity.wiblet_authenticator a WHERE a.actor = them FOR UPDATE; END IF;
  SELECT encode(sha256(convert_to(a.sealed, 'UTF8')), 'hex') INTO kept FROM identity.wiblet_authenticator a
    JOIN identity."user" u ON u.id = a.actor AND u.wiblet_totp
    JOIN identity.account p ON p."userId" = u.id AND p."providerId" = 'credential' AND p.password <> ''
    JOIN identity.wiblet_strict_sessions m ON m.singleton
    WHERE a.actor = them AND a.sealed <> '' AND NOT EXISTS (SELECT FROM drafts.delegations d WHERE d.actor = them)
      AND (installation.claimed_by(them) OR EXISTS (SELECT FROM installation.sites s WHERE installation.has_access(s.id, them)));
  RETURN kept;
END;
$fn$;

-- Who a code would be for, so that the operator can compare before making one. Null when there is nothing to recover.
CREATE OR REPLACE FUNCTION installation.who_recovers(mail text)
RETURNS json LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object('name', u.name, 'email', u.email) FROM identity."user" u WHERE lower(u.email) = lower(mail) AND installation.authenticator_now(u.id) IS NOT NULL;
$fn$;
-- Makes one, in place of any that is open. It changes nothing about how they sign in. When it ends, or null.
CREATE OR REPLACE FUNCTION installation.begin_recovery(mail text, proof text)
RETURNS timestamptz LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
DECLARE
  known record;
  now_has text;
  until timestamptz;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN RAISE EXCEPTION 'recovery requires READ COMMITTED'; END IF;
  PERFORM installation.people_turn();
  SELECT u.id, u.name INTO known FROM identity."user" u WHERE lower(u.email) = lower(mail);
  now_has := installation.authenticator_now(known.id);
  IF now_has IS NULL THEN RETURN NULL; END IF;
  UPDATE installation.authenticator_recoveries r SET ended_at = clock_timestamp(), outcome = 'replaced' WHERE r.person = known.id AND r.ended_at IS NULL;
  INSERT INTO installation.authenticator_recoveries (hash, installation, person, replaces) SELECT proof, i.id, known.id, now_has FROM installation.installation i RETURNING expires_at INTO STRICT until;
  INSERT INTO drafts.access_events (site, actor, what, about, named) SELECT s.id, 'operator', 'recovery-made', known.id, known.name FROM installation.sites s;
  RETURN until;
END;
$fn$;

-- The code this is the hash of, unless it was used, spoiled or replaced, is too old, or is another installation's.
CREATE OR REPLACE FUNCTION installation.open_recovery(proof text)
RETURNS SETOF installation.authenticator_recoveries LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT r.* FROM installation.authenticator_recoveries r JOIN installation.installation i ON i.id = r.installation
    WHERE r.hash = proof AND r.ended_at IS NULL AND r.expires_at > clock_timestamp() AND r.wrong < 5;
$fn$;
-- Whose it is, if they still have the access and the authenticator it was made for, or null. Nobody else can use, spoil or replace it until this transaction ends. A code that doesn't work takes
-- no turn and names nobody, so whoever guesses holds up nobody.
CREATE OR REPLACE FUNCTION installation.hold_recovery(proof text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
DECLARE
  held installation.authenticator_recoveries;
BEGIN
  IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN RAISE EXCEPTION 'recovery requires READ COMMITTED'; END IF;
  IF NOT EXISTS (SELECT FROM installation.open_recovery(proof)) THEN RETURN NULL; END IF;
  PERFORM installation.people_turn();
  SELECT * INTO held FROM installation.open_recovery(proof); -- again, after whoever had the turn
  IF NOT FOUND OR held.replaces IS DISTINCT FROM installation.authenticator_now(held.person, true) THEN RETURN NULL; END IF;
  RETURN held.person;
END;
$fn$;
-- A wrong password, address or first code by someone who has the right recovery code. The fifth ends it. Commit it.
CREATE OR REPLACE FUNCTION installation.miss_recovery(proof text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF installation.hold_recovery(proof) IS NULL THEN RETURN; END IF;
  UPDATE installation.authenticator_recoveries r SET wrong = r.wrong + 1, ended_at = CASE WHEN r.wrong = 4 THEN clock_timestamp() END, outcome = CASE WHEN r.wrong = 4 THEN 'wrong' END WHERE r.hash = proof;
END;
$fn$;
-- Spends it. Call it before replacing the authenticator, in the same transaction: it asks again. As after a new way in from an
-- owner, their sessions, open links and the keys bound to them as an owner end.
CREATE OR REPLACE FUNCTION installation.finish_recovery(proof text, them text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '8s' AS $fn$
BEGIN
  IF installation.hold_recovery(proof) IS DISTINCT FROM them OR them IS NULL THEN RAISE EXCEPTION 'this recovery cannot be finished'; END IF;
  PERFORM set_config('wiblet.ending', 'operator', true); -- for the record of it, in activity.sql
  DELETE FROM identity.session s WHERE s."userId" = them;
  PERFORM installation.end_links(them);
  PERFORM drafts.end_owner_keys(s.id, them, them) FROM installation.sites s;
  UPDATE installation.authenticator_recoveries r SET ended_at = clock_timestamp(), outcome = 'used' WHERE r.hash = proof;
  INSERT INTO drafts.access_events (site, actor, what, about, named) SELECT s.id, them, 'recovered', them, u.name FROM installation.sites s, identity."user" u WHERE u.id = them;
END;
$fn$;

REVOKE ALL ON FUNCTION installation.authenticator_now, installation.who_recovers, installation.begin_recovery, installation.open_recovery, installation.hold_recovery, installation.miss_recovery, installation.finish_recovery FROM PUBLIC;
GRANT EXECUTE ON FUNCTION installation.hold_recovery, installation.miss_recovery, installation.finish_recovery TO wiblet_identity;
