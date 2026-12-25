-- Install once as the isolated stage schema owner. No runtime login is provisioned here.
CREATE SCHEMA form_policy_trial;
REVOKE ALL ON SCHEMA form_policy_trial FROM PUBLIC;

CREATE TABLE form_policy_trial.catalogue (
  plugin text NOT NULL, generation bigint NOT NULL CHECK (generation BETWEEN 1 AND 9007199254740991),
  site text NOT NULL, stage text NOT NULL CHECK (stage IN ('dev','test','production')),
  database_id uuid NOT NULL, epoch bigint NOT NULL CHECK (epoch > 0),
  package text NOT NULL CHECK (package ~ '^[0-9a-f]{64}$'),
  candidate text NOT NULL CHECK (candidate ~ '^sha256:[0-9a-f]{64}$'),
  binding text NOT NULL CHECK (binding ~ '^[0-9a-f]{64}$'),
  definitions jsonb NOT NULL CHECK (jsonb_typeof(definitions)='array' AND jsonb_array_length(definitions)<=128),
  PRIMARY KEY (plugin,generation)
);

CREATE TABLE form_policy_trial.history (
  plugin text NOT NULL, generation bigint NOT NULL, form text NOT NULL CHECK (form ~ '^[a-z][a-z0-9-]{0,60}$'),
  revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'), retired boolean NOT NULL,
  fields text[] NOT NULL CHECK (cardinality(fields)<=50), alerts boolean NOT NULL DEFAULT false,
  route_generation bigint NOT NULL CHECK (route_generation BETWEEN 0 AND 9007199254740991),
  approval text CHECK (approval ~ '^[0-9a-f]{64}$'), actor uuid,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (plugin,form,revision),
  FOREIGN KEY (plugin,generation) REFERENCES form_policy_trial.catalogue,
  CHECK (NOT retired OR (NOT alerts AND cardinality(fields)=0)),
  CHECK (alerts=(approval IS NOT NULL) AND (NOT alerts OR (route_generation>0 AND actor IS NOT NULL)))
);

CREATE TABLE form_policy_trial.receipts (
  receipt uuid PRIMARY KEY REFERENCES plugin_ops.journal(receipt),
  plugin text NOT NULL, form text NOT NULL, revision bigint NOT NULL,
  status text NOT NULL CHECK (status IN ('off','unavailable','queued')),
  job text UNIQUE, CHECK ((status='queued')=(job IS NOT NULL)),
  FOREIGN KEY (plugin,form,revision) REFERENCES form_policy_trial.history
);
REVOKE ALL ON ALL TABLES IN SCHEMA form_policy_trial FROM PUBLIC;

-- The writer gets SELECT and INSERT only. Serialise even accidental concurrent inserts.
CREATE FUNCTION form_policy_trial.check_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior form_policy_trial.history%ROWTYPE;
BEGIN
  PERFORM 1 FROM plugin_ops.current_release r WHERE r.plugin=NEW.plugin
    AND r.generation=NEW.generation AND r.enabled FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inactive release'; END IF;
  SELECT * INTO prior FROM form_policy_trial.history h WHERE h.plugin=NEW.plugin AND h.form=NEW.form
    ORDER BY revision DESC LIMIT 1;
  IF NEW.revision<>COALESCE(prior.revision,0)+1 OR NEW.generation<prior.generation
    OR NEW.route_generation<prior.route_generation
    OR (NEW.alerts AND NEW.route_generation<=COALESCE(prior.route_generation,0)) THEN
    RAISE EXCEPTION 'Stale form policy';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION form_policy_trial.check_revision() FROM PUBLIC;
CREATE TRIGGER ordered BEFORE INSERT ON form_policy_trial.history
  FOR EACH ROW EXECUTE FUNCTION form_policy_trial.check_revision();
