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
