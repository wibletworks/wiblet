-- Keeper only, after provider-stage.sql and provider-journal.sql. No Live grants.
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'wiblet_test' THEN RAISE EXCEPTION 'Expected Test'; END IF;
END $$;
CREATE TABLE notice_trial.forms_received (
  receipt uuid PRIMARY KEY REFERENCES notice_trial.decisions(receipt),
  ref uuid NOT NULL UNIQUE,
  kind text NOT NULL DEFAULT 'forms.received' CHECK(kind='forms.received'),
  installation uuid NOT NULL, site text NOT NULL, stage text NOT NULL CHECK(stage='test'),
  name uuid NOT NULL, epoch bigint NOT NULL CHECK(epoch>0),
  release text NOT NULL CHECK(length(release) BETWEEN 1 AND 128),
  expires bigint NOT NULL CHECK(expires>0),
  activation bigint NOT NULL CHECK(activation>0), policy bigint NOT NULL CHECK(policy>0),
  consumer text NOT NULL CHECK(consumer='3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01'),
  form text NOT NULL, definition text NOT NULL,
  CHECK ((form,definition) IN (
    ('enquiry','391a612efc5010dffbd6252ade9762e95afff98ecd84619f57e0334a69de4035'),
    ('question','7c50295989f0675db3cb700ff2c93383646b321441cb987ea94d44a4cb55a27e'))),
  form_revision bigint NOT NULL CHECK(form_revision>0),
  registry_generation bigint NOT NULL CHECK(registry_generation>0),
  entry bigint NOT NULL CHECK(entry>0), UNIQUE (name,consumer,entry),
  status text NOT NULL CHECK(status IN ('off','unavailable','queued')),
  job text UNIQUE REFERENCES job_trial.jobs(key),
  CHECK ((status='queued')=(job IS NOT NULL)),
  writer xid8 NOT NULL DEFAULT pg_current_xact_id(),
  recorded timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON notice_trial.forms_received FROM PUBLIC;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON notice_trial.forms_received
  FOR EACH ROW EXECUTE FUNCTION job_trial.guard();

-- Recheck at commit so partial admissions cannot survive a caught application error.
CREATE FUNCTION notice_trial.require_forms_receipt() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  saved notice_trial.forms_received%ROWTYPE;
  present boolean;
  area text;
BEGIN
  IF NOT EXISTS (
    SELECT FROM notice_trial.forms_received r
    JOIN live.attempts a USING(receipt)
    JOIN notice_trial.decisions d USING(receipt)
    JOIN notice_trial.journal j USING(receipt)
    JOIN notice_trial.policy p ON p.installation=r.installation AND p.site=r.site
        AND (p.stage,p.name,p.epoch,p.generation)=(r.stage,r.name,r.epoch,r.registry_generation)
    JOIN job_trial.binding b ON (b.stage,b.name,b.epoch)=(r.stage,r.name,r.epoch)
    JOIN live.bridge l ON (l.stage,l.name)=(b.stage,b.name)
    JOIN live.policy y ON y.number=r.policy
    WHERE r.receipt=NEW.receipt AND a.form=r.form AND a.act='forms.send'
      AND b.restored_from IS NULL AND y.open->r.form->>'to'='forms.send'
      AND floor(extract(epoch FROM clock_timestamp())*1000) BETWEEN y.wall AND least(y.wall+y.fresh*1000,r.expires-1)
      AND r.writer=pg_current_xact_id() AND r.xmin=r.writer::xid
      AND a.xmin=r.xmin AND d.xmin=r.xmin AND j.xmin=r.xmin
      AND d.status=r.status AND d.job IS NOT DISTINCT FROM r.job
      AND ((r.job IS NULL AND j.revision=0 AND j.state=r.status)
        OR (NOT a.rush AND p.external AND j.revision=1 AND j.state='waiting'
          AND d.decision#>>'{consumer,digest}'=r.consumer
          AND d.decision->>'generation'=p.generation::text
          AND EXISTS (SELECT FROM notice_trial.evidence e JOIN job_trial.jobs q ON q.key=e.job
            WHERE e.job=r.job AND e.receipt=r.receipt AND e.writer=r.writer
              AND e.xmin=r.xmin AND q.xmin=r.xmin AND q.state='waiting' AND q.revision=1
              AND e.proof->'decision'=d.decision
              AND e.proof#>>'{booking,form}'=r.form AND e.proof#>>'{booking,digest}'=r.definition
              AND e.proof#>>'{booking,release}'=r.release
              AND e.proof#>>'{booking,revision}'=r.form_revision::text
              AND (e.proof#>>'{booking,expires}')::bigint>floor(extract(epoch FROM clock_timestamp())*1000))))
  ) THEN RAISE EXCEPTION 'Incomplete Forms receipt'; END IF;
  SELECT * INTO STRICT saved FROM notice_trial.forms_received WHERE receipt=NEW.receipt;
  -- Same Keeper naming rule as the prepared plugin, no identifier from a request.
  area := 'p_test_' || left(encode(sha256(convert_to(saved.name::text || ':' || saved.consumer,'UTF8')),'hex'),40);
  EXECUTE format('SELECT EXISTS (SELECT FROM %I.enquiry WHERE _number=$1 AND form=$2
    AND _version=1 AND xmin=pg_current_xact_id()::xid
    AND (state=''new'' OR (state=''spam'' AND $3=''off'')))', area)
    INTO present USING saved.entry,saved.form,saved.status;
  IF present IS DISTINCT FROM true THEN RAISE EXCEPTION 'Missing Forms entry'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION notice_trial.require_forms_receipt() FROM PUBLIC;
-- This dedicated Test profile owns forms.send only. Other actions remain unchanged.
CREATE CONSTRAINT TRIGGER require_forms_receipt AFTER INSERT ON live.attempts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.act='forms.send')
  EXECUTE FUNCTION notice_trial.require_forms_receipt();
COMMIT;
