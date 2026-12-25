-- What the Bridge itself keeps, in one stage's own database. Keeper runs this at each start, as the server's administrator. Safe to
-- repeat. It creates what is absent and never alters a table.
DO $setup$ BEGIN
  PERFORM set_config('lock_timeout', '8s', true);
  CREATE SCHEMA IF NOT EXISTS live;

  -- Which database this is. The stage's private folder and the admin know the name too, so an empty or an older one in its place is noticed.
  CREATE TABLE IF NOT EXISTS live.bridge (
    single boolean PRIMARY KEY DEFAULT true CHECK (single),
    name uuid NOT NULL,
    stage text NOT NULL CHECK (stage IN ('dev', 'test', 'production')),
    made_at timestamptz NOT NULL DEFAULT clock_timestamp()
  );

  -- What visitors may do now. One row, which only ever gets a higher number.
  CREATE TABLE IF NOT EXISTS live.policy (
    single boolean PRIMARY KEY DEFAULT true CHECK (single),
    number bigint NOT NULL CHECK (number > 0),
    fresh integer NOT NULL CHECK (fresh BETWEEN 1 AND 300), -- so many seconds from the moment below
    wall bigint NOT NULL, up bigint NOT NULL, boot text NOT NULL, -- that moment, by this computer's two clocks, in milliseconds. src/clock.ts
    open jsonb NOT NULL
  );
END $setup$;
