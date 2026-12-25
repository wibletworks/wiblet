-- The secrets of one stage, in its own database. Keeper runs this after live.sql, at each start. Safe to repeat. It creates what is absent and
-- never alters a table. A value is here only sealed, and the key that opens it isn't in any database.
DO $setup$ BEGIN
  PERFORM set_config('lock_timeout', '8s', true);

  -- Which connections are on, as the policy with this number has it. Another number there means that none is.
  CREATE TABLE IF NOT EXISTS live.connections (
    single boolean PRIMARY KEY DEFAULT true CHECK (single),
    number bigint NOT NULL CHECK (number > 0),
    connections jsonb NOT NULL
  );

  -- What an owner said yes to for one secret last. One that the server supplies goes by it. One that was typed is sealed for its own `need`.
  CREATE TABLE IF NOT EXISTS live.allowed (
    plugin text NOT NULL, name text NOT NULL,
    need jsonb NOT NULL, digest text NOT NULL,
    by text NOT NULL, by_name text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
    used_on date, -- the day, never the time
    PRIMARY KEY (plugin, name)
  );

  -- `now` is used. `next` is newer and waits for the service to agree, or was refused, and then the value is gone. `before` is only believed in
  -- what a service signs, for a while after a change.
  CREATE TABLE IF NOT EXISTS live.secrets (
    plugin text NOT NULL, name text NOT NULL, slot text NOT NULL CHECK (slot IN ('now', 'next', 'before')),
    typing uuid NOT NULL, -- the same on each stage that has the same value
    turn bigint NOT NULL, -- which change brought it
    need jsonb NOT NULL, digest text NOT NULL, -- what it was typed for. It opens for nothing else
    sealed text, sealed_for text NOT NULL, -- the fingerprint of the key it was sealed with
    shared boolean NOT NULL, -- typed as the one that Production uses
    state text NOT NULL CHECK (state IN ('works', 'refused', 'untried')),
    by text NOT NULL, by_name text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
    until timestamptz,
    PRIMARY KEY (plugin, name, slot),
    CHECK ((until IS NOT NULL) = (slot = 'before')), CHECK (sealed IS NOT NULL OR (slot = 'next' AND state = 'refused'))
  );

  -- The last change of each, also of one that is gone. The admin counts them, and an earlier one that turns up again is refused.
  CREATE TABLE IF NOT EXISTS live.secret_turns (plugin text NOT NULL, name text NOT NULL, turn bigint NOT NULL CHECK (turn > 0), PRIMARY KEY (plugin, name));

  -- Who did what. It only grows, and says nothing about a value.
  CREATE TABLE IF NOT EXISTS live.secret_record (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    plugin text NOT NULL, name text NOT NULL, what text NOT NULL,
    by text, by_name text -- none when nobody did it, as for what the server supplies
  );
  CREATE OR REPLACE FUNCTION live.keep_record() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN RAISE EXCEPTION 'this record only grows'; END; $fn$;
  CREATE OR REPLACE TRIGGER keep_record BEFORE UPDATE OR DELETE OR TRUNCATE ON live.secret_record FOR EACH STATEMENT EXECUTE FUNCTION live.keep_record();
END $setup$;
