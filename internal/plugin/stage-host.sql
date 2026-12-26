-- Keeper only, disposable private Test. Provision the first stamp explicitly.
DO $guard$
BEGIN
  IF current_database() <> 'wiblet_test' OR
     (SELECT count(*) FROM live.bridge WHERE stage='test') <> 1 THEN
    RAISE EXCEPTION 'Test identity required';
  END IF;
END $guard$;

CREATE SCHEMA package_trial;
REVOKE ALL ON SCHEMA package_trial FROM PUBLIC;
CREATE TABLE package_trial.head (
  plugin text PRIMARY KEY,
  revision bigint NOT NULL CHECK (revision >= 0),
  stamp jsonb NOT NULL CHECK (stamp->'scope'->>'stage' = 'test'
    AND stamp->'scope'->>'id' = plugin AND (stamp->>'revision')::bigint = revision),
  witness jsonb,
  CHECK ((stamp->'active' = 'null'::jsonb) = (witness IS NULL))
);
CREATE TABLE package_trial.changes (
  plugin text REFERENCES package_trial.head,
  revision bigint CHECK (revision > 0),
  turn jsonb NOT NULL,
  visitor uuid UNIQUE,
  PRIMARY KEY (plugin,revision)
);
REVOKE ALL ON ALL TABLES IN SCHEMA package_trial FROM PUBLIC;
