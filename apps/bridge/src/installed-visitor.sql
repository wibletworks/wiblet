-- Keeper migration, Test only. Run once in a transaction as a dedicated non-login
-- schema owner with read access to these relations. Never grant the writer table access.
DO $$ BEGIN
  IF current_database()<>'wiblet_test' OR (SELECT count(*) FROM live.bridge WHERE stage='test')<>1
    THEN RAISE EXCEPTION 'Expected Test'; END IF;
END $$;
CREATE SCHEMA form_receipts;
REVOKE ALL ON SCHEMA form_receipts FROM PUBLIC;
CREATE TABLE form_receipts.intake (
  plugin text NOT NULL CHECK(plugin='forms'),
  generation bigint NOT NULL CHECK(generation>0), decision jsonb NOT NULL,
  candidate text NOT NULL, policy bigint NOT NULL CHECK(policy>0),
  build text NOT NULL CHECK(build ~ '^[a-f0-9]{64}$'), nonce text NOT NULL,
  expires bigint NOT NULL, closed boolean NOT NULL DEFAULT false,
  PRIMARY KEY(plugin,generation)
);
CREATE UNIQUE INDEX one_open_intake ON form_receipts.intake(plugin) WHERE NOT closed;
REVOKE ALL ON form_receipts.intake FROM PUBLIC;

-- Grant EXECUTE only to the restricted writer. No visitor can read the inventory.
CREATE FUNCTION form_receipts.hold(s text, db uuid, seq bigint, c text, pol bigint,
  built text, token text, installation uuid, epoch bigint, sponsor text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT true FROM form_receipts.intake i
  WHERE current_database()='wiblet_test' AND i.plugin='forms' AND NOT i.closed
    AND i.generation=seq AND i.candidate=c AND i.policy=pol AND i.build=built AND i.nonce=token
    AND i.decision#>>'{scope,site}'=s AND i.decision#>>'{scope,database}'=db::text
    AND i.decision#>>'{scope,installation}'=installation::text AND i.decision#>>'{scope,owner}'=sponsor
    AND i.decision#>>'{scope,epoch}'=epoch::text AND i.decision#>>'{scope,stage}'='test'
    AND i.expires>floor(extract(epoch FROM clock_timestamp())*1000)
  FOR SHARE OF i
$$;
REVOKE ALL ON FUNCTION form_receipts.hold FROM PUBLIC;
CREATE TABLE form_receipts.pending (
  receipt uuid PRIMARY KEY REFERENCES plugin_ops.journal(receipt) ON DELETE RESTRICT,
  ref uuid UNIQUE NOT NULL REFERENCES plugin_ops.records(ref) ON DELETE RESTRICT,
  kind text NOT NULL DEFAULT 'forms.received' CHECK(kind='forms.received'),
  state text NOT NULL DEFAULT 'pending' CHECK(state='pending')
);
REVOKE ALL ON form_receipts.pending FROM PUBLIC;

CREATE FUNCTION form_receipts.enqueue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  package_digest constant text := '3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01';
  physical text;
  form_id text;
  db_id uuid;
  winning_xid xid := pg_current_xact_id()::xid;
  record_id uuid;
  n bigint;
  present boolean;
BEGIN
  SELECT m.ref,m.number,a.form,r.database_id INTO STRICT record_id,n,form_id,db_id
    FROM live.bridge b
    JOIN plugin_ops.current_release r ON r.database_id=b.name AND r.stage=b.stage
    JOIN plugin_ops.journal j ON j.plugin=r.plugin AND j.binding=r.binding AND j.candidate=r.candidate
      AND j.generation=r.generation AND j.receipt=NEW.receipt AND j.visitor_receipt=NEW.receipt
    JOIN plugin_ops.grants g ON g.plugin=r.plugin AND g.generation=r.generation
      AND g.authority=j.authority AND g.enabled AND clock_timestamp()<g.expires
    JOIN plugin_ops.records m ON m.ref=j.ref AND m.plugin=j.plugin AND m.operation=j.operation
    JOIN live.attempts a ON a.receipt=j.receipt AND a.act=j.operation
    JOIN notice_trial.forms_received f ON f.ref=j.ref AND f.receipt=j.receipt AND f.writer=j.writer
      AND f.entry=m.number AND f.activation=r.generation AND f.release=r.candidate AND f.site=r.site
      AND f.name=b.name AND f.form=a.form AND f.definition=m.digest AND f.consumer=r.package
      AND f.xmin=winning_xid AND f.status=j.notice AND f.job IS NOT DISTINCT FROM j.job
    JOIN notice_trial.decisions d ON d.receipt=f.receipt AND d.status=f.status AND d.xmin=winning_xid
      AND d.job IS NOT DISTINCT FROM f.job
    JOIN notice_trial.journal h ON h.receipt=f.receipt AND h.xmin=winning_xid
      AND h.revision=CASE WHEN f.job IS NULL THEN 0 ELSE 1 END
      AND h.state=CASE WHEN f.job IS NULL THEN f.status ELSE 'waiting' END
    JOIN form_receipts.intake i ON i.generation=j.generation AND i.plugin=j.plugin AND i.candidate=j.candidate
      AND NOT i.closed AND i.policy=f.policy AND i.expires>floor(extract(epoch FROM clock_timestamp())*1000)
      AND i.decision#>>'{scope,installation}'=f.installation::text AND i.decision#>>'{scope,epoch}'=f.epoch::text
    JOIN live.policy y ON y.number=i.policy AND y.open->a.form->>'to'=j.operation
    JOIN plugin_control.prepared p ON p.plugin=r.plugin AND p.layout=r.layout
    WHERE b.stage='test' AND current_database()='wiblet_test'
      AND r.enabled AND r.plugin='forms' AND r.package=package_digest
      AND j.operation='forms.send' AND j.actor='visitor' AND (
        (j.notice IN ('off','unavailable') AND j.job IS NULL AND j.notice_generation IS NULL)
        OR (j.notice='queued' AND NOT a.rush AND j.notice_generation=f.registry_generation AND EXISTS (
          SELECT FROM notice_trial.evidence e
          JOIN job_trial.jobs q ON q.key=e.job AND q.revision=1 AND q.tries=0 AND q.state='waiting'
            AND q.kind='external' AND q.scheduled=q.due AND q.xmin=winning_xid
          JOIN notice_trial.policy k ON k.installation=f.installation AND k.site=f.site AND k.external
            AND (k.stage,k.name,k.epoch,k.generation)=(b.stage,b.name,f.epoch,f.registry_generation)
          JOIN job_trial.binding z ON (z.stage,z.name,z.epoch)=(k.stage,k.name,k.epoch) AND z.restored_from IS NULL
          WHERE e.job=j.job AND e.receipt=j.receipt AND e.writer=j.writer AND e.xmin=winning_xid
            AND e.proof->'decision'=d.decision AND d.decision->'provider'=k.pins->'provider'
            AND d.decision->'consumer'=k.pins->'consumer' AND d.decision->'generation'=to_jsonb(k.generation)
            AND e.proof#>>'{booking,owner}'=i.decision#>>'{scope,owner}'
            AND e.proof#>>'{booking,form}'=a.form AND e.proof#>>'{booking,digest}'=f.definition
            AND e.proof#>>'{booking,release}'=f.release AND e.proof#>>'{booking,policy}'=f.policy::text
            AND e.proof#>>'{booking,revision}'=f.form_revision::text
            AND (e.proof#>>'{booking,expires}')::bigint>floor(extract(epoch FROM clock_timestamp())*1000)
        )))
      AND j.writer=pg_current_xact_id() AND j.xmin=winning_xid AND m.xmin=winning_xid AND a.xmin=winning_xid
      AND m.target='enquiry' AND m.initial=CASE WHEN a.rush THEN 'spam' ELSE 'new' END
      AND floor(extract(epoch FROM clock_timestamp())*1000)::bigint
          BETWEEN greatest(r.high_water,y.wall) AND y.wall+y.fresh*1000;
  physical := 'p_test_' || left(encode(sha256(convert_to(db_id::text||':'||package_digest,'UTF8')),'hex'),40);
  EXECUTE format('SELECT true FROM %I.enquiry WHERE _number=$1 AND _version=1 AND form=$2 AND xmin=$3',physical)
    INTO STRICT present USING n,form_id,winning_xid;
  INSERT INTO form_receipts.pending(receipt,ref) VALUES(NEW.receipt,record_id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION form_receipts.enqueue() FROM PUBLIC;
CREATE TRIGGER forms_receipt AFTER INSERT ON plugin_ops.journal
  FOR EACH ROW WHEN (NEW.plugin='forms' AND NEW.operation='forms.send' AND NEW.visitor_receipt IS NOT NULL)
  EXECUTE FUNCTION form_receipts.enqueue();

-- A silent or incomplete writer must never leave an acknowledged orphan attempt.
-- Check at COMMIT, after the journal trigger, before visits can reply.
CREATE FUNCTION form_receipts.confirm() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM form_receipts.pending q
    WHERE q.receipt=NEW.receipt AND q.xmin=pg_current_xact_id()::xid) THEN
    RAISE EXCEPTION 'Missing form receipt';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION form_receipts.confirm() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER forms_confirmation AFTER INSERT ON live.attempts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.act='forms.send')
  EXECUTE FUNCTION form_receipts.confirm();
