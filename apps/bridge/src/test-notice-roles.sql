-- Run once by Keeper in the paired Test transaction after the receipt migrations.
-- No grants to Live, the visitor writer or the package acquisition accounts.
GRANT USAGE ON SCHEMA plugin_off,live,job_trial,notice_trial TO notice_settings,notice_recorder;
GRANT EXECUTE ON FUNCTION plugin_off.target TO notice_settings,notice_recorder;
GRANT USAGE ON SCHEMA plugin_ops,form_receipts TO notice_recorder;
GRANT SELECT ON notice_trial.policy TO notice_settings,notice_recorder;
GRANT SELECT(stage,name),UPDATE(single) ON live.bridge TO notice_settings,notice_recorder;
GRANT SELECT(stage,name,epoch,restored_from),UPDATE(single) ON job_trial.binding TO notice_settings,notice_recorder;
GRANT UPDATE(generation,external,profile,pins) ON notice_trial.policy TO notice_settings;
GRANT INSERT(actor,creator,action,before_generation,after_generation),SELECT(ordinal)
  ON notice_trial.audit TO notice_settings;

GRANT SELECT ON notice_trial.forms_received,notice_trial.evidence,notice_trial.decisions,
  notice_trial.journal,job_trial.jobs,job_trial.intents,form_receipts.pending,
  form_receipts.intake,plugin_ops.current_release,plugin_ops.journal TO notice_recorder;
GRANT SELECT(receipt,form,act,rush) ON live.attempts TO notice_recorder;
GRANT SELECT(number,wall,up,boot,fresh,open),UPDATE(single) ON live.policy TO notice_recorder;
GRANT UPDATE(plugin) ON plugin_ops.current_release,form_receipts.intake TO notice_recorder;
GRANT UPDATE(single) ON notice_trial.policy TO notice_recorder;
GRANT UPDATE(revision,state,tries,due,wall,up,boot) ON job_trial.jobs TO notice_recorder;
GRANT INSERT(job,revision,state),SELECT(job) ON notice_trial.admissions TO notice_recorder;
GRANT INSERT ON job_trial.intents TO notice_recorder;

-- FOR SHARE requires an UPDATE privilege. Deny actual UPDATE statements on
-- these lock-only relations. The settings login alone can change selection.
CREATE FUNCTION notice_trial.lock_only() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF session_user='notice_recorder' OR
     (session_user='notice_settings' AND TG_TABLE_SCHEMA<>'notice_trial') THEN
    RAISE EXCEPTION 'Read lock only';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION notice_trial.lock_only FROM PUBLIC;
CREATE TRIGGER notice_lock BEFORE UPDATE ON job_trial.binding FOR EACH STATEMENT EXECUTE FUNCTION notice_trial.lock_only();
CREATE TRIGGER notice_lock BEFORE UPDATE ON live.bridge FOR EACH STATEMENT EXECUTE FUNCTION notice_trial.lock_only();
CREATE TRIGGER notice_lock BEFORE UPDATE ON live.policy FOR EACH STATEMENT EXECUTE FUNCTION notice_trial.lock_only();
CREATE TRIGGER notice_lock BEFORE UPDATE ON notice_trial.policy FOR EACH STATEMENT EXECUTE FUNCTION notice_trial.lock_only();
CREATE TRIGGER notice_lock BEFORE UPDATE ON plugin_ops.current_release FOR EACH STATEMENT EXECUTE FUNCTION notice_trial.lock_only();
CREATE TRIGGER notice_lock BEFORE UPDATE ON form_receipts.intake FOR EACH STATEMENT EXECUTE FUNCTION notice_trial.lock_only();

-- The queue trigger, never the recorder login, appends history.
ALTER FUNCTION notice_trial.start_notice() SET search_path=pg_catalog,pg_temp;
ALTER FUNCTION notice_trial.start_notice() SECURITY DEFINER;
REVOKE ALL ON FUNCTION notice_trial.start_notice() FROM PUBLIC;
ALTER FUNCTION notice_trial.step_notice() SET search_path=pg_catalog,pg_temp;
ALTER FUNCTION notice_trial.step_notice() SECURITY DEFINER;
REVOKE ALL ON FUNCTION notice_trial.step_notice() FROM PUBLIC;
CREATE FUNCTION notice_trial.only_notices() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF session_user='notice_recorder' AND NOT EXISTS (
    SELECT FROM notice_trial.forms_received f JOIN notice_trial.evidence e USING(receipt,job)
    JOIN form_receipts.pending p ON p.receipt=f.receipt AND p.ref=f.ref
    WHERE f.job=OLD.key AND f.status='queued' AND f.stage='test' AND e.writer=f.writer
  ) THEN RAISE EXCEPTION 'No Test notice'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION notice_trial.only_notices FROM PUBLIC;
CREATE TRIGGER only_notices BEFORE UPDATE ON job_trial.jobs FOR EACH ROW EXECUTE FUNCTION notice_trial.only_notices();
