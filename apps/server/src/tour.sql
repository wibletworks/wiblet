-- How far each person is with the first look round. One row a person, and nothing else about them: not when, and not where they went.
-- Run as the administrator after installation.sql, as one request. Safe to repeat, and it never alters a table.
SELECT set_config('lock_timeout', '8s', true);
SELECT pg_advisory_xact_lock(hashtextextended('wiblet persistence setup', 0));

DO $do$
BEGIN
  IF to_regclass('installation.tours') IS NULL THEN
    CREATE TABLE installation.tours (
      person text PRIMARY KEY CHECK (person <> ''),
      state text NOT NULL CHECK (state IN ('going', 'left', 'done')),
      step text CHECK (step IN ('home', 'content', 'media', 'changes', 'help')),
      CHECK (state <> 'going' OR step IS NOT NULL)
    );
    -- Whoever worked here before there was a tour knows the place, so nobody asks them. It is under Help for them too.
    INSERT INTO installation.tours (person, state) SELECT u.id, 'left' FROM identity."user" u;
  END IF;
END;
$do$;

-- One's own, and nobody else's: the server passes the person of the session. Null for someone who was never asked.
CREATE OR REPLACE FUNCTION installation.read_tour(who text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT json_build_object('state', t.state, 'step', t.step) FROM installation.tours t WHERE t.person = who;
$fn$;
CREATE OR REPLACE FUNCTION installation.keep_tour(who text, now_state text, now_step text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  INSERT INTO installation.tours (person, state, step) SELECT u.id, now_state, now_step FROM identity."user" u WHERE u.id = who
    ON CONFLICT (person) DO UPDATE SET state = excluded.state, step = excluded.step;
$fn$;
REVOKE ALL ON FUNCTION installation.read_tour, installation.keep_tour FROM PUBLIC;
GRANT EXECUTE ON FUNCTION installation.read_tour, installation.keep_tour TO wiblet_identity;
