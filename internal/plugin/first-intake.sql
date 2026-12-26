-- Private Test migration after stage-host.sql. No runtime or visitor grants.
DO $$ BEGIN
  IF current_database()<>'wiblet_test' OR (SELECT count(*) FROM live.bridge WHERE stage='test')<>1
    THEN RAISE EXCEPTION 'Test required'; END IF;
END $$;
CREATE TABLE package_trial.first_intake (
  plugin text REFERENCES package_trial.head CHECK(plugin='forms'),
  generation bigint NOT NULL CHECK(generation>0),
  PRIMARY KEY(plugin,generation),
  approval text NOT NULL, signature text NOT NULL CHECK(signature ~ '^[0-9a-f]{128}$')
);
REVOKE ALL ON package_trial.first_intake FROM PUBLIC;

-- Only a closed, unswitched first attempt is eligible for replacement.
-- Keep each signed opening, its intake and its old pointer. All paths that
-- close pending intake, including withdrawal, use the same locked transition.
CREATE TABLE package_trial.abandoned (
  plugin text NOT NULL, generation bigint NOT NULL,
  commitment text NOT NULL CHECK(commitment ~ '^[0-9a-f]{64}$'),
  prior jsonb NOT NULL, closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(plugin,generation),
  FOREIGN KEY(plugin,generation) REFERENCES package_trial.first_intake
);
REVOKE ALL ON package_trial.abandoned FROM PUBLIC;
CREATE FUNCTION package_trial.abandon_pending() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF current_database()<>'wiblet_test' THEN RAISE EXCEPTION 'Test required'; END IF;
  IF EXISTS (SELECT FROM package_trial.first_intake f JOIN package_trial.head h USING(plugin)
    WHERE f.plugin=NEW.plugin AND f.generation=NEW.generation
      AND h.revision=1 AND h.witness IS NULL AND h.stamp->'active'='null'::jsonb) THEN
    INSERT INTO package_trial.abandoned(plugin,generation,commitment,prior)
      SELECT r.plugin,r.generation,f.approval::jsonb->5->>'first',to_jsonb(r)
      FROM plugin_ops.current_release r JOIN package_trial.first_intake f USING(plugin,generation)
      WHERE r.plugin=NEW.plugin AND r.generation=NEW.generation AND r.stage='test' AND r.enabled
        AND r.candidate=NEW.candidate AND f.approval::jsonb->5->'decision'=NEW.decision
      FOR UPDATE OF r;
    IF NOT FOUND THEN RAISE EXCEPTION 'Missing Test release'; END IF;
    UPDATE plugin_ops.current_release SET enabled=false
      WHERE plugin=NEW.plugin AND generation=NEW.generation AND stage='test';
    UPDATE plugin_ops.grants SET enabled=false
      WHERE plugin=NEW.plugin AND generation=NEW.generation AND enabled;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION package_trial.abandon_pending() FROM PUBLIC;
CREATE TRIGGER abandon_pending AFTER UPDATE OF closed ON form_receipts.intake
  FOR EACH ROW WHEN (NOT OLD.closed AND NEW.closed) EXECUTE FUNCTION package_trial.abandon_pending();

-- Deferred visitor notice processing must never obtain an active provider
-- from the existence of a staging row. An attempted enqueue rolls back the
-- complete visitor transaction, including jobs and notification metadata.
CREATE FUNCTION package_trial.first_intake_only() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT FROM package_trial.first_intake i WHERE i.plugin=NEW.plugin
    AND i.generation=NEW.generation) AND NOT EXISTS (
      SELECT FROM package_trial.head h WHERE h.plugin=NEW.plugin AND h.witness IS NOT NULL
        AND h.stamp#>>'{active,release,generation}'=NEW.generation::text) THEN
    IF NEW.actor<>'visitor' OR NEW.operation<>'forms.send' OR NEW.visitor_receipt IS NULL
      OR NEW.notice<>'off' OR NEW.job IS NOT NULL OR NEW.notice_generation IS NOT NULL THEN
      RAISE EXCEPTION 'Initial Test intake only';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION package_trial.first_intake_only() FROM PUBLIC;
CREATE TRIGGER first_intake_only BEFORE INSERT ON plugin_ops.journal
  FOR EACH ROW EXECUTE FUNCTION package_trial.first_intake_only();
