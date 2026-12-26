-- Companion state for the isolated PostgreSQL exercise. Never installed by Live or Keeper.
CREATE SCHEMA plugin_ops;
REVOKE ALL ON SCHEMA plugin_ops FROM PUBLIC;
CREATE TABLE plugin_ops.current_release (
  plugin text PRIMARY KEY, site text NOT NULL, stage text NOT NULL, database_id uuid NOT NULL,
  generation bigint NOT NULL CHECK (generation > 0), candidate text NOT NULL,
  package text NOT NULL, schema_digest text NOT NULL, layout text NOT NULL,
  binding text NOT NULL, high_water bigint NOT NULL DEFAULT 0, enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE plugin_ops.grants (
  plugin text REFERENCES plugin_ops.current_release, generation bigint NOT NULL,
  authority text NOT NULL, expires timestamptz NOT NULL, enabled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (plugin, generation, authority)
);
CREATE TABLE plugin_ops.records (
  plugin text REFERENCES plugin_ops.current_release, target text NOT NULL, number bigint NOT NULL,
  ref uuid NOT NULL UNIQUE, digest text NOT NULL, operation text NOT NULL, initial text NOT NULL,
  comparison text NOT NULL, created bigint NOT NULL,
  PRIMARY KEY (plugin, target, number)
);
CREATE TABLE plugin_ops.attempts (
  plugin text REFERENCES plugin_ops.current_release, token text NOT NULL,
  proof text NOT NULL, issued bigint NOT NULL, receipt uuid UNIQUE NOT NULL,
  result text NOT NULL CHECK (result IN ('added','changed')),
  PRIMARY KEY (plugin, token)
);
CREATE INDEX attempts_expiry ON plugin_ops.attempts (plugin, issued);

-- Operation audit, not the recovery journal of before/after images. A referenced
-- Bridge attempt cannot expire independently of its original admission decision.
CREATE TABLE plugin_ops.journal (
  receipt uuid PRIMARY KEY, visitor_receipt uuid REFERENCES live.attempts(receipt) ON DELETE RESTRICT,
  writer xid8 NOT NULL DEFAULT pg_current_xact_id(), at timestamptz NOT NULL DEFAULT clock_timestamp(),
  plugin text NOT NULL REFERENCES plugin_ops.current_release, binding text NOT NULL,
  generation bigint NOT NULL CHECK (generation>0), candidate text NOT NULL, authority text NOT NULL,
  actor text NOT NULL, operation text NOT NULL, ref uuid NOT NULL, previous_version bigint,
  notice text NOT NULL CHECK (notice IN ('off','unavailable','queued')),
  job text UNIQUE, notice_generation bigint,
  CHECK (visitor_receipt IS NULL OR visitor_receipt=receipt),
  CHECK (notice='off' OR visitor_receipt IS NOT NULL),
  CHECK ((notice='queued')=(job IS NOT NULL) AND (notice='queued')=(notice_generation IS NOT NULL))
);
