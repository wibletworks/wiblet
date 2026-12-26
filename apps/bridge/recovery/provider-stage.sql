-- Test rehearsal after live.sql and jobs.sql. Alternative to the standalone notice_trial fixture.
BEGIN;
CREATE SCHEMA notice_trial;
REVOKE ALL ON SCHEMA notice_trial FROM PUBLIC;
CREATE TABLE notice_trial.policy (
  single boolean PRIMARY KEY DEFAULT true CHECK(single),
  installation uuid NOT NULL, site text NOT NULL, stage text NOT NULL CHECK(stage='test'),
  name uuid NOT NULL, epoch bigint NOT NULL CHECK(epoch>0),
  generation bigint NOT NULL DEFAULT 1 CHECK(generation BETWEEN 1 AND 9007199254740991),
  profile text CHECK(profile ~ '^[0-9a-f]{64}$'), pins jsonb,
  external boolean NOT NULL DEFAULT false,
  CHECK ((profile IS NULL)=(pins IS NULL) AND (profile IS NOT NULL OR NOT external))
);
CREATE FUNCTION notice_trial.advance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.generation <> OLD.generation+1 OR
    (NEW.installation,NEW.site,NEW.stage,NEW.name,NEW.epoch) IS DISTINCT FROM
    (OLD.installation,OLD.site,OLD.stage,OLD.name,OLD.epoch) THEN
    RAISE EXCEPTION 'Invalid provider transition';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER advance BEFORE UPDATE OR DELETE ON notice_trial.policy
  FOR EACH ROW EXECUTE FUNCTION notice_trial.advance();
CREATE TABLE notice_trial.audit (
  ordinal bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text NOT NULL, creator text NOT NULL, action text NOT NULL,
  before_generation bigint NOT NULL, after_generation bigint NOT NULL,
  recorded timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE notice_trial.decisions (
  receipt uuid PRIMARY KEY REFERENCES live.attempts(receipt) ON DELETE RESTRICT,
  status text NOT NULL CHECK(status IN ('off','unavailable','queued')),
  job text UNIQUE REFERENCES job_trial.jobs(key), decision jsonb NOT NULL,
  CHECK ((status='queued')=(job IS NOT NULL)),
  CHECK ((decision->>'event'=receipt::text AND decision->>'status'=status) IS TRUE),
  CHECK (job IS NULL OR (decision->>'job'=job) IS TRUE)
);
CREATE TABLE notice_trial.evidence (
  job text PRIMARY KEY REFERENCES notice_trial.decisions(job),
  receipt uuid UNIQUE NOT NULL REFERENCES notice_trial.decisions(receipt),
  proof jsonb NOT NULL, writer xid8 NOT NULL DEFAULT pg_current_xact_id()
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON notice_trial.audit
  FOR EACH ROW EXECUTE FUNCTION job_trial.guard();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON notice_trial.decisions
  FOR EACH ROW EXECUTE FUNCTION job_trial.guard();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON notice_trial.evidence
  FOR EACH ROW EXECUTE FUNCTION job_trial.guard();
COMMIT;
