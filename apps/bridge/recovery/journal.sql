-- Disposable rehearsal only. Run once as the stage's Keeper after live.sql and pairing.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE SCHEMA recovery;
REVOKE ALL ON SCHEMA recovery FROM PUBLIC;

-- Pin this installation even if the live identity changes under us.
CREATE TABLE recovery.source (
  single boolean PRIMARY KEY DEFAULT true CHECK (single),
  stage text NOT NULL,
  name uuid NOT NULL
);
INSERT INTO recovery.source(stage, name)
VALUES ((SELECT stage FROM live.bridge), (SELECT name FROM live.bridge));

CREATE TABLE recovery.journal (
  line bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  writer xid8 NOT NULL DEFAULT pg_current_xact_id(),
  change jsonb NOT NULL
);

CREATE FUNCTION recovery.record_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog SET timezone = 'UTC' SET bytea_output = 'hex' AS $$
DECLARE
  item jsonb;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'Truncate has no row images';
  END IF;
  item := jsonb_build_object(
    'table', TG_TABLE_NAME, 'op', TG_OP, 'before', OLD, 'after', NEW);
  IF octet_length(item::text) > 262144 THEN
    RAISE EXCEPTION 'Journal change exceeds limit';
  END IF;
  INSERT INTO recovery.journal(change) VALUES (item);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION recovery.record_change() FROM PUBLIC;

CREATE TRIGGER journal_row AFTER INSERT OR UPDATE OR DELETE ON live.policy
  FOR EACH ROW EXECUTE FUNCTION recovery.record_change();
CREATE TRIGGER journal_row AFTER INSERT OR UPDATE OR DELETE ON live.attempts
  FOR EACH ROW EXECUTE FUNCTION recovery.record_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON live.policy
  FOR EACH STATEMENT EXECUTE FUNCTION recovery.record_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON live.attempts
  FOR EACH STATEMENT EXECUTE FUNCTION recovery.record_change();

-- Only a committed local mark can start another interval. Never parse a caller's snapshot.
CREATE TABLE recovery.marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  taken pg_snapshot NOT NULL DEFAULT pg_current_snapshot(),
  reader xid8 UNIQUE NOT NULL DEFAULT pg_current_xact_id()
);

-- Full rows may predate the journal's size check.
CREATE FUNCTION recovery.full_row(row_image anyelement) RETURNS text
LANGUAGE plpgsql SET search_path = pg_catalog SET timezone = 'UTC' SET bytea_output = 'hex' AS $$
DECLARE
  item jsonb := to_jsonb(row_image);
BEGIN
  IF octet_length(item::text) > 262144 THEN
    RAISE EXCEPTION 'Full copy row exceeds limit';
  END IF;
  RETURN item::text;
END $$;

CREATE FUNCTION recovery.start_copy(expected_stage text, expected_name uuid, previous uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog SET timezone = 'UTC' SET bytea_output = 'hex' AS $$
DECLARE
  earlier pg_snapshot;
  next_id uuid;
  stream refcursor := 'records';
BEGIN
  IF current_setting('transaction_isolation') <> 'repeatable read'
     OR pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'Start a fresh repeatable read transaction';
  END IF;
  IF NOT EXISTS (SELECT FROM live.bridge JOIN recovery.source USING (stage, name)
                 WHERE stage = expected_stage AND name = expected_name) THEN
    RAISE EXCEPTION 'Wrong stage or database';
  END IF;
  IF (SELECT count(*) FROM pg_trigger
      WHERE tgrelid IN ('live.policy'::regclass, 'live.attempts'::regclass)
        AND tgfoid = 'recovery.record_change()'::regprocedure AND tgenabled = 'O'
        AND tgname IN ('journal_row', 'no_truncate')) <> 4 THEN
    RAISE EXCEPTION 'Incomplete journal coverage';
  END IF;
  IF previous IS NULL THEN
    OPEN stream FOR
      SELECT 'policy' AS relation, recovery.full_row(p) AS content FROM live.policy p
      UNION ALL
      SELECT 'attempts', recovery.full_row(a) FROM live.attempts a;
  ELSE
    SELECT taken INTO STRICT earlier FROM recovery.marks WHERE id = previous;
    -- MVCC supplies the upper bound. A low line number may have committed late.
    OPEN stream FOR SELECT line, writer, change::text FROM recovery.journal
      WHERE NOT pg_visible_in_snapshot(writer, earlier) ORDER BY line;
  END IF;
  INSERT INTO recovery.marks DEFAULT VALUES RETURNING id INTO next_id;
  RETURN next_id;
END $$;
REVOKE ALL ON FUNCTION recovery.start_copy(text, uuid, uuid) FROM PUBLIC;
COMMIT;
