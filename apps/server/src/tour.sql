-- How far each person is with the first look round. One row a person, and nothing else about them: not when, and not where they went.
-- `mark` is a made-up value that changes with every press. By it a tab sees whether another one went on meanwhile.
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
      mark uuid NOT NULL DEFAULT gen_random_uuid(),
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
  SELECT json_build_object('state', t.state, 'step', t.step, 'mark', t.mark) FROM installation.tours t WHERE t.person = who;
$fn$;
-- Only what was pressed on what is stored now is taken: `after` is the mark that the tab last saw, or null if there was no row. So whatever
-- arrives late, or is sent again, never undoes what another tab did. Gives what is stored after it, whoever stored that.
CREATE OR REPLACE FUNCTION installation.keep_tour(who text, now_state text, now_step text, now_mark uuid, after uuid)
RETURNS json LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  UPDATE installation.tours t SET state = now_state, step = now_step, mark = now_mark WHERE t.person = who AND t.mark = after;
  INSERT INTO installation.tours (person, state, step, mark) SELECT u.id, now_state, now_step, now_mark FROM identity."user" u WHERE u.id = who AND after IS NULL
    ON CONFLICT (person) DO NOTHING;
  SELECT installation.read_tour(who);
$fn$;
REVOKE ALL ON FUNCTION installation.read_tour, installation.keep_tour FROM PUBLIC;
GRANT EXECUTE ON FUNCTION installation.read_tour, installation.keep_tour TO wiblet_identity;
