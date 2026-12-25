-- Disposable rehearsal after live.sql and jobs.sql. No installation in Keeper.
BEGIN;
CREATE SCHEMA notice_trial;
REVOKE ALL ON SCHEMA notice_trial FROM PUBLIC;

CREATE TABLE notice_trial.policy (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  site text NOT NULL CHECK (site ~ '^[A-Za-z0-9_-]{1,128}$'),
  generation bigint NOT NULL CHECK (generation BETWEEN 1 AND 9007199254740991),
  external boolean NOT NULL DEFAULT false
);

CREATE FUNCTION notice_trial.advance_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.site <> OLD.site OR NEW.generation <= OLD.generation THEN
    RAISE EXCEPTION 'Notice policy must advance on the same site';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER advance BEFORE UPDATE OR DELETE ON notice_trial.policy
  FOR EACH ROW EXECUTE FUNCTION notice_trial.advance_policy();

-- No dependency on visitor answers or the lifetime of an enquiry.
CREATE TABLE notice_trial.decisions (
  receipt uuid PRIMARY KEY REFERENCES live.attempts(receipt) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('off','unavailable','queued')),
  job text UNIQUE REFERENCES job_trial.jobs(key),
  decision jsonb NOT NULL,
  CHECK ((status = 'queued') = (job IS NOT NULL)),
  CHECK (jsonb_typeof(decision) = 'object' AND
         (decision->>'event' = receipt::text AND decision->>'status' = status) IS TRUE),
  CHECK (job IS NULL OR (decision->>'job' = job) IS TRUE)
);
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON notice_trial.decisions
  FOR EACH ROW EXECUTE FUNCTION job_trial.guard();
COMMIT;
