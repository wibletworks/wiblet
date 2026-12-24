-- What was sent to a stage, once management has it. Safe to repeat. It creates what is absent and never alters a table.
DO $setup$ BEGIN
  PERFORM set_config('lock_timeout', '8s', true);
  PERFORM pg_advisory_xact_lock(hashtextextended('wiblet publishing setup', 0));

  CREATE SCHEMA IF NOT EXISTS intake;
  CREATE TABLE IF NOT EXISTS intake.receipts (
    site text NOT NULL CHECK (site <> ''),
    stage text NOT NULL CHECK (stage IN ('dev', 'test', 'production')),
    id uuid NOT NULL,
    attempt text NOT NULL CHECK (attempt ~ '^[0-9a-f]{64}$'), -- the name of its file. Two only if a folder was lost and the same was sent again
    form text NOT NULL CHECK (form <> ''),
    received_at timestamptz NOT NULL,
    body text NOT NULL, -- the file, byte for byte. Kept as text, because jsonb refuses what a visitor may type
    taken_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (site, stage, id)
  );
  CREATE OR REPLACE FUNCTION intake.keep() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN RAISE EXCEPTION 'a receipt cannot change'; END;
  $fn$;
  CREATE OR REPLACE TRIGGER keep BEFORE UPDATE OR DELETE OR TRUNCATE ON intake.receipts FOR EACH STATEMENT EXECUTE FUNCTION intake.keep();
END $setup$;
