-- What the admin keeps about each stage's Bridge. Safe to repeat. It creates what is absent and never alters a table.
DO $setup$ BEGIN
  PERFORM set_config('lock_timeout', '8s', true);
  PERFORM pg_advisory_xact_lock(hashtextextended('wiblet publishing setup', 0));
  CREATE SCHEMA IF NOT EXISTS bridges;
  -- Counts the policies sent to a stage, and never starts again, also not with a new pairing. A Bridge that has seen a higher number
  -- than this was told so by a later state of this database than the one that is here.
  CREATE TABLE IF NOT EXISTS bridges.policies (
    stage text PRIMARY KEY CHECK (stage IN ('dev', 'test', 'production')),
    number bigint NOT NULL CHECK (number >= 0),
    -- The highest one that this Bridge has said it keeps. One that remembers less was put back from an earlier copy.
    kept bigint NOT NULL DEFAULT 0 CHECK (kept BETWEEN 0 AND number)
  );
  CREATE OR REPLACE FUNCTION bridges.onward() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN IF new.stage <> old.stage OR new.number < old.number OR new.kept < old.kept THEN RAISE EXCEPTION 'this number only grows'; END IF; RETURN new; END;
  $fn$;
  CREATE OR REPLACE TRIGGER onward BEFORE UPDATE ON bridges.policies FOR EACH ROW EXECUTE FUNCTION bridges.onward();
END $setup$;
