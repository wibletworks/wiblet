-- Separate rehearsal only. Provision one binding from trusted pairing state before any work.
BEGIN;
CREATE SCHEMA job_trial;
REVOKE ALL ON SCHEMA job_trial FROM PUBLIC;
CREATE DOMAIN job_trial.millis AS bigint CHECK (VALUE BETWEEN 0 AND 9007199254740991);
CREATE TABLE job_trial.binding (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  stage text NOT NULL CHECK (stage IN ('dev','test','production')),
  name uuid NOT NULL,
  epoch bigint NOT NULL CHECK (epoch BETWEEN 1 AND 9007199254740991),
  restored_from uuid CHECK (restored_from <> name)
);

CREATE TABLE job_trial.jobs (
  key text PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 128),
  kind text NOT NULL CHECK (kind IN ('external','local')),
  request text NOT NULL CHECK (octet_length(request) BETWEEN 1 AND 65536),
  scheduled job_trial.millis NOT NULL,
  revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  tries integer NOT NULL CHECK (tries BETWEEN 0 AND 10),
  state text NOT NULL CHECK (state IN ('waiting','claimed','sending','done','unknown','stopped')),
  due job_trial.millis,
  wall job_trial.millis, up job_trial.millis, boot text CHECK (length(boot) BETWEEN 1 AND 128),
  CHECK ((state = 'waiting') = (due IS NOT NULL)),
  CHECK (state <> 'waiting' OR tries < 10),
  CHECK (state <> 'sending' OR kind = 'external'),
  CHECK (state <> 'stopped' OR tries = 10),
  CHECK (CASE WHEN state IN ('claimed','sending') THEN
    tries > 0 AND wall IS NOT NULL AND up IS NOT NULL AND boot IS NOT NULL
    ELSE wall IS NULL AND up IS NULL AND boot IS NULL END)
);

CREATE TABLE job_trial.intents (
  key text REFERENCES job_trial.jobs(key),
  revision bigint NOT NULL,
  epoch bigint NOT NULL,
  policy bigint NOT NULL,
  PRIMARY KEY (key, revision)
);

CREATE FUNCTION job_trial.guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' OR TG_TABLE_NAME <> 'jobs' THEN
    RAISE EXCEPTION 'Immutable job record';
  END IF;
  IF (NEW.key, NEW.kind, NEW.request, NEW.scheduled) IS DISTINCT FROM
     (OLD.key, OLD.kind, OLD.request, OLD.scheduled)
     OR NEW.revision <> OLD.revision + 1 OR NEW.tries <> OLD.tries + (NEW.state = 'claimed')::integer THEN
    RAISE EXCEPTION 'Invalid job update';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON job_trial.jobs FOR EACH ROW EXECUTE FUNCTION job_trial.guard();
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON job_trial.intents FOR EACH ROW EXECUTE FUNCTION job_trial.guard();
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON job_trial.binding FOR EACH ROW EXECUTE FUNCTION job_trial.guard();
COMMIT;
