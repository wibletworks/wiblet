-- Dedicated single-stage database. Provision separately from the writer.
CREATE SCHEMA plugin_off;
REVOKE ALL ON SCHEMA plugin_off FROM PUBLIC;
CREATE TABLE plugin_off.stage (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  db_name name NOT NULL DEFAULT current_database(),
  site text NOT NULL, stage text NOT NULL CHECK (stage IN ('dev','test','production')),
  database_id uuid NOT NULL, epoch bigint NOT NULL CHECK (epoch > 0),
  generation bigint NOT NULL CHECK (generation >= 0),
  owner_id text NOT NULL, owner_spki bytea NOT NULL, active boolean NOT NULL,
  source_pins jsonb NOT NULL CHECK (jsonb_typeof(source_pins) = 'object')
);
CREATE TABLE plugin_off.job (
  job text PRIMARY KEY, request text NOT NULL CHECK (request ~ '^[a-f0-9]{64}$'),
  generation bigint NOT NULL, epoch bigint NOT NULL, owner_id text NOT NULL,
  issued bigint NOT NULL, expires bigint NOT NULL CHECK (expires > issued AND expires - issued <= 900),
  state text NOT NULL CHECK (state IN ('pending-owner','spent','cancelled'))
);
CREATE UNIQUE INDEX one_current_job ON plugin_off.job ((true)) WHERE state = 'pending-owner';
CREATE TABLE plugin_off.receipt (
  job text PRIMARY KEY REFERENCES plugin_off.job,
  request text NOT NULL, proof text NOT NULL,
  generation bigint UNIQUE NOT NULL, packages int NOT NULL CHECK (packages BETWEEN 1 AND 32)
);
CREATE TABLE plugin_off.package (
  job text NOT NULL REFERENCES plugin_off.receipt DEFERRABLE INITIALLY DEFERRED,
  record jsonb NOT NULL CHECK (record->>'state' IS NOT DISTINCT FROM 'off'),
  files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'object' AND octet_length(files::text) <= 6500000),
  id text GENERATED ALWAYS AS (record->>'id') STORED,
  version text GENERATED ALWAYS AS (record->>'version') STORED,
  PRIMARY KEY (id,version)
);
