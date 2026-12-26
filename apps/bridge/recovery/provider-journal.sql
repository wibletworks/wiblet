-- Add once after provider-stage.sql on a fresh disposable Test. Never reconstruct old events.
BEGIN;
LOCK TABLE notice_trial.decisions, job_trial.jobs IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF current_database()<>'wiblet_test' OR EXISTS(SELECT FROM notice_trial.decisions) THEN
    RAISE EXCEPTION 'Expected empty Test notice history';
  END IF;
END $$;
CREATE TABLE notice_trial.journal (
  receipt uuid REFERENCES notice_trial.decisions(receipt),
  revision bigint NOT NULL CHECK(revision>=0),
  state text NOT NULL CHECK(state IN ('off','unavailable','waiting','claimed','sending','done','unknown','stopped')),
  recorded timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(receipt,revision)
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON notice_trial.journal
  FOR EACH ROW EXECUTE FUNCTION job_trial.guard();

CREATE FUNCTION notice_trial.start_notice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.job IS NOT NULL AND NOT EXISTS(
    SELECT FROM job_trial.jobs j CROSS JOIN notice_trial.policy p
    WHERE j.key=NEW.job AND j.revision=1 AND j.state='waiting' AND j.kind='external'
      AND j.xmin=pg_current_xact_id()::xid AND p.external
      AND NEW.decision->'provider'=p.pins->'provider' AND NEW.decision->'consumer'=p.pins->'consumer'
      AND NEW.decision->>'generation'=p.generation::text AND NEW.decision->>'stage'=p.stage
      AND NEW.decision->>'site'=p.site AND NEW.decision#>>'{notice,purpose}'='submission.notice'
    FOR SHARE OF p
  ) THEN RAISE EXCEPTION 'Unbound provider job'; END IF;
  INSERT INTO notice_trial.journal(receipt,revision,state)
    VALUES(NEW.receipt,CASE WHEN NEW.job IS NULL THEN 0 ELSE 1 END,
      CASE WHEN NEW.job IS NULL THEN NEW.status ELSE 'waiting' END);
  RETURN NEW;
END $$;
CREATE TRIGGER start_notice AFTER INSERT ON notice_trial.decisions
  FOR EACH ROW EXECUTE FUNCTION notice_trial.start_notice();

-- Grant this table only to the held recorder. A generic queue writer cannot confirm a notice.
CREATE TABLE notice_trial.admissions (
  job text REFERENCES notice_trial.evidence(job), revision bigint NOT NULL,
  state text NOT NULL CHECK(state IN ('sending','done')),
  writer xid8 NOT NULL DEFAULT pg_current_xact_id(),
  PRIMARY KEY(job,revision)
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON notice_trial.admissions
  FOR EACH ROW EXECUTE FUNCTION job_trial.guard();

CREATE FUNCTION notice_trial.step_notice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d notice_trial.decisions%ROWTYPE;
BEGIN
  SELECT * INTO d FROM notice_trial.decisions WHERE job=NEW.key;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF NOT ((OLD.state='waiting' AND NEW.state='claimed') OR
          (OLD.state='claimed' AND NEW.state IN ('waiting','stopped','sending')) OR
          (OLD.state='sending' AND NEW.state IN ('done','unknown')))
    OR NOT EXISTS(SELECT FROM notice_trial.journal WHERE receipt=d.receipt
                  AND revision=OLD.revision AND state=OLD.state) THEN
    RAISE EXCEPTION 'Invalid notice transition';
  END IF;
  IF NEW.state IN ('sending','done') AND NOT EXISTS(
    SELECT FROM notice_trial.policy p JOIN job_trial.binding b USING(stage,name,epoch)
      JOIN live.bridge l USING(stage,name)
    WHERE b.restored_from IS NULL AND p.external AND d.decision->>'generation'=p.generation::text
      AND p.pins->'provider'=d.decision->'provider' AND p.pins->'consumer'=d.decision->'consumer'
      AND EXISTS(SELECT FROM notice_trial.evidence WHERE job=NEW.key AND receipt=d.receipt)
      AND EXISTS(SELECT FROM notice_trial.admissions x WHERE x.job=NEW.key AND x.state=NEW.state
        AND x.revision=NEW.revision AND x.writer=pg_current_xact_id() AND x.xmin=pg_current_xact_id()::xid)
      AND (NEW.state='done' OR (OLD.wall,OLD.up,OLD.boot)=(NEW.wall,NEW.up,NEW.boot))
      AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN OLD.wall AND OLD.wall+29999
    FOR SHARE OF p,b,l
  ) THEN RAISE EXCEPTION 'Expired notice authority'; END IF;
  INSERT INTO notice_trial.journal(receipt,revision,state) VALUES(d.receipt,NEW.revision,NEW.state);
  RETURN NEW;
END $$;
CREATE TRIGGER step_notice AFTER UPDATE ON job_trial.jobs
  FOR EACH ROW EXECUTE FUNCTION notice_trial.step_notice();
COMMIT;
