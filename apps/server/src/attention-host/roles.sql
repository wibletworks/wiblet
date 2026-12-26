-- Run once by Keeper in one private Test database, in a transaction, after the Forms receipt migrations and queue.sql.
-- queue.sql runs first with `attention` as its only schema. Neither login owns anything, and neither can change or remove a row.
DO $$ BEGIN
  IF current_database()<>'wiblet_test' OR (SELECT count(*) FROM live.bridge WHERE stage='test')<>1
    OR to_regclass('attention.attention_review') IS NULL THEN RAISE EXCEPTION 'Expected Test'; END IF;
END $$;
REVOKE ALL ON SCHEMA attention FROM PUBLIC;
REVOKE ALL ON attention.attention_review FROM PUBLIC;
-- The importer reads committed evidence and starts reviews. People and agents decide through the desk, which can't read the Bridge.
CREATE ROLE attention_importer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
CREATE ROLE attention_desk NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5;
GRANT USAGE ON SCHEMA attention TO attention_importer,attention_desk;
GRANT SELECT(ticket,version,command,record),INSERT(ticket,version,command,due,record,origin)
  ON attention.attention_review TO attention_importer,attention_desk;

-- A login that may add a row could otherwise add any row: a review for a job that was never sent, or a confirmation nobody received.
-- So each may only add its own next step to what is there. Keeper owns this, and nobody else can add anything.
CREATE FUNCTION attention.attention_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE entry jsonb:=NEW.record::jsonb; prev jsonb; step text[]:=ARRAY['action','phase','party','at','version','prior'];
BEGIN
  SELECT r.record::jsonb INTO prev FROM attention.attention_review r WHERE r.ticket=NEW.ticket AND r.version=NEW.version-1;
  IF (entry->>'origin'=NEW.origin AND entry->>'version'=NEW.version::text AND entry->>'prior'=(NEW.version-1)::text
    AND NEW.due IS NOT DISTINCT FROM CASE WHEN entry->>'phase' IN ('handled','confirmed') THEN NULL ELSE (entry->>'due')::bigint END
    AND (prev IS NOT NULL)=(NEW.version>1)
    AND CASE current_user
      WHEN 'attention_importer' THEN entry->>'action'='observe' AND entry->>'party'='system' AND entry->>'phase' IN ('open','confirmed')
        AND (prev IS NULL OR prev->>'phase'<>'confirmed' AND entry->>'identity'=prev->>'identity' AND entry->>'origin'=prev->>'origin'
          AND (entry->>'revision')::bigint>(prev->>'revision')::bigint)
      WHEN 'attention_desk' THEN entry-step=prev-step AND entry->>'party'~'^[0-9a-f]{64}$'
        AND (entry->>'at')::bigint BETWEEN (prev->>'at')::bigint AND extract(epoch FROM clock_timestamp())*1000+60000
        AND CASE entry->>'action'
          WHEN 'request' THEN entry->>'phase'='requested' AND prev->>'phase'='open'
          WHEN 'acknowledge' THEN entry->>'phase'='acknowledged' AND prev->>'phase' IN ('open','requested')
          WHEN 'handled' THEN entry->>'phase'='handled' AND prev->>'phase'='acknowledged'
          ELSE false END
      ELSE false END) IS NOT TRUE
  THEN RAISE insufficient_privilege USING MESSAGE='Review unavailable'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION attention.attention_entry() FROM PUBLIC;
CREATE TRIGGER attention_entry BEFORE INSERT ON attention.attention_review FOR EACH ROW EXECUTE FUNCTION attention.attention_entry();

-- Only what the evidence query names. Not the visitor's words, the job's request, tries' clocks or a provider's settings.
GRANT USAGE ON SCHEMA notice_trial,job_trial,live,plugin_ops TO attention_importer;
GRANT SELECT(receipt,job,status,writer,ref,registry_generation,activation,release,stage,name,epoch,installation,site)
  ON notice_trial.forms_received TO attention_importer;
GRANT SELECT(receipt,job,status,decision) ON notice_trial.decisions TO attention_importer;
GRANT SELECT(receipt,job,writer,proof) ON notice_trial.evidence TO attention_importer;
GRANT SELECT(stage,name,epoch,installation,site) ON notice_trial.policy TO attention_importer;
GRANT SELECT(xmin,receipt,revision,state,recorded) ON notice_trial.journal TO attention_importer;
GRANT SELECT(job,revision,state) ON notice_trial.admissions TO attention_importer;
GRANT SELECT(receipt,visitor_receipt,ref,job,writer,operation,notice,notice_generation,generation,candidate,binding)
  ON plugin_ops.journal TO attention_importer;
GRANT SELECT(stage,name,epoch,restored_from) ON job_trial.binding TO attention_importer;
GRANT SELECT(key,kind,revision,state,tries) ON job_trial.jobs TO attention_importer;
GRANT SELECT(stage,name) ON live.bridge TO attention_importer;
